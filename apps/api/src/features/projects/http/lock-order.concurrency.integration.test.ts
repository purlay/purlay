/**
 * The one order every writer that holds several of projects' rows takes them in (`lock-order.ts`, `lockItems`): the
 * workspace's, then a project's, then its items, those that hold no others before the stages, each by id. Raced here are the
 * writers that hold many items at once and are not requests: the departure sweep (`facts.ts`) and the erasure hook
 * (`module.ts`), against a project's delete and a stage's delete, and the two deletes against each other; and the two sweeps
 * against a deleted workspace's purge (`deletion-purge.ts`), which takes every item of the workspace. Each lost its race
 * as a deadlock's victim while a sweep took its items in the order it scanned them, and nothing on a request retries one: the
 * client read it as a 500.
 *
 * No race is left to chance or to a clock: each order two writers can meet in is forced once. A writer is stopped where it
 * holds some of its rows and not the rest, by a third transaction that holds the next one (`queueBehind`) or by keeping its
 * own transaction open (`inTurn`), and goes on when PostgreSQL itself says that the other waits for a lock. A round where
 * the second did not have to wait proved nothing, so `queued` is asserted with what each one answered. On a cloned
 * database, because commit order is the behaviour under test and the harness's one rolled-back transaction has none (D-46);
 * and because the waits counted are then this file's alone.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import { CORE_MEMBER_LEFT, TRASH_KEPT_DAYS } from '@purlay/types';
import { composition } from '../../../composition';
import { purgeWorkspaceContent } from '../../../modules/workspaces/deletion-purge';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { ModulePorts } from '../../../platform/ports/module-ports';
import type { WorkspaceSeam } from '../../../platform/ports/module-seams';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { NO_LOG } from '../../../platform/events';
import { NOW } from '../../../testing/doubles';
import { aMemoryStore } from '../../../testing/storage';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { projectsFactConsumers } from '../facts';
import { projectsModule } from '../module';
import { createProject, deleteProject, replaceProjectTypes } from '../projects';
import { renumberSiblings, type SiblingSet } from '../rank';
import { deleteWorkItem } from '../trash';
import { purgeTrashOfAll } from '../trash-purge';
import { liveItems } from '../live-items';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Nobody is assigned through the service here, so nobody is told: a sink that is never asked. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned through the service in this test')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

const permissions = permissionTable(projectsModule.manifest.permissions);
const clock = fixedClock(NOW);
let tick = 0;
/** Each call a little later than the last, so the items' ids sort in the order they were made. */
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

/** Each test makes a workspace's rows for every round; and a writer that never comes to wait is named before this ends it. */
setDefaultTimeout(60_000);

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface People {
  readonly workspaceId: string;
  /** Owns the workspace and leads every project in it. */
  readonly ownerId: string;
  /** Holds the items, and is no member: the one who left, or the one erased. */
  readonly leaverId: string;
}

const somePeople = async (): Promise<People> => {
  const owner = await aUserRow(cloned.db, 'lock');
  const leaver = await aUserRow(cloned.db, 'left');
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug('lock') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: owner.userId, role: 'owner' })
    .execute();
  return { workspaceId: workspace.id, ownerId: owner.userId, leaverId: leaver.userId };
};

interface Round {
  readonly projectId: string;
  readonly stageId: string;
  readonly looseId: string;
  readonly childId: string;
}

/**
 * A project led by the owner, with an open stage made first, an item in no project, and an item in the stage made last, all
 * three assigned to the leaver: the order a scan finds them in is the stage, the loose item, the child. With `childFirst` the
 * child is made before the loose item, so the sweep holds the child, in the one order, when the delete asks for it.
 */
const aRound = async (people: People, childFirst: boolean): Promise<Round> => {
  const round = await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      people.ownerId,
      people.workspaceId,
    );
    const made = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Silinecek',
      leadId: people.ownerId,
    });
    const [task] = made.types;
    if (task === undefined) throw new Error('no shape');
    const shaped = await replaceProjectTypes(transaction, clock, context, made.id, {
      types: [
        { id: task.id, name: task.name, glyph: task.glyph, contains: false },
        { name: 'Aşama', glyph: 'stage', contains: true },
      ],
    });
    const stageType = shaped.types.find((type) => type.contains);
    if (stageType === undefined) throw new Error('no stage type');
    const make = async (input: Parameters<typeof createWorkItem>[4]): Promise<string> =>
      (await createWorkItem(transaction, nextClock(), context, permissions, input, noInbox)).item
        .id;
    const stageId = await make({ title: 'Stage', projectId: made.id, typeId: stageType.id });
    const child = async (): Promise<string> =>
      await make({ title: 'Child', projectId: made.id, parentId: stageId });
    const childId = childFirst ? await child() : '';
    const looseId = await make({ title: 'Loose' });
    return {
      projectId: made.id,
      stageId,
      looseId,
      childId: childFirst ? childId : await child(),
    };
  });
  await cloned.db
    .updateTable('work_items')
    .set({ assignee_id: people.leaverId })
    .where('id', 'in', [round.stageId, round.looseId, round.childId])
    .execute();
  return round;
};

/** One transaction: `done`, or the code it was refused with, or the error it failed with (a deadlock among them). */
const settled = async (
  done: string,
  work: (transaction: Transaction) => Promise<unknown>,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    await work(transaction);
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const asOwner = async (
  people: People,
  done: string,
  write: (
    transaction: Transaction,
    context: Awaited<ReturnType<typeof requireWorkspaceMembership>>,
  ) => Promise<unknown>,
): Promise<string> =>
  await settled(done, async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      people.ownerId,
      people.workspaceId,
    );
    await write(transaction, context);
  });

/** How many of this database's connections wait for a lock now. */
const waitingForALock = async (watcher: ClonedDatabase['db']): Promise<number> => {
  const { rows } = await sql<{ waiting: number }>`
    select count(*)::int as waiting from pg_stat_activity
    where datname = current_database() and wait_event_type = 'Lock'
  `.execute(watcher);
  return rows[0]?.waiting ?? 0;
};

/** Only a test that is broken gets here: a writer that neither waits nor ends. */
const GIVE_UP_AFTER_MS = 10_000;

/**
 * True once `count` writers wait for a lock, false when `writer` ended without having had to. Asked on a connection of its
 * own: three writers and the barrier take the four the pool has, and the question would wait behind them for ever.
 */
const comesToWait = async (count: number, writer: Promise<string>): Promise<boolean> =>
  await cloned.withFreshPool(async (watcher) => {
    const ends = writer.then(() => true);
    const deadline = performance.now() + GIVE_UP_AFTER_MS;
    while (performance.now() < deadline) {
      if ((await waitingForALock(watcher)) >= count) return true;
      if (await Promise.race([ends, Bun.sleep(2).then(() => false)])) return false;
    }
    throw new Error(`fewer than ${String(count)} writers wait for a lock, and none ended`);
  });

interface Met {
  /** The second writer had to wait: the two did meet. */
  readonly queued: boolean;
  readonly first: string;
  readonly second: string;
  /** Said when three writers met. */
  readonly third?: string;
}

/** The rows a third transaction holds, as any other write of them would. */
interface HeldRows {
  readonly table: 'work_items' | 'project_types';
  readonly column: 'id' | 'project_id';
  readonly value: string;
}

/** `first` stopped at `rows`, between two of its own; then `second`, and `third` after it, started and waiting; then `rows` let go. */
const queueBehind = async (
  rows: HeldRows,
  first: () => Promise<string>,
  second: () => Promise<string>,
  third?: () => Promise<string>,
): Promise<Met> => {
  const met = await atomicallyOn(cloned.db)(async (transaction) => {
    await transaction
      .selectFrom(rows.table)
      .select('id')
      .where(rows.column, '=', rows.value)
      .forUpdate()
      .execute();
    const running = first();
    const stopped = await comesToWait(1, running);
    const arriving = second();
    const joined = stopped && (await comesToWait(2, arriving));
    const latest = third?.();
    const queued = joined && (latest === undefined || (await comesToWait(3, latest)));
    return { queued, running, arriving, latest };
  });
  const answers = { queued: met.queued, first: await met.running, second: await met.arriving };
  return met.latest === undefined ? answers : { ...answers, third: await met.latest };
};

/** Called by a writer once it holds what it takes: comes back when the other one waits for it. */
type Hold = () => Promise<void>;

/** `first` up to where it calls its `Hold`; then `second` started and waiting; then `first` to its end. */
const inTurn = async (
  first: (hold: Hold) => Promise<string>,
  second: () => Promise<string>,
): Promise<Met> => {
  const holding = Promise.withResolvers<undefined>();
  const arriving = holding.promise.then(second);
  let queued = false;
  const running = first(async () => {
    holding.resolve(undefined);
    queued = await comesToWait(1, arriving);
  }).finally(() => {
    holding.resolve(undefined);
  });
  const [firstDone, secondDone] = await Promise.all([running, arriving]);
  return { queued, first: firstDone, second: secondDone };
};

type Writer = (people: People, round: Round) => Promise<string>;

const sweepFor = projectsFactConsumers[CORE_MEMBER_LEFT.type];
const erase = projectsModule.userErased;

const memberLeftSweep: Writer = async (people) =>
  await settled('swept', async (transaction) => {
    if (sweepFor === undefined) throw new Error('projects consumes core.member-left');
    // The sweep reads only the fact and its own transaction: no port and no seam is asked for.
    await sweepFor(
      {
        type: CORE_MEMBER_LEFT.type,
        factId: crypto.randomUUID(),
        workspaceId: people.workspaceId,
        modules: null,
        correlationId: crypto.randomUUID(),
        payload: { userId: people.leaverId, reason: 'left' },
        deliveredAt: NOW,
      },
      transaction,
      {} as ModulePorts,
      {} as WorkspaceSeam,
    );
  });

const erasureHook: Writer = async (people) =>
  await settled('erased', async (transaction) => {
    await erase(transaction, people.leaverId);
  });

const projectDelete: Writer = async (people, round) =>
  await asOwner(people, 'deleted', async (transaction, context) => {
    await deleteProject(transaction, clock, context, permissions, round.projectId);
  });

const stageDeleteOf = async (people: People, stageId: string): Promise<string> =>
  await asOwner(people, 'deleted', async (transaction, context) => {
    await deleteWorkItem(transaction, clock, context, permissions, stageId, noInbox);
  });

const stageDelete: Writer = async (people, round) => await stageDeleteOf(people, round.stageId);

/** The item each writer is stopped at, the last in the one order of those it takes: it holds the others by then. */
const stoppedAt = (writer: Writer, round: Round): HeldRows => ({
  table: 'work_items',
  column: 'id',
  value: writer === projectDelete || writer === stageDelete ? round.stageId : round.looseId,
});

/** Every order two writers can meet in: either of them first, over items made in either order. */
const meetings = (
  one: Writer,
  other: Writer,
): readonly { readonly first: Writer; readonly second: Writer; readonly childFirst: boolean }[] =>
  [false, true].flatMap((childFirst) => [
    { first: one, second: other, childFirst },
    { first: other, second: one, childFirst },
  ]);

const RACES: readonly {
  readonly name: string;
  readonly one: Writer;
  readonly other: Writer;
}[] = [
  {
    name: 'the departure sweep against a project’s delete',
    one: memberLeftSweep,
    other: projectDelete,
  },
  {
    name: 'the departure sweep against a stage’s delete',
    one: memberLeftSweep,
    other: stageDelete,
  },
  { name: 'the erasure hook against a project’s delete', one: erasureHook, other: projectDelete },
  { name: 'the erasure hook against a stage’s delete', one: erasureHook, other: stageDelete },
  {
    name: 'a stage’s delete against its project’s delete',
    one: stageDelete,
    other: projectDelete,
  },
];

/** What a writer says when it was not failed. Second to a delete, a stage's delete finds its stage gone: told, never failed. */
const answerOf = (writer: Writer): unknown => {
  if (writer === memberLeftSweep) return 'swept';
  if (writer === erasureHook) return 'erased';
  if (writer === workspacePurge) return 'purged';
  return expect.stringMatching(/^(?:deleted|WORK_ITEM_NOT_FOUND)$/);
};

describe('integration: writers that hold many items take them in one order', () => {
  for (const { name, one, other } of RACES) {
    test(`${name}: whoever is first, both finish and neither meets a deadlock`, async () => {
      const people = await somePeople();
      for (const [round, { first, second, childFirst }] of meetings(one, other).entries()) {
        const rows = await aRound(people, childFirst);
        const met = await queueBehind(
          stoppedAt(first, rows),
          () => first(people, rows),
          () => second(people, rows),
        );
        expect({ name, round, ...met }).toEqual({
          name,
          round,
          queued: true,
          first: answerOf(first) as string,
          second: answerOf(second) as string,
        });
        const left = await cloned.db
          .selectFrom(liveItems())
          .select(['id', 'assignee_id'])
          .where('id', 'in', [rows.stageId, rows.looseId, rows.childId])
          .orderBy('id')
          .execute();
        const swept = one === memberLeftSweep || one === erasureHook;
        expect(left).toEqual([
          {
            id: rows.looseId,
            assignee_id: swept ? null : people.leaverId,
          },
        ]);
      }
    });
  }
});

describe('integration: three writers that hold many items meet at once', () => {
  for (const { name, sweep } of [
    { name: 'the departure sweep', sweep: memberLeftSweep },
    { name: 'the erasure hook', sweep: erasureHook },
  ]) {
    test(`${name}, a project’s delete and a stage’s delete: whoever is first, all three finish`, async () => {
      const people = await somePeople();
      const orders: readonly (readonly [Writer, Writer, Writer])[] = [
        [sweep, projectDelete, stageDelete],
        [projectDelete, stageDelete, sweep],
        [stageDelete, sweep, projectDelete],
      ];
      for (const childFirst of [false, true]) {
        for (const [round, [first, second, third]] of orders.entries()) {
          const rows = await aRound(people, childFirst);
          const met = await queueBehind(
            stoppedAt(first, rows),
            () => first(people, rows),
            () => second(people, rows),
            () => third(people, rows),
          );
          expect({ childFirst, round, ...met }).toEqual({
            childFirst,
            round,
            queued: true,
            first: answerOf(first) as string,
            second: answerOf(second) as string,
            third: answerOf(third) as string,
          });
          expect(
            await cloned.db
              .selectFrom(liveItems())
              .select(['id', 'assignee_id'])
              .where('id', 'in', [rows.stageId, rows.looseId, rows.childId])
              .execute(),
          ).toEqual([{ id: rows.looseId, assignee_id: null }]);
        }
      }
    });
  }
});

/** The real purge of the round's workspace, with every bundled module's contribution, as `purge:workspaces` runs it. */
const workspacePurge: Writer = async (people) =>
  await purgeWorkspaceContent(
    { database: cloned.db, clock, log: NO_LOG, storage: aMemoryStore() },
    people.workspaceId,
    composition.workspacePurge,
  ).then(
    () => 'purged',
    (error: unknown) => String(error),
  );

describe('integration: a deleted workspace’s purge takes its items in the same order', () => {
  for (const { name, sweep } of [
    { name: 'the departure sweep', sweep: memberLeftSweep },
    { name: 'the erasure hook', sweep: erasureHook },
  ]) {
    test(`${name} against the workspace’s purge: whoever is first, both finish and neither meets a deadlock`, async () => {
      for (const [round, meeting] of meetings(sweep, workspacePurge).entries()) {
        const { first, second, childFirst } = meeting;
        // A workspace of its own each round: once purged, a second purge of it takes nothing.
        const people = await somePeople();
        const rows = await aRound(people, childFirst);
        // Deleted and claimed once its items are made: the tenancy guard refuses a deleted workspace's writes.
        await cloned.db
          .updateTable('workspaces')
          .set({ deleted_at: NOW, purge_started_at: NOW })
          .where('id', '=', people.workspaceId)
          .execute();
        const met = await queueBehind(
          stoppedAt(first, rows),
          () => first(people, rows),
          () => second(people, rows),
        );
        expect({ name, round, ...met }).toEqual({
          name,
          round,
          queued: true,
          first: answerOf(first) as string,
          second: answerOf(second) as string,
        });
        const left = await cloned.db
          .selectFrom('work_items')
          .select('id')
          .where('workspace_id', '=', people.workspaceId)
          .execute();
        const workspace = await cloned.db
          .selectFrom('workspaces')
          .select('purged_at')
          .where('id', '=', people.workspaceId)
          .executeTakeFirstOrThrow();
        expect({ left, purged: workspace.purged_at !== null }).toEqual({ left: [], purged: true });
      }
    });
  }
});

interface Branch {
  readonly projectId: string;
  /** The stage at the top of the branch. */
  readonly stageId: string;
  /** The task under it, and its done sub-task two levels down. */
  readonly taskId: string;
  readonly subId: string;
  /** Another stage of the project, where the task's branch may move. */
  readonly otherStageId: string;
}

/** A project led by the owner: a stage holding a task holding a done sub-task, and a second stage. */
const aBranch = async (people: People): Promise<Branch> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      people.ownerId,
      people.workspaceId,
    );
    const made = await createProject(transaction, clock, context, {
      templateId: 'simple-list',
      name: 'Üç düzey',
      leadId: people.ownerId,
    });
    const [task] = made.types;
    const done = made.statuses.find((status) => status.category === 'done');
    if (task === undefined || done === undefined) throw new Error('no shape');
    const shaped = await replaceProjectTypes(transaction, clock, context, made.id, {
      types: [
        { id: task.id, name: task.name, glyph: task.glyph, contains: false },
        { name: 'Aşama', glyph: 'stage', contains: true },
      ],
    });
    const stageType = shaped.types.find((type) => type.contains);
    if (stageType === undefined) throw new Error('no stage type');
    const make = async (input: Parameters<typeof createWorkItem>[4]): Promise<string> =>
      (await createWorkItem(transaction, nextClock(), context, permissions, input, noInbox)).item
        .id;
    const stageId = await make({ title: 'Plan', projectId: made.id, typeId: stageType.id });
    const otherStageId = await make({ title: 'Teslim', projectId: made.id, typeId: stageType.id });
    const taskId = await make({ title: 'İş', projectId: made.id, parentId: stageId });
    const subId = await make({
      title: 'Alt iş',
      projectId: made.id,
      parentId: taskId,
      statusId: done.id,
    });
    return { projectId: made.id, stageId, taskId, subId, otherStageId };
  });

/** The sub-task reopened as its own write does: its row held first, then the change that asks for its parent. */
const reopenTheSubItem = async (people: People, branch: Branch, hold?: Hold): Promise<string> =>
  await asOwner(people, 'written', async (transaction, context) => {
    await transaction
      .selectFrom('work_items')
      .select('id')
      .where('id', '=', branch.subId)
      .forUpdate()
      .execute();
    await hold?.();
    await updateWorkItem(
      transaction,
      clock,
      context,
      permissions,
      branch.subId,
      { state: 'open' },
      noInbox,
      () => Promise.resolve(),
    );
  });

const moveTheTask = async (people: People, branch: Branch, hold?: Hold): Promise<string> =>
  await asOwner(people, 'moved', async (transaction, context) => {
    await updateWorkItem(
      transaction,
      clock,
      context,
      permissions,
      branch.taskId,
      { parentId: branch.otherStageId },
      noInbox,
      () => Promise.resolve(),
    );
    await hold?.();
  });

/** Rows whose depth is not their parent's plus one: none, whatever won. */
const brokenDepths = async (workspaceId: string): Promise<number> =>
  (
    await cloned.db
      .selectFrom('work_items as child')
      .innerJoin('work_items as parent', 'parent.id', 'child.parent_id')
      .select('child.id')
      .where('child.workspace_id', '=', workspaceId)
      .where((where) => where('child.depth', '<>', where('parent.depth', '+', 1)))
      .execute()
  ).length;

describe('integration: three levels, written, moved and deleted at once (D-366, design §6.11)', () => {
  test('a sub-task written while its stage is deleted: the delete waits for it, and neither meets a deadlock', async () => {
    const people = await somePeople();
    const branch = await aBranch(people);
    const met = await inTurn(
      (hold) => reopenTheSubItem(people, branch, hold),
      () => stageDeleteOf(people, branch.stageId),
    );
    expect(met).toEqual({ queued: true, first: 'written', second: 'deleted' });
    const left = await cloned.db
      .selectFrom(liveItems())
      .select('id')
      .where('id', 'in', [branch.stageId, branch.taskId, branch.subId])
      .execute();
    expect(left).toEqual([]);
  });

  test('a branch moved while its project is deleted: whoever starts first, they take turns and neither meets a deadlock', async () => {
    const people = await somePeople();
    for (const moveFirst of [true, false]) {
      const branch = await aBranch(people);
      const remove = async (hold?: Hold): Promise<string> =>
        await asOwner(people, 'deleted', async (transaction, context) => {
          await deleteProject(transaction, clock, context, permissions, branch.projectId);
          await hold?.();
        });
      const met = moveFirst
        ? await inTurn(
            (hold) => moveTheTask(people, branch, hold),
            () => remove(),
          )
        : await inTurn(remove, () => moveTheTask(people, branch));
      // A move that comes second finds its item gone: told, never failed.
      expect(met).toEqual(
        moveFirst
          ? { queued: true, first: 'moved', second: 'deleted' }
          : { queued: true, first: 'deleted', second: 'WORK_ITEM_NOT_FOUND' },
      );
      expect(
        await cloned.db
          .selectFrom('work_items')
          .select('id')
          .where('project_id', '=', branch.projectId)
          .execute(),
      ).toEqual([]);
    }
  });

  test('a sub-task written while its branch moves: whoever starts first, the other waits, and the depths agree after', async () => {
    const people = await somePeople();
    for (const moveFirst of [true, false]) {
      const branch = await aBranch(people);
      const met = moveFirst
        ? await inTurn(
            (hold) => moveTheTask(people, branch, hold),
            () => reopenTheSubItem(people, branch),
          )
        : await inTurn(
            (hold) => reopenTheSubItem(people, branch, hold),
            () => moveTheTask(people, branch),
          );
      expect(met).toEqual({
        queued: true,
        first: moveFirst ? 'moved' : 'written',
        second: moveFirst ? 'written' : 'moved',
      });
      const rows = await cloned.db
        .selectFrom('work_items')
        .select(['id', 'parent_id', 'depth', 'state'])
        .where('id', 'in', [branch.taskId, branch.subId])
        .orderBy('depth')
        .execute();
      expect(rows).toEqual([
        { id: branch.taskId, parent_id: branch.otherStageId, depth: 2, state: 'open' },
        { id: branch.subId, parent_id: branch.taskId, depth: 3, state: 'open' },
      ]);
    }
    expect(await brokenDepths(people.workspaceId)).toBe(0);
  });
});

/** How many items are made into one project at once, each in its own transaction. */
const MAKES_AT_ONCE = 20;

describe('integration: items numbered under their project’s row (design §6.26)', () => {
  test(`${String(MAKES_AT_ONCE)} items made into one project at once take ${String(MAKES_AT_ONCE)} numbers, one each, none skipped`, async () => {
    const people = await somePeople();
    const branch = await aBranch(people);
    const outcomes = await Promise.all(
      Array.from(
        { length: MAKES_AT_ONCE },
        async (_, at) =>
          await asOwner(people, 'made', async (transaction, context) => {
            await createWorkItem(
              transaction,
              nextClock(),
              context,
              permissions,
              { title: `Aynı anda ${String(at)}`, projectId: branch.projectId },
              noInbox,
            );
          }),
      ),
    );
    expect(outcomes.filter((outcome) => outcome !== 'made')).toEqual([]);
    const numbers = await cloned.db
      .selectFrom('work_items')
      .select('number')
      .where('project_id', '=', branch.projectId)
      .orderBy('number')
      .execute();
    // The branch's four, then one each.
    expect(numbers.map((row) => row.number)).toEqual(
      Array.from({ length: 4 + MAKES_AT_ONCE }, (_, at) => at + 1),
    );
    const project = await cloned.db
      .selectFrom('projects')
      .select('last_item_number')
      .where('id', '=', branch.projectId)
      .executeTakeFirstOrThrow();
    expect(project.last_item_number).toBe(4 + MAKES_AT_ONCE);
  });

  test('an item made under a parent while the project’s types change: whoever is first, neither meets a deadlock', async () => {
    const people = await somePeople();
    for (const makeFirst of [true, false]) {
      const branch = await aBranch(people);
      const shape = await cloned.db
        .selectFrom('project_types')
        .select(['id', 'name', 'glyph', 'contains'])
        .where('project_id', '=', branch.projectId)
        .orderBy('position')
        .$narrowType<{ glyph: 'task' | 'stage' }>()
        .execute();
      const rename = async (): Promise<string> =>
        await asOwner(people, 'renamed', async (transaction, context) => {
          await replaceProjectTypes(transaction, clock, context, branch.projectId, {
            types: shape.map((type) => ({ ...type, name: `${type.name} 2` })),
          });
        });
      const make = async (): Promise<string> =>
        await asOwner(people, 'made', async (transaction, context) => {
          await createWorkItem(
            transaction,
            nextClock(),
            context,
            permissions,
            { title: 'Alt iş', projectId: branch.projectId, parentId: branch.taskId },
            noInbox,
          );
        });
      // The make holds the project and its types and is stopped at the parent; the change holds the project and is stopped at
      // the types.
      const met = makeFirst
        ? await queueBehind(
            { table: 'work_items', column: 'id', value: branch.taskId },
            make,
            rename,
          )
        : await queueBehind(
            { table: 'project_types', column: 'project_id', value: branch.projectId },
            rename,
            make,
          );
      expect(met).toEqual({
        queued: true,
        first: makeFirst ? 'made' : 'renamed',
        second: makeFirst ? 'renamed' : 'made',
      });
    }
  });

  test('an item moved into a project its leaver led while the departure sweep runs: whoever is first, neither meets a deadlock', async () => {
    const people = await somePeople();
    for (const moveFirst of [true, false]) {
      const branch = await aBranch(people);
      // The leaver leads the project and holds an item in no project: the sweep takes the project, then the item.
      await cloned.db
        .updateTable('projects')
        .set({ lead_id: people.leaverId })
        .where('id', '=', branch.projectId)
        .execute();
      const loose = await asOwner(people, 'made', async (transaction, context) => {
        await createWorkItem(
          transaction,
          nextClock(),
          context,
          permissions,
          { title: 'Gezgin' },
          noInbox,
        );
      }).then(
        async () =>
          (
            await cloned.db
              .updateTable('work_items')
              .set({ assignee_id: people.leaverId })
              .where('workspace_id', '=', people.workspaceId)
              .where('project_id', 'is', null)
              .where('assignee_id', 'is', null)
              .returning('id')
              .executeTakeFirstOrThrow()
          ).id,
      );
      const move = async (): Promise<string> =>
        await asOwner(people, 'moved', async (transaction, context) => {
          await updateWorkItem(
            transaction,
            clock,
            context,
            permissions,
            loose,
            { projectId: branch.projectId },
            noInbox,
            () => Promise.resolve(),
          );
        });
      const sweep = (): Promise<string> => memberLeftSweep(people, {} as Round);
      // The move holds its item and is stopped at the project's types; the sweep holds the project and is stopped at the item.
      const met = moveFirst
        ? await queueBehind(
            { table: 'project_types', column: 'project_id', value: branch.projectId },
            move,
            sweep,
          )
        : await queueBehind({ table: 'work_items', column: 'id', value: loose }, sweep, move);
      expect(met).toEqual({
        queued: true,
        first: moveFirst ? 'moved' : 'swept',
        second: moveFirst ? 'swept' : 'moved',
      });
      const item = await cloned.db
        .selectFrom('work_items')
        .select(['project_id', 'number', 'assignee_id'])
        .where('id', '=', loose)
        .executeTakeFirstOrThrow();
      expect(item).toEqual({ project_id: branch.projectId, number: 5, assignee_id: null });
    }
  });
});

/** The round's items put in the trash, in two deletions. */
const trashed = async (people: People, round: Round): Promise<void> => {
  for (const itemId of [round.looseId, round.stageId])
    expect(await stageDeleteOf(people, itemId)).toBe('deleted');
};

/** The night's purge of the trash, once what is there has had its days. */
const trashPurge: Writer = async () => {
  const later = fixedClock(new Date(NOW.getTime() + (TRASH_KEPT_DAYS + 1) * 86_400_000));
  return await purgeTrashOfAll(cloned.db, later).then(() => 'purged', String);
};

describe('integration: what is done with nobody signed in takes the workspace before anything of a person', () => {
  test.each([
    { name: 'the departure sweep', writer: memberLeftSweep, answer: 'swept' },
    { name: 'the night’s purge of the trash', writer: trashPurge, answer: 'purged' },
  ])(
    '$name waits for whoever ends somebody in the workspace, and holds none of their items meanwhile',
    async ({ writer, answer }) => {
      const people = await somePeople();
      const round = await aRound(people, false);
      if (writer === trashPurge) await trashed(people, round);
      const theirs = sql`
        select id from work_items where assignee_id = ${people.leaverId} for update nowait`;
      const running = await atomicallyOn(cloned.db)(async (transaction) => {
        await transaction
          .selectFrom('workspaces')
          .select('id')
          .where('id', '=', people.workspaceId)
          .forUpdate()
          .execute();
        const waiting = writer(people, round);
        expect(await comesToWait(1, waiting)).toBe(true);
        // Refused at once were one of them held: an erasure would wait here for what waits for it.
        const { rows } = await theirs.execute(transaction);
        expect(rows).toHaveLength(3);
        return { waiting };
      });
      expect(await running.waiting).toBe(answer);
      expect((await theirs.execute(cloned.db)).rows).toEqual([]);
    },
  );
});

/**
 * A branch, two more tasks under its stage after its own, a third item at the project's top, and two under the other stage,
 * where the branch may move.
 */
interface Siblings extends Branch {
  readonly taskB: string;
  readonly taskC: string;
  readonly third: string;
  readonly landingX: string;
  readonly landingY: string;
}

const someSiblings = async (people: People): Promise<Siblings> => {
  const branch = await aBranch(people);
  const { otherStageId } = branch;
  return await asOwnerAnswer(people, async (transaction, context) => {
    const make = async (input: Parameters<typeof createWorkItem>[4]): Promise<string> =>
      (await createWorkItem(transaction, nextClock(), context, permissions, input, noInbox)).item
        .id;
    return {
      ...branch,
      taskB: await make({ title: 'İş B', projectId: branch.projectId, parentId: branch.stageId }),
      taskC: await make({ title: 'İş C', projectId: branch.projectId, parentId: branch.stageId }),
      third: await make({ title: 'Üçüncü', projectId: branch.projectId }),
      landingX: await make({ title: 'X', projectId: branch.projectId, parentId: otherStageId }),
      landingY: await make({ title: 'Y', projectId: branch.projectId, parentId: otherStageId }),
    };
  });
};

/** A write as the owner whose answer is kept: the setting up of a round, which must not fail. */
const asOwnerAnswer = async <Answer>(
  people: People,
  write: (
    transaction: Transaction,
    context: Awaited<ReturnType<typeof requireWorkspaceMembership>>,
  ) => Promise<Answer>,
): Promise<Answer> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await requireWorkspaceMembership(
      transaction,
      people.ownerId,
      people.workspaceId,
    );
    return await write(transaction, context);
  });

/** A reorder as the owner, which calls `hold` after it wrote. */
const reorder = async (
  people: People,
  itemId: string,
  after: string | null,
  hold?: Hold,
): Promise<string> =>
  await asOwner(people, 'reordered', async (transaction, context) => {
    await updateWorkItem(transaction, clock, context, permissions, itemId, { after }, noInbox, () =>
      Promise.resolve(),
    );
    await hold?.();
  });

/** The renumber a reorder at the length bound runs (`rank.ts`), which calls `hold` once it holds its set. */
const renumber = async (people: People, siblings: SiblingSet, hold?: Hold): Promise<string> =>
  await asOwner(people, 'renumbered', async (transaction, context) => {
    await renumberSiblings(transaction, context, siblings);
    await hold?.();
  });

/** The keys of a sibling set: never two alike, whoever won. */
const keysUnder = async (projectId: string, parentId: string | null): Promise<string[]> =>
  (
    await (
      parentId === null
        ? cloned.db.selectFrom('work_items').where('parent_id', 'is', null)
        : cloned.db.selectFrom('work_items').where('parent_id', '=', parentId)
    )
      .select('rank')
      .where('project_id', '=', projectId)
      .execute()
  ).map((row) => row.rank ?? '');

/** A writer of the order's races, over a round's own siblings. */
interface OrderWriter {
  readonly name: string;
  /** What it says when it was not failed. */
  readonly answer: unknown;
  /** The last row it takes: stopped there, it holds the others. */
  readonly stopsAt: (set: Siblings) => string;
  readonly write: (people: People, set: Siblings, hold?: Hold) => Promise<string>;
}

const reorderOf = (
  name: string,
  item: (set: Siblings) => string,
  after: (set: Siblings) => string | null = () => null,
): OrderWriter => ({
  name: `a reorder of ${name}`,
  answer: 'reordered',
  stopsAt: item,
  write: async (people, set, hold) => await reorder(people, item(set), after(set), hold),
});

const REORDER_B = reorderOf('B under the stage', (set) => set.taskB);
const REORDER_C = reorderOf('C under the stage', (set) => set.taskC);
const REORDER_STAGE = reorderOf('the other stage at the top', (set) => set.otherStageId);
const REORDER_THIRD = reorderOf('the third at the top', (set) => set.third);

const RENUMBER_UNDER: OrderWriter = {
  name: 'a renumber under the stage',
  answer: 'renumbered',
  stopsAt: (set) => set.taskC,
  write: async (people, set, hold) =>
    await renumber(people, { projectId: set.projectId, parentId: set.stageId }, hold),
};
const RENUMBER_TOP: OrderWriter = {
  name: 'a renumber at the top',
  answer: 'renumbered',
  stopsAt: (set) => set.third,
  write: async (people, set, hold) =>
    await renumber(people, { projectId: set.projectId, parentId: null }, hold),
};

const MOVE: OrderWriter = {
  name: 'the move',
  answer: 'moved',
  stopsAt: (set) => set.otherStageId,
  write: moveTheTask,
};

const CLOSE: OrderWriter = {
  name: 'the stage’s close',
  answer: 'closed',
  stopsAt: (set) => set.stageId,
  write: async (people, set, hold) =>
    await asOwner(people, 'closed', async (transaction, context) => {
      await updateWorkItem(
        transaction,
        clock,
        context,
        permissions,
        set.stageId,
        { state: 'done' },
        noInbox,
        () => Promise.resolve(),
      );
      await hold?.();
    }),
};

/** Every two of a few writers that can meet, each of the two first once. */
const everyTwoOf = (
  ...writers: readonly OrderWriter[]
): readonly (readonly [OrderWriter, OrderWriter])[] =>
  writers.flatMap((first) =>
    writers
      .filter((second) => second !== first)
      .map((second): readonly [OrderWriter, OrderWriter] => [first, second]),
  );

/**
 * Each pair twice, over siblings of its own: the second comes while the first still wants a row, and once it has written
 * and not committed. `meets` says that the second waits for the first; two that share no row do not, and then the second
 * runs to its end inside the first.
 */
const takeTurns = async (
  pairs: readonly (readonly [OrderWriter, OrderWriter])[],
  { meets, prepare }: { meets: boolean; prepare?: (set: Siblings) => Promise<unknown> },
): Promise<void> => {
  const people = await somePeople();
  for (const [first, second] of pairs) {
    for (const when of ['between its rows', 'before its commit'] as const) {
      const set = await someSiblings(people);
      await prepare?.(set);
      const met =
        when === 'between its rows'
          ? await queueBehind(
              { table: 'work_items', column: 'id', value: first.stopsAt(set) },
              () => first.write(people, set),
              () => second.write(people, set),
            )
          : await inTurn(
              (hold) => first.write(people, set, hold),
              () => second.write(people, set),
            );
      const pair = `${second.name} comes to ${first.name}, ${when}`;
      expect({ pair, ...met }).toEqual({
        pair,
        queued: meets,
        first: first.answer as string,
        second: second.answer as string,
      });
      const moved = first === MOVE || second === MOVE;
      expect({ pair, ...(await distinctKeys(set)) }).toEqual({
        pair,
        stage: moved ? 2 : 3,
        otherStage: moved ? 3 : 2,
        top: 3,
      });
    }
  }
  expect(await brokenDepths(people.workspaceId)).toBe(0);
};

/** How many different keys each sibling set holds: as many as it has items, never two alike, whoever won. */
const distinctKeys = async (
  set: Siblings,
): Promise<{ readonly stage: number; readonly otherStage: number; readonly top: number }> => ({
  stage: new Set(await keysUnder(set.projectId, set.stageId)).size,
  otherStage: new Set(await keysUnder(set.projectId, set.otherStageId)).size,
  top: new Set(await keysUnder(set.projectId, null)).size,
});

describe('integration: manual order, two people at once (design §6.28)', () => {
  test('two reorders into one gap at once: at the top and under a stage, whoever is first, never one key twice', async () => {
    await takeTurns(
      [...everyTwoOf(REORDER_B, REORDER_C), ...everyTwoOf(REORDER_STAGE, REORDER_THIRD)],
      { meets: true },
    );
  });

  test('four reorders at once, two into each gap: each is done, never one key twice', async () => {
    const people = await somePeople();
    const set = await someSiblings(people);
    const four = [REORDER_B, REORDER_C, REORDER_STAGE, REORDER_THIRD];
    expect(await Promise.all(four.map(async (writer) => await writer.write(people, set)))).toEqual(
      four.map(() => 'reordered'),
    );
    expect(await distinctKeys(set)).toEqual({ stage: 3, otherStage: 2, top: 3 });
  });

  test('a renumber racing a plain reorder of a sibling, at the top and under a stage, whoever is first: neither meets a deadlock', async () => {
    await takeTurns(everyTwoOf(RENUMBER_UNDER, RENUMBER_TOP, REORDER_C, REORDER_THIRD), {
      meets: true,
    });
  });

  test('a reorder under a stage racing the stage’s close: whoever is first, both finish and neither meets a deadlock', async () => {
    await takeTurns(everyTwoOf(REORDER_C, CLOSE), {
      meets: false,
      // Every item under the stage done, so the stage may close.
      prepare: async (set) => {
        const done = await cloned.db
          .selectFrom('project_statuses')
          .select('id')
          .where('project_id', '=', set.projectId)
          .where('category', '=', 'done')
          .executeTakeFirstOrThrow();
        await cloned.db
          .updateTable('work_items')
          .set({ state: 'done', status_id: done.id, completed_at: new Date() })
          .where('project_id', '=', set.projectId)
          .where('depth', '>', 1)
          .execute();
      },
    });
  });

  test('a reorder of the moved item racing its branch’s move: whoever is first, neither meets a deadlock', async () => {
    // One that comes second finds it gone from its set: told to read it again, never failed.
    const ofTheMoved: OrderWriter = {
      ...reorderOf(
        'the moved item',
        (set) => set.taskId,
        (set) => set.taskB,
      ),
      answer: expect.stringMatching(/^(?:reordered|WORK_ITEM_CHANGED|VALIDATION_FAILED)$/),
    };
    await takeTurns(everyTwoOf(ofTheMoved, MOVE), { meets: true });
  });

  test('a reorder racing a branch move into the set the branch lands in: whoever is first, neither meets a deadlock', async () => {
    await takeTurns(
      everyTwoOf(
        reorderOf('Y where it lands', (set) => set.landingY),
        MOVE,
      ),
      {
        meets: false,
      },
    );
  });
});
