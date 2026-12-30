/**
 * One whole pass of `make:repeats` (D-521) as the build starts it, with the build's seams, at a moment a test gives. An integration
 * test has it from here through `passAt`; a browser test runs this file against its server's scratch database, for one workspace:
 *
 *     DATABASE_URL=… bun run apps/api/src/testing/repeat-pass.ts <workspace id> <moment>
 */
import { createDatabase, type Executor } from '@purlay/db';
import { assertDemoDatabase } from '../cli/demo-seed';
import { composition } from '../composition';
import { seamsOfModules } from '../module-seams-wiring';
import type { RunningWorker, WorkersDependencies } from '../modules/workers/module-workers';
import { fixedClock } from '../platform/clock';
import { ENTITLED_PAGE_SIZE, type EntitledFor } from '../platform/entitled-workspaces';
import type { EventBus } from '../platform/events';
import { withoutRequest } from '../platform/logging';
import { createMetricsRegistry } from '../platform/metrics';
import type { WorkspaceScope } from '../platform/ports/record-ref';
import { aRecordingLogger } from './doubles';
import { runOnePass } from './worker-pass';

const registry = createMetricsRegistry();
const metrics = {
  outboxDropped: registry.counter('rw_dropped', 'rw_dropped', ['module', 'fact']),
  outboxRefused: registry.counter('rw_refused', 'rw_refused', ['module', 'fact']),
  inboxEntries: registry.counter('rw_entries', 'rw_entries', ['module', 'kind']),
  inboxCollapsed: registry.counter('rw_collapsed', 'rw_collapsed', ['module', 'kind']),
};

export const makeRepeats = (): RunningWorker => {
  const worker = composition.workers.find(
    ({ module, name }) => module === 'projects' && name === 'make:repeats',
  );
  if (worker === undefined) throw new Error('the build carries no worker for what repeats');
  return worker;
};

/** What a pass left besides its rows. */
export interface Passed {
  /** What it counted as failed. */
  readonly failures: readonly unknown[];
  readonly lines: readonly Record<string, unknown>[];
  /** The topics it published on: whose tabs were told. */
  readonly topics: readonly string[];
}

/** What the build starts the loop with, its seams included, at a moment, and what the loop writes and publishes. */
export const startedWith = (
  db: Executor,
  moment: string,
): Omit<Passed, 'failures'> & {
  readonly dependencies: Omit<WorkersDependencies, 'failures' | 'later'>;
} => {
  const { log, lines } = aRecordingLogger();
  const topics: string[] = [];
  const bus: EventBus = {
    publish: (topic) => {
      topics.push(topic);
      return Promise.resolve();
    },
    subscribe: () => true,
    unsubscribe: () => undefined,
    forget: () => undefined,
  };
  const clock = fixedClock(new Date(moment));
  const seamsFor = seamsOfModules({
    composition,
    clock,
    bus,
    log,
    metrics,
    outboxPendingMax: 1000,
    deliveriesPerMinuteMax: null,
  });
  const { portsFor, entitledFor } = composition;
  return {
    lines,
    topics,
    dependencies: { database: db, clock, log, bus, portsFor, entitledFor, seamsFor },
  };
};

/** One whole pass of the loop as the build starts it, with the build's seams, at a moment. */
export const passAt = async (
  db: Executor,
  moment: string,
  over: Partial<Pick<WorkersDependencies, 'elapsed' | 'entitledFor'>> = {},
): Promise<Passed> => {
  const { dependencies, lines, topics } = startedWith(db, moment);
  const failures = await withoutRequest(
    async () => await runOnePass(makeRepeats(), { ...dependencies, ...over }),
  );
  return { failures, lines, topics };
};

/** The build's answer to whom projects may act for, cut to one workspace: no other test's repeats are made. */
const onlyFor =
  (workspaceId: string): EntitledFor =>
  (module, database) => {
    const entitled = composition.entitledFor(module, database);
    const itself = async (after?: string): Promise<readonly WorkspaceScope[]> => {
      const page = await entitled.turns(after, ENTITLED_PAGE_SIZE);
      const last = page.at(-1);
      const own = page.filter((turn) => turn.workspaceId === workspaceId);
      return own.length > 0 || last === undefined ? own : await itself(last.workspaceId);
    };
    return { ...entitled, turns: async (after) => (after === undefined ? await itself() : []) };
  };

if (import.meta.main) {
  const [workspaceId, moment] = Bun.argv.slice(2);
  const url = process.env['DATABASE_URL'];
  if (workspaceId === undefined || moment === undefined || url === undefined)
    throw new Error('usage: DATABASE_URL=… repeat-pass.ts <workspace id> <moment>');
  // Never a real one: it would make a day's items before the day.
  assertDemoDatabase(url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))
    throw new Error('refusing a database that is not on this machine');
  const database = createDatabase({ connectionString: url, poolSize: 2 });
  try {
    const { failures, lines } = await passAt(database, moment, {
      entitledFor: onlyFor(workspaceId),
    });
    if (failures.length > 0) throw new Error(`the pass failed: ${JSON.stringify(lines)}`);
  } finally {
    await database.destroy();
  }
}
