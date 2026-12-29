/**
 * A project's recorded week under writers that really commit (dashboard v1.7 §1.2, D-375, `events.ts`): two writers of one
 * project take turns at its log (`lockLog`, `lock-order.ts` level 5), and the second reads the first's committed line and the
 * first's committed item, so a line is neither repeated nor skipped; and the log, taken last and by id, adds no circle to the
 * order the rows are taken in. That needs READ COMMITTED: each statement after the lock sees what committed before it.
 *
 * The window is held open as it would be by a slow writer: a third transaction holds the project's log for a moment, so both
 * writers have written their rows and wait at the log together when it is let go, the interleaving where each has the other's
 * change uncommitted. On a cloned database, because commit order is the behaviour under test and the harness's one rolled-back
 * transaction has none (D-46).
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
import type { ProjectDetail } from '@purlay/types';
import { fixedClock, type Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { checkDates } from '../events';
import { projectsModule } from '../module';
import { createProject, deleteProject, updateProject } from '../projects';
import { createWorkItem, updateWorkItem } from '../work-items';

/** Nobody is assigned here, so nobody is told: a sink that is never asked. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned in this test')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

const facts: FactPublisher = () => Promise.resolve();
const permissions = permissionTable(projectsModule.manifest.permissions);

const DAY_MS = 86_400_000;
/** Before the shared clock's day (2026-09-09): a project due then is late. */
const PAST_DUE = '2026-09-01';
/** Eleven days after the shared clock's: on track at first, out of every window, and passed two weeks later. */
const LATER_DUE = '2026-09-20';

let tick = 0;
/** Each call a little later than the last, from `start`, so ids and moments sort in the order things were done. */
const clockFrom = (start: Date) => (): Clock => fixedClock(new Date(start.getTime() + (tick += 5)));
const now = clockFrom(NOW);
const twoWeeksOn = clockFrom(new Date(NOW.getTime() + 14 * DAY_MS));

/** How long the third transaction holds the log: long enough that both writers have written their rows and wait at it. */
const HOLD_MS = 250;
const ROUNDS = 6;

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

interface Owner {
  readonly workspaceId: string;
  readonly userId: string;
}

/** A workspace of its own for each test, so the date check judges only that test's projects. */
const anOwner = async (): Promise<Owner> => {
  const owner = await aUserRow(cloned.db, 'evlog');
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug('evlog') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: owner.userId, role: 'owner' })
    .execute();
  return { workspaceId: workspace.id, userId: owner.userId };
};

/** One committed transaction as the owner: `done`, or the code it was refused with, or the error it failed with. */
const asOwner = async (
  owner: Owner,
  done: string,
  write: (transaction: Transaction, context: WorkspaceContext) => Promise<unknown>,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, owner.userId, owner.workspaceId);
    await write(transaction, context);
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

interface Made {
  readonly project: ProjectDetail;
  readonly items: readonly string[];
}

/** A project due `dueOn` with `count` open items, made and committed before the race. */
const aProject = async (owner: Owner, dueOn: string, count = 2): Promise<Made> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, owner.userId, owner.workspaceId);
    const project = await createProject(transaction, now(), context, {
      templateId: 'simple-list',
      name: 'Kayıt',
      dueOn,
    });
    const items: string[] = [];
    for (let index = 0; index < count; index += 1) {
      const made = await createWorkItem(
        transaction,
        now(),
        context,
        permissions,
        { title: `İş ${String(index)}`, projectId: project.id },
        noInbox,
      );
      items.push(made.item.id);
    }
    return { project, items };
  });

const statusOf = (project: ProjectDetail, category: 'open' | 'done'): string => {
  const status = project.statuses.find((each) => each.category === category);
  if (status === undefined) throw new Error(`no ${category} status`);
  return status.id;
};

/** A line as the race compares it. */
interface Line {
  readonly id: string;
  readonly kind: string;
  readonly from_health: string | null;
  readonly to_health: string | null;
}

const linesOf = async (projectId: string): Promise<readonly Line[]> =>
  await cloned.db
    .selectFrom('project_events')
    .select(['id', 'kind', 'from_health', 'to_health'])
    .where('project_id', '=', projectId)
    .orderBy('id')
    .execute();

/** The lines written since `before` was read, without their ids: the order two racers commit in is not the test's. */
const linesSince = async (
  projectId: string,
  before: readonly Line[],
): Promise<readonly Omit<Line, 'id'>[]> => {
  const seen = new Set(before.map((line) => line.id));
  return (await linesOf(projectId))
    .filter((line) => !seen.has(line.id))
    .map(({ kind, from_health, to_health }) => ({ kind, from_health, to_health }));
};

const lastHealth = async (projectId: string): Promise<string | null> =>
  (await linesOf(projectId)).findLast((line) => line.to_health !== null)?.to_health ?? null;

/**
 * Holds the project's log, as `lockLog` takes it, while `racers` start; lets it go after `HOLD_MS`, by then both wait at it.
 * Answers what each racer settled as.
 */
const throughHeldLog = async (
  projectId: string,
  racers: readonly (() => Promise<string>)[],
): Promise<readonly string[]> => {
  let running: Promise<readonly string[]> = Promise.resolve([]);
  await atomicallyOn(cloned.db)(async (transaction) => {
    await transaction
      .selectNoFrom((eb) =>
        eb
          .fn('pg_advisory_xact_lock', [
            eb.fn('hashtextextended', [eb.val(`project_events:${projectId}`), eb.lit(0)]),
          ])
          .as('locked'),
      )
      .execute();
    running = Promise.all(racers.map((racer) => racer()));
    await pause(HOLD_MS);
  });
  return await running;
};

const setStatus =
  (owner: Owner, made: Made, index: number, category: 'open' | 'done', at: () => Clock) =>
  (): Promise<string> =>
    asOwner(owner, 'changed', async (transaction, context) => {
      const itemId = made.items[index];
      if (itemId === undefined) throw new Error(`no item ${String(index)}`);
      await updateWorkItem(
        transaction,
        at(),
        context,
        permissions,
        itemId,
        { status: statusOf(made.project, category) },
        noInbox,
        facts,
      );
    });

const dateCheck = (owner: Owner) => (): Promise<string> =>
  asOwner(owner, 'checked', async (transaction) => {
    await checkDates(transaction, twoWeeksOn(), owner.workspaceId);
  });

/** A project whose last recorded health is on track and whose due date passes within two weeks: due in the past, then moved. */
const anOnTrackProject = async (owner: Owner): Promise<Made> => {
  const made = await aProject(owner, PAST_DUE);
  expect(
    await asOwner(owner, 'moved', async (transaction, context) => {
      await updateProject(transaction, now(), context, permissions, noInbox, made.project.id, {
        dueOn: LATER_DUE,
      });
    }),
  ).toBe('moved');
  expect(await lastHealth(made.project.id)).toBe('on_track');
  return made;
};

describe('integration: a project log written by transactions that commit', () => {
  test('a write transaction runs READ COMMITTED, so a statement after the log lock sees what committed before it', async () => {
    const level = await atomicallyOn(cloned.db)(
      async (transaction) =>
        await transaction
          .selectNoFrom((eb) =>
            eb.fn<string>('current_setting', [eb.val('transaction_isolation')]).as('level'),
          )
          .executeTakeFirstOrThrow(),
    );
    expect(level.level).toBe('read committed');
  });

  test(`two status changes in one project at once write the one line the two make, in ${String(ROUNDS)} races`, async () => {
    const owner = await anOwner();
    for (let round = 0; round < ROUNDS; round += 1) {
      // Due in the past with both items open: late, and nothing recorded yet (no work to late is a first item's baseline).
      const made = await aProject(owner, PAST_DUE);
      const before = await linesOf(made.project.id);

      // Each closes one: whichever is second sees both done and finishes the project; the first sees it still late.
      const closed = await throughHeldLog(made.project.id, [
        setStatus(owner, made, 0, 'done', now),
        setStatus(owner, made, 1, 'done', now),
      ]);
      expect({ round, closed }).toEqual({ round, closed: ['changed', 'changed'] });
      const finished = await linesOf(made.project.id);
      expect({ round, lines: await linesSince(made.project.id, before) }).toEqual({
        round,
        lines: [{ kind: 'finished', from_health: 'late', to_health: 'done' }],
      });

      // Each reopens one: the first reopens the project, the second reads that line and has nothing more to say.
      const reopened = await throughHeldLog(made.project.id, [
        setStatus(owner, made, 0, 'open', now),
        setStatus(owner, made, 1, 'open', now),
      ]);
      expect({ round, reopened }).toEqual({ round, reopened: ['changed', 'changed'] });
      expect({ round, lines: await linesSince(made.project.id, finished) }).toEqual({
        round,
        lines: [{ kind: 'reopened', from_health: 'done', to_health: 'late' }],
      });
    }
  }, 120_000);

  test(`the date check beside a user's change writes the move to late once, whoever is second, in ${String(ROUNDS)} races`, async () => {
    const owner = await anOwner();
    for (let round = 0; round < ROUNDS; round += 1) {
      const made = await anOnTrackProject(owner);
      const before = await linesOf(made.project.id);
      // Two weeks on, the due date has passed: the check sees on track to late; so does a user closing one of the two items.
      const settled = await throughHeldLog(made.project.id, [
        dateCheck(owner),
        setStatus(owner, made, 0, 'done', twoWeeksOn),
      ]);
      expect({ round, settled }).toEqual({ round, settled: ['checked', 'changed'] });
      expect({ round, lines: await linesSince(made.project.id, before) }).toEqual({
        round,
        lines: [{ kind: 'health_changed', from_health: 'on_track', to_health: 'late' }],
      });
    }
  }, 120_000);

  test(`a restore beside the date check writes the late it finds once, as the restore's, in ${String(ROUNDS)} races`, async () => {
    const owner = await anOwner();
    const archive = (made: Made, archived: boolean, at: () => Clock) => (): Promise<string> =>
      asOwner(owner, archived ? 'archived' : 'restored', async (transaction, context) => {
        await updateProject(transaction, at(), context, permissions, noInbox, made.project.id, {
          archived,
        });
      });
    for (let round = 0; round < ROUNDS; round += 1) {
      const made = await anOnTrackProject(owner);
      expect(await archive(made, true, now)()).toBe('archived');
      const before = await linesOf(made.project.id);
      // Two weeks on, its due date passed while it was archived: the restore finds it late, the check may find it restored.
      const settled = await throughHeldLog(made.project.id, [
        archive(made, false, twoWeeksOn),
        dateCheck(owner),
      ]);
      expect({ round, settled }).toEqual({ round, settled: ['restored', 'checked'] });
      expect({ round, lines: await linesSince(made.project.id, before) }).toEqual({
        round,
        lines: [
          { kind: 'restored', from_health: null, to_health: null },
          { kind: 'health_changed', from_health: 'on_track', to_health: 'late' },
        ],
      });
    }
  }, 120_000);

  test(`two opposite moves between two projects at once take turns, in ${String(ROUNDS)} races`, async () => {
    const owner = await anOwner();
    for (let round = 0; round < ROUNDS; round += 1) {
      const one = await aProject(owner, LATER_DUE);
      const two = await aProject(owner, LATER_DUE);
      const move = (from: Made, to: Made) => (): Promise<string> =>
        asOwner(owner, 'moved', async (transaction, context) => {
          const itemId = from.items[0];
          if (itemId === undefined) throw new Error('no item');
          await updateWorkItem(
            transaction,
            now(),
            context,
            permissions,
            itemId,
            { projectId: to.project.id },
            noInbox,
            facts,
          );
        });
      const moved = await Promise.all([move(one, two)(), move(two, one)()]);
      expect({ round, moved }).toEqual({ round, moved: ['moved', 'moved'] });
    }
  }, 120_000);

  test(`a move between two projects beside the date check, which takes both logs by id, meets no deadlock, in ${String(ROUNDS)} races`, async () => {
    const owner = await anOwner();
    for (let round = 0; round < ROUNDS; round += 1) {
      const [low, high] = (
        await Promise.all([anOnTrackProject(owner), anOnTrackProject(owner)])
      ).toSorted((a, b) => a.project.id.localeCompare(b.project.id));
      if (low === undefined || high === undefined) throw new Error('two projects');
      const before = [await linesOf(low.project.id), await linesOf(high.project.id)] as const;
      // The move takes the higher project's item to the lower one, while the check judges both, lower first.
      const moving = (): Promise<string> =>
        asOwner(owner, 'moved', async (transaction, context) => {
          const itemId = high.items[round % 2];
          if (itemId === undefined) throw new Error('no item');
          await updateWorkItem(
            transaction,
            twoWeeksOn(),
            context,
            permissions,
            itemId,
            { projectId: low.project.id },
            noInbox,
            facts,
          );
        });
      const settled =
        round % 2 === 0
          ? await Promise.all([moving(), dateCheck(owner)()])
          : (await Promise.all([dateCheck(owner)(), moving()])).toReversed();
      expect({ round, settled }).toEqual({ round, settled: ['moved', 'checked'] });
      // Both projects went late once, whichever of the two recorded it.
      const late = [{ kind: 'health_changed', from_health: 'on_track', to_health: 'late' }];
      expect({ round, low: await linesSince(low.project.id, before[0]) }).toEqual({
        round,
        low: late,
      });
      expect({ round, high: await linesSince(high.project.id, before[1]) }).toEqual({
        round,
        high: late,
      });
    }
  }, 120_000);

  test(`a project deleted while one of its items changes status, waiting at the log, meets no deadlock, in ${String(ROUNDS)} races`, async () => {
    const owner = await anOwner();
    for (let round = 0; round < ROUNDS; round += 1) {
      const made = await aProject(owner, PAST_DUE);
      const deleting = (): Promise<string> =>
        asOwner(owner, 'deleted', async (transaction, context) => {
          await deleteProject(transaction, now(), context, permissions, made.project.id);
        });
      // The change holds its item and waits at the log; the delete asks for the item meanwhile. In odd rounds the delete is
      // first and the change finds its item gone.
      const settled =
        round % 2 === 0
          ? await throughHeldLog(made.project.id, [
              setStatus(owner, made, 0, 'done', now),
              (): Promise<string> => pause(HOLD_MS / 2).then(deleting),
            ])
          : await Promise.all([
              pause(HOLD_MS / 5).then(setStatus(owner, made, 0, 'done', now)),
              deleting(),
            ]);
      expect({ round, settled }).toEqual({
        round,
        settled: [expect.stringMatching(/^(?:changed|WORK_ITEM_NOT_FOUND)$/) as string, 'deleted'],
      });
      // A line goes with its project.
      expect({ round, lines: await linesOf(made.project.id) }).toEqual({ round, lines: [] });
    }
  }, 120_000);
});
