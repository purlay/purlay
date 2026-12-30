/**
 * Projects over HTTP, on a real database (D-364, design §6.6, §6.7): a project made from a copied template, its pages,
 * who may change its lead and delete it, its types and statuses replaced whole, the cap, and what a stranger and another
 * workspace see (nothing).
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  PROJECTS_PER_WORKSPACE_MAX,
  PROJECT_DESCRIPTION_MAX,
  PROJECT_NAME_MAX,
  PROJECT_SHAPE_NAME_MAX,
  ProjectDetail,
  ProjectPage,
  WORK_ITEM_LINKS_PER_WORKSPACE_MAX,
  messageId,
  type Project,
  type ProjectSnapshot,
  type UserRole,
} from '@purlay/types';
import { composition } from '../../../composition';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { createApp } from '../../../ingress/http/app';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
/** Each call a little later than the last, so ids made on one clock still sort in the order they were made. */
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const caller = (db: Executor) => {
  return async (
    method: string,
    path: string,
    who: SignedInUser | null,
    body?: unknown,
  ): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const headers: Record<string, string> = who === null ? {} : { cookie: who.cookie };
    if (body !== undefined) headers['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
  };
};

const code = (answer: Answer): unknown =>
  (answer.body as { error?: { code?: string } }).error?.code;

const fields = (answer: Answer): readonly string[] =>
  Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } }).error?.details
      ?.fields ?? {},
  );

interface Workspace {
  readonly id: string;
  readonly path: string;
  readonly people: Readonly<Record<string, SignedInUser>>;
}

/** A workspace whose members have the roles given. */
const aWorkspace = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>>,
): Promise<Workspace> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Projects', slug: aUniqueSlug('pj') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people: Record<string, SignedInUser> = {};
  for (const [name, role] of Object.entries(roles)) {
    const person = await aSignedInUser(db, nextClock(), name);
    people[name] = person;
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: person.userId, role })
      .execute();
  }
  return { id: workspace.id, path: `/api/workspaces/${workspace.id}/projects`, people };
};

const person = (workspace: Workspace, name: string): SignedInUser => {
  const found = workspace.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

/** A project made through the route, as `who`, from Simple list. */
const aProject = async (
  call: ReturnType<typeof caller>,
  workspace: Workspace,
  who: SignedInUser,
  more: Readonly<Record<string, unknown>> = {},
): Promise<ProjectDetail> => {
  const made = await call('POST', workspace.path, who, {
    templateId: 'simple-list',
    name: 'Launch',
    ...more,
  });
  expect(made.status).toBe(201);
  return made.body as ProjectDetail;
};

/** An item in the project, in its first type and the status given, written as the items' own routes will. */
const anItemIn = async (
  db: Executor,
  workspace: Workspace,
  project: ProjectDetail,
  statusId: string,
): Promise<string> => {
  const id = messageId(nextClock().now());
  const status = project.statuses.find((candidate) => candidate.id === statusId);
  const { last_item_number: number } = await db
    .updateTable('projects')
    .set((builder) => ({ last_item_number: builder('last_item_number', '+', 1) }))
    .where('id', '=', project.id)
    .returning('last_item_number')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('work_items')
    .values({
      id,
      workspace_id: workspace.id,
      title: 'An item',
      project_id: project.id,
      number,
      rank: 'V',
      type_id: project.types[0]?.id ?? '',
      status_id: statusId,
      state: status?.category ?? 'open',
    })
    .execute();
  return id;
};

const trailOf = async (
  db: Executor,
  workspaceId: string,
): Promise<
  readonly { action: string; actor: string | null; target: string | null; metadata: unknown }[]
> =>
  (
    await db
      .selectFrom('audit_log')
      .select(['action', 'actor_user_id', 'target_type', 'target_id', 'metadata'])
      .where('workspace_id', '=', workspaceId)
      .where('target_type', '=', 'project')
      .orderBy('id')
      .execute()
  ).map((row) => ({
    action: row.action,
    actor: row.actor_user_id,
    target: row.target_id,
    metadata: row.metadata,
  }));

describe('integration: making a project', () => {
  test('a member makes one from Simple list: its one type and two statuses, its dates exact, the name trimmed', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const bob = person(w, 'bob');
      const made = await call('POST', w.path, bob, {
        templateId: 'simple-list',
        name: '  Proje İşleri 🚀  ',
        startsOn: '2026-12-01',
        dueOn: '2027-01-31',
      });
      expect(made.status).toBe(201);
      expect(Value.Check(ProjectDetail, made.body)).toBe(true);
      const project = made.body as ProjectDetail;
      expect(project).toMatchObject({
        name: 'Proje İşleri 🚀',
        description: '',
        leadId: null,
        startsOn: '2026-12-01',
        dueOn: '2027-01-31',
        archivedAt: null,
        templateName: 'Simple list',
        createdBy: bob.userId,
      });
      expect(project.types).toEqual([
        {
          id: expect.any(String) as string,
          name: 'Task',
          position: 0,
          glyph: 'task',
          contains: false,
        },
      ]);
      expect(project.statuses).toEqual([
        {
          id: expect.any(String) as string,
          name: 'To do',
          position: 0,
          category: 'open',
          tone: 'neutral',
          glyph: 'dashed',
          wipLimit: null,
          wipMode: 'soft',
        },
        {
          id: expect.any(String) as string,
          name: 'Done',
          position: 1,
          category: 'done',
          tone: 'green',
          glyph: 'check',
          wipLimit: null,
          wipMode: 'soft',
        },
      ]);
      // The row says the same days, read by the database itself rather than through a driver's idea of midnight.
      const row = await db
        .selectFrom('projects')
        .select([
          'workspace_id',
          'name',
          sql<string>`to_char(starts_on, 'YYYY-MM-DD')`.as('starts'),
          sql<string>`to_char(due_on, 'YYYY-MM-DD')`.as('due'),
        ])
        .where('id', '=', project.id)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({
        workspace_id: w.id,
        name: 'Proje İşleri 🚀',
        starts: '2026-12-01',
        due: '2027-01-31',
      });
      // Read again, it is what the make answered.
      const read = await call('GET', `${w.path}/${project.id}`, bob);
      expect(read).toEqual({ status: 200, body: project });
      expect(await trailOf(db, w.id)).toEqual([
        { action: 'project.created', actor: bob.userId, target: project.id, metadata: {} },
      ]);
    });
  });

  test('the names are copied in the language of the one who makes it, and are the project’s from then on', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', ada.userId).execute();
      const project = await aProject(call, w, ada, { leadId: ada.userId });
      expect(project.leadId).toBe(ada.userId);
      expect(project.templateName).toBe('Basit liste');
      expect(project.types.map((type) => type.name)).toEqual(['Görev']);
      expect(project.statuses.map((status) => status.name)).toEqual(['Yapılacak', 'Bitti']);
    });
  });

  test('the language the request names wins over the stored one, each template whole in it, never two languages at once', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      // Stored English, as an account that never chose: the screen in Turkish names Turkish.
      await db.updateTable('users').set({ locale: 'en' }).where('id', '=', ada.userId).execute();
      type Words = readonly [
        string,
        readonly string[],
        readonly string[],
        readonly string[],
        // Its fields, each with its options after it (D-523).
        readonly string[],
      ];
      const words: Readonly<Record<'tr' | 'en', Readonly<Record<string, Words>>>> = {
        tr: {
          'simple-list': ['Basit liste', ['Görev'], ['Yapılacak', 'Bitti'], [], []],
          'software-team': [
            'Yazılım ekibi',
            ['Epik', 'Kilometre taşı', 'Görev', 'Hata'],
            ['Bekleme listesi', 'Yapılacak', 'Sürüyor', 'İncelemede', 'Bitti', 'Yapılmayacak'],
            [],
            ['Ortam', 'Canlı', 'Test', 'Geliştirme'],
          ],
          'staged-delivery': [
            'Aşamalı teslim',
            ['Aşama', 'Görev', 'Belge'],
            ['Başlamadı', 'Sürüyor', 'Bekliyor', 'Bitti', 'Gerekmiyor'],
            ['Planlama', 'Hazırlık', 'Deneme', 'Onay', 'Teslim'],
            ['Kimden bekleniyor', 'Belge bağlantısı'],
          ],
          blank: ['Boş', ['Görev'], ['Yapılacak', 'Sürüyor', 'İncelemede', 'Bitti'], [], []],
        },
        en: {
          'simple-list': ['Simple list', ['Task'], ['To do', 'Done'], [], []],
          'software-team': [
            'Software team',
            ['Epic', 'Milestone', 'Task', 'Bug'],
            ['Backlog', 'To do', 'In progress', 'In review', 'Done', "Won't do"],
            [],
            ['Environment', 'Production', 'Test', 'Development'],
          ],
          'staged-delivery': [
            'Staged delivery',
            ['Stage', 'Task', 'Document'],
            ['Not started', 'In progress', 'Waiting', 'Done', 'Not needed'],
            ['Plan', 'Prepare', 'Trial', 'Approval', 'Handover'],
            ['Waiting for', 'Document link'],
          ],
          blank: ['Blank', ['Task'], ['To do', 'In progress', 'In review', 'Done'], [], []],
        },
      };
      for (const locale of ['tr', 'en'] as const) {
        for (const [templateId, [template, types, statuses, stages, fields]] of Object.entries(
          words[locale],
        )) {
          const made = await call('POST', w.path, ada, {
            templateId,
            name: `${templateId} ${locale}`,
            locale,
          });
          expect(made.status).toBe(201);
          const project = made.body as ProjectDetail;
          const items = await db
            .selectFrom('work_items')
            .select('title')
            .where('project_id', '=', project.id)
            .orderBy('number')
            .execute();
          const snapshot = await call('GET', `${w.path}/${project.id}/items`, ada);
          expect({
            locale,
            template: project.templateName,
            types: project.types.map((type) => type.name),
            statuses: project.statuses.map((status) => status.name),
            stages: items.map((item) => item.title),
            fields: ((snapshot.body as ProjectSnapshot).fields ?? []).flatMap((field) => [
              field.name,
              ...('options' in field ? field.options.map((option) => option.name) : []),
            ]),
          }).toEqual({
            locale,
            template,
            types: [...types],
            statuses: [...statuses],
            stages: [...stages],
            fields: [...fields],
          });
        }
      }
      // With none named, the stored language decides, as before.
      await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', ada.userId).execute();
      const stored = (
        await call('POST', w.path, ada, { templateId: 'simple-list', name: 'Kayıtlı' })
      ).body as ProjectDetail;
      expect(stored.statuses.map((status) => status.name)).toEqual(['Yapılacak', 'Bitti']);
      const refused = await call('POST', w.path, ada, {
        templateId: 'simple-list',
        name: 'Almanca',
        locale: 'de',
      });
      expect(refused.status).toBe(400);
    });
  });

  test('Staged delivery makes five stages at the top, each a gate starting where the one before is due; Software team its four types', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', ada.userId).execute();
      const made = await call('POST', w.path, ada, {
        templateId: 'staged-delivery',
        name: 'Müşteri A kurulumu',
        startsOn: '2026-11-29',
        leadId: ada.userId,
      });
      expect(made.status).toBe(201);
      const project = made.body as ProjectDetail;
      expect(project.templateName).toBe('Aşamalı teslim');
      expect(project.types.map((type) => [type.name, type.contains])).toEqual([
        ['Aşama', true],
        ['Görev', false],
        ['Belge', false],
      ]);
      const { rows } = await sql<{
        title: string;
        depth: number;
        state: string;
        starts: string;
        due: string;
        created_by: string;
      }>`
        select title, depth, state::text as state, to_char(starts_on, 'YYYY-MM-DD') as starts,
               to_char(due_on, 'YYYY-MM-DD') as due, created_by
        from work_items where project_id = ${project.id} order by due_on`.execute(db);
      const stages: readonly (readonly [string, string, string])[] = [
        ['Planlama', '2026-11-29', '2026-12-13'],
        ['Hazırlık', '2026-12-13', '2027-01-10'],
        ['Deneme', '2027-01-10', '2027-02-07'],
        ['Onay', '2027-02-07', '2027-02-21'],
        ['Teslim', '2027-02-21', '2027-03-07'],
      ];
      expect(rows).toEqual(
        stages.map(([title, starts, due]) => ({
          title,
          depth: 1,
          state: 'open',
          starts,
          due,
          created_by: ada.userId,
        })),
      );
      // Each stage waits on the one before it (plan G2): four blocking links, made by the one who made the project.
      const { rows: links } = await sql<{ blocker: string; blocked: string; created_by: string }>`
        select source.title as blocker, target.title as blocked, link.created_by
        from work_item_links link
        join work_items source on source.id = link.source_id
        join work_items target on target.id = link.target_id
        where link.workspace_id = ${w.id} and link.kind = 'blocks'
        order by source.due_on`.execute(db);
      expect(links).toEqual(
        (
          [
            ['Planlama', 'Hazırlık'],
            ['Hazırlık', 'Deneme'],
            ['Deneme', 'Onay'],
            ['Onay', 'Teslim'],
          ] as const
        ).map(([blocker, blocked]) => ({ blocker, blocked, created_by: ada.userId })),
      );
      const software = (
        await call('POST', w.path, ada, { templateId: 'software-team', name: 'Uygulama' })
      ).body as ProjectDetail;
      expect(software.types.map((type) => [type.glyph, type.contains])).toEqual([
        ['epic', true],
        ['milestone', true],
        ['task', false],
        ['bug', false],
      ]);
      expect(software.statuses).toHaveLength(6);
    });
  });

  test('a Staged delivery stage waits on the one before: closed over it refused, by its lead too; with no lead, a member deletes no blocking stage (D-378)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', ben: 'member' });
      const ada = person(w, 'ada');
      const ben = person(w, 'ben');
      const items = `/api/workspaces/${w.id}/work-items`;
      const stagesOf = async (projectId: string): Promise<readonly string[]> =>
        (
          await db
            .selectFrom('work_items')
            .select('id')
            .where('project_id', '=', projectId)
            .orderBy('number')
            .execute()
        ).map((row) => row.id);
      const led = (
        await call('POST', w.path, ada, {
          templateId: 'staged-delivery',
          name: 'Led',
          leadId: ada.userId,
        })
      ).body as ProjectDetail;
      const [plan, prepare] = await stagesOf(led.id);
      const early = await call('PATCH', `${items}/${prepare ?? ''}`, ada, { state: 'done' });
      expect([
        early.status,
        (early.body as { error: { code: string; details: { blockers: { id: string }[] } } }).error,
      ]).toMatchObject([
        409,
        { code: 'BLOCKED_BY_OPEN_ITEM', details: { blockers: [{ id: plan }] } },
      ]);
      // In order, each stage closes: Plan is blocked by nothing.
      expect((await call('PATCH', `${items}/${plan ?? ''}`, ada, { state: 'done' })).status).toBe(
        200,
      );
      expect(
        (await call('PATCH', `${items}/${prepare ?? ''}`, ada, { state: 'done' })).status,
      ).toBe(200);

      // Made by a member with no lead (the default): the stages hold each other, so only an owner or an admin deletes one.
      const leadless = (
        await call('POST', w.path, ben, { templateId: 'staged-delivery', name: 'No lead' })
      ).body as ProjectDetail;
      const [first] = await stagesOf(leadless.id);
      const refused = await call('DELETE', `${items}/${first ?? ''}`, ben);
      expect([refused.status, (refused.body as { error: unknown }).error]).toMatchObject([
        403,
        { code: 'BLOCKING_LEAD_REQUIRED', details: { act: 'delete', leadless: true } },
      ]);
      expect((await call('DELETE', `${items}/${first ?? ''}`, ada)).status).toBe(200);
    });
  });

  test('a template’s items count against the workspace’s items: a workspace without room for them makes no project', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      await db
        .insertInto('workspace_quotas')
        .values({
          workspace_id: w.id,
          kind: 'projects:items',
          limit_value: '4',
          reason: 'a test',
          changed_at: NOW,
        })
        .execute();
      const refused = await call('POST', w.path, ada, {
        templateId: 'staged-delivery',
        name: 'Too many stages',
      });
      expect([refused.status, (refused.body as { error: { code: string } }).error.code]).toEqual([
        409,
        'WORK_ITEMS_LIMIT',
      ]);
      // An empty template still fits.
      expect(
        (await call('POST', w.path, ada, { templateId: 'simple-list', name: 'Fits' })).status,
      ).toBe(201);
      const projects = await db
        .selectFrom('projects')
        .select('name')
        .where('workspace_id', '=', w.id)
        .execute();
      expect(projects).toEqual([{ name: 'Fits' }]);
    });
  });

  test('a template’s links count against the workspace’s links: without room for them no project is made', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      // Room for three links, Staged delivery has four: 448 loose items and every pair of them up to the cap less three.
      await sql`insert into work_items (id, workspace_id, title)
                select gen_random_uuid(), ${w.id}, 'Bağ ' || n from generate_series(1, 448) as n`.execute(
        db,
      );
      // The links' three key checks, one trigger call each for every row, were four fifths of this insert (2.7 s of 3.5 s
      // alone here, past the test's 5 s on a CI runner) for rows that hold by construction: the table has no trigger of its
      // own, so `replica` skips only those checks, for this insert alone; the request under test runs with them back.
      await sql`set local session_replication_role = replica`.execute(db);
      await sql`insert into work_item_links (id, workspace_id, kind, source_id, target_id)
                select gen_random_uuid(), ${w.id}, 'relates', least(a.id, b.id), greatest(a.id, b.id)
                from (select id, row_number() over (order by id) as n from work_items where workspace_id = ${w.id}) a
                join (select id, row_number() over (order by id) as n from work_items where workspace_id = ${w.id}) b
                  on a.n < b.n
                limit ${WORK_ITEM_LINKS_PER_WORKSPACE_MAX - 3}`.execute(db);
      await sql`set local session_replication_role = origin`.execute(db);
      const refused = await call('POST', w.path, ada, {
        templateId: 'staged-delivery',
        name: 'Too many links',
      });
      expect([refused.status, (refused.body as { error: { code: string } }).error.code]).toEqual([
        409,
        'LINKS_LIMIT',
      ]);
      expect(
        await db.selectFrom('projects').select('id').where('workspace_id', '=', w.id).execute(),
      ).toEqual([]);
      // A template with no links still fits.
      expect(
        (await call('POST', w.path, ada, { templateId: 'simple-list', name: 'Fits' })).status,
      ).toBe(201);
    });
  });

  test('refuses what the contract and the template refuse, naming the field and writing nothing', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const outsider = await aSignedInUser(db, nextClock(), 'outsider');
      const bad: readonly [string, Readonly<Record<string, unknown>>][] = [
        ['name', { name: '' }],
        ['name', { name: '   ' }],
        ['name', { name: 'x'.repeat(121) }],
        ['name', { name: 'gpj‮exe' }],
        ['startsOn', { startsOn: '2026-02-30' }],
        ['dueOn', { dueOn: 'tomorrow' }],
        ['dueOn', { startsOn: '2026-12-02', dueOn: '2026-12-01' }],
        ['leadId', { leadId: outsider.userId }],
        ['colour', { colour: 'red' }],
      ];
      for (const [field, change] of bad) {
        const body = { templateId: 'simple-list', name: 'Launch', ...change };
        const answer = await call('POST', w.path, ada, body);
        expect({ body, status: answer.status, code: code(answer), fields: fields(answer) }).toEqual(
          {
            body,
            status: 400,
            code: 'VALIDATION_FAILED',
            fields: [field],
          },
        );
      }
      const unknown = await call('POST', w.path, ada, { templateId: 'kanban', name: 'Launch' });
      expect({ status: unknown.status, code: code(unknown) }).toEqual({
        status: 404,
        code: 'TEMPLATE_NOT_FOUND',
      });
      const count = await db
        .selectFrom('projects')
        .select('id')
        .where('workspace_id', '=', w.id)
        .execute();
      expect(count).toEqual([]);
      // The longest name is kept whole, in characters; a start and a due on the same day are in order.
      const longest = await aProject(call, w, ada, {
        name: 'ğ'.repeat(120),
        startsOn: '2026-12-01',
        dueOn: '2026-12-01',
      });
      expect(longest.name).toHaveLength(120);
    });
  });
});

describe('integration: a project’s key (design §6.26)', () => {
  test('made from its name unless given, the next free one when another project holds it, archived ones too; a key given is checked', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const other = await aWorkspace(db, { bob: 'owner' });
      const [ada, bob] = [person(w, 'ada'), person(other, 'bob')];
      const first = await aProject(call, w, ada, { name: 'İzmir şube açılışı' });
      expect(first.key).toBe('ISA');
      await call('PATCH', `${w.path}/${first.id}`, ada, { archived: true });
      expect((await aProject(call, w, ada, { name: 'ışık su ağı' })).key).toBe('ISA2');
      expect((await aProject(call, w, ada, { name: 'Website' })).key).toBe('WEB');
      expect((await aProject(call, w, ada, { name: '東京' })).key).toBe('PRJ');
      expect((await aProject(call, w, ada, { name: 'Ofis', key: 'OFIS26' })).key).toBe('OFIS26');
      // Another workspace has its own keys.
      expect((await aProject(call, other, bob, { name: 'İzmir şube açılışı' })).key).toBe('ISA');
      for (const [key, says] of [
        ['ISA', 'taken'],
        ['WEB', 'taken'],
        ['isa', 'shape'],
        ['İZM', 'shape'],
        ['A', 'shape'],
        ['ABCDEFGHIJK', 'shape'],
        ['1AB', 'shape'],
      ] as const) {
        const refused = await call('POST', w.path, ada, {
          templateId: 'simple-list',
          name: 'Yeni',
          key,
        });
        expect({
          key,
          status: refused.status,
          code: code(refused),
          fields: fields(refused),
          says,
        }).toEqual({
          key,
          status: 400,
          code: 'VALIDATION_FAILED',
          fields: ['key'],
          says,
        });
      }
      const held = await db
        .selectFrom('projects')
        .select('key')
        .where('workspace_id', '=', w.id)
        .execute();
      expect(held.map((row) => row.key).toSorted()).toEqual([
        'ISA',
        'ISA2',
        'OFIS26',
        'PRJ',
        'WEB',
      ]);
    });
  });

  test('changed by its creator to one no other project holds; the same key again changes nothing; the items keep their numbers', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', cleo: 'member' });
      const [ada, cleo] = [person(w, 'ada'), person(w, 'cleo')];
      const project = await aProject(call, w, cleo, { name: 'Launch' });
      const neighbour = await aProject(call, w, ada, { name: 'Website' });
      const item = await anItemIn(db, w, project, project.statuses[0]?.id ?? '');
      const renamed = await call('PATCH', `${w.path}/${project.id}`, cleo, { key: 'LNC' });
      expect(renamed.status).toBe(200);
      expect(renamed.body).toMatchObject({ key: 'LNC' });
      const before = renamed.body as ProjectDetail;
      const same = await call('PATCH', `${w.path}/${project.id}`, cleo, { key: 'LNC' });
      expect((same.body as ProjectDetail).updatedAt).toBe(before.updatedAt);
      const taken = await call('PATCH', `${w.path}/${project.id}`, cleo, { key: neighbour.key });
      expect({ status: taken.status, fields: fields(taken) }).toEqual({
        status: 400,
        fields: ['key'],
      });
      const row = await db
        .selectFrom('work_items')
        .select('number')
        .where('id', '=', item)
        .executeTakeFirstOrThrow();
      expect(row.number).toBe(1);
    });
  });

  test('the ready-made items of a template are numbered 1 to n in its order, and the next item made is n + 1', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const staged = await aProject(call, w, ada, {
        templateId: 'staged-delivery',
        name: 'Aşamalı',
        startsOn: '2026-12-01',
      });
      const items = await db
        .selectFrom('work_items')
        .select(['title', 'number'])
        .where('project_id', '=', staged.id)
        .orderBy('number')
        .execute();
      expect(items.map((item) => item.number)).toEqual([1, 2, 3, 4, 5]);
      expect(items.map((item) => item.title)).toEqual([
        'Plan',
        'Prepare',
        'Trial',
        'Approval',
        'Handover',
      ]);
      const made = await call('POST', `/api/workspaces/${w.id}/work-items`, ada, {
        title: 'Bir iş daha',
        projectId: staged.id,
      });
      expect(made.body).toMatchObject({ number: 6 });
    });
  });
});

describe('integration: what a status looks like, and a project’s items counted (design §6.26)', () => {
  test('a template’s statuses come in its tones and glyphs; a PUT keeps a kept status’s look unless it gives another, and gives a new one its place’s', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const team = await aProject(call, w, ada, { templateId: 'software-team', name: 'Ekip' });
      expect(team.statuses.map(({ name, tone, glyph }) => [name, tone, glyph])).toEqual([
        ['Backlog', 'neutral', 'dashed'],
        ['To do', 'neutral', 'dashed'],
        ['In progress', 'blue', 'half'],
        ['In review', 'violet', 'three_quarters'],
        ['Done', 'green', 'check'],
        ["Won't do", 'neutral', 'check'],
      ]);
      const simple = await aProject(call, w, ada);
      const [toDo, done] = simple.statuses;
      if (toDo === undefined || done === undefined) throw new Error('no statuses');
      const path = `${w.path}/${simple.id}/statuses`;
      const put = await call('PUT', path, ada, {
        statuses: [
          { id: toDo.id, name: toDo.name, category: 'open' },
          { name: 'Sürüyor', category: 'open' },
          { name: 'Bekliyor', category: 'open', tone: 'amber', glyph: 'half' },
          { id: done.id, name: done.name, category: 'done', tone: 'red' },
        ],
      });
      expect(put.status).toBe(200);
      const after = put.body as ProjectDetail;
      expect(after.statuses.map(({ name, tone, glyph }) => [name, tone, glyph])).toEqual([
        ['To do', 'neutral', 'dashed'],
        ['Sürüyor', 'blue', 'half'],
        ['Bekliyor', 'amber', 'half'],
        ['Done', 'red', 'check'],
      ]);
      // The same list again, looks left out, changes nothing: its time of change stays.
      const again = await call('PUT', path, ada, {
        statuses: after.statuses.map(({ id, name, category }) => ({ id, name, category })),
      });
      expect((again.body as ProjectDetail).updatedAt).toBe(after.updatedAt);
      expect((again.body as ProjectDetail).statuses).toEqual(after.statuses);
      const refused = await call('PUT', path, ada, {
        statuses: [
          { name: 'Yapılacak', category: 'open', tone: 'orange' },
          { name: 'Bitti', category: 'done' },
        ],
      });
      expect(refused.status).toBe(400);
    });
  });

  test('a project answers its items counted, and once every one is done, when its last was finished', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aProject(call, w, ada);
      expect(project.itemCounts).toEqual({ total: 0, open: 0, done: 0, finishedAt: null });
      const [toDo, done] = project.statuses;
      if (toDo === undefined || done === undefined) throw new Error('no statuses');
      const items = `/api/workspaces/${w.id}/work-items`;
      const first = (await call('POST', items, ada, { title: 'Bir', projectId: project.id }))
        .body as { id: string };
      const second = (await call('POST', items, ada, { title: 'İki', projectId: project.id }))
        .body as { id: string };
      await call('PATCH', `${items}/${first.id}`, ada, { state: 'done' });
      const half = (await call('GET', `${w.path}/${project.id}`, ada)).body as ProjectDetail;
      expect(half.itemCounts).toEqual({ total: 2, open: 1, done: 1, finishedAt: null });
      const last = (await call('PATCH', `${items}/${second.id}`, ada, { state: 'done' })).body as {
        completedAt: string;
      };
      const finished = (await call('GET', `${w.path}/${project.id}`, ada)).body as ProjectDetail;
      expect(Value.Check(ProjectDetail, finished)).toBe(true);
      expect(finished.itemCounts).toEqual({
        total: 2,
        open: 0,
        done: 2,
        finishedAt: last.completedAt,
      });
      // Reopened, it is not finished any more.
      await call('PATCH', `${items}/${first.id}`, ada, { state: 'open' });
      const reopened = (await call('GET', `${w.path}/${project.id}`, ada)).body as ProjectDetail;
      expect(reopened.itemCounts).toMatchObject({ open: 1, finishedAt: null });
    });
  });
});

describe('integration: how many projects a workspace may hold', () => {
  test('the 501st is refused PROJECTS_LIMIT, an archived one counts, one deleted makes room, another workspace is its own count', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const other = await aWorkspace(db, { bob: 'owner' });
      const ada = person(w, 'ada');
      await sql`
        insert into projects (id, workspace_id, name, key, archived_at)
        select ('0199155c-6200-7b7f-8c11-' || lpad(to_hex(n), 12, '0'))::uuid, ${w.id}, 'filler', 'F' || n,
               case when n = 1 then now() end
        from generate_series(1, ${PROJECTS_PER_WORKSPACE_MAX}) as n`.execute(db);
      const refused = await call('POST', w.path, ada, { templateId: 'simple-list', name: 'More' });
      expect({ status: refused.status, code: code(refused) }).toEqual({
        status: 409,
        code: 'PROJECTS_LIMIT',
      });
      await aProject(call, other, person(other, 'bob'));
      expect(
        (await call('DELETE', `${w.path}/0199155c-6200-7b7f-8c11-000000000001`, ada)).status,
      ).toBe(204);
      await aProject(call, w, ada);
    });
  });
});

describe('integration: the list of projects', () => {
  test('pages newest first by id: a page of one, a full page, and a page and one; archived ones apart', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const page = async (query: string): Promise<ProjectPage> => {
        const answer = await call('GET', `${w.path}${query}`, ada);
        expect(answer.status).toBe(200);
        expect(Value.Check(ProjectPage, answer.body)).toBe(true);
        return answer.body as ProjectPage;
      };
      const ids = (listed: ProjectPage): readonly string[] => listed.data.map((p) => p.id);
      expect(await page('')).toEqual({ data: [], nextCursor: null });

      const first = await aProject(call, w, ada, { name: 'First' });
      expect(await page('?limit=2')).toEqual({
        data: [expect.objectContaining({ id: first.id, name: 'First' }) as never],
        nextCursor: null,
      });
      // A project in the list is the project without its shape.
      expect((await page('')).data[0]).not.toHaveProperty('types');
      const second = await aProject(call, w, ada, { name: 'Second' });
      expect(await page('?limit=2')).toMatchObject({ nextCursor: null });
      expect(ids(await page('?limit=2'))).toEqual([second.id, first.id]);
      const third = await aProject(call, w, ada, { name: 'Third' });
      const one = await page('?limit=2');
      expect(ids(one)).toEqual([third.id, second.id]);
      expect(one.nextCursor).toBe(second.id);
      expect(await page(`?limit=2&before=${second.id}`)).toEqual({
        data: [expect.objectContaining({ id: first.id }) as never],
        nextCursor: null,
      });

      const archived = await call('PATCH', `${w.path}/${second.id}`, ada, { archived: true });
      expect((archived.body as Project).archivedAt).toEqual(expect.any(String) as string);
      expect(ids(await page(''))).toEqual([third.id, first.id]);
      expect(ids(await page('?archived=false'))).toEqual([third.id, first.id]);
      expect(ids(await page('?archived=true'))).toEqual([second.id]);
      for (const query of ['?archived=yes', '?limit=0', '?before=nope', '?colour=red']) {
        expect((await call('GET', `${w.path}${query}`, ada)).status).toBe(400);
      }
    });
  });

  test('a project of another workspace is not found through this one, for a member of both', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const a = await aWorkspace(db, { ada: 'owner' });
      const b = await aWorkspace(db, { bea: 'owner' });
      const ada = person(a, 'ada');
      const theirs = await aProject(call, b, person(b, 'bea'), { name: 'Theirs' });
      await db
        .insertInto('workspace_members')
        .values({ workspace_id: b.id, user_id: ada.userId, role: 'owner' })
        .execute();
      expect(((await call('GET', a.path, ada)).body as ProjectPage).data).toEqual([]);
      for (const id of [theirs.id, 'not-a-uuid', '00000000-0000-7000-8000-000000000000']) {
        for (const [method, path, body] of [
          ['GET', `${a.path}/${id}`, undefined],
          ['PATCH', `${a.path}/${id}`, { name: 'Hijacked' }],
          ['DELETE', `${a.path}/${id}`, undefined],
          [
            'PUT',
            `${a.path}/${id}/statuses`,
            {
              statuses: [
                { name: 'Done', category: 'done' },
                { name: 'To do', category: 'open' },
              ],
            },
          ],
          [
            'PUT',
            `${a.path}/${id}/types`,
            { types: [{ name: 'Task', glyph: 'task', contains: false }] },
          ],
        ] as const) {
          const answer = await call(method, path, ada, body);
          expect({ method, path, status: answer.status, code: code(answer) }).toEqual({
            method,
            path,
            status: 404,
            code: 'PROJECT_NOT_FOUND',
          });
        }
      }
      expect((await call('GET', `${b.path}/${theirs.id}`, ada)).body).toMatchObject({
        name: 'Theirs',
      });
    });
  });
});

describe('integration: how a project’s words are measured', () => {
  /** A character outside the basic plane: one code point, two UTF-16 units. */
  const ROCKET = '\u{1F680}';

  const refusal = (answer: Answer): unknown => ({
    status: answer.status,
    fields: (answer.body as { error?: { details?: { fields?: unknown } } }).error?.details?.fields,
  });

  test('a name, a description and a type’s or status’s name count characters as code points, as the tables do', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aProject(call, w, ada, { name: ROCKET.repeat(PROJECT_NAME_MAX) });
      expect(project.name).toBe(ROCKET.repeat(PROJECT_NAME_MAX));
      const path = `${w.path}/${project.id}`;
      expect(
        refusal(
          await call('POST', w.path, ada, {
            templateId: 'simple-list',
            name: ROCKET.repeat(PROJECT_NAME_MAX + 1),
          }),
        ),
      ).toEqual({
        status: 400,
        fields: { name: `At most ${String(PROJECT_NAME_MAX)} characters.` },
      });

      const described = await call('PATCH', path, ada, {
        description: ROCKET.repeat(PROJECT_DESCRIPTION_MAX),
      });
      expect(described.status).toBe(200);
      expect(
        refusal(
          await call('PATCH', path, ada, {
            description: ROCKET.repeat(PROJECT_DESCRIPTION_MAX + 1),
          }),
        ),
      ).toEqual({
        status: 400,
        fields: { description: `At most ${String(PROJECT_DESCRIPTION_MAX)} characters.` },
      });

      const [todo, done] = project.statuses;
      const [type] = project.types;
      if (todo === undefined || done === undefined || type === undefined) {
        throw new Error('Simple list has a type and two statuses');
      }
      const longName = ROCKET.repeat(PROJECT_SHAPE_NAME_MAX);
      const statuses = await call('PUT', `${path}/statuses`, ada, {
        statuses: [
          { id: todo.id, name: longName, category: 'open' },
          { id: done.id, name: 'Done', category: 'done' },
        ],
      });
      expect(statuses.status).toBe(200);
      const types = await call('PUT', `${path}/types`, ada, {
        types: [{ id: type.id, name: longName, glyph: type.glyph, contains: type.contains }],
      });
      expect(types.status).toBe(200);
      expect(
        refusal(
          await call('PUT', `${path}/types`, ada, {
            types: [
              {
                id: type.id,
                name: ROCKET.repeat(PROJECT_SHAPE_NAME_MAX + 1),
                glyph: type.glyph,
                contains: type.contains,
              },
            ],
          }),
        ),
      ).toEqual({
        status: 400,
        fields: { 'types/0/name': `At most ${String(PROJECT_SHAPE_NAME_MAX)} characters.` },
      });
    });
  });

  test('a name and a type’s or status’s name are counted and stored once their edges are trimmed', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const longest = ROCKET.repeat(PROJECT_NAME_MAX);
      const project = await aProject(call, w, ada, { name: `  ${longest} ` });
      expect(project.name).toBe(longest);
      const path = `${w.path}/${project.id}`;
      const renamed = await call('PATCH', path, ada, { name: ` ${longest}  ` });
      expect(renamed.status).toBe(200);
      expect((renamed.body as ProjectDetail).name).toBe(longest);

      const [todo, done] = project.statuses;
      const [type] = project.types;
      if (todo === undefined || done === undefined || type === undefined) {
        throw new Error('Simple list has a type and two statuses');
      }
      const longName = ROCKET.repeat(PROJECT_SHAPE_NAME_MAX);
      const statuses = await call('PUT', `${path}/statuses`, ada, {
        statuses: [
          { id: todo.id, name: ` ${longName} `, category: 'open' },
          { id: done.id, name: 'Done ', category: 'done' },
        ],
      });
      expect(statuses.status).toBe(200);
      expect((statuses.body as ProjectDetail).statuses.map((status) => status.name)).toEqual([
        longName,
        'Done',
      ]);
      const types = await call('PUT', `${path}/types`, ada, {
        types: [{ id: type.id, name: `${longName}  `, glyph: type.glyph, contains: type.contains }],
      });
      expect(types.status).toBe(200);
      expect((types.body as ProjectDetail).types.map((each) => each.name)).toEqual([longName]);
      // A save of the same names, padded again, changes nothing.
      const again = await call('PUT', `${path}/types`, ada, {
        types: [{ id: type.id, name: ` ${longName}`, glyph: type.glyph, contains: type.contains }],
      });
      expect((again.body as ProjectDetail).updatedAt).toBe((types.body as ProjectDetail).updatedAt);
    });
  });
});

describe('integration: changing a project', () => {
  test('its creator changes its words, dates and archive mark; a repeated change records nothing more', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const bob = person(w, 'bob');
      const project = await aProject(call, w, bob, { startsOn: '2026-12-01' });
      const path = `${w.path}/${project.id}`;
      const change = {
        name: 'Ofis taşıma',
        description: 'Iğdır ışık\nikinci satır',
        dueOn: '2026-12-31',
        archived: true,
      };
      const changed = await call('PATCH', path, bob, change);
      expect(changed.status).toBe(200);
      expect(Value.Check(ProjectDetail, changed.body)).toBe(true);
      expect(changed.body).toMatchObject({
        name: 'Ofis taşıma',
        description: 'Iğdır ışık\nikinci satır',
        startsOn: '2026-12-01',
        dueOn: '2026-12-31',
        archivedAt: expect.any(String) as string,
      });
      const again = await call('PATCH', path, bob, change);
      expect(again.status).toBe(200);
      expect({ ...(again.body as Project), updatedAt: '' }).toEqual({
        ...(changed.body as Project),
        updatedAt: '',
      });
      const restored = await call('PATCH', path, bob, { archived: false, startsOn: null });
      expect(restored.body).toMatchObject({ archivedAt: null, startsOn: null });
      expect(
        (await trailOf(db, w.id)).filter((entry) => entry.action === 'project.archived'),
      ).toEqual([
        {
          action: 'project.archived',
          actor: bob.userId,
          target: project.id,
          metadata: { from: 'false', to: 'true' },
        },
        {
          action: 'project.archived',
          actor: bob.userId,
          target: project.id,
          metadata: { from: 'true', to: 'false' },
        },
      ]);
    });
  });

  test('any member changes its words and dates; its key and its archive mark only its creator, its lead or an owner or admin (D-373)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, {
        olga: 'owner',
        adam: 'admin',
        cleo: 'member',
        lena: 'member',
        bob: 'member',
      });
      const [olga, adam, cleo, lena, bob] = ['olga', 'adam', 'cleo', 'lena', 'bob'].map((name) =>
        person(w, name),
      );
      if (
        olga === undefined ||
        adam === undefined ||
        cleo === undefined ||
        lena === undefined ||
        bob === undefined
      )
        throw new Error('people missing');
      const project = await aProject(call, w, cleo, { name: 'Launch', leadId: lena.userId });
      const path = `${w.path}/${project.id}`;
      const refused = async (body: Record<string, unknown>): Promise<unknown> => {
        const answer = await call('PATCH', path, bob, body);
        return { status: answer.status, code: code(answer) };
      };
      const forbidden = { status: 403, code: 'FORBIDDEN' };
      expect(
        (await call('PATCH', path, bob, { name: 'Launch 2', dueOn: '2027-01-31' })).status,
      ).toBe(200);
      expect(await refused({ key: 'LNX' })).toEqual(forbidden);
      expect(await refused({ archived: true })).toEqual(forbidden);
      // A save of what it holds is no change of either.
      expect((await call('PATCH', path, bob, { key: project.key, archived: false })).status).toBe(
        200,
      );
      expect((await call('PATCH', path, cleo, { key: 'LNC' })).status).toBe(200);
      expect((await call('PATCH', path, lena, { key: 'LNL' })).status).toBe(200);
      expect((await call('PATCH', path, olga, { key: 'LNO' })).status).toBe(200);
      expect((await call('PATCH', path, adam, { key: 'LNA' })).status).toBe(200);
      expect((await call('PATCH', path, lena, { archived: true })).status).toBe(200);
      // Archived: a member's restore is refused for who they are, a change of words for the project's state (D-371).
      expect(await refused({ archived: false })).toEqual(forbidden);
      expect(await refused({ name: 'Launch 3' })).toEqual({
        status: 409,
        code: 'PROJECT_ARCHIVED',
      });
      expect((await call('PATCH', path, adam, { archived: false })).status).toBe(200);
      const row = await db
        .selectFrom('projects')
        .select(['key', 'archived_at'])
        .where('id', '=', project.id)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ key: 'LNA', archived_at: null });
    });
  });

  test('a new name, a new key and a new list of statuses or types are on the trail, from what to what (G0c IT-Y3)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aProject(call, w, ada, { name: 'Launch', templateId: 'simple-list' });
      const path = `${w.path}/${project.id}`;
      await call('PATCH', path, ada, { name: 'Lansman', key: 'LNS' });
      await call('PUT', `${path}/statuses`, ada, {
        statuses: [
          ...project.statuses.map((status) => ({
            id: status.id,
            name: status.name,
            category: status.category,
          })),
          { name: 'Not needed', category: 'done' },
        ],
      });
      await call('PUT', `${path}/types`, ada, {
        types: [
          ...project.types.map((type) => ({
            id: type.id,
            name: type.name,
            glyph: type.glyph,
            contains: type.contains,
          })),
          { name: 'Bug', glyph: 'bug', contains: false },
        ],
      });
      // A rename and a new key in one request are written at one instant, in no order the trail promises: compared by action.
      const byAction = <Entry extends { readonly action: string }>(
        entries: readonly Entry[],
      ): Entry[] => entries.toSorted((a, b) => a.action.localeCompare(b.action));
      const trail = (await trailOf(db, w.id)).filter((entry) => entry.action !== 'project.created');
      expect(byAction(trail)).toEqual(
        byAction([
          {
            action: 'project.renamed',
            actor: ada.userId,
            target: project.id,
            metadata: { from: 'Launch', to: 'Lansman' },
          },
          {
            action: 'project.key_changed',
            actor: ada.userId,
            target: project.id,
            metadata: { from: project.key, to: 'LNS' },
          },
          {
            action: 'project.statuses_changed',
            actor: ada.userId,
            target: project.id,
            metadata: {
              from: project.statuses.map((status) => status.name).join(', '),
              to: [...project.statuses.map((status) => status.name), 'Not needed'].join(', '),
            },
          },
          {
            action: 'project.types_changed',
            actor: ada.userId,
            target: project.id,
            metadata: {
              from: project.types.map((type) => type.name).join(', '),
              to: [...project.types.map((type) => type.name), 'Bug'].join(', '),
            },
          },
        ]),
      );
    });
  });

  test('a due date moved by another tells the lead in their inbox; the lead’s own move, or no lead, tells nobody (D-373)', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', lena: 'member', bob: 'member' });
      const [lena, bob] = [person(w, 'lena'), person(w, 'bob')];
      const led = await aProject(call, w, bob, {
        name: 'Açılış',
        leadId: lena.userId,
        dueOn: '2027-01-15',
      });
      const unled = await aProject(call, w, bob, { name: 'Sayım', dueOn: '2027-01-15' });
      await call('PATCH', `${w.path}/${led.id}`, bob, { dueOn: '2027-02-01' });
      await call('PATCH', `${w.path}/${led.id}`, lena, { dueOn: '2027-02-08' });
      await call('PATCH', `${w.path}/${led.id}`, bob, { name: 'Açılış günü' });
      await call('PATCH', `${w.path}/${unled.id}`, bob, { dueOn: '2027-02-01' });
      const told = await db
        .selectFrom('inbox_entries')
        .select(['user_id', 'kind', 'subject_type', 'subject_id', 'params'])
        .where('workspace_id', '=', w.id)
        .where('kind', '=', 'project_due_changed')
        .execute();
      expect(told).toEqual([
        {
          user_id: lena.userId,
          kind: 'project_due_changed',
          subject_type: 'project',
          subject_id: led.id,
          params: { title: 'Açılış', from: '2027-01-15', to: '2027-02-01' },
        },
      ]);
    });
  });

  test('a save of what the project already holds answers it as it was: its time of change stays and the trail has nothing', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aProject(call, w, ada, { startsOn: '2026-12-01' });
      const path = `${w.path}/${project.id}`;
      const asItWas = (await call('GET', path, ada)).body as Project;
      const trail = await trailOf(db, w.id);
      for (const same of [
        { name: project.name },
        { name: `  ${project.name} ` },
        { description: project.description },
        { startsOn: '2026-12-01', dueOn: null },
        { leadId: project.leadId },
        { archived: false },
      ]) {
        const saved = await call('PATCH', path, ada, same);
        expect({ same, status: saved.status, body: saved.body }).toEqual({
          same,
          status: 200,
          body: asItWas,
        });
      }
      expect(await trailOf(db, w.id)).toEqual(trail);
      // Archived, it takes a save of its mark and what it holds, and no change but its restore (D-371).
      const archived = (await call('PATCH', path, ada, { archived: true })).body as Project;
      const archivedTrail = await trailOf(db, w.id);
      for (const same of [
        { archived: true },
        { name: project.name, archived: true, startsOn: '2026-12-01' },
      ]) {
        const saved = await call('PATCH', path, ada, same);
        expect({ same, status: saved.status, body: saved.body }).toEqual({
          same,
          status: 200,
          body: archived,
        });
      }
      expect(await trailOf(db, w.id)).toEqual(archivedTrail);
      for (const change of [{ name: 'Yeni ad' }, { name: 'Yeni ad', archived: true }]) {
        const refused = await call('PATCH', path, ada, change);
        expect([refused.status, (refused.body as { error: { code: string } }).error.code]).toEqual([
          409,
          'PROJECT_ARCHIVED',
        ]);
      }
      const renamed = (await call('PATCH', path, ada, { name: 'Yeni ad', archived: false }))
        .body as Project;
      expect(renamed.updatedAt > archived.updatedAt).toBe(true);
    });
  });

  test('a PUT of the types or statuses the project already has answers it as it was; a rename marks it changed', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aProject(call, w, ada);
      const path = `${w.path}/${project.id}`;
      const types = project.types.map(({ id, name, glyph, contains }) => ({
        id,
        name,
        glyph,
        contains,
      }));
      const statuses = project.statuses.map(({ id, name, category }) => ({ id, name, category }));
      for (const [target, body] of [
        [`${path}/types`, { types }],
        [`${path}/statuses`, { statuses }],
      ] as const) {
        const saved = await call('PUT', target, ada, body);
        expect({ target, status: saved.status, body: saved.body }).toEqual({
          target,
          status: 200,
          body: project,
        });
      }
      const [first, ...rest] = statuses;
      if (first === undefined) throw new Error('Simple list has statuses');
      const renamed = await call('PUT', `${path}/statuses`, ada, {
        statuses: [{ ...first, name: 'Sırada' }, ...rest],
      });
      expect((renamed.body as Project).updatedAt > project.updatedAt).toBe(true);
    });
  });

  test('refuses an empty change, dates out of order with what is stored, and a field the contract does not know', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aProject(call, w, ada, { startsOn: '2026-12-10' });
      const path = `${w.path}/${project.id}`;
      for (const [body, field] of [
        [{}, 'body'],
        [{ dueOn: '2026-12-09' }, 'dueOn'],
        [{ startsOn: '2026-12-20', dueOn: '2026-12-19' }, 'dueOn'],
        [{ name: 'a⁦b' }, 'name'],
        [{ description: 'x'.repeat(10_001) }, 'description'],
        [{ leadId: 'nobody' }, 'leadId'],
        [{ templateName: 'Mine' }, 'templateName'],
      ] as const) {
        const answer = await call('PATCH', path, ada, body);
        expect({ body, status: answer.status, fields: fields(answer) }).toEqual({
          body,
          status: 400,
          fields: [field],
        });
      }
      expect((await call('PATCH', path, ada, { dueOn: '2026-12-10' })).status).toBe(200);
    });
  });

  test('the lead is changed by the lead or an admin, not by another member, and only ever to a current member', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, {
        olga: 'owner',
        adam: 'admin',
        lena: 'member',
        bob: 'member',
        carol: 'member',
      });
      const [adam, lena, bob, carol] = ['adam', 'lena', 'bob', 'carol'].map((name) =>
        person(w, name),
      );
      if (adam === undefined || lena === undefined || bob === undefined || carol === undefined)
        throw new Error('people missing');
      const outsider = await aSignedInUser(db, nextClock(), 'outsider');
      const led = await aProject(call, w, bob, { leadId: lena.userId });
      const path = `${w.path}/${led.id}`;

      const refused = await call('PATCH', path, bob, { leadId: bob.userId });
      expect({ status: refused.status, code: code(refused) }).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      // Naming the lead it already has changes nothing, so asks nothing.
      expect(
        (await call('PATCH', path, bob, { leadId: lena.userId, name: 'Renamed' })).status,
      ).toBe(200);
      const byLead = await call('PATCH', path, lena, { leadId: carol.userId });
      expect({ status: byLead.status, lead: (byLead.body as Project).leadId }).toEqual({
        status: 200,
        lead: carol.userId,
      });
      expect((await call('PATCH', path, lena, { leadId: lena.userId })).status).toBe(403);
      const byAdmin = await call('PATCH', path, adam, { leadId: null });
      expect({ status: byAdmin.status, lead: (byAdmin.body as Project).leadId }).toEqual({
        status: 200,
        lead: null,
      });
      // With no lead, nobody but an admin or the owner names one.
      expect((await call('PATCH', path, bob, { leadId: bob.userId })).status).toBe(403);
      const toOutsider = await call('PATCH', path, adam, { leadId: outsider.userId });
      expect({ status: toOutsider.status, fields: fields(toOutsider) }).toEqual({
        status: 400,
        fields: ['leadId'],
      });
      expect((await call('PATCH', path, adam, { leadId: bob.userId })).status).toBe(200);

      expect(
        (await trailOf(db, w.id))
          .filter((entry) => entry.action === 'project.lead_changed')
          .map((entry) => [entry.actor, entry.metadata]),
      ).toEqual([
        [lena.userId, { from: lena.userId, to: carol.userId }],
        [adam.userId, { from: carol.userId, to: '' }],
        [adam.userId, { from: '', to: bob.userId }],
      ]);
    });
  });
});

describe('integration: a project’s statuses and types', () => {
  test('a PUT of statuses reorders, renames, adds and removes, keeping the ids it names', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const bob = person(w, 'bob');
      const project = await aProject(call, w, person(w, 'ada'));
      const [todo, done] = project.statuses;
      if (todo === undefined || done === undefined) throw new Error('Simple list has two statuses');
      const path = `${w.path}/${project.id}/statuses`;

      const swapped = await call('PUT', path, bob, {
        statuses: [
          { id: done.id, name: 'Bitti', category: 'done' },
          { id: todo.id, name: 'To do', category: 'open' },
          { name: 'Waiting', category: 'open' },
        ],
      });
      expect(swapped.status).toBe(200);
      expect(Value.Check(ProjectDetail, swapped.body)).toBe(true);
      const statuses = (swapped.body as ProjectDetail).statuses;
      expect(statuses.map((status) => [status.id, status.name, status.position])).toEqual([
        [done.id, 'Bitti', 0],
        [todo.id, 'To do', 1],
        [expect.any(String) as string, 'Waiting', 2],
      ]);
      const waiting = statuses[2];
      if (waiting === undefined) throw new Error('Waiting was not added');
      expect((await call('GET', `${w.path}/${project.id}`, bob)).body).toMatchObject({ statuses });

      const removed = await call('PUT', path, bob, {
        statuses: [
          { id: todo.id, name: 'To do', category: 'open' },
          { id: done.id, name: 'Done', category: 'done' },
        ],
      });
      expect((removed.body as ProjectDetail).statuses.map((status) => status.id)).toEqual([
        todo.id,
        done.id,
      ]);
      const left = await db
        .selectFrom('project_statuses')
        .select('id')
        .where('id', '=', waiting.id)
        .execute();
      expect(left).toEqual([]);
    });
  });

  test('a status or type in use stays, with its category or what it contains; and the limits hold', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = await aProject(call, w, ada);
      const other = await aProject(call, w, ada, { name: 'Other' });
      const [todo, done] = project.statuses;
      const [task] = project.types;
      if (todo === undefined || done === undefined || task === undefined)
        throw new Error('Simple list has a type and two statuses');
      await anItemIn(db, w, project, todo.id);
      const statuses = `${w.path}/${project.id}/statuses`;
      const types = `${w.path}/${project.id}/types`;
      const refusals: readonly (readonly [string, unknown, number, string])[] = [
        [
          statuses,
          {
            statuses: [
              { name: 'Open', category: 'open' },
              { id: done.id, name: 'Done', category: 'done' },
            ],
          },
          409,
          'STATUS_IN_USE',
        ],
        [
          statuses,
          {
            statuses: [
              { id: todo.id, name: 'To do', category: 'done' },
              { name: 'Open', category: 'open' },
            ],
          },
          409,
          'STATUS_IN_USE',
        ],
        [
          statuses,
          { statuses: [{ id: todo.id, name: 'To do', category: 'open' }] },
          400,
          'VALIDATION_FAILED',
        ],
        [
          statuses,
          {
            statuses: [
              { id: todo.id, name: 'To do', category: 'open' },
              { id: other.statuses[1]?.id, name: 'Done', category: 'done' },
            ],
          },
          400,
          'VALIDATION_FAILED',
        ],
        [
          statuses,
          {
            statuses: [
              { id: todo.id, name: 'To do', category: 'open' },
              ...Array.from({ length: 12 }, (_, at) => ({
                name: `Done ${String(at)}`,
                category: 'done',
              })),
            ],
          },
          409,
          'PROJECT_SHAPE_LIMIT',
        ],
        [
          statuses,
          {
            statuses: [
              { id: todo.id, name: '', category: 'open' },
              { name: 'Done', category: 'done' },
            ],
          },
          400,
          'VALIDATION_FAILED',
        ],
        [types, { types: [{ name: 'Bug', glyph: 'bug', contains: false }] }, 409, 'TYPE_IN_USE'],
        [
          types,
          { types: [{ id: task.id, name: 'Task', glyph: 'task', contains: true }] },
          409,
          'TYPE_IN_USE',
        ],
        [types, { types: [] }, 400, 'VALIDATION_FAILED'],
        [
          types,
          { types: [{ id: task.id, name: 'Task', glyph: 'rocket', contains: false }] },
          400,
          'VALIDATION_FAILED',
        ],
        [
          types,
          {
            types: Array.from({ length: 13 }, (_, at) => ({
              name: `Type ${String(at)}`,
              glyph: 'item',
              contains: false,
            })),
          },
          409,
          'PROJECT_SHAPE_LIMIT',
        ],
      ];
      for (const [path, body, status, refusal] of refusals) {
        const answer = await call('PUT', path, ada, body);
        expect({ body, status: answer.status, code: code(answer) }).toEqual({
          body,
          status,
          code: refusal,
        });
      }
      const renamed = await call('PUT', types, ada, {
        types: [
          { id: task.id, name: 'Hata', glyph: 'bug', contains: false },
          { name: 'Aşama', glyph: 'stage', contains: true },
        ],
      });
      expect(renamed.status).toBe(200);
      expect((renamed.body as ProjectDetail).types).toEqual([
        { id: task.id, name: 'Hata', position: 0, glyph: 'bug', contains: false },
        {
          id: expect.any(String) as string,
          name: 'Aşama',
          position: 1,
          glyph: 'stage',
          contains: true,
        },
      ]);
    });
  });
});

describe('integration: deleting a project', () => {
  test('its creator, its lead or an admin deletes it with its items; another member may not; again is not found', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, {
        olga: 'owner',
        adam: 'admin',
        cleo: 'member',
        lena: 'member',
        bob: 'member',
      });
      const [adam, cleo, lena, bob] = ['adam', 'cleo', 'lena', 'bob'].map((name) =>
        person(w, name),
      );
      if (adam === undefined || cleo === undefined || lena === undefined || bob === undefined)
        throw new Error('people missing');
      const byCreator = await aProject(call, w, cleo, { leadId: lena.userId });
      const byLead = await aProject(call, w, cleo, { leadId: lena.userId });
      const byAdmin = await aProject(call, w, cleo);
      const item = await anItemIn(db, w, byCreator, byCreator.statuses[0]?.id ?? '');

      const refused = await call('DELETE', `${w.path}/${byCreator.id}`, bob);
      expect({ status: refused.status, code: code(refused) }).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect((await call('DELETE', `${w.path}/${byCreator.id}`, cleo)).status).toBe(204);
      expect((await call('DELETE', `${w.path}/${byLead.id}`, lena)).status).toBe(204);
      expect((await call('DELETE', `${w.path}/${byAdmin.id}`, adam)).status).toBe(204);
      const again = await call('DELETE', `${w.path}/${byCreator.id}`, cleo);
      expect({ status: again.status, code: code(again) }).toEqual({
        status: 404,
        code: 'PROJECT_NOT_FOUND',
      });

      const items = await db.selectFrom('work_items').select('id').where('id', '=', item).execute();
      expect(items).toEqual([]);
      const shapes = await db
        .selectFrom('project_statuses')
        .select('id')
        .where('project_id', 'in', [byCreator.id, byLead.id, byAdmin.id])
        .execute();
      expect(shapes).toEqual([]);
      // What went is named, since the id then names nothing (G0c IT-Y2): its name and key, and how many items went with it.
      expect(
        (await trailOf(db, w.id))
          .filter((entry) => entry.action === 'project.deleted')
          .map((entry) => [entry.actor, entry.target, entry.metadata]),
      ).toEqual([
        [
          cleo.userId,
          byCreator.id,
          { name: byCreator.name, key: byCreator.key, items: '1', open: '1' },
        ],
        [lena.userId, byLead.id, { name: byLead.name, key: byLead.key, items: '0', open: '0' }],
        [adam.userId, byAdmin.id, { name: byAdmin.name, key: byAdmin.key, items: '0', open: '0' }],
      ]);
    });
  });
});

describe('integration: who reaches the routes', () => {
  test('a session is asked for, and a stranger to the workspace finds nothing, on every route', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const project = await aProject(call, w, person(w, 'ada'), { name: 'Private' });
      const stranger = await aSignedInUser(db, nextClock(), 'stranger');
      const one = `${w.path}/${project.id}`;
      const routes: readonly (readonly [string, string, unknown?])[] = [
        ['GET', w.path],
        ['POST', w.path, { templateId: 'simple-list', name: 'x' }],
        ['GET', one],
        ['PATCH', one, { name: 'x' }],
        ['DELETE', one],
        ['PUT', `${one}/types`, { types: [{ name: 'Task', glyph: 'task', contains: false }] }],
        [
          'PUT',
          `${one}/statuses`,
          {
            statuses: [
              { name: 'To do', category: 'open' },
              { name: 'Done', category: 'done' },
            ],
          },
        ],
      ];
      for (const [method, path, body] of routes) {
        expect({ method, path, status: (await call(method, path, null, body)).status }).toEqual({
          method,
          path,
          status: 401,
        });
        const answer = await call(method, path, stranger, body);
        expect({ method, path, status: answer.status, code: code(answer) }).toEqual({
          method,
          path,
          status: 404,
          code: 'WORKSPACE_NOT_FOUND',
        });
      }
      const row = await db
        .selectFrom('projects')
        .select('name')
        .where('id', '=', project.id)
        .executeTakeFirstOrThrow();
      expect(row).toEqual({ name: 'Private' });
    });
  });
});
