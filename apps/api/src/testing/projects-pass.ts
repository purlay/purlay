/**
 * One whole pass of a worker of projects as the build starts it, with the build's seams, at a moment a test gives: `repeat-pass.ts` and
 * `reminder-pass.ts` name theirs, for the integration tests and, run as a program, for the browser's.
 */
import { createDatabase, type Executor } from '@purlay/db';
import { assertDemoDatabase } from '../cli/demo-seed';
import { composition } from '../composition';
import { seamsOfModules } from '../module-seams-wiring';
import type { RunningWorker, WorkersDependencies } from '../modules/workers/module-workers';
import type { PushSender } from '../modules/push/sender';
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

export const projectsWorker = (called: string): RunningWorker => {
  const worker = composition.workers.find(
    ({ module, name }) => module === 'projects' && name === called,
  );
  if (worker === undefined) throw new Error(`projects carries no worker "${called}"`);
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
  push?: Pick<PushSender, 'capture' | 'toldInbox'>,
): Omit<Passed, 'failures'> & {
  readonly dependencies: Omit<WorkersDependencies, 'failures' | 'later' | 'seamsFor'> &
    Required<Pick<WorkersDependencies, 'seamsFor'>>;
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
    ...(push === undefined ? {} : { push }),
  });
  const { portsFor, entitledFor } = composition;
  return {
    lines,
    topics,
    dependencies: { database: db, clock, log, bus, portsFor, entitledFor, seamsFor },
  };
};

type PassAt = (
  db: Executor,
  moment: string,
  over?: Partial<Pick<WorkersDependencies, 'elapsed' | 'entitledFor' | 'seamsFor'>>,
) => Promise<Passed>;

/** One whole pass of the loop as the build starts it, with the build's seams, at a moment. */
export const passOf =
  (called: string): PassAt =>
  async (db, moment, over = {}) => {
    const { dependencies, lines, topics } = startedWith(db, moment);
    const failures = await withoutRequest(
      async () => await runOnePass(projectsWorker(called), { ...dependencies, ...over }),
    );
    return { failures, lines, topics };
  };

/** The build's answer to whom projects may act for, cut to one workspace: no other test's rows are touched. */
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

/** The program of a browser test: a pass at the moment it is given, for the workspace it is given, on a scratch database of this machine. */
export const passForOneWorkspace = async (
  called: string,
  [workspaceId, moment]: readonly string[],
): Promise<void> => {
  const url = process.env['DATABASE_URL'];
  if (workspaceId === undefined || moment === undefined || url === undefined)
    throw new Error('usage: DATABASE_URL=… <pass>.ts <workspace id> <moment>');
  // Never a real one: it would do a day's work before the day.
  assertDemoDatabase(url);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(new URL(url).hostname))
    throw new Error('refusing a database that is not on this machine');
  const database = createDatabase({ connectionString: url, poolSize: 2 });
  try {
    const { failures, lines } = await passOf(called)(database, moment, {
      entitledFor: onlyFor(workspaceId),
    });
    if (failures.length > 0) throw new Error(`the pass failed: ${JSON.stringify(lines)}`);
  } finally {
    await database.destroy();
  }
};
