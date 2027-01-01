/**
 * Two writers of a workspace's items met over a lock, for the race tests of projects. No race is left to chance or to a clock: the
 * first writer does all it does and keeps its transaction open until PostgreSQL itself says that the second waits for a lock. A round
 * where the second did not have to wait proved nothing, so `queued` is to be asserted. On a cloned database, because commit order is
 * the behaviour under test and one rolled-back transaction has none (D-46).
 */
import { sql, type ClonedDatabase, type Transaction } from '@purlay/db';
import { AppError } from '../platform/errors';
import { withoutRequest } from '../platform/logging';
import type { NotificationSink } from '../platform/ports/notification-sink';
import type { WorkspaceContext } from '../platform/tenancy';
import { atomicallyOn } from '../platform/transactions';
import { memberAtWork } from './at-work';
import { person, type World } from './trash-world';

/** For a race in which nobody is assigned and nothing is finished, so nobody is told. */
export const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned here')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.reject(new Error('nobody is told here')),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

/** Called by a writer once it has written: comes back when the other one waits for what it holds. */
type Hold = () => Promise<void>;
export type RacingWriter = (hold?: Hold) => Promise<string>;

/**
 * One transaction of the owner's: what `write` answers, or the code it was refused with, or the error it failed with. It is the
 * service itself: no request of the setting up is behind it.
 */
export const racingWriter =
  (
    cloned: ClonedDatabase,
    world: World,
    write: (transaction: Transaction, context: WorkspaceContext) => Promise<string>,
  ): RacingWriter =>
  async (hold) =>
    await withoutRequest(
      async () =>
        await atomicallyOn(cloned.db)(async (transaction) => {
          const { userId } = person(world, 'oz');
          const context = await memberAtWork(transaction, userId, world.workspaceId);
          const answer = await write(transaction, context);
          await hold?.();
          return answer;
        }),
    ).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

/** Only a test that is broken gets here: a writer that neither waits nor ends. */
const GIVE_UP_AFTER_MS = 10_000;

/** True once a writer waits for a lock; false when `second` ended without having had to. Asked on a connection of its own. */
export const comesToWait = async (
  cloned: ClonedDatabase,
  second: Promise<string>,
): Promise<boolean> =>
  await cloned.withFreshPool(async (watcher) => {
    const ending = { ended: false };
    const ends = second.then(() => {
      ending.ended = true;
    });
    const deadline = performance.now() + GIVE_UP_AFTER_MS;
    while (performance.now() < deadline) {
      const { rows } = await sql<{ waiting: boolean }>`
        select exists (select from pg_stat_activity
                        where datname = current_database() and wait_event_type = 'Lock') as waiting`.execute(
        watcher,
      );
      if (rows[0]?.waiting === true) return true;
      if (ending.ended) {
        await ends;
        return false;
      }
    }
    throw new Error('the second writer neither waits for a lock nor ends');
  });

/**
 * What `writer` holds of these rows by the time it has to wait for `behind`, which somebody else holds: the locks it took before
 * that one, in its own order. Then lets it go on, and answers how it ended too.
 */
export const heldBehind = async (
  cloned: ClonedDatabase,
  writer: RacingWriter,
  behind: { readonly table: 'projects' | 'work_items'; readonly id: string },
  rows: readonly string[],
): Promise<{ readonly held: readonly string[]; readonly ended: string }> => {
  const released = Promise.withResolvers<undefined>();
  const taken = Promise.withResolvers<undefined>();
  const holder = cloned.db.transaction().execute(async (transaction) => {
    await transaction
      .selectFrom(behind.table)
      .select('id')
      .where('id', '=', behind.id)
      .forUpdate()
      .execute();
    taken.resolve(undefined);
    await released.promise;
  });
  await taken.promise;
  const writing = writer();
  try {
    if (!(await comesToWait(cloned, writing))) throw new Error('the writer did not have to wait');
    const free = await cloned.db
      .selectFrom('work_items')
      .select('id')
      .where('id', 'in', rows)
      .forUpdate()
      .skipLocked()
      .execute();
    const loose = new Set(free.map(({ id }) => id));
    const held = rows.filter((id) => !loose.has(id) && id !== behind.id);
    released.resolve(undefined);
    return { held, ended: await writing };
  } finally {
    released.resolve(undefined);
    await holder;
  }
};

interface Met {
  /** The second writer had to wait: the two did meet. */
  readonly queued: boolean;
  readonly first: string;
  readonly second: string;
}

/** `first` up to its commit; then `second` started and waiting; then both to their ends. */
export const inTurn = async (
  cloned: ClonedDatabase,
  first: RacingWriter,
  second: RacingWriter,
): Promise<Met> => {
  const holding = Promise.withResolvers<undefined>();
  const arriving = holding.promise.then(async () => await second());
  let queued = false;
  const running = first(async () => {
    holding.resolve(undefined);
    queued = await comesToWait(cloned, arriving);
  }).finally(() => {
    // A first that was refused before it held anything lets the second go too.
    holding.resolve(undefined);
  });
  const [one, two] = await Promise.all([running, arriving]);
  return { queued, first: one, second: two };
};
