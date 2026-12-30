/**
 * When a visit of the worker of reminders ends before all is told (D-522, `item-reminder-tell.ts`): after a batch where the pass is to end,
 * and at once where no other batch would fare better. What each batch writes is the worker's own test's (`http/item-reminder-worker`).
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  DatabaseUnavailableError,
  closeIntegrationDatabase,
  withRollback,
  type Transaction,
} from '@purlay/db';
import { fixedClock } from '../../platform/clock';
import { noEntitledWorkspaces } from '../../platform/entitled-workspaces';
import { aRecordingLogger } from '../../testing/doubles';
import { aProjectWorld } from '../../testing/projects-volume';
import { remindedOfEach } from '../../testing/reminder-world';
import { tellDueReminders } from './item-reminder-tell';

afterAll(closeIntegrationDatabase);

const AFTER_ALL = new Date('2030-01-01T12:00:00Z');

type Visit = Parameters<typeof tellDueReminders>[1];

interface Ended {
  /** How many transactions were begun, one a batch. */
  readonly begun: number;
  readonly counted: number;
  readonly lines: number;
  readonly threw: unknown;
}

/** A visit to a workspace with some seven hundred due, whose every transaction does `each` in place of telling. */
const visited = async (each: () => void, over: Partial<Visit> = {}): Promise<Ended> => {
  let ended: Ended | undefined;
  await withRollback(async (db: Transaction) => {
    const world = await aProjectWorld(db, { stages: 5, tasks: 6, subTasks: 10 });
    await remindedOfEach(db, world, 2);
    let begun = 0;
    let counted = 0;
    const { log, lines } = aRecordingLogger();
    const threw = await tellDueReminders(
      { workspaceId: world.workspaceId, modules: null },
      {
        database: db,
        clock: fixedClock(AFTER_ALL),
        entitled: noEntitledWorkspaces,
        log,
        signal: undefined,
        stopping: () => false,
        countFailure: () => {
          counted += 1;
        },
        inWorkspace: () => {
          begun += 1;
          each();
          return Promise.resolve(undefined as never);
        },
        ...over,
      },
    ).then(
      () => undefined,
      (error: unknown) => error,
    );
    ended = { begun, counted, lines: lines.length, threw };
  });
  if (ended === undefined) throw new Error('the visit was not made');
  return ended;
};

describe('integration: a visit that ends before all is told (D-522)', () => {
  test('a batch after the other to the last; where the pass is to end, no further one is begun', async () => {
    const whole = await visited(() => undefined);
    expect(whole.begun).toBeGreaterThan(1);
    let asked = 0;
    const stopped = await visited(() => undefined, { stopping: () => (asked += 1) > 1 });
    expect(stopped).toEqual({ begun: 1, counted: 0, lines: 0, threw: undefined });
  });

  test('a database that is away is asked once, not once for each reminder, and is the pass’s failure to say', async () => {
    const away = new DatabaseUnavailableError('away');
    const ended = await visited(() => {
      throw away;
    });
    expect(ended).toEqual({ begun: 1, counted: 0, lines: 0, threw: away });
  });

  test('past its deadline it begins nothing more, and what the cut raised is no reminder’s failure', async () => {
    const deadline = new AbortController();
    const reason = new Error('the deadline');
    const ended = await visited(
      () => {
        deadline.abort(reason);
        throw new Error('canceling statement');
      },
      { signal: deadline.signal },
    );
    expect(ended).toEqual({ begun: 1, counted: 0, lines: 0, threw: reason });
  });
});
