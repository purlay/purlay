/**
 * An item's start and estimate set by a change, a change made against an item somebody else changed meanwhile refused rather
 * than laid over theirs (design §6.25), and a guest let into projects reading them and changing nothing (§6.7: a guest sees),
 * the people a project names told by name to whoever sees it, a guest whose directory holds only their conversations too.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, sql, withRollback, type Executor } from '@purlay/db';
import {
  ESTIMATE_MAX_MINUTES,
  type ProjectDetail,
  type ProjectOverview,
  type UserRole,
  type WorkItem,
  type WorkItemComment,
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
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const caller =
  (db: Executor) =>
  async (method: string, path: string, who: SignedInUser, body?: unknown): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const headers: Record<string, string> = { cookie: who.cookie };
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

const errorOf = (answer: Answer): { code?: string; details?: { fields?: object } } =>
  (answer.body as { error?: { code?: string; details?: { fields?: object } } }).error ?? {};

interface Workspace {
  readonly id: string;
  readonly items: string;
  readonly projects: string;
  readonly people: Readonly<Record<string, SignedInUser>>;
}

const aWorkspace = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>>,
): Promise<Workspace> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Projects', slug: aUniqueSlug('ie') })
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
  return {
    id: workspace.id,
    items: `/api/workspaces/${workspace.id}/work-items`,
    projects: `/api/workspaces/${workspace.id}/projects`,
    people,
  };
};

const person = (workspace: Workspace, name: string): SignedInUser => {
  const found = workspace.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

/** Makes the person a guest whose live access names the modules given. */
const asGuest = async (
  db: Executor,
  workspace: Workspace,
  name: string,
  modules: readonly string[],
): Promise<void> => {
  await db
    .updateTable('workspace_members')
    .set({ access_kind: 'guest', guest_since: new Date(0), guest_modules: [...modules] })
    .where('workspace_id', '=', workspace.id)
    .where('user_id', '=', person(workspace, name).userId)
    .execute();
};

describe('integration: an item’s start and estimate', () => {
  test('are set and cleared by a change, held to their bounds, and a start after the due day is refused by name', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const made = (await call('POST', w.items, ada, { title: 'Kurulum', dueOn: '2026-12-20' }))
        .body as WorkItem;
      const path = `${w.items}/${made.id}`;

      const set = await call('PATCH', path, ada, { startsOn: '2026-12-10', estimateMinutes: 90 });
      expect(set.status).toBe(200);
      expect(set.body).toMatchObject({ startsOn: '2026-12-10', estimateMinutes: 90 });
      const stored = await db
        .selectFrom('work_items')
        .select(['estimate_minutes'])
        .where('id', '=', made.id)
        .executeTakeFirstOrThrow();
      expect(stored.estimate_minutes).toBe(90);

      const atMost = await call('PATCH', path, ada, { estimateMinutes: ESTIMATE_MAX_MINUTES });
      expect(atMost.status).toBe(200);
      for (const estimateMinutes of [ESTIMATE_MAX_MINUTES + 1, -1, 1.5]) {
        const refused = await call('PATCH', path, ada, { estimateMinutes });
        expect({ estimateMinutes, status: refused.status }).toEqual({
          estimateMinutes,
          status: 400,
        });
      }

      const late = await call('PATCH', path, ada, { startsOn: '2026-12-21' });
      expect(late.status).toBe(400);
      expect(errorOf(late).details?.fields).toHaveProperty('startsOn');
      const early = await call('PATCH', path, ada, { dueOn: '2026-12-09' });
      expect(early.status).toBe(400);
      expect(errorOf(early).details?.fields).toHaveProperty('dueOn');

      const cleared = await call('PATCH', path, ada, { startsOn: null, estimateMinutes: null });
      expect(cleared.body).toMatchObject({ startsOn: null, estimateMinutes: null });
    });
  });
});

describe('integration: an item made with its start (D-397)', () => {
  test('keeps startsOn with dueOn, alone or with neither, in a project or out of one; a start after the due day is refused by name and makes nothing', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const project = (
        await call('POST', w.projects, ada, { templateId: 'simple-list', name: 'Plan' })
      ).body as ProjectDetail;

      const both = await call('POST', w.items, ada, {
        title: 'Span',
        projectId: project.id,
        startsOn: '2026-12-10',
        dueOn: '2026-12-20',
      });
      expect(both.status).toBe(201);
      expect(both.body).toMatchObject({ startsOn: '2026-12-10', dueOn: '2026-12-20' });
      const stored = await db
        .selectFrom('work_items')
        .select([sql<string>`to_char(starts_on, 'YYYY-MM-DD')`.as('starts')])
        .where('id', '=', (both.body as WorkItem).id)
        .executeTakeFirstOrThrow();
      expect(stored.starts).toBe('2026-12-10');

      const sameDay = await call('POST', w.items, ada, {
        title: 'One day',
        startsOn: '2026-12-10',
        dueOn: '2026-12-10',
      });
      expect(sameDay.body).toMatchObject({ startsOn: '2026-12-10', dueOn: '2026-12-10' });
      const startOnly = await call('POST', w.items, ada, { title: 'Open', startsOn: '2026-12-10' });
      expect(startOnly.body).toMatchObject({ startsOn: '2026-12-10', dueOn: null });
      const nulled = await call('POST', w.items, ada, { title: 'None', startsOn: null });
      expect(nulled.body).toMatchObject({ startsOn: null });
      const plain = await call('POST', w.items, ada, { title: 'Plain', dueOn: '2026-12-20' });
      expect(plain.body).toMatchObject({ startsOn: null, dueOn: '2026-12-20' });

      const before = await db
        .selectFrom('work_items')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('workspace_id', '=', w.id)
        .executeTakeFirstOrThrow();
      const late = await call('POST', w.items, ada, {
        title: 'Backwards',
        startsOn: '2026-12-21',
        dueOn: '2026-12-20',
      });
      expect(late.status).toBe(400);
      expect(errorOf(late).code).toBe('VALIDATION_FAILED');
      expect(errorOf(late).details?.fields).toEqual({
        startsOn: 'The start is on or before the due date.',
      });
      const after = await db
        .selectFrom('work_items')
        .select((eb) => eb.fn.countAll<string>().as('count'))
        .where('workspace_id', '=', w.id)
        .executeTakeFirstOrThrow();
      expect(after.count).toBe(before.count);
      for (const startsOn of ['2026-02-30', '2026-1-1', 'soon']) {
        const refused = await call('POST', w.items, ada, { title: 'Bad', startsOn });
        expect({ startsOn, status: refused.status }).toEqual({ startsOn, status: 400 });
      }
    });
  });
});

describe('integration: how an item’s body is written (D-384)', () => {
  test('plain unless said; a body with its format sets both, a body alone keeps the format, a format alone is refused', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner' });
      const ada = person(w, 'ada');
      const plain = (await call('POST', w.items, ada, { title: 'Eski', body: 'Call __init__' }))
        .body as WorkItem;
      expect(plain).toMatchObject({ body: 'Call __init__', bodyFormat: 'plain' });
      const written = (
        await call('POST', w.items, ada, {
          title: 'Yeni',
          body: 'Üç **teklif**',
          bodyFormat: 'markdown',
        })
      ).body as WorkItem;
      expect(written.bodyFormat).toBe('markdown');

      const path = `${w.items}/${plain.id}`;
      const converted = await call('PATCH', path, ada, {
        body: 'Call \\_\\_init\\_\\_ and more',
        bodyFormat: 'markdown',
      });
      expect(converted.status).toBe(200);
      expect(converted.body).toMatchObject({ bodyFormat: 'markdown' });
      const kept = await call('PATCH', path, ada, { body: 'Only words' });
      expect(kept.body).toMatchObject({ body: 'Only words', bodyFormat: 'markdown' });
      const alone = await call('PATCH', path, ada, { bodyFormat: 'plain' });
      expect(alone.status).toBe(400);
      expect(errorOf(alone).details?.fields).toHaveProperty('bodyFormat');
      const unknown = await call('PATCH', path, ada, { body: 'x', bodyFormat: 'html' });
      expect(unknown.status).toBe(400);
      const stored = await db
        .selectFrom('work_items')
        .select(['body', 'body_format'])
        .where('id', '=', plain.id)
        .executeTakeFirstOrThrow();
      expect(stored).toEqual({ body: 'Only words', body_format: 'markdown' });
    });
  });
});

describe('integration: a change made against an older reading', () => {
  test('is refused with WORK_ITEM_CHANGED and changes nothing; against the item as it is now, it lands', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member' });
      const ada = person(w, 'ada');
      const bob = person(w, 'bob');
      const read = (await call('POST', w.items, ada, { title: 'Davetiye' })).body as WorkItem;
      const path = `${w.items}/${read.id}`;
      const theirs = (await call('PATCH', path, bob, { title: 'Davetiye — Bob' })).body as WorkItem;

      const stale = await call('PATCH', path, ada, {
        title: 'Davetiye — Ada',
        expectedUpdatedAt: read.updatedAt,
      });
      expect(stale.status).toBe(409);
      expect(errorOf(stale).code).toBe('WORK_ITEM_CHANGED');
      const now = (await call('GET', path, ada)).body as WorkItem;
      expect(now).toMatchObject({ title: 'Davetiye — Bob', updatedBy: bob.userId });

      const fresh = await call('PATCH', path, ada, {
        title: 'Davetiye — Ada',
        expectedUpdatedAt: theirs.updatedAt,
      });
      expect(fresh.status).toBe(200);
      expect(fresh.body).toMatchObject({ title: 'Davetiye — Ada', previousUpdatedBy: bob.userId });
    });
  });
});

describe('integration: a guest let into projects (design §6.7)', () => {
  test('reads projects, items and comments, and every change of an item, a comment or a project is a 403', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', umit: 'member' });
      const ada = person(w, 'ada');
      const umit = person(w, 'umit');
      await asGuest(db, w, 'umit', ['chat', 'projects']);
      const project = (
        await call('POST', w.projects, ada, { templateId: 'simple-list', name: 'İzmir' })
      ).body as ProjectDetail;
      const item = (await call('POST', w.items, ada, { title: 'Salon', projectId: project.id }))
        .body as WorkItem;
      const comment = (
        await call('POST', `${w.items}/${item.id}/comments`, ada, { body: 'Merhaba' })
      ).body as WorkItemComment;
      const [type] = project.types;
      const [status] = project.statuses;
      if (type === undefined || status === undefined) throw new Error('no shape');

      for (const path of [
        w.projects,
        `${w.projects}/${project.id}`,
        `${w.projects}/${project.id}/items`,
        w.items,
        `${w.items}/${item.id}`,
        `${w.items}/${item.id}/comments`,
        `/api/workspaces/${w.id}/project-overview?today=${NOW.toISOString().slice(0, 10)}`,
      ]) {
        expect({ path, status: (await call('GET', path, umit)).status }).toEqual({
          path,
          status: 200,
        });
      }

      const refusals: readonly [string, string, unknown?][] = [
        ['POST', w.items, { title: 'Benimki', projectId: project.id }],
        ['PATCH', `${w.items}/${item.id}`, { priority: 'high' }],
        ['PATCH', `${w.items}/${item.id}`, { dueOn: '2026-12-24' }],
        ['DELETE', `${w.items}/${item.id}`],
        ['POST', `${w.items}/${item.id}/comments`, { body: 'Ben de' }],
        ['PATCH', `/api/workspaces/${w.id}/work-item-comments/${comment.id}`, { body: 'x' }],
        ['DELETE', `/api/workspaces/${w.id}/work-item-comments/${comment.id}`],
        ['POST', w.projects, { templateId: 'simple-list', name: 'Benim' }],
        ['PATCH', `${w.projects}/${project.id}`, { name: 'Değişti' }],
        ['DELETE', `${w.projects}/${project.id}`],
        [
          'PUT',
          `${w.projects}/${project.id}/types`,
          { types: [{ id: type.id, name: 'İş', glyph: type.glyph, contains: false }] },
        ],
        [
          'PUT',
          `${w.projects}/${project.id}/statuses`,
          { statuses: [{ id: status.id, name: 'Açık', category: 'open' }] },
        ],
      ];
      for (const [method, path, body] of refusals) {
        const answer = await call(method, path, umit, body);
        expect({ method, path, status: answer.status, code: errorOf(answer).code }).toEqual({
          method,
          path,
          status: 403,
          code: 'FORBIDDEN',
        });
      }

      const stored = await db
        .selectFrom('work_items')
        .select(['priority', 'due_on', 'title'])
        .where('project_id', '=', project.id)
        .execute();
      expect(stored).toHaveLength(1);
      expect(stored[0]).toMatchObject({ priority: 'none', due_on: null, title: 'Salon' });
      const projectNow = (await call('GET', `${w.projects}/${project.id}`, ada))
        .body as ProjectDetail;
      expect(projectNow.name).toBe('İzmir');
      const comments = await db
        .selectFrom('work_item_comments')
        .select('body')
        .where('item_id', '=', item.id)
        .execute();
      expect(comments.map((row) => row.body)).toEqual(['Merhaba']);

      // Following an item is the guest's own subscription, not a change of it.
      expect((await call('PUT', `${w.items}/${item.id}/follow`, umit)).status).toBe(200);
    });
  });
});

describe('integration: the people a project names', () => {
  test('are told by name to whoever sees it, a guest who shares no conversation with them too; one who left is not', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, {
        ada: 'owner',
        bob: 'member',
        cem: 'member',
        dila: 'member',
        eda: 'member',
        umit: 'member',
      });
      const [ada, bob, cem, dila, eda, umit] = ['ada', 'bob', 'cem', 'dila', 'eda', 'umit'].map(
        (name) => person(w, name),
      ) as [SignedInUser, SignedInUser, SignedInUser, SignedInUser, SignedInUser, SignedInUser];
      await asGuest(db, w, 'umit', ['chat', 'projects']);
      // The members list a guest reads is their conversations' people: none here.
      const members = await call('GET', `/api/workspaces/${w.id}/members`, umit);
      expect(members.status).toBe(200);
      expect(
        (members.body as { user: { id: string } }[]).map((member) => member.user.id),
      ).not.toContain(bob.userId);

      // Bob leads, Cem is given an item, Dila made one, Ada commented; Eda is in the workspace and named nowhere.
      const project = (
        await call('POST', w.projects, ada, {
          templateId: 'simple-list',
          name: 'İzmir',
          leadId: bob.userId,
        })
      ).body as ProjectDetail;
      const item = (
        await call('POST', w.items, dila, {
          title: 'Salon',
          projectId: project.id,
          assigneeId: cem.userId,
        })
      ).body as WorkItem;
      await call('POST', `${w.items}/${item.id}/comments`, ada, { body: 'Merhaba' });

      const detail = (await call('GET', `${w.projects}/${project.id}`, umit)).body as ProjectDetail;
      const byId = new Map((detail.people ?? []).map((user) => [user.id, user.displayName]));
      const named = [ada, bob, cem, dila].map((who) => who.userId);
      expect([...byId.keys()].sort()).toEqual([...named].sort());
      const stored = await db
        .selectFrom('users')
        .select(['id', 'display_name'])
        .where('id', 'in', named)
        .execute();
      for (const row of stored) expect(byId.get(row.id)).toBe(row.display_name);
      expect(byId.has(eda.userId)).toBe(false);

      const overview = (
        await call(
          'GET',
          `/api/workspaces/${w.id}/project-overview?today=${NOW.toISOString().slice(0, 10)}`,
          umit,
        )
      ).body as ProjectOverview;
      expect(overview.rows[0]?.leadId).toBe(bob.userId);
      expect((overview.people ?? []).map((user) => user.id)).toEqual([bob.userId]);

      // Bob leaves: his id stays on the project, his name is no longer told, so he reads as a former member.
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', w.id)
        .where('user_id', '=', bob.userId)
        .execute();
      const after = (await call('GET', `${w.projects}/${project.id}`, umit)).body as ProjectDetail;
      expect((after.people ?? []).map((user) => user.id)).not.toContain(bob.userId);
    });
  });
});

describe('integration: who makes a container (decision 4)', () => {
  test('the project’s lead, an owner or an admin makes a stage; another member is refused with 403 and nothing is made', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', ali: 'admin', bob: 'member', cem: 'member' });
      const [ada, ali, bob, cem] = ['ada', 'ali', 'bob', 'cem'].map((name) => person(w, name)) as [
        SignedInUser,
        SignedInUser,
        SignedInUser,
        SignedInUser,
      ];
      const project = (
        await call('POST', w.projects, ada, {
          templateId: 'staged-delivery',
          name: 'Kurulum',
          leadId: bob.userId,
        })
      ).body as ProjectDetail;
      const stageType = project.types.find((type) => type.contains)?.id;
      const taskType = project.types.find((type) => !type.contains)?.id;
      if (stageType === undefined || taskType === undefined) throw new Error('no shape');
      const stageBy = async (who: SignedInUser): Promise<Answer> =>
        await call('POST', w.items, who, {
          title: 'Ek aşama',
          projectId: project.id,
          typeId: stageType,
        });

      const refused = await stageBy(cem);
      expect({ status: refused.status, code: errorOf(refused).code }).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      for (const who of [bob, ada, ali]) expect((await stageBy(who)).status).toBe(201);
      // A task is any member's to make.
      expect(
        (
          await call('POST', w.items, cem, {
            title: 'Görev',
            projectId: project.id,
            typeId: taskType,
          })
        ).status,
      ).toBe(201);
      const stages = await db
        .selectFrom('work_items')
        .select('created_by')
        .where('project_id', '=', project.id)
        .where('type_id', '=', stageType)
        .where('title', '=', 'Ek aşama')
        .execute();
      expect(stages.map((row) => row.created_by).sort()).toEqual(
        [bob.userId, ada.userId, ali.userId].sort(),
      );
    });
  });
});

describe('integration: a comment edited to name somebody new', () => {
  test('tells only the person newly mentioned, once, and makes them follow the item', async () => {
    await withRollback(async (db) => {
      const call = caller(db);
      const w = await aWorkspace(db, { ada: 'owner', bob: 'member', cem: 'member' });
      const [ada, bob, cem] = ['ada', 'bob', 'cem'].map((name) => person(w, name)) as [
        SignedInUser,
        SignedInUser,
        SignedInUser,
      ];
      const item = (await call('POST', w.items, ada, { title: 'Salon' })).body as WorkItem;
      const comment = (
        await call('POST', `${w.items}/${item.id}/comments`, ada, {
          body: `<@${bob.userId}> bakar mısınız?`,
        })
      ).body as WorkItemComment;
      const mentionsOf = async (userId: string): Promise<number> =>
        (
          await db
            .selectFrom('inbox_entries')
            .select('id')
            .where('subject_id', '=', item.id)
            .where('user_id', '=', userId)
            .where('kind', '=', 'work_item_mentioned')
            .execute()
        ).length;
      expect([await mentionsOf(bob.userId), await mentionsOf(cem.userId)]).toEqual([1, 0]);

      const edited = await call(
        'PATCH',
        `/api/workspaces/${w.id}/work-item-comments/${comment.id}`,
        ada,
        {
          body: `<@${bob.userId}> ve <@${cem.userId}> bakar mısınız?`,
        },
      );
      expect(edited.status).toBe(200);
      // Bob was told already; Cem is told now, once.
      expect([await mentionsOf(bob.userId), await mentionsOf(cem.userId)]).toEqual([1, 1]);
      const follows = await db
        .selectFrom('work_item_followers')
        .select('user_id')
        .where('item_id', '=', item.id)
        .where('user_id', '=', cem.userId)
        .execute();
      expect(follows).toHaveLength(1);
    });
  });
});
