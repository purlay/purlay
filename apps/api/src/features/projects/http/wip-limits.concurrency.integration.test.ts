/**
 * Two writes into a status's last free place under its hard work-in-progress limit cannot both land (D-396): each holds the
 * status's row before it counts, so the second waits for the first's commit and finds the status full. On a cloned database,
 * because commit order is the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import type { ProjectDetail } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createProject, replaceProjectStatuses } from '../projects';
import type { ProjectsTx } from '../schema';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Nobody is assigned here, so nobody is told: a sink that is never asked. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned in this test')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

/** A reopen publishes the change of status; nothing here listens. */
const facts: FactPublisher = () => Promise.resolve();

/** Nothing here passes a gate, so no permission is asked. */
const noPermissions = permissionTable([]);

/** How long each write holds its transaction open after its count, so that the other has looked before it commits. */
const HELD_MS = 150;

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Board {
  readonly userId: string;
  readonly workspaceId: string;
  readonly project: ProjectDetail;
  readonly toDo: string;
  /** Two items in Done, each to be moved back into To do. */
  readonly finished: readonly [string, string];
}

const as = async <Answer>(
  board: Pick<Board, 'userId' | 'workspaceId'>,
  work: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<Answer>,
): Promise<Answer> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, board.userId, board.workspaceId);
    return await work(transaction, context);
  });

/** A project whose To do holds one card under a hard limit of two, and two cards in Done. */
const aBoardWithOneFreePlace = async (name: string): Promise<Board> => {
  const user = await aUserRow(cloned.db, name);
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: user.userId, role: 'owner' })
    .execute();
  const who = { userId: user.userId, workspaceId: workspace.id };
  return await as(who, async (transaction, context) => {
    const made = await createProject(transaction, fixedClock(NOW), context, {
      templateId: 'simple-list',
      name: 'Pano',
    });
    const [toDo, done] = made.statuses;
    if (toDo === undefined || done === undefined) throw new Error('no statuses');
    const project = await replaceProjectStatuses(transaction, fixedClock(NOW), context, made.id, {
      statuses: [
        { id: toDo.id, name: toDo.name, category: 'open', wipLimit: 2, wipMode: 'hard' },
        { id: done.id, name: done.name, category: 'done' },
      ],
    });
    const make = async (statusId: string): Promise<string> =>
      (
        await createWorkItem(
          transaction,
          fixedClock(NOW),
          context,
          noPermissions,
          { title: 'Kart', projectId: project.id, statusId },
          noInbox,
        )
      ).item.id;
    await make(toDo.id);
    const finished = [await make(done.id), await make(done.id)] as const;
    return { ...who, project, toDo: toDo.id, finished };
  });
};

const outcome = (error: unknown): string =>
  error instanceof AppError ? error.body.code : String(error);

const inToDo = async (board: Board): Promise<number> =>
  (
    await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('status_id', '=', board.toDo)
      .execute()
  ).length;

describe('integration: a hard work-in-progress limit under two writes at once (D-396)', () => {
  test('two moves into a status with one free place: exactly one lands, the other is refused WIP_LIMIT_REACHED', async () => {
    const board = await aBoardWithOneFreePlace('wip-moves');
    const move = async (itemId: string): Promise<string> =>
      await as(board, async (transaction, context) => {
        await updateWorkItem(
          transaction,
          fixedClock(NOW),
          context,
          noPermissions,
          itemId,
          { status: board.toDo },
          noInbox,
          facts,
        );
        await new Promise((resolve) => setTimeout(resolve, HELD_MS));
        return 'moved';
      }).catch(outcome);
    const outcomes = await Promise.all(board.finished.map(move));
    expect(outcomes.toSorted()).toEqual(['WIP_LIMIT_REACHED', 'moved']);
    expect(await inToDo(board)).toBe(2);
  }, 60_000);

  // A make holds its project's row to number its item and a reopen holds it for its gate's say, so these two take turns before
  // the count; kept as the paths a person mixes, with the two moves above the race the status's row alone decides.
  test('a make and a reopen into the last free place: exactly one lands', async () => {
    const board = await aBoardWithOneFreePlace('wip-mixed');
    const make = as(board, async (transaction, context) => {
      await createWorkItem(
        transaction,
        fixedClock(NOW),
        context,
        noPermissions,
        { title: 'Yeni', projectId: board.project.id },
        noInbox,
      );
      await new Promise((resolve) => setTimeout(resolve, HELD_MS));
      return 'made';
    }).catch(outcome);
    const reopen = as(board, async (transaction, context) => {
      await updateWorkItem(
        transaction,
        fixedClock(NOW),
        context,
        noPermissions,
        board.finished[0],
        { state: 'open' },
        noInbox,
        facts,
      );
      await new Promise((resolve) => setTimeout(resolve, HELD_MS));
      return 'reopened';
    }).catch(outcome);
    const outcomes = await Promise.all([make, reopen]);
    expect(outcomes.filter((each) => each === 'WIP_LIMIT_REACHED')).toHaveLength(1);
    expect(await inToDo(board)).toBe(2);
    // A refused make took no number: the project numbered the four it holds, one to four.
    const numbers = await cloned.db
      .selectFrom('projects')
      .select('last_item_number')
      .where('id', '=', board.project.id)
      .executeTakeFirstOrThrow();
    expect(numbers.last_item_number).toBe(outcomes.includes('made') ? 4 : 3);
  }, 60_000);

  test('a limit lowered while a card moves in: neither waits on the other in a circle; the move lands before the change, or is refused after it', async () => {
    const board = await aBoardWithOneFreePlace('wip-lowered');
    const move = as(board, async (transaction, context) => {
      await updateWorkItem(
        transaction,
        fixedClock(NOW),
        context,
        noPermissions,
        board.finished[0],
        { status: board.toDo },
        noInbox,
        facts,
      );
      await new Promise((resolve) => setTimeout(resolve, HELD_MS));
      return 'moved';
    }).catch(outcome);
    const lowered = as(board, async (transaction, context) => {
      const [toDo, done] = board.project.statuses;
      if (toDo === undefined || done === undefined) throw new Error('no statuses');
      await replaceProjectStatuses(transaction, fixedClock(NOW), context, board.project.id, {
        statuses: [
          { id: toDo.id, name: toDo.name, category: 'open', wipLimit: 1, wipMode: 'hard' },
          { id: done.id, name: done.name, category: 'done' },
        ],
      });
      return 'lowered';
    }).catch(outcome);
    const outcomes = (await Promise.all([move, lowered])).toSorted();
    // Either order is right; a deadlock's victim or a lock that is never let go is not.
    expect([
      ['lowered', 'moved'],
      ['WIP_LIMIT_REACHED', 'lowered'],
    ]).toContainEqual(outcomes);
    expect(await inToDo(board)).toBe(outcomes.includes('moved') ? 2 : 1);
    const held = await cloned.db
      .selectFrom('project_statuses')
      .select(['wip_limit', 'wip_mode'])
      .where('id', '=', board.toDo)
      .executeTakeFirstOrThrow();
    expect(held).toEqual({ wip_limit: 1, wip_mode: 'hard' });
  }, 60_000);
});
