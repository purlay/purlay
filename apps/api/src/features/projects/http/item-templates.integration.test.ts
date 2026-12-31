/**
 * A project's item templates through HTTP (D-516): who reads them and who makes, changes, orders and deletes them, what an item
 * becomes as a template, what a definition may name, the names, the limit, and a change somebody else made meanwhile. Every
 * request is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  ITEM_TEMPLATES_PER_PROJECT_MAX,
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  messageId,
  type ItemTemplate,
  type ItemTemplateDefinition,
  type ItemTemplateNode,
  type ItemTemplates,
  type ProjectDetail,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
}

const caller =
  (db: Executor) =>
  async (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const sent: Record<string, string> = { cookie: who.cookie, ...headers };
    if (body !== undefined) sent['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: sent,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: response.headers.get('etag'),
    };
  };

const outcome = (answer: Answer): { status: number; code: unknown } => ({
  status: answer.status,
  code: (answer.body as { error?: { code?: string } } | null)?.error?.code,
});

/** The field a `400` names: its first, without the place in a list (`ids/1` is `ids`). */
const fieldOf = (answer: Answer): unknown =>
  Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } } | null)?.error
      ?.details?.fields ?? {},
  ).map((field) => field.split('/')[0])[0];

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  /** The owner, who holds `projects.delete-any`. */
  readonly oz: SignedInUser;
  /** An admin, who holds it too. */
  readonly ada: SignedInUser;
  /** A member who leads the project. */
  readonly lea: SignedInUser;
  /** A member. */
  readonly mel: SignedInUser;
  /** A guest let into projects. */
  readonly gul: SignedInUser;
  /** Somebody of another workspace, who owns it. */
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly project: ProjectDetail;
  readonly second: ProjectDetail;
  readonly elsewhere: { readonly workspace: string; readonly project: ProjectDetail };
  /** The project's templates path. */
  readonly templates: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Şablon', slug: aUniqueSlug('it') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people = await Promise.all(
    ['oz', 'ada', 'lea', 'mel', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  const [oz, ada, lea, mel, gul, stranger] = people;
  if (
    oz === undefined ||
    ada === undefined ||
    lea === undefined ||
    mel === undefined ||
    gul === undefined ||
    stranger === undefined
  )
    throw new Error('six people');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: ada.userId, role: 'admin' },
      { workspace_id: workspace, user_id: lea.userId, role: 'member' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      {
        workspace_id: workspace,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const project = (
    await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
      templateId: 'software-team',
      name: 'İzmir',
      leadId: lea.userId,
    })
  ).body as ProjectDetail;
  const second = (
    await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
      templateId: 'simple-list',
      name: 'Iğdır',
    })
  ).body as ProjectDetail;
  const { id: otherWorkspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('it2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: otherWorkspace, user_id: stranger.userId, role: 'owner' })
    .execute();
  const otherProject = (
    await call('POST', `/api/workspaces/${otherWorkspace}/projects`, stranger, {
      templateId: 'simple-list',
      name: 'Öteki',
    })
  ).body as ProjectDetail;
  return {
    db,
    call,
    oz,
    ada,
    lea,
    mel,
    gul,
    stranger,
    workspace,
    project,
    second,
    elsewhere: { workspace: otherWorkspace, project: otherProject },
    templates: `/api/workspaces/${workspace}/projects/${project.id}/item-templates`,
  };
};

const typeOf = (project: ProjectDetail, contains: boolean): string => {
  const type = project.types.find((each) => each.contains === contains);
  if (type === undefined) throw new Error('a type of the kind');
  return type.id;
};

const statusOf = (project: ProjectDetail, category: 'open' | 'done', at = 0): string => {
  const status = project.statuses.filter((each) => each.category === category)[at];
  if (status === undefined) throw new Error('a status of the category');
  return status.id;
};

const aNode = (world: World, given: Partial<ItemTemplateNode> = {}): ItemTemplateNode => ({
  key: 'a',
  title: 'Sürüm çıkar',
  typeId: typeOf(world.project, false),
  priority: 'none',
  body: '',
  bodyFormat: 'markdown',
  labelIds: [],
  fieldValues: {},
  ...given,
});

const holding = (items: readonly ItemTemplateNode[], contains = false): ItemTemplateDefinition => ({
  v: 1,
  contains,
  items: [...items],
});

const inWorkspace = (world: World, path: string): string =>
  `/api/workspaces/${world.workspace}/${path}`;

const anItem = async (world: World, given: Record<string, unknown>): Promise<WorkItem> => {
  const answer = await world.call('POST', inWorkspace(world, 'work-items'), world.lea, {
    projectId: world.project.id,
    ...given,
  });
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as WorkItem;
};

/** Changes a template as it was last read. */
const patched = async (
  world: World,
  template: ItemTemplate,
  given: Record<string, unknown>,
  who: SignedInUser = world.lea,
): Promise<Answer> =>
  await world.call('PATCH', `${world.templates}/${template.id}`, who, {
    ...given,
    expectedUpdatedAt: template.updatedAt,
  });

/** Makes a template from an item, a plain one when none is named, and answers it; the make must succeed. */
const made = async (
  world: World,
  name: string,
  {
    fromItemId,
    who = world.lea,
  }: { readonly fromItemId?: string; readonly who?: SignedInUser } = {},
): Promise<ItemTemplate> => {
  const answer = await world.call('POST', world.templates, who, {
    id: anId(),
    name,
    fromItemId: fromItemId ?? (await anItem(world, { title: 'Sürüm çıkar' })).id,
  });
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as ItemTemplate;
};

/** A template that holds what is given: made from an item, then changed. */
const madeOf = async (
  world: World,
  name: string,
  definition: ItemTemplateDefinition,
): Promise<ItemTemplate> => {
  const answer = await patched(world, await made(world, name), { definition });
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
  return answer.body as ItemTemplate;
};

const listed = async (world: World, who: SignedInUser = world.mel): Promise<ItemTemplates> => {
  const answer = await world.call('GET', world.templates, who);
  expect(answer.status).toBe(200);
  return answer.body as ItemTemplates;
};

const namesOf = ({ templates }: ItemTemplates): readonly string[] =>
  templates.map((template) => template.name);

const read = async (world: World, templateId: string): Promise<ItemTemplate> => {
  const answer = await world.call('GET', `${world.templates}/${templateId}`, world.mel);
  expect(answer.status).toBe(200);
  return answer.body as ItemTemplate;
};

const changed = async (
  world: World,
  itemId: string,
  given: Record<string, unknown>,
): Promise<void> => {
  const answer = await world.call(
    'PATCH',
    inWorkspace(world, `work-items/${itemId}`),
    world.lea,
    given,
  );
  expect(outcome(answer)).toEqual({ status: 200, code: undefined });
};

/** A part of the project made by its lead: a label or a field; answers its id. */
const aPart = async (
  world: World,
  part: 'labels' | 'fields',
  given: Record<string, unknown>,
): Promise<string> => {
  const id = anId();
  const answer = await world.call(
    'POST',
    inWorkspace(world, `projects/${world.project.id}/${part}`),
    world.lea,
    { id, ...given },
  );
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return id;
};

const recorded = async (
  world: World,
): Promise<readonly { readonly from: unknown; readonly to: unknown }[]> =>
  (
    await world.db
      .selectFrom('audit_log')
      .select('metadata')
      .where('workspace_id', '=', world.workspace)
      .where('action', '=', 'project.item_templates_changed')
      .orderBy('id')
      .execute()
  ).map(({ metadata }) => {
    const { from, to } = metadata as { readonly from: unknown; readonly to: unknown };
    return { from, to };
  });

describe('integration: item templates, who may', () => {
  test('the lead, an owner and an admin make, change, order and delete; a member reads and changes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await made(world, 'Sürüm');
      await made(world, 'Müşteri', { who: world.oz });
      await made(world, 'Hata', { who: world.ada });
      expect(namesOf(await listed(world))).toEqual(['Sürüm', 'Müşteri', 'Hata']);
      const path = `${world.templates}/${mine.id}`;
      const refused = { status: 403, code: 'FORBIDDEN' };
      const { call, mel } = world;
      expect(
        outcome(
          await call('POST', world.templates, mel, {
            id: anId(),
            name: 'Yeni',
            fromItemId: (await anItem(world, { title: 'Dene' })).id,
          }),
        ),
      ).toEqual(refused);
      expect(
        outcome(
          await call('PATCH', path, mel, { name: 'Yeni', expectedUpdatedAt: mine.updatedAt }),
        ),
      ).toEqual(refused);
      expect(outcome(await call('DELETE', path, mel))).toEqual(refused);
      expect(outcome(await call('PUT', `${world.templates}/order`, mel, { ids: [] }))).toEqual(
        refused,
      );
      expect(namesOf(await listed(world))).toEqual(['Sürüm', 'Müşteri', 'Hata']);
    });
  });

  test('a guest let into projects sees none and makes none, whatever the body', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id } = await made(world, 'Sürüm');
      const refused = { status: 403, code: 'FORBIDDEN' };
      for (const [method, path] of [
        ['GET', world.templates],
        ['GET', `${world.templates}/${id}`],
        ['POST', world.templates],
        ['PATCH', `${world.templates}/${id}`],
        ['DELETE', `${world.templates}/${id}`],
        ['PUT', `${world.templates}/order`],
      ] as const)
        expect(
          outcome(
            await world.call(method, path, world.gul, method === 'GET' ? undefined : { no: 1 }),
          ),
        ).toEqual(refused);
    });
  });

  test('an archived project’s templates are read and not changed', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id, updatedAt } = await made(world, 'Sürüm');
      const project = inWorkspace(world, `projects/${world.project.id}`);
      expect((await world.call('PATCH', project, world.oz, { archived: true })).status).toBe(200);
      expect(namesOf(await listed(world))).toEqual(['Sürüm']);
      expect((await read(world, id)).name).toBe('Sürüm');
      const refused = { status: 409, code: 'PROJECT_ARCHIVED' };
      const path = `${world.templates}/${id}`;
      const change = { name: 'Yeni', expectedUpdatedAt: updatedAt };
      expect(outcome(await world.call('PATCH', path, world.lea, change))).toEqual(refused);
      expect(outcome(await world.call('DELETE', path, world.lea))).toEqual(refused);
      expect(outcome(await world.call('POST', world.templates, world.lea, { no: 1 }))).toEqual(
        refused,
      );
    });
  });

  test('a template of another project or workspace is not there, and neither is one whose id is no id', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id, updatedAt } = await made(world, 'Sürüm');
      const second = inWorkspace(world, `projects/${world.second.id}/item-templates`);
      const change = { name: 'Yeni', expectedUpdatedAt: updatedAt };
      const absent = { status: 404, code: 'ITEM_TEMPLATE_NOT_FOUND' };
      expect(outcome(await world.call('GET', `${second}/${id}`, world.oz))).toEqual(absent);
      expect(outcome(await world.call('PATCH', `${second}/${id}`, world.oz, change))).toEqual(
        absent,
      );
      expect(outcome(await world.call('DELETE', `${second}/${id}`, world.oz))).toEqual(absent);
      expect(outcome(await world.call('GET', `${world.templates}/no-id`, world.oz))).toEqual(
        absent,
      );
      // The stranger's own workspace, with the project of this one.
      const crossed = `/api/workspaces/${world.elsewhere.workspace}/projects/${world.project.id}/item-templates`;
      const noProject = { status: 404, code: 'PROJECT_NOT_FOUND' };
      expect(outcome(await world.call('GET', crossed, world.stranger))).toEqual(noProject);
      expect(outcome(await world.call('DELETE', `${crossed}/${id}`, world.stranger))).toEqual(
        noProject,
      );
      expect((await read(world, id)).name).toBe('Sürüm');
    });
  });
});

describe('integration: item templates, from an item', () => {
  test('its words, settings and what is under it are kept, its days counted from its start', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const label = await aPart(world, 'labels', { name: 'Yayın' });
      const day = await aPart(world, 'fields', { name: 'Teslim', kind: 'date' });
      const owner = await aPart(world, 'fields', { name: 'Onaylayan', kind: 'person' });
      const epic = await anItem(world, {
        title: 'Sürüm 2.4',
        typeId: typeOf(world.project, true),
        body: '- [ ] Notları yaz',
        bodyFormat: 'markdown',
        priority: 'high',
        assigneeId: world.mel.userId,
        startsOn: '2026-12-10',
        dueOn: '2026-12-20',
      });
      await changed(world, epic.id, {
        labelIds: [label],
        fieldValues: { [day]: '2026-12-13', [owner]: world.ada.userId },
        estimateMinutes: 90,
      });
      const story = await anItem(world, {
        title: 'Dene',
        parentId: epic.id,
        statusId: statusOf(world.project, 'open', 1),
        // Before the day the epic starts: no day a template can name.
        startsOn: '2026-12-08',
        dueOn: '2026-12-12',
      });
      await anItem(world, { title: 'Yayınla', parentId: epic.id });
      const step = await anItem(world, { title: 'Windows’ta dene', parentId: story.id });
      await changed(world, step.id, { state: 'done' });

      const template = await made(world, '  Sürüm  ', { fromItemId: epic.id });
      expect(template).toMatchObject({
        name: 'Sürüm',
        contains: true,
        itemsUnder: 3,
        createdBy: world.lea.userId,
        left: [],
      });
      const [first, second, third, fourth] = template.definition.items;
      expect(first).toEqual({
        key: '0',
        title: 'Sürüm 2.4',
        typeId: typeOf(world.project, true),
        statusId: statusOf(world.project, 'open'),
        priority: 'high',
        estimateMinutes: 90,
        body: '- [ ] Notları yaz',
        bodyFormat: 'markdown',
        labelIds: [label],
        fieldValues: { [day]: 3, [owner]: world.ada.userId },
        assigneeId: world.mel.userId,
        startOffsetDays: 0,
        dueOffsetDays: 10,
      });
      expect(second).toMatchObject({
        key: '1',
        parentKey: '0',
        title: 'Dene',
        statusId: statusOf(world.project, 'open', 1),
        dueOffsetDays: 2,
      });
      expect(second).not.toHaveProperty('startOffsetDays');
      expect(third).toMatchObject({ key: '2', parentKey: '0', title: 'Yayınla' });
      expect(fourth).toMatchObject({ key: '3', parentKey: '1', title: 'Windows’ta dene' });
      // A template makes what is yet to be done.
      expect(fourth).not.toHaveProperty('statusId');
      expect(await read(world, template.id)).toEqual(template);
    });
  });

  test('an item with no start is counted from the day it was made, in the workspace’s zone', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await db
        .updateTable('workspaces')
        .set({ time_zone: 'Pacific/Auckland' })
        .where('id', '=', world.workspace)
        .execute();
      const item = await anItem(world, { title: 'Dene', dueOn: '2027-01-05' });
      // Eleven at night in UTC is the next day in Auckland.
      await db
        .updateTable('work_items')
        .set({ created_at: new Date('2027-01-01T23:00:00Z') })
        .where('id', '=', item.id)
        .execute();
      const template = await made(world, 'Dene', { fromItemId: item.id });
      expect(template.definition.items[0]?.dueOffsetDays).toBe(3);
    });
  });

  test('an item under another is a template of its own, under none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const above = await anItem(world, { title: 'Üst' });
      const below = await anItem(world, { title: 'Alt', parentId: above.id });
      const template = await made(world, 'Alt', { fromItemId: below.id });
      expect(template.definition.items.map(({ title }) => title)).toEqual(['Alt']);
      expect(template.definition.items[0]).not.toHaveProperty('parentKey');
    });
  });

  test('a length is counted in characters, as an item’s is: what is made is read, renamed and saved again', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // Outside the basic plane: two UTF-16 units each, one character each.
      const title = '🚀'.repeat(150);
      const body = '🚀'.repeat(6000);
      const item = await anItem(world, { title, body });
      const template = await made(world, '🚀'.repeat(60), { fromItemId: item.id });
      expect(template.definition.items[0]).toMatchObject({ title, body });
      expect(await read(world, template.id)).toEqual(template);
      const renamed = await patched(world, template, { name: 'Roket' });
      expect(outcome(renamed)).toEqual({ status: 200, code: undefined });
      const plain = await made(world, 'Düz');
      const saved = await patched(world, plain, {
        definition: holding([aNode(world, { title: `  ${title}  `, body })]),
      });
      expect(outcome(saved)).toEqual({ status: 200, code: undefined });
      // Kept as an item's title is, without the spaces at its edges.
      expect((await read(world, plain.id)).definition.items[0]).toMatchObject({ title, body });
      // One character too many is refused on its place, and nothing is written.
      const over = await patched(world, saved.body as ItemTemplate, {
        definition: holding([aNode(world, { body: '🚀'.repeat(10_001) })]),
      });
      expect(outcome(over)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(await read(world, plain.id)).toEqual(saved.body as ItemTemplate);
    });
  });

  test('a template a later release wrote is said to be unreadable, never to be gone; it is mended by a save, or deleted', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const templates = [await made(world, 'Bir'), await made(world, 'İki')] as const;
      const later = { ...holding([aNode(world)]), later: true };
      await db
        .updateTable('project_item_templates')
        .set({ definition: JSON.stringify(later) })
        .where('project_id', '=', world.project.id)
        .execute();
      const [one, two] = templates;
      const unreadable = { status: 409, code: 'ITEM_TEMPLATE_UNREADABLE' };
      const path = `${world.templates}/${one.id}`;
      expect(outcome(await world.call('GET', path, world.mel))).toEqual(unreadable);
      expect(outcome(await patched(world, one, { name: 'Yeni' }))).toEqual(unreadable);
      expect(namesOf(await listed(world))).toEqual(['Bir', 'İki']);
      const mended = await patched(world, one, { definition: holding([aNode(world)]) });
      expect(outcome(mended)).toEqual({ status: 200, code: undefined });
      expect(await read(world, one.id)).toEqual(mended.body as ItemTemplate);
      const gone = await world.call('DELETE', `${world.templates}/${two.id}`, world.lea);
      expect(gone.status).toBe(204);
    });
  });

  test('an item in the trash, of another project or of another workspace is not there', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const gone = await anItem(world, { title: 'Silinen' });
      expect(
        (await world.call('DELETE', inWorkspace(world, `work-items/${gone.id}`), world.lea)).status,
      ).toBeLessThan(300);
      const beside = await anItem(world, { title: 'Yan', projectId: world.second.id });
      const theirs = await world.call(
        'POST',
        `/api/workspaces/${world.elsewhere.workspace}/work-items`,
        world.stranger,
        { title: 'Onların', projectId: world.elsewhere.project.id },
      );
      for (const fromItemId of [gone.id, beside.id, (theirs.body as WorkItem).id, anId()])
        expect(
          outcome(
            await world.call('POST', world.templates, world.lea, {
              id: anId(),
              name: 'Yok',
              fromItemId,
            }),
          ),
        ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      expect((await listed(world)).templates).toEqual([]);
    });
  });

  test('an item with more under it than a template keeps is refused on the item, and one at the limit is kept', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const above = await anItem(world, { title: 'Üst' });
      const child = await anItem(world, { title: 'Alt', parentId: above.id });
      const row = await db
        .selectFrom('work_items')
        .selectAll()
        .where('id', '=', child.id)
        .executeTakeFirstOrThrow();
      const copies = (count: number, from: number): (typeof row)[] =>
        Array.from({ length: count }, (_, at) => ({
          ...row,
          id: anId(),
          number: (row.number ?? 0) + from + at,
          rank: `${row.rank ?? ''}${String(from + at).padStart(3, '0')}5`,
        }));
      await db
        .insertInto('work_items')
        .values(copies(ITEM_TEMPLATE_ITEMS_UNDER_MAX - 1, 1))
        .execute();
      expect((await made(world, 'Dolu', { fromItemId: above.id })).itemsUnder).toBe(
        ITEM_TEMPLATE_ITEMS_UNDER_MAX,
      );
      await db.insertInto('work_items').values(copies(1, 100)).execute();
      const over = await world.call('POST', world.templates, world.lea, {
        id: anId(),
        name: 'Taşan',
        fromItemId: above.id,
      });
      expect(outcome(over)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(fieldOf(over)).toBe('fromItemId');
    });
  });
});

describe('integration: item templates, a definition', () => {
  test('what this project does not have is left out and said, and another workspace’s people are never kept', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const template = await madeOf(
        world,
        'Yabancı',
        holding([
          aNode(world, {
            typeId: typeOf(world.second, false),
            statusId: statusOf(world.elsewhere.project, 'open'),
            labelIds: [anId()],
            assigneeId: world.stranger.userId,
          }),
        ]),
      );
      expect(template.left).toEqual([
        { kind: 'type', count: 1 },
        { kind: 'status', count: 1 },
        { kind: 'label', count: 1 },
        { kind: 'person', count: 1 },
      ]);
      expect(template.definition.items).toEqual([aNode(world)]);
      const { definition } = await db
        .selectFrom('project_item_templates')
        .select('definition')
        .where('id', '=', template.id)
        .executeTakeFirstOrThrow();
      expect(JSON.stringify(definition)).not.toContain(world.stranger.userId);
    });
  });

  test('somebody who left and a label deleted since are left out of a read, and said', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const label = await aPart(world, 'labels', { name: 'Yayın' });
      const { id } = await madeOf(
        world,
        'Sürüm',
        holding([aNode(world, { labelIds: [label], assigneeId: world.mel.userId })]),
      );
      await db.deleteFrom('project_labels').where('id', '=', label).execute();
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', world.workspace)
        .where('user_id', '=', world.mel.userId)
        .execute();
      const answer = (await world.call('GET', `${world.templates}/${id}`, world.lea))
        .body as ItemTemplate;
      expect(answer.definition.items).toEqual([aNode(world)]);
      expect(answer.left).toEqual([
        { kind: 'label', count: 1 },
        { kind: 'person', count: 1 },
      ]);
    });
  });

  test('a choice is kept while it is one of its own field’s options, and left out once it is deleted', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [red, narrow, wide] = [anId(), anId(), anId()];
      const colour = await aPart(world, 'fields', {
        name: 'Renk',
        kind: 'select',
        options: [{ id: red, name: 'Kırmızı' }],
      });
      const widths = await aPart(world, 'fields', {
        name: 'En',
        kind: 'multi_select',
        options: [
          { id: narrow, name: 'Dar' },
          { id: wide, name: 'Geniş' },
        ],
      });
      const chosen = aNode(world, { fieldValues: { [colour]: red, [widths]: [narrow, wide] } });
      const template = await madeOf(world, 'Etiket', holding([chosen]));
      expect(template).toMatchObject({ left: [], definition: { items: [chosen] } });

      // An option of another field is no choice of this one.
      const crossed = await madeOf(
        world,
        'Karışık',
        holding([aNode(world, { fieldValues: { [colour]: wide, [widths]: [red, narrow] } })]),
      );
      expect(crossed.left).toEqual([{ kind: 'option', count: 2 }]);
      expect(crossed.definition.items).toEqual([
        aNode(world, { fieldValues: { [widths]: [narrow] } }),
      ]);

      for (const [field, option] of [
        [colour, red],
        [widths, narrow],
      ] as const) {
        const path = `projects/${world.project.id}/fields/${field}/options/${option}`;
        const gone = await world.call('DELETE', inWorkspace(world, path), world.lea);
        expect(gone.status).toBeLessThan(300);
      }
      const answer = await read(world, template.id);
      expect(answer.left).toEqual([{ kind: 'option', count: 2 }]);
      expect(answer.definition.items).toEqual([
        aNode(world, { fieldValues: { [widths]: [wide] } }),
      ]);
    });
  });

  test('one the contract refuses is refused, and the template stays as it was', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const day = await aPart(world, 'fields', { name: 'Teslim', kind: 'date' });
      const under = { key: 'b', parentKey: 'a' };
      const template = await made(world, 'Sürüm');
      for (const definition of [
        holding([]),
        { ...holding([aNode(world)]), v: 2 },
        holding([aNode(world), aNode(world, { ...under, key: 'a' })]),
        holding([aNode(world), aNode(world, { ...under, parentKey: 'z' })]),
        holding([aNode(world, { startOffsetDays: 3, dueOffsetDays: 1 })]),
        holding([aNode(world, { fieldValues: { [day]: '2026-12-29' } })]),
        holding(
          Array.from({ length: 4 }, (_, at) =>
            aNode(world, {
              key: String(at),
              ...(at === 0 ? {} : { parentKey: '0' }),
              body: 'ı'.repeat(9000),
            }),
          ),
        ),
      ]) {
        const answer = await patched(world, template, { definition });
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      }
      expect(await read(world, template.id)).toEqual(template);
    });
  });

  test('a value the table could not hold is refused by its field’s kind, never by the database', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const kinds = ['text', 'number', 'url', 'email'] as const;
      const fields = new Map<string, string>();
      for (const kind of kinds)
        fields.set(
          kind,
          await aPart(world, 'fields', {
            name: kind,
            kind,
            ...(kind === 'number' ? { number: { style: 'plain', decimals: 0 } } : {}),
          }),
        );
      const template = await made(world, 'Sürüm');
      const refused = async (items: readonly ItemTemplateNode[]): Promise<void> => {
        const answer = await patched(world, template, { definition: holding(items) });
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        expect(fieldOf(answer)).toBe('definition');
      };
      const number = fields.get('number') ?? '';
      // Short as compact JSON, 301 digits each as jsonb writes them: together past the table's own check.
      await refused(
        Array.from({ length: ITEM_TEMPLATE_ITEMS_UNDER_MAX + 1 }, (_, at) =>
          aNode(world, {
            key: String(at),
            ...(at === 0 ? {} : { parentKey: '0' }),
            fieldValues: { [number]: 1e300 },
          }),
        ),
      );
      for (const [kind, value] of [
        ['text', 'a\0b'],
        ['url', 'https://purlay.test/\0'],
        ['email', 'a\0b@purlay.test'],
      ] as const)
        await refused([aNode(world, { fieldValues: { [fields.get(kind) ?? '']: value } })]);
      // Nor in a field the project does not have: no text of a request holds a NUL, whatever its field (D-78).
      await refused([aNode(world, { fieldValues: { [anId()]: 'a\0b' } })]);
      // Any other value of such a field is left out with it, and never reaches the table.
      const kept = await madeOf(
        world,
        'Alansız',
        holding([aNode(world, { fieldValues: { [anId()]: 'a b' } })]),
      );
      expect(kept.left).toEqual([{ kind: 'field', count: 1 }]);
    });
  });

  test('a project with no type that holds others takes no template of one', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const templates = inWorkspace(world, `projects/${world.second.id}/item-templates`);
      const item = await anItem(world, { title: 'Yan', projectId: world.second.id });
      const template = (
        await world.call('POST', templates, world.oz, {
          id: anId(),
          name: 'Epik',
          fromItemId: item.id,
        })
      ).body as ItemTemplate;
      const answer = await world.call('PATCH', `${templates}/${template.id}`, world.oz, {
        definition: holding([aNode(world)], true),
        expectedUpdatedAt: template.updatedAt,
      });
      expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(fieldOf(answer)).toBe('definition');
    });
  });
});

describe('integration: item templates, names, order and the limit', () => {
  test('a name is one within the project however it is written, in Turkish as well', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id: fromItemId } = await anItem(world, { title: 'Dene' });
      const { id, updatedAt } = await made(world, 'İğne Iğdır');
      const other = await made(world, 'Sürüm');
      const taken = { status: 409, code: 'ITEM_TEMPLATE_NAME_TAKEN' };
      expect(
        outcome(
          await world.call('POST', world.templates, world.lea, {
            id: anId(),
            name: ' iğne ığdır ',
            fromItemId,
          }),
        ),
      ).toEqual(taken);
      expect(
        outcome(
          await world.call('PATCH', `${world.templates}/${other.id}`, world.lea, {
            name: 'İĞNE IĞDIR',
            expectedUpdatedAt: other.updatedAt,
          }),
        ),
      ).toEqual(taken);
      // Its own name in other letters is a rename.
      const renamed = await world.call('PATCH', `${world.templates}/${id}`, world.lea, {
        name: 'iğne ığdır',
        expectedUpdatedAt: updatedAt,
      });
      expect((renamed.body as ItemTemplate).name).toBe('iğne ığdır');
      for (const name of ['', '   ', 'x'.repeat(61)]) {
        const answer = await world.call('POST', world.templates, world.lea, {
          id: anId(),
          name,
          fromItemId,
        });
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        // Said of the name, for the field it is typed in.
        expect(fieldOf(answer)).toBe('name');
      }
    });
  });

  test('the same make again answers the template it made; its id in another project is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { id: fromItemId } = await anItem(world, { title: 'Dene' });
      const body = { id: anId(), name: 'Sürüm', fromItemId };
      const first = await world.call('POST', world.templates, world.lea, body);
      const again = await world.call('POST', world.templates, world.lea, body);
      expect([first.status, again.status]).toEqual([201, 200]);
      expect(again.body).toEqual(first.body);
      expect(await recorded(world)).toHaveLength(1);
      const second = inWorkspace(world, `projects/${world.second.id}/item-templates`);
      const theirs = `/api/workspaces/${world.elsewhere.workspace}/projects/${world.elsewhere.project.id}/item-templates`;
      // From an item of that project: it is the id alone that is refused.
      const beside = await anItem(world, { title: 'Yan', projectId: world.second.id });
      const item = await world.call(
        'POST',
        `/api/workspaces/${world.elsewhere.workspace}/work-items`,
        world.stranger,
        { title: 'Onların', projectId: world.elsewhere.project.id },
      );
      const across = { ...body, fromItemId: (item.body as WorkItem).id };
      for (const answer of [
        await world.call('POST', second, world.oz, { ...body, fromItemId: beside.id }),
        await world.call('POST', theirs, world.stranger, across),
      ]) {
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        expect(fieldOf(answer)).toBe('id');
      }
    });
  });

  test('the order is the project’s, and a list that is not its templates as they stand is refused', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const a = await made(world, 'A');
      const b = await made(world, 'B');
      const c = await made(world, 'C');
      const put = async (ids: readonly string[]): Promise<Answer> =>
        await world.call('PUT', `${world.templates}/order`, world.lea, { ids });
      const answer = await put([c.id, a.id, b.id]);
      expect(namesOf(answer.body as ItemTemplates)).toEqual(['C', 'A', 'B']);
      expect(namesOf(await listed(world))).toEqual(['C', 'A', 'B']);
      // An order is no change of a template.
      expect((await read(world, a.id)).updatedAt).toBe(a.updatedAt);
      for (const ids of [[], [a.id, b.id], [a.id, b.id, c.id, anId()], [a.id, b.id, anId()]])
        expect(outcome(await put(ids))).toEqual({ status: 409, code: 'ITEM_TEMPLATE_CHANGED' });
      expect(namesOf(await listed(world))).toEqual(['C', 'A', 'B']);
      expect(namesOf({ ...(await listed(world)), templates: [await made(world, 'D')] })).toEqual([
        'D',
      ]);
      expect(namesOf(await listed(world))).toEqual(['C', 'A', 'B', 'D']);
    });
  });

  test('a project keeps the most it may and not one more', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await db
        .insertInto('project_item_templates')
        .values(
          Array.from({ length: ITEM_TEMPLATES_PER_PROJECT_MAX - 1 }, (_, at) => ({
            id: anId(),
            workspace_id: world.workspace,
            project_id: world.project.id,
            name: `Şablon ${String(at)}`,
            name_key: `şablon ${String(at)}`,
            definition: JSON.stringify(holding([aNode(world)])),
            position: at,
            created_by: world.lea.userId,
            created_at: NOW,
            updated_at: NOW,
          })),
        )
        .execute();
      const last = await made(world, 'Son');
      const over = {
        id: anId(),
        name: 'Taşan',
        fromItemId: (await anItem(world, { title: 'Dene' })).id,
      };
      expect(outcome(await world.call('POST', world.templates, world.lea, over))).toEqual({
        status: 409,
        code: 'ITEM_TEMPLATES_LIMIT',
      });
      const path = `${world.templates}/${last.id}`;
      expect((await world.call('DELETE', path, world.lea)).status).toBe(204);
      expect((await world.call('POST', world.templates, world.lea, over)).status).toBe(201);
    });
  });
});

describe('integration: item templates, a change', () => {
  test('a template somebody changed since is not written over', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const template = await made(world, 'Sürüm');
      const path = `${world.templates}/${template.id}`;
      const first = await world.call('PATCH', path, world.lea, {
        name: 'Yayın',
        expectedUpdatedAt: template.updatedAt,
      });
      expect(first.status).toBe(200);
      const late = await world.call('PATCH', path, world.oz, {
        definition: holding([aNode(world, { title: 'Eski' })]),
        expectedUpdatedAt: template.updatedAt,
      });
      expect(outcome(late)).toEqual({ status: 409, code: 'ITEM_TEMPLATE_CHANGED' });
      expect(await read(world, template.id)).toEqual(first.body as ItemTemplate);
    });
  });

  test('what it holds is given anew or read from an item; a save of what it holds changes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const template = await made(world, 'Sürüm');
      const path = `${world.templates}/${template.id}`;
      const same = await world.call('PATCH', path, world.lea, {
        name: 'Sürüm',
        definition: template.definition,
        expectedUpdatedAt: template.updatedAt,
      });
      expect(same.body).toEqual(template);
      const anew = await world.call('PATCH', path, world.lea, {
        definition: holding([aNode(world, { title: 'Yeni', assigneeId: world.stranger.userId })]),
        expectedUpdatedAt: template.updatedAt,
      });
      expect(anew.body).toMatchObject({ left: [{ kind: 'person', count: 1 }] });
      const item = await anItem(world, { title: 'İşten' });
      const replaced = await world.call('PATCH', path, world.lea, {
        fromItemId: item.id,
        expectedUpdatedAt: (anew.body as ItemTemplate).updatedAt,
      });
      expect((replaced.body as ItemTemplate).definition.items[0]?.title).toBe('İşten');
      for (const [given, field] of [
        [{}, 'name'],
        [{ fromItemId: item.id, definition: template.definition }, 'fromItemId'],
      ] as const) {
        const answer = await world.call('PATCH', path, world.lea, {
          ...given,
          expectedUpdatedAt: (replaced.body as ItemTemplate).updatedAt,
        });
        expect(outcome(answer)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        expect(fieldOf(answer)).toBe(field);
      }
    });
  });

  test('the trail says a make, a rename, a change of what it holds and a delete, by name', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const template = await made(world, 'Sürüm');
      const path = `${world.templates}/${template.id}`;
      const renamed = (
        await world.call('PATCH', path, world.lea, {
          name: 'Yayın',
          expectedUpdatedAt: template.updatedAt,
        })
      ).body as ItemTemplate;
      await world.call('PATCH', path, world.lea, {
        definition: holding([aNode(world, { title: 'Başka' })]),
        expectedUpdatedAt: renamed.updatedAt,
      });
      expect((await world.call('DELETE', path, world.lea)).status).toBe(204);
      expect(outcome(await world.call('DELETE', path, world.lea))).toEqual({
        status: 404,
        code: 'ITEM_TEMPLATE_NOT_FOUND',
      });
      expect(await recorded(world)).toEqual([
        { from: '', to: 'Sürüm' },
        { from: 'Sürüm', to: 'Yayın' },
        { from: 'Yayın', to: 'Yayın' },
        { from: 'Yayın', to: '' },
      ]);
    });
  });
});
