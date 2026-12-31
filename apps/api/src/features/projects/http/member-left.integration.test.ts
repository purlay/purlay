/**
 * A person who stops being a member is taken off the workspace's open work items (D-355): the core's `core.member-left`, published where
 * the membership is deleted, delivered to projects' consumer by its `outbox:consume` worker. Committed for real, on a database of its own,
 * since the delivery claims and marks rows in transactions of its own.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  type RawBuilder,
} from '@purlay/db';
import { CORE_MEMBER_LEFT, messageId, type DeletedWorkItem, type UserRole } from '@purlay/types';
import { composition, compositionFor } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { holdWorkspacesAlone } from '../../../modules/auth/person-locks';
import { NOW, aMovableClock, testDependencies } from '../../../testing/doubles';
import { deliverPending, publishAndDeliver } from '../../../testing/fact-delivery';
import { aGrant } from '../../../testing/facts';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const clock = aMovableClock(NOW);

interface Workspace {
  readonly id: string;
  readonly people: Readonly<Record<string, SignedInUser>>;
}

const aWorkspace = async (
  db: Executor,
  roles: Readonly<Record<string, UserRole>>,
  people: Readonly<Record<string, SignedInUser>> = {},
): Promise<Workspace> => {
  const workspace = await db
    .insertInto('workspaces')
    .values({ name: 'Projects', slug: aUniqueSlug('gone') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const all: Record<string, SignedInUser> = { ...people };
  for (const [name, role] of Object.entries(roles)) {
    const person = all[name] ?? (await aSignedInUser(db, clock, name));
    all[name] = person;
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspace.id, user_id: person.userId, role })
      .execute();
  }
  return { id: workspace.id, people: all };
};

const who = (workspace: Workspace, name: string): SignedInUser => {
  const found = workspace.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

/** A work item of the workspace as a test needs one: its state and assignee, made by nobody in particular. */
const anItem = async (
  workspace: Workspace,
  state: 'open' | 'done',
  assigneeId: string | null,
): Promise<string> => {
  clock.advance(1);
  const at = clock.now();
  const row = await cloned.db
    .insertInto('work_items')
    .values({
      id: messageId(at),
      workspace_id: workspace.id,
      title: `An ${state} item`,
      state,
      assignee_id: assigneeId,
      created_at: at,
      updated_at: at,
      // Last changed by the one it is given to, which a sweep must not leave standing as the changer of its own change.
      updated_by: assigneeId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
};

const assigneeOf = async (itemId: string): Promise<string | null> =>
  (
    await cloned.db
      .selectFrom('work_items')
      .select('assignee_id')
      .where('id', '=', itemId)
      .executeTakeFirstOrThrow()
  ).assignee_id;

/** A project of the workspace led by the person, or by nobody. */
const aProject = async (workspace: Workspace, leadId: string | null): Promise<string> => {
  clock.advance(1);
  const at = clock.now();
  const row = await cloned.db
    .insertInto('projects')
    .values({
      id: messageId(at),
      workspace_id: workspace.id,
      name: 'Launch',
      key: `K${messageId(at).slice(-9).toUpperCase()}`,
      lead_id: leadId,
      created_at: at,
      updated_at: at,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  return row.id;
};

const leadOf = async (projectId: string): Promise<string | null> =>
  (
    await cloned.db
      .selectFrom('projects')
      .select('lead_id')
      .where('id', '=', projectId)
      .executeTakeFirstOrThrow()
  ).lead_id;

const trailOf = async (
  workspaceId: string,
  action: 'work_item.assigned' | 'project.lead_changed' = 'work_item.assigned',
): Promise<
  readonly { target_id: string | null; actor_user_id: string | null; metadata: unknown }[]
> =>
  await cloned.db
    .selectFrom('audit_log')
    .select(['target_id', 'actor_user_id', 'metadata'])
    .where('workspace_id', '=', workspaceId)
    .where('action', '=', action)
    .execute();

const leave = async (workspace: Workspace, name: string): Promise<void> => {
  const app = createApp(testDependencies({ database: cloned.db, clock, composition }));
  const response = await app.handle(
    new Request(`https://purlay.test/api/workspaces/${workspace.id}/membership`, {
      method: 'DELETE',
      headers: { cookie: who(workspace, name).cookie },
    }),
  );
  expect(response.status).toBe(204);
};

const outboxStates = async (workspaceId: string): Promise<readonly string[]> =>
  (
    await cloned.db
      .selectFrom('outbox')
      .select('state')
      .where('workspace_id', '=', workspaceId)
      .where('type', '=', CORE_MEMBER_LEFT.type)
      .execute()
  ).map(({ state }) => state);

/** The worker deadline is three seconds. Observe its actual database wait without depending on a sleep. */
const whenWaitingOnItemLock = async (condition: RawBuilder<boolean>): Promise<boolean> => {
  const deadline = Date.now() + 1_000;
  while (Date.now() < deadline) {
    const { rows } = await sql<{ waiting: boolean }>`
      select exists (
        select 1 from pg_stat_activity
        where datname = current_database() and wait_event_type = 'Lock' and ${condition}
      ) as waiting
    `.execute(cloned.db);
    if (rows[0]?.waiting === true) return true;
    await Bun.sleep(5);
  }
  return false;
};

describe('integration: a member who leaves is taken off their open work items (D-355)', () => {
  test('leaving, then the delivery, unassigns only their open items of that workspace, on the trail with nobody as the actor', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const elsewhere = await aWorkspace(cloned.db, { bob: 'owner' }, w.people);
    const [ada, bob] = [who(w, 'ada').userId, who(w, 'bob').userId];
    const open = await anItem(w, 'open', bob);
    const done = await anItem(w, 'done', bob);
    const adas = await anItem(w, 'open', ada);
    const theirs = await anItem(elsewhere, 'open', bob);
    await leave(w, 'bob');
    expect(await outboxStates(w.id)).toEqual(['pending']);
    // Until it is delivered nothing has changed: the fact is the only thing the leaving wrote of projects.
    expect(await assigneeOf(open)).toBe(bob);
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    expect(await outboxStates(w.id)).toEqual(['delivered']);
    expect({
      open: await assigneeOf(open),
      done: await assigneeOf(done),
      adas: await assigneeOf(adas),
      theirs: await assigneeOf(theirs),
    }).toEqual({ open: null, done: bob, adas: ada, theirs: bob });
    const changed = await cloned.db
      .selectFrom('work_items')
      .select(['updated_at', 'updated_by'])
      .where('id', '=', open)
      .executeTakeFirstOrThrow();
    // Changed by nobody: the core's fact did it, not a person, as the trail says.
    expect(changed).toEqual({ updated_at: clock.now(), updated_by: null });
    const untouched = await cloned.db
      .selectFrom('work_items')
      .select('updated_by')
      .where('id', 'in', [done, adas, theirs])
      .orderBy('id')
      .execute();
    expect(untouched.map((row) => row.updated_by).toSorted()).toEqual([ada, bob, bob].toSorted());
    expect(await trailOf(w.id)).toEqual([
      { target_id: open, actor_user_id: null, metadata: { from: bob, to: '' } },
    ]);
    expect(await trailOf(elsewhere.id)).toEqual([]);
  });

  test('an open item in the trash is taken off them too, so that putting it back gives it to nobody who is gone (D-508)', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const bob = who(w, 'bob').userId;
    const trashed = await anItem(w, 'open', bob);
    const app = createApp(testDependencies({ database: cloned.db, clock, composition }));
    const asAda = async (method: string, path: string): Promise<Response> =>
      await app.handle(
        new Request(`https://purlay.test/api/workspaces/${w.id}${path}`, {
          method,
          headers: { cookie: who(w, 'ada').cookie },
        }),
      );
    const deleted = await asAda('DELETE', `/work-items/${trashed}`);
    expect(deleted.status).toBe(200);
    const { deletionId } = (await deleted.json()) as DeletedWorkItem;
    await leave(w, 'bob');
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    expect(await assigneeOf(trashed)).toBeNull();
    const restored = await asAda('POST', `/trash/${deletionId}/restore`);
    expect(restored.status).toBe(200);
    expect(await restored.json()).toMatchObject({ item: { id: trashed, assigneeId: null } });
  });

  test('a delivery that does not get its turn beside another ending there is not done and not lost: the next one does it', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const bob = who(w, 'bob').userId;
    const open = await anItem(w, 'open', bob);
    await leave(w, 'bob');
    clock.advance(1_000);
    await cloned.db.transaction().execute(async (ending) => {
      await holdWorkspacesAlone(ending, [w.id]);
      await cloned.withFreshPool(async (impatient) => {
        await sql`set lock_timeout = '20ms'`.execute(impatient);
        await deliverPending(impatient, composition, { clock });
      });
    });
    expect(await outboxStates(w.id)).toEqual(['pending']);
    expect(await assigneeOf(open)).toBe(bob);
    // Past the wait a failed delivery is given.
    clock.advance(3_700_000);
    await deliverPending(cloned.db, composition, { clock });
    expect(await outboxStates(w.id)).toEqual(['delivered']);
    expect(await assigneeOf(open)).toBeNull();
  });

  test('the same fact delivered again changes nothing and writes nothing more', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const bob = who(w, 'bob').userId;
    const open = await anItem(w, 'open', bob);
    await cloned.db
      .deleteFrom('workspace_members')
      .where('workspace_id', '=', w.id)
      .where('user_id', '=', bob)
      .execute();
    const payload = { userId: bob, reason: 'removed' as const };
    for (let delivery = 1; delivery <= 2; delivery += 1) {
      clock.advance(1_000);
      expect(
        await publishAndDeliver(cloned.db, composition, {
          workspaceId: w.id,
          fact: CORE_MEMBER_LEFT,
          payload,
          clock,
        }),
      ).toEqual({ projects: 'delivered' });
    }
    expect(await assigneeOf(open)).toBeNull();
    expect(await trailOf(w.id)).toHaveLength(1);
  });

  test('a lead who leaves is taken off every project they lead there, on the trail with nobody as the actor, once', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const elsewhere = await aWorkspace(cloned.db, { bob: 'owner' }, w.people);
    const [ada, bob] = [who(w, 'ada').userId, who(w, 'bob').userId];
    const led = await aProject(w, bob);
    const archived = await aProject(w, bob);
    await cloned.db
      .updateTable('projects')
      .set({ archived_at: clock.now() })
      .where('id', '=', archived)
      .execute();
    const adas = await aProject(w, ada);
    const theirs = await aProject(elsewhere, bob);
    const done = await anItem(w, 'done', bob);
    await leave(w, 'bob');
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    const deliveredAt = clock.now();
    // The same fact again finds nobody to take off.
    clock.advance(1_000);
    expect(
      await publishAndDeliver(cloned.db, composition, {
        workspaceId: w.id,
        fact: CORE_MEMBER_LEFT,
        payload: { userId: bob, reason: 'left' },
        clock,
      }),
    ).toEqual({ projects: 'delivered' });
    expect({
      led: await leadOf(led),
      archived: await leadOf(archived),
      adas: await leadOf(adas),
      theirs: await leadOf(theirs),
      done: await assigneeOf(done),
    }).toEqual({ led: null, archived: null, adas: ada, theirs: bob, done: bob });
    const changed = await cloned.db
      .selectFrom('projects')
      .select('updated_at')
      .where('id', '=', led)
      .executeTakeFirstOrThrow();
    expect(changed.updated_at).toEqual(deliveredAt);
    expect(
      (await trailOf(w.id, 'project.lead_changed')).toSorted((x, y) =>
        String(x.target_id).localeCompare(String(y.target_id)),
      ),
    ).toEqual(
      [led, archived].toSorted().map((id) => ({
        target_id: id,
        actor_user_id: null,
        metadata: { from: bob, to: '' },
      })),
    );
    expect(await trailOf(elsewhere.id, 'project.lead_changed')).toEqual([]);
  });

  test('a person who came back before the delivery keeps what they hold; one back as a guest kept out of projects does not', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member', cy: 'member' });
    const [bob, cy] = [who(w, 'bob').userId, who(w, 'cy').userId];
    const bobs = await anItem(w, 'open', bob);
    const cys = await anItem(w, 'open', cy);
    await leave(w, 'bob');
    await leave(w, 'cy');
    await cloned.db
      .insertInto('workspace_members')
      .values([
        { workspace_id: w.id, user_id: bob, role: 'member' },
        {
          workspace_id: w.id,
          user_id: cy,
          role: 'member',
          access_kind: 'guest',
          guest_since: new Date(0),
          guest_modules: ['chat'],
        },
      ])
      .execute();
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    expect((await outboxStates(w.id)).toSorted()).toEqual(['delivered', 'skipped']);
    expect({ bob: await assigneeOf(bobs), cy: await assigneeOf(cys) }).toEqual({
      bob,
      cy: null,
    });
  });

  test('a new assignment waits for the departure cleanup and survives a concurrent rejoin', async () => {
    const workspace = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const assignee = who(workspace, 'bob').userId;
    const oldItem = await anItem(workspace, 'open', assignee);
    const newItem = await anItem(workspace, 'open', null);
    await leave(workspace, 'bob');

    const locked = Promise.withResolvers<number>();
    const release = Promise.withResolvers<undefined>();
    const blocker = cloned.db.transaction().execute(async (transaction) => {
      await transaction
        .selectFrom('work_items')
        .select('id')
        .where('id', '=', oldItem)
        .forUpdate()
        .executeTakeFirstOrThrow();
      const { pid } = await transaction
        .selectNoFrom(sql<number>`pg_backend_pid()`.as('pid'))
        .executeTakeFirstOrThrow();
      locked.resolve(pid);
      await release.promise;
    });
    const pid = await Promise.race([locked.promise, blocker.then(() => 0)]);
    const delivery = deliverPending(cloned.db, composition, { clock });
    let assignment: Promise<Response> | undefined;
    let waited = false;
    try {
      expect(await whenWaitingOnItemLock(sql<boolean>`${pid} = any(pg_blocking_pids(pid))`)).toBe(
        true,
      );
      await cloned.db
        .insertInto('workspace_members')
        .values({ workspace_id: workspace.id, user_id: assignee, role: 'member' })
        .execute();

      const app = createApp(testDependencies({ database: cloned.db, clock, composition }));
      assignment = app.handle(
        new Request(`https://purlay.test/api/workspaces/${workspace.id}/work-items/${newItem}`, {
          method: 'PATCH',
          headers: {
            cookie: who(workspace, 'ada').cookie,
            'content-type': 'application/json',
          },
          body: JSON.stringify({ assigneeId: assignee }),
        }),
      );
      waited = await Promise.race([
        whenWaitingOnItemLock(sql<boolean>`wait_event = 'advisory'`),
        assignment.then(() => false),
      ]);
    } finally {
      release.resolve(undefined);
      await Promise.allSettled([blocker, delivery, assignment]);
    }

    expect((await assignment).status).toBe(200);
    expect(waited).toBe(true);
    expect(await outboxStates(workspace.id)).toEqual(['delivered']);
    expect(await assigneeOf(oldItem)).toBeNull();
    expect(await assigneeOf(newItem)).toBe(assignee);
  });

  test('a workspace not granted projects is told nothing, and its items stay as they were', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const bob = who(w, 'bob').userId;
    const open = await anItem(w, 'open', bob);
    await aGrant(cloned.db, w.id, 'projects', 'off');
    await leave(w, 'bob');
    expect(await outboxStates(w.id)).toEqual([]);
    expect(await assigneeOf(open)).toBe(bob);
  });

  test('a node that does not run projects holds the fact, and a node that does delivers it', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const bob = who(w, 'bob').userId;
    const open = await anItem(w, 'open', bob);
    const chatOnly = compositionFor('chat');
    const app = createApp(testDependencies({ database: cloned.db, clock, composition: chatOnly }));
    const response = await app.handle(
      new Request(`https://purlay.test/api/workspaces/${w.id}/membership`, {
        method: 'DELETE',
        headers: { cookie: who(w, 'bob').cookie },
      }),
    );
    expect(response.status).toBe(204);
    clock.advance(1_000);
    await deliverPending(cloned.db, chatOnly, { clock });
    expect(await outboxStates(w.id)).toEqual(['pending']);
    expect(await assigneeOf(open)).toBe(bob);
    await deliverPending(cloned.db, composition, { clock });
    expect(await outboxStates(w.id)).toEqual(['delivered']);
    expect(await assigneeOf(open)).toBeNull();
  });
  test('leaving takes their own My work placements in the workspace, done items’ too; their placements elsewhere and another person’s stay (D-386)', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const elsewhere = await aWorkspace(cloned.db, { bob: 'owner' }, w.people);
    const bob = who(w, 'bob').userId;
    const ada = who(w, 'ada').userId;
    const open = await anItem(w, 'open', bob);
    const done = await anItem(w, 'done', bob);
    const adas = await anItem(w, 'open', ada);
    const there = await anItem(elsewhere, 'open', bob);
    await cloned.db
      .insertInto('my_work_placements')
      .values([
        { workspace_id: w.id, user_id: bob, work_item_id: open, section: 'today', rank: 'V' },
        { workspace_id: w.id, user_id: bob, work_item_id: done, section: 'later', rank: 'V' },
        { workspace_id: w.id, user_id: ada, work_item_id: adas, section: 'today', rank: 'V' },
        {
          workspace_id: elsewhere.id,
          user_id: bob,
          work_item_id: there,
          section: 'next_week',
          rank: 'V',
        },
      ])
      .execute();
    await leave(w, 'bob');
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    const left = await cloned.db
      .selectFrom('my_work_placements')
      .select(['user_id', 'work_item_id'])
      .where('work_item_id', 'in', [open, done, adas, there])
      .orderBy('work_item_id')
      .execute();
    expect(left).toEqual(
      [
        { user_id: ada, work_item_id: adas },
        { user_id: bob, work_item_id: there },
      ].sort((a, b) => a.work_item_id.localeCompare(b.work_item_id)),
    );
  });
  test('leaving takes their own reminders on the workspace’s items, done items’ too; theirs elsewhere and another person’s stay (D-522)', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const elsewhere = await aWorkspace(cloned.db, { bob: 'owner' }, w.people);
    const bob = who(w, 'bob').userId;
    const ada = who(w, 'ada').userId;
    const open = await anItem(w, 'open', null);
    const done = await anItem(w, 'done', null);
    const there = await anItem(elsewhere, 'open', null);
    const reminder = (
      workspaceId: string,
      userId: string,
      itemId: string,
    ): {
      readonly id: string;
      readonly workspace_id: string;
      readonly user_id: string;
      readonly item_id: string;
      readonly days_before: number;
    } => ({
      id: messageId(clock.now()),
      workspace_id: workspaceId,
      user_id: userId,
      item_id: itemId,
      days_before: 1,
    });
    await cloned.db
      .insertInto('work_item_reminders')
      .values([
        reminder(w.id, bob, open),
        reminder(w.id, bob, done),
        reminder(w.id, ada, open),
        reminder(elsewhere.id, bob, there),
      ])
      .execute();
    await leave(w, 'bob');
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    const left = await cloned.db
      .selectFrom('work_item_reminders')
      .select(['user_id', 'item_id'])
      .where('item_id', 'in', [open, done, there])
      .execute();
    expect(new Set(left.map((row) => `${row.user_id} ${row.item_id}`))).toEqual(
      new Set([`${ada} ${open}`, `${bob} ${there}`]),
    );
  });
  test('leaving takes their own views and default views on the workspace’s projects; a view they shared stays the project’s', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const elsewhere = await aWorkspace(cloned.db, { bob: 'owner' }, w.people);
    const bob = who(w, 'bob').userId;
    const here = await aProject(w, null);
    const there = await aProject(elsewhere, null);
    const view = (
      workspaceId: string,
      projectId: string,
      visibility: 'personal' | 'shared',
      name: string,
    ): {
      id: string;
      workspace_id: string;
      project_id: string;
      visibility: string;
      owner_id: string | null;
      created_by: string;
      name: string;
      name_key: string;
      kind: string;
      definition: string;
      position: number;
    } => {
      clock.advance(1);
      return {
        id: messageId(clock.now()),
        workspace_id: workspaceId,
        project_id: projectId,
        visibility,
        owner_id: visibility === 'personal' ? bob : null,
        created_by: bob,
        name,
        name_key: name,
        kind: 'list',
        definition: JSON.stringify({ v: 1 }),
        position: 0,
      };
    };
    const shared = view(w.id, here, 'shared', 'ekip');
    const kept = view(elsewhere.id, there, 'personal', 'orada');
    await cloned.db
      .insertInto('project_saved_views')
      .values([view(w.id, here, 'personal', 'benim'), shared, kept])
      .execute();
    await cloned.db
      .insertInto('project_view_prefs')
      .values([
        { workspace_id: w.id, project_id: here, user_id: bob, default_kind: 'board' },
        { workspace_id: elsewhere.id, project_id: there, user_id: bob, default_view_id: kept.id },
      ])
      .execute();
    await leave(w, 'bob');
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    const views = await cloned.db
      .selectFrom('project_saved_views')
      .select('id')
      .where('created_by', '=', bob)
      .orderBy('id')
      .execute();
    expect(views.map((row) => row.id)).toEqual([shared.id, kept.id].sort());
    const prefs = await cloned.db
      .selectFrom('project_view_prefs')
      .select('project_id')
      .where('user_id', '=', bob)
      .execute();
    expect(prefs).toEqual([{ project_id: there }]);
  });

  test('leaving takes their own views over the workspace’s items; one they shared, theirs elsewhere and another person’s stay (D-547)', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const elsewhere = await aWorkspace(cloned.db, { bob: 'owner' }, w.people);
    const [ada, bob] = [who(w, 'ada').userId, who(w, 'bob').userId];
    const kept: readonly (readonly [
      workspaceId: string,
      maker: string,
      name: string,
      visibility: string,
    ])[] = [
      [w.id, bob, 'benim', 'personal'],
      [w.id, bob, 'ekip', 'shared'],
      [w.id, ada, 'adanın', 'personal'],
      [elsewhere.id, bob, 'orada', 'personal'],
    ];
    await cloned.db
      .insertInto('workspace_saved_views')
      .values(
        kept.map(([workspaceId, maker, name, visibility], at) => ({
          id: messageId(new Date(NOW.getTime() + at)),
          workspace_id: workspaceId,
          visibility,
          owner_id: visibility === 'personal' ? maker : null,
          created_by: maker,
          name,
          name_key: name,
          kind: 'list',
          definition: JSON.stringify({ v: 1 }),
          position: 0,
        })),
      )
      .execute();
    await leave(w, 'bob');
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    const left = await cloned.db
      .selectFrom('workspace_saved_views')
      .select('name')
      .where('workspace_id', 'in', [w.id, elsewhere.id])
      .execute();
    expect(new Set(left.map((row) => row.name))).toEqual(new Set(['ekip', 'adanın', 'orada']));
  });

  test('leaving takes their own votes, follows and seen marks on the workspace’s ideas; the idea they captured, their marks elsewhere and another person’s stay (D-450)', async () => {
    const w = await aWorkspace(cloned.db, { ada: 'owner', bob: 'member' });
    const elsewhere = await aWorkspace(cloned.db, { bob: 'owner' }, w.people);
    const bob = who(w, 'bob').userId;
    const ada = who(w, 'ada').userId;
    const anIdea = async (workspaceId: string, number: number): Promise<string> => {
      const id = messageId(new Date(NOW.getTime() + number));
      await cloned.db
        .insertInto('ideas')
        .values({
          id,
          workspace_id: workspaceId,
          number,
          kind: 'idea',
          title: 'Bir fikir',
          source: 'web',
          author_id: bob,
        })
        .execute();
      return id;
    };
    const here = await anIdea(w.id, 1);
    const there = await anIdea(elsewhere.id, 1);
    const marks = [
      { workspace_id: w.id, idea_id: here, user_id: bob },
      { workspace_id: w.id, idea_id: here, user_id: ada },
      { workspace_id: elsewhere.id, idea_id: there, user_id: bob },
    ];
    await cloned.db.insertInto('idea_votes').values(marks).execute();
    await cloned.db.insertInto('idea_followers').values(marks).execute();
    await cloned.db
      .insertInto('idea_views')
      .values(marks.map((mark) => ({ ...mark, seen_at: NOW })))
      .execute();
    await leave(w, 'bob');
    clock.advance(1_000);
    await deliverPending(cloned.db, composition, { clock });
    const kept = [
      { idea_id: here, user_id: ada },
      { idea_id: there, user_id: bob },
    ].sort((a, b) => a.idea_id.localeCompare(b.idea_id));
    for (const table of ['idea_votes', 'idea_followers', 'idea_views'] as const)
      expect(
        await cloned.db
          .selectFrom(table)
          .select(['idea_id', 'user_id'])
          .where('idea_id', 'in', [here, there])
          .orderBy('idea_id')
          .execute(),
      ).toEqual(kept);
    const captured = await cloned.db
      .selectFrom('ideas')
      .select('author_id')
      .where('id', '=', here)
      .executeTakeFirstOrThrow();
    expect(captured.author_id).toBe(bob);
  });
});
