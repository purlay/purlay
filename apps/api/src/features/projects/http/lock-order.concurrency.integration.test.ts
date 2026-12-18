/**
 * The one order every writer that holds several of projects' rows takes them in (`lock-order.ts`, `lockItems`): the
 * workspace's, then a project's, then its items, those that hold no others before the stages, each by id. Raced here are the
 * writers that hold many items at once and are not requests: the departure sweep (`facts.ts`) and the erasure hook
 * (`module.ts`), against a project's delete and a stage's delete, and the two deletes against each other; and the two sweeps
 * against a deleted workspace's purge (`deletion-purge.ts`), which takes every item of the workspace. Each lost its race
 * as a deadlock's victim while a sweep took its items in the order it scanned them, and nothing on a request retries one: the
 * client read it as a 500.
 *
 * The window is held open as it would be by any other writer: a third transaction holds the item in no project for a moment,
 * so the sweep stops there, between two of its rows, while the delete arrives. On a cloned database, because commit order is
 * the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import { CORE_MEMBER_LEFT } from '@purlay/types';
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
import { createWorkItem, deleteWorkItem, updateWorkItem } from '../work-items';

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

/** How long the third transaction holds the loose item: long enough that the delete has taken what it takes first by then. */
const HOLD_MS = 150;
const ROUNDS = 15;

const pause = async (ms: number): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, ms));
};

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

/** Holds the loose item as any write of it would, for `HOLD_MS`: the sweep that reaches it waits there. */
const holdTheLooseItem = async (round: Round): Promise<string> =>
  await settled('held', async (transaction) => {
    await transaction
      .selectFrom('work_items')
      .select('id')
      .where('id', '=', round.looseId)
      .forUpdate()
      .execute();
    await pause(HOLD_MS);
  });

const RACES: readonly {
  readonly name: string;
  readonly first: Writer;
  readonly second: Writer;
}[] = [
  {
    name: 'the departure sweep against a project’s delete',
    first: memberLeftSweep,
    second: projectDelete,
  },
  {
    name: 'the departure sweep against a stage’s delete',
    first: memberLeftSweep,
    second: stageDelete,
  },
  {
    name: 'the erasure hook against a project’s delete',
    first: erasureHook,
    second: projectDelete,
  },
  { name: 'the erasure hook against a stage’s delete', first: erasureHook, second: stageDelete },
  {
    name: 'a stage’s delete against its project’s delete',
    first: stageDelete,
    second: projectDelete,
  },
];

describe('integration: writers that hold many items take them in one order', () => {
  for (const { name, first, second } of RACES) {
    test(`${name}: in ${String(ROUNDS)} races with the window held open, both finish and neither meets a deadlock`, async () => {
      const people = await somePeople();
      for (let round = 0; round < ROUNDS; round += 1) {
        const rows = await aRound(people, round % 2 === 1);
        const [, firstDone, secondDone] = await Promise.all([
          holdTheLooseItem(rows),
          pause(HOLD_MS / 10).then(() => first(people, rows)),
          pause(HOLD_MS / 2).then(() => second(people, rows)),
        ]);
        // Second to a delete, a stage's delete finds its stage gone: told, never failed.
        expect({ name, round, firstDone, secondDone }).toEqual({
          name,
          round,
          firstDone: expect.stringMatching(
            /^(?:swept|erased|deleted|WORK_ITEM_NOT_FOUND)$/,
          ) as string,
          secondDone: expect.stringMatching(/^(?:deleted|WORK_ITEM_NOT_FOUND)$/) as string,
        });
        const left = await cloned.db
          .selectFrom('work_items')
          .select(['id', 'assignee_id'])
          .where('id', 'in', [rows.stageId, rows.looseId, rows.childId])
          .orderBy('id')
          .execute();
        const swept = first === memberLeftSweep || first === erasureHook;
        expect(left).toEqual([
          {
            id: rows.looseId,
            assignee_id: swept ? null : people.leaverId,
          },
        ]);
      }
    }, 60_000);
  }
});

/** The purge's steps before its items are several transactions: the item is held long enough for it to reach them. */
const PURGE_HOLD_MS = 600;

/** The real purge of the round's workspace, with every bundled module's contribution, as `purge:workspaces` runs it. */
const workspacePurge = async (people: People): Promise<string> =>
  await purgeWorkspaceContent(
    { database: cloned.db, clock, log: NO_LOG, storage: aMemoryStore() },
    people.workspaceId,
    composition.workspacePurge,
  ).then(
    () => 'purged',
    (error: unknown) => String(error),
  );

const holdTheLooseItemFor = async (round: Round, ms: number): Promise<string> =>
  await settled('held', async (transaction) => {
    await transaction
      .selectFrom('work_items')
      .select('id')
      .where('id', '=', round.looseId)
      .forUpdate()
      .execute();
    await pause(ms);
  });

describe('integration: a deleted workspace’s purge takes its items in the same order', () => {
  for (const { name, sweep } of [
    { name: 'the departure sweep', sweep: memberLeftSweep },
    { name: 'the erasure hook', sweep: erasureHook },
  ]) {
    test(`${name} against the workspace’s purge: in ${String(ROUNDS)} races with the window held open, both finish and neither meets a deadlock`, async () => {
      for (let round = 0; round < ROUNDS; round += 1) {
        // A workspace of its own each round: once purged, a second purge of it takes nothing.
        const people = await somePeople();
        const rows = await aRound(people, round % 2 === 1);
        // Deleted and claimed once its items are made: the tenancy guard refuses a deleted workspace's writes.
        await cloned.db
          .updateTable('workspaces')
          .set({ deleted_at: NOW, purge_started_at: NOW })
          .where('id', '=', people.workspaceId)
          .execute();
        const [, sweepDone, purgeDone] = await Promise.all([
          holdTheLooseItemFor(rows, PURGE_HOLD_MS),
          pause(PURGE_HOLD_MS / 20).then(() => sweep(people, rows)),
          pause(PURGE_HOLD_MS / 10).then(() => workspacePurge(people)),
        ]);
        expect({ name, round, sweepDone, purgeDone }).toEqual({
          name,
          round,
          sweepDone: expect.stringMatching(/^(?:swept|erased)$/) as string,
          purgeDone: 'purged',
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
    }, 120_000);
  }
});

/** Fifty rounds a race, as the plan's concurrency suites run when lock code changes (D-366). */
const BRANCH_ROUNDS = 50;
/** Long enough that the other side has asked for what it waits on by then; short enough for fifty rounds of three races. */
const BRANCH_HOLD_MS = 40;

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

/**
 * Starts `second` once `first` holds what it takes (it calls `holding`), or once it has ended. A head start in time is lost on
 * a busy machine: under load the second writer took its rows first, and a race that names its winner failed with no deadlock
 * in it (the sub-task's write, or the move, told its item was gone).
 */
const inTurn = async (
  first: (holding: () => void) => Promise<string>,
  second: () => Promise<string>,
): Promise<[string, string]> => {
  const held = Promise.withResolvers<undefined>();
  const holding = (): void => {
    held.resolve(undefined);
  };
  return await Promise.all([first(holding).finally(holding), held.promise.then(second)]);
};

/** The sub-task reopened as its own write does: its row held first, a moment, then the change that asks for its parent. */
const reopenTheSubItem = async (
  people: People,
  branch: Branch,
  holding?: () => void,
): Promise<string> =>
  await asOwner(people, 'written', async (transaction, context) => {
    await transaction
      .selectFrom('work_items')
      .select('id')
      .where('id', '=', branch.subId)
      .forUpdate()
      .execute();
    holding?.();
    await pause(BRANCH_HOLD_MS);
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

const moveTheTask = async (people: People, branch: Branch, holding?: () => void): Promise<string> =>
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
    holding?.();
    await pause(BRANCH_HOLD_MS);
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
  test(`a sub-task written while its stage is deleted: in ${String(BRANCH_ROUNDS)} races the delete waits for it, and neither meets a deadlock`, async () => {
    const people = await somePeople();
    for (let round = 0; round < BRANCH_ROUNDS; round += 1) {
      const branch = await aBranch(people);
      const [written, deleted] = await inTurn(
        (holding) => reopenTheSubItem(people, branch, holding),
        () => stageDeleteOf(people, branch.stageId),
      );
      expect({ round, written, deleted }).toEqual({
        round,
        written: 'written',
        deleted: 'deleted',
      });
      const left = await cloned.db
        .selectFrom('work_items')
        .select('id')
        .where('id', 'in', [branch.stageId, branch.taskId, branch.subId])
        .execute();
      expect(left).toEqual([]);
    }
  }, 120_000);

  test(`a branch moved while its project is deleted: in ${String(BRANCH_ROUNDS)} races, whoever starts first, they take turns and neither meets a deadlock`, async () => {
    const people = await somePeople();
    for (let round = 0; round < BRANCH_ROUNDS; round += 1) {
      const branch = await aBranch(people);
      const remove = async (holding?: () => void): Promise<string> =>
        await asOwner(people, 'deleted', async (transaction, context) => {
          await deleteProject(transaction, clock, context, permissions, branch.projectId);
          holding?.();
          await pause(BRANCH_HOLD_MS);
        });
      const outcomes =
        round % 2 === 0
          ? await inTurn(
              (holding) => moveTheTask(people, branch, holding),
              () => remove(),
            )
          : await inTurn(remove, () => moveTheTask(people, branch));
      // A move that comes second finds its item gone: told, never failed.
      expect({ round, outcomes: outcomes.sort() }).toEqual({
        round,
        outcomes: round % 2 === 0 ? ['deleted', 'moved'] : ['WORK_ITEM_NOT_FOUND', 'deleted'],
      });
      expect(
        await cloned.db
          .selectFrom('work_items')
          .select('id')
          .where('project_id', '=', branch.projectId)
          .execute(),
      ).toEqual([]);
    }
  }, 120_000);

  test(`a sub-task written while its branch moves: in ${String(BRANCH_ROUNDS)} races the move waits for it, and the depths agree after`, async () => {
    const people = await somePeople();
    for (let round = 0; round < BRANCH_ROUNDS; round += 1) {
      const branch = await aBranch(people);
      const [written, moved] = await Promise.all([
        reopenTheSubItem(people, branch),
        pause(BRANCH_HOLD_MS / 4).then(() => moveTheTask(people, branch)),
      ]);
      expect({ round, written, moved }).toEqual({ round, written: 'written', moved: 'moved' });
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
  }, 120_000);
});

/** How many items are made into one project at once, each in its own transaction. */
const MAKES_AT_ONCE = 20;
const NUMBER_ROUNDS = 30;

/** A row held for update by a third transaction for `ms`: whoever reaches it waits there, between two of its own rows. */
const holdRow = async (
  table: 'work_items' | 'project_types',
  where: { readonly column: 'id' | 'project_id'; readonly value: string },
  ms: number,
): Promise<string> =>
  await settled('held', async (transaction) => {
    await transaction
      .selectFrom(table)
      .select('id')
      .where(where.column, '=', where.value)
      .forUpdate()
      .execute();
    await pause(ms);
  });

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
  }, 60_000);

  test(`an item made under a parent while the project’s types change: in ${String(NUMBER_ROUNDS)} races with the window held open, neither meets a deadlock`, async () => {
    const people = await somePeople();
    for (let round = 0; round < NUMBER_ROUNDS; round += 1) {
      const branch = await aBranch(people);
      const rename = async (): Promise<string> =>
        await asOwner(people, 'renamed', async (transaction, context) => {
          const shape = await cloned.db
            .selectFrom('project_types')
            .select(['id', 'name', 'glyph', 'contains'])
            .where('project_id', '=', branch.projectId)
            .orderBy('position')
            .$narrowType<{ glyph: 'task' | 'stage' }>()
            .execute();
          await replaceProjectTypes(transaction, clock, context, branch.projectId, {
            types: shape.map((type) => ({ ...type, name: `${type.name} ${String(round)}` })),
          });
        });
      // The make holds the project and its types, then waits at the parent the holder keeps; the change of the types arrives.
      const [, made, renamed] = await Promise.all([
        holdRow('work_items', { column: 'id', value: branch.taskId }, BRANCH_HOLD_MS * 2),
        pause(BRANCH_HOLD_MS / 4).then(
          async () =>
            await asOwner(people, 'made', async (transaction, context) => {
              await createWorkItem(
                transaction,
                nextClock(),
                context,
                permissions,
                { title: 'Alt iş', projectId: branch.projectId, parentId: branch.taskId },
                noInbox,
              );
            }),
        ),
        pause(BRANCH_HOLD_MS).then(rename),
      ]);
      expect({ round, made, renamed }).toEqual({ round, made: 'made', renamed: 'renamed' });
    }
  }, 120_000);

  test(`an item moved into a project its leaver led while the departure sweep runs: in ${String(NUMBER_ROUNDS)} races with the window held open, neither meets a deadlock`, async () => {
    const people = await somePeople();
    for (let round = 0; round < NUMBER_ROUNDS; round += 1) {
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
      // The move holds its item and waits at the project's types the holder keeps; the sweep takes the project meanwhile.
      const [, moved, swept] = await Promise.all([
        holdRow(
          'project_types',
          { column: 'project_id', value: branch.projectId },
          BRANCH_HOLD_MS * 2,
        ),
        pause(BRANCH_HOLD_MS / 4).then(move),
        pause(BRANCH_HOLD_MS).then(() => memberLeftSweep(people, {} as Round)),
      ]);
      expect({ round, moved, swept }).toEqual({ round, moved: 'moved', swept: 'swept' });
      const item = await cloned.db
        .selectFrom('work_items')
        .select(['project_id', 'number', 'assignee_id'])
        .where('id', '=', loose)
        .executeTakeFirstOrThrow();
      expect(item).toEqual({ project_id: branch.projectId, number: 5, assignee_id: null });
    }
  }, 120_000);
});

/** Rounds a manual-order race runs: the plan's fifty, as for every change of lock code (D-366). */
const ORDER_ROUNDS = 50;

/** A branch, two more tasks under its stage after its own, and a third item at the project's top. */
interface Siblings extends Branch {
  readonly taskB: string;
  readonly taskC: string;
  readonly third: string;
}

const someSiblings = async (people: People): Promise<Siblings> => {
  const branch = await aBranch(people);
  return await asOwnerAnswer(people, async (transaction, context) => {
    const make = async (input: Parameters<typeof createWorkItem>[4]): Promise<string> =>
      (await createWorkItem(transaction, nextClock(), context, permissions, input, noInbox)).item
        .id;
    return {
      ...branch,
      taskB: await make({ title: 'İş B', projectId: branch.projectId, parentId: branch.stageId }),
      taskC: await make({ title: 'İş C', projectId: branch.projectId, parentId: branch.stageId }),
      third: await make({ title: 'Üçüncü', projectId: branch.projectId }),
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

/** A reorder as the owner, held open `holdMs` after it wrote, so whatever arrives meanwhile waits on what it holds. */
const reorder = async (
  people: People,
  itemId: string,
  after: string | null,
  holdMs = 0,
): Promise<string> =>
  await asOwner(people, 'reordered', async (transaction, context) => {
    await updateWorkItem(transaction, clock, context, permissions, itemId, { after }, noInbox, () =>
      Promise.resolve(),
    );
    await pause(holdMs);
  });

/** The renumber a reorder at the length bound runs (`rank.ts`), held open `holdMs` once it holds its set. */
const renumber = async (people: People, siblings: SiblingSet, holdMs = 0): Promise<string> =>
  await asOwner(people, 'renumbered', async (transaction, context) => {
    await renumberSiblings(transaction, context, siblings);
    await pause(holdMs);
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

describe('integration: manual order, two people at once (design §6.28)', () => {
  test(`two reorders into one gap at once: in ${String(ORDER_ROUNDS)} rounds, at the top and under a stage, never one key twice`, async () => {
    const people = await somePeople();
    for (let round = 0; round < ORDER_ROUNDS; round += 1) {
      const set = await someSiblings(people);
      const [underA, underB, topA, topB] = await Promise.all([
        reorder(people, set.taskB, null),
        reorder(people, set.taskC, null),
        reorder(people, set.otherStageId, null),
        reorder(people, set.third, null),
      ]);
      expect({ round, underA, underB, topA, topB }).toEqual({
        round,
        underA: 'reordered',
        underB: 'reordered',
        topA: 'reordered',
        topB: 'reordered',
      });
      for (const parent of [set.stageId, null]) {
        const keys = await keysUnder(set.projectId, parent);
        expect({ round, parent, distinct: new Set(keys).size }).toEqual({
          round,
          parent,
          distinct: keys.length,
        });
      }
    }
  }, 180_000);

  test(`a renumber racing a plain reorder of a sibling, at the top and under a stage, either first: in ${String(ORDER_ROUNDS)} rounds neither meets a deadlock`, async () => {
    const people = await somePeople();
    for (let round = 0; round < ORDER_ROUNDS; round += 1) {
      const set = await someSiblings(people);
      const under: SiblingSet = { projectId: set.projectId, parentId: set.stageId };
      const top: SiblingSet = { projectId: set.projectId, parentId: null };
      const renumberFirst = round % 2 === 0;
      const outcomes = renumberFirst
        ? await Promise.all([
            renumber(people, under, BRANCH_HOLD_MS),
            renumber(people, top, BRANCH_HOLD_MS),
            pause(BRANCH_HOLD_MS / 4).then(() => reorder(people, set.taskC, null)),
            pause(BRANCH_HOLD_MS / 4).then(() => reorder(people, set.third, null)),
          ])
        : await Promise.all([
            reorder(people, set.taskC, null, BRANCH_HOLD_MS),
            reorder(people, set.third, null, BRANCH_HOLD_MS),
            pause(BRANCH_HOLD_MS / 4).then(() => renumber(people, under)),
            pause(BRANCH_HOLD_MS / 4).then(() => renumber(people, top)),
          ]);
      expect({ round, outcomes: outcomes.toSorted() }).toEqual({
        round,
        outcomes: ['renumbered', 'renumbered', 'reordered', 'reordered'],
      });
      expect(new Set(await keysUnder(set.projectId, set.stageId)).size).toBe(3);
      expect(new Set(await keysUnder(set.projectId, null)).size).toBe(3);
    }
  }, 180_000);

  test(`a reorder under a stage racing the stage’s close: in ${String(ORDER_ROUNDS)} rounds they take turns and neither meets a deadlock`, async () => {
    const people = await somePeople();
    for (let round = 0; round < ORDER_ROUNDS; round += 1) {
      const set = await someSiblings(people);
      // Every item under the stage done, so the stage may close.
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
      const close = async (): Promise<string> =>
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
          await pause(BRANCH_HOLD_MS);
        });
      const outcomes =
        round % 2 === 0
          ? await Promise.all([
              reorder(people, set.taskC, null, BRANCH_HOLD_MS),
              pause(BRANCH_HOLD_MS / 4).then(close),
            ])
          : await Promise.all([
              close(),
              pause(BRANCH_HOLD_MS / 4).then(() => reorder(people, set.taskC, null)),
            ]);
      expect({ round, outcomes: outcomes.toSorted() }).toEqual({
        round,
        outcomes: ['closed', 'reordered'],
      });
    }
  }, 180_000);

  test(`a reorder racing a branch move, into the set the branch lands in and of the moved item itself: in ${String(ORDER_ROUNDS)} rounds neither meets a deadlock`, async () => {
    const people = await somePeople();
    for (let round = 0; round < ORDER_ROUNDS; round += 1) {
      const set = await someSiblings(people);
      const [x, y] = await asOwnerAnswer(people, async (transaction, context) => {
        const make = async (title: string): Promise<string> =>
          (
            await createWorkItem(
              transaction,
              nextClock(),
              context,
              permissions,
              { title, projectId: set.projectId, parentId: set.otherStageId },
              noInbox,
            )
          ).item.id;
        return [await make('X'), await make('Y')];
      });
      const moveFirst = round % 2 === 0;
      const outcomes = moveFirst
        ? await Promise.all([
            moveTheTask(people, set),
            pause(BRANCH_HOLD_MS / 4).then(() => reorder(people, y, null)),
            pause(BRANCH_HOLD_MS / 4).then(() => reorder(people, set.taskId, set.taskB)),
          ])
        : await Promise.all([
            reorder(people, y, null, BRANCH_HOLD_MS),
            reorder(people, set.taskId, set.taskB, BRANCH_HOLD_MS),
            pause(BRANCH_HOLD_MS / 4).then(() => moveTheTask(people, set)),
          ]);
      // A reorder of the moved item that comes second finds it gone from its set: told to read it again, never failed.
      expect({
        round,
        failed: outcomes.filter(
          (outcome) =>
            !['moved', 'reordered', 'WORK_ITEM_CHANGED', 'VALIDATION_FAILED'].includes(outcome),
        ),
        moved: outcomes.includes('moved'),
      }).toEqual({ round, failed: [], moved: true });
      expect(new Set(await keysUnder(set.projectId, set.otherStageId)).size).toBe(3);
      expect(x).not.toBe(y);
    }
    expect(await brokenDepths(people.workspaceId)).toBe(0);
  }, 180_000);
});
