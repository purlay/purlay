/**
 * A module's background loop runs as a module's scheduled job does (`MODULES.md` §7, §9, D-274): through the share of the
 * pool its module declared, against a deadline its manifest gives, with an error boundary that is the iteration's alone.
 *
 * A module that needs something done on a timer inside the API process — chat's scheduled messages and reminders are the
 * two there are — declares it as a worker on its slot (`BundledModule.workers`: a name, an interval and the work) and the
 * composition hands the workers of the modules this process runs to `startWorkers`. The work is given the module's leased
 * database as its only handle, so a worker can take no more of the pool than a request of its module, and past the
 * deadline its signal aborts, the lease cancels the statement running and refuses the next. A throw or a missed deadline
 * is logged with the module, counted and left behind: the next iteration comes at its interval, and the process goes on.
 * In a loop written per workspace a throw is that workspace's alone: it is logged and counted, and the walk goes on.
 */
import type { EntitlementPolicy } from '../../platform/module-kit/entitlement';
import type { Executor } from '@purlay/db';
import type { Clock } from '../../platform/clock';
import type { WorkspaceAccessLifetime } from '../../platform/workspace-access-facts';
import type { EventBus } from '../../platform/events';
import { withinRequest, type Logger } from '../../platform/logging';
import type { ModuleManifest } from '../../platform/module-kit/manifest';
import type { Counter } from '../../platform/metrics';
import { withDeadline } from '../../platform/request-deadline';
import {
  eachEntitled,
  markPerWorkspace,
  noEntitledWorkspaces,
  type EntitledFor,
  type EntitledWorkspaces,
} from '../../platform/entitled-workspaces';
import type { WorkspaceScope } from '../../platform/ports/record-ref';
import {
  inWorkspace,
  noSeams,
  type ModuleSeams,
  type WorkspaceSeam,
} from '../../platform/ports/module-seams';
import type { Transaction } from '@purlay/db';
import { noPorts, type ModulePorts, type PortsFor } from '../../platform/ports/module-ports';
import type { OutboxCounters } from '../../platform/outbox-drain';
import type { PushSender } from '../push/sender';

/**
 * Past a delivery's batch on a busy instance and a few intervals of the loops there are, and under the pool's thirty-second
 * statement limit twice over: an iteration that hangs holds only its own worker, and the next is tried after this.
 */
export const DEFAULT_WORKER_DEADLINE_MS = 60_000;

/**
 * The part of its deadline after which an iteration starts on nothing further (`stopping`). What it was doing has the rest to end in,
 * so a day with more work than one iteration holds is no failure; the next one goes on where this one ended.
 */
export const ITERATION_SHARE_OF_DEADLINE = 0.75;

/** The interval a worker may declare: not tighter than a second, so a loop is never a busy one, and an hour at the longest. */
const WORKER_INTERVAL_MS_MIN = 1_000;
const WORKER_INTERVAL_MS_MAX = 3_600_000;

/**
 * Lines a pass writes about workspaces that failed, one each; the rest are one line with their number. A fault of all of them
 * (a bug, the database gone) would otherwise write one for each workspace at every interval.
 */
export const FAILED_VISIT_LINES_MAX = 5;

/** What the work of a worker is given: the process's own handles and the module's share of the connections. */
export interface WorkerContext {
  /** The module's lease of the pool: the work opens no connection of its own. */
  readonly database: Executor;
  readonly clock: Clock;
  readonly sessionLifetime?: () => WorkspaceAccessLifetime;
  /** Names the module and the worker on every line. */
  readonly log: Logger;
  readonly bus: EventBus;
  /** Aborts when the iteration's deadline passes; none for a module that declared `none`. */
  readonly signal?: AbortSignal | undefined;
  /**
   * Whether to start on nothing further: the process is stopping its workers, or most of the iteration's deadline has gone
   * (`ITERATION_SHARE_OF_DEADLINE`). A walk asks it before each workspace, and a visit of many steps before each step.
   */
  readonly stopping: () => boolean;
  /** Counts a part of the iteration that failed while the rest goes on, in `purlay_worker_failures_total`. */
  readonly countFailure: () => void;
  /** The ports of what the module `uses`, reading through `database`: ask them for each workspace the work touches (D-283 §3). */
  readonly ports: ModulePorts;
  /** The module's seams, for the framework's own consumer worker; a module's visit uses `inWorkspace`. */
  readonly seams: ModuleSeams;
  /**
   * Runs `work` in one transaction of the module's database for the workspace of a `turn` the framework handed to the visit, with
   * the module's `notify` and `publishFact` over it: the notice and the fact are committed with what `work` writes or not at all,
   * and the notices are announced after the commit (D-286). The kinds and facts must be the module's own.
   */
  readonly inWorkspace: <T>(
    turn: WorkspaceScope,
    work: (transaction: Transaction, seam: WorkspaceSeam) => Promise<T>,
  ) => Promise<T | undefined>;
  /** The workspaces the module may act for now (D-289): for a loop that acts for workspaces, `perWorkspaceWorker` walks them. */
  readonly entitled: EntitledWorkspaces;
  /** Where the process has Web Push on. */
  readonly push?: PushSender;
  /** What the outbox worker of a module counts into, where the process records metrics. */
  readonly outbox?: OutboxCounters;
}

/** One iteration of a worker. A throw is the iteration's failure and nothing more. */
export type WorkerWork = (context: WorkerContext) => Promise<void>;

/**
 * The work of a loop that acts for workspaces, written for one: `visit` is called for each workspace the module may act for
 * when the iteration reaches it, with the modules that workspace may use (so `ports.of(turn)` is right for it), and for no other.
 * A module that is a grant may declare no other kind of worker (`unguardedWorkProblem`, D-289).
 *
 * A visit that throws is logged with its workspace and counted, and the next workspace is visited: one cannot keep the others
 * from their turn. Only the iteration's deadline and the process's stop end the walk early, and what a visit throws once the
 * deadline has passed is the deadline's, not the workspace's.
 *
 * An iteration that was ended early is gone on with: the next begins after the last workspace this one visited, kept in the process,
 * so the last ones have their turn however long the first ones take, and one that takes a whole iteration does so only in its turn.
 */
export const perWorkspaceWorker = (
  visit: (turn: WorkspaceScope, context: WorkerContext) => Promise<void>,
): WorkerWork => {
  /** The workspace the last iteration ended at, where it did not reach them all. */
  let endedAt: string | undefined;
  return markPerWorkspace(async (context) => {
    const { entitled, log, signal, stopping, countFailure } = context;
    const from = endedAt;
    let failed = 0;
    let reachedAll = false;
    try {
      await eachEntitled(
        entitled,
        async (turn) => {
          signal?.throwIfAborted();
          endedAt = turn.workspaceId;
          try {
            await visit(turn, context);
          } catch (error) {
            signal?.throwIfAborted();
            failed += 1;
            countFailure();
            if (failed <= FAILED_VISIT_LINES_MAX) {
              log.error('worker failed for a workspace; going on with the next', {
                workspaceId: turn.workspaceId,
                err: error,
              });
            }
          }
        },
        stopping,
        from,
      );
      reachedAll = !stopping();
    } finally {
      if (reachedAll) endedAt = undefined;
      // Also when the walk was cut off: the number is all that says how many of them it was.
      if (failed > FAILED_VISIT_LINES_MAX) {
        log.error('worker failed for more workspaces than it names', {
          failedWorkspaces: failed,
          unnamed: failed - FAILED_VISIT_LINES_MAX,
        });
      }
    }
  });
};

/** What a module declares: the work, how often it is done and the name its lines and its counter carry. */
export interface ModuleWorker {
  /** Like a job's: lowercase words with colons, as `deliver:scheduled`. The module's alone. */
  readonly name: string;
  /** Between the end of one iteration and the start of the next: iterations of a worker never overlap. */
  readonly intervalMs: number;
  readonly work: WorkerWork;
}

/** A worker of a module this process runs, with the deadline its module's manifest gives. */
export interface RunningWorker extends ModuleWorker {
  readonly module: string;
  /** `undefined` for a module that declared `none`. */
  readonly deadlineMs: number | undefined;
}

/** The deadline of a module's workers in milliseconds, `undefined` for one that declared `none`. */
export const workerDeadlinesOf = (
  manifests: readonly Pick<ModuleManifest, 'id' | 'workerDeadline'>[],
): ((moduleId: string) => number | undefined) => {
  const byModule = new Map(
    manifests.map(({ id, workerDeadline }) => [
      id,
      workerDeadline === undefined
        ? DEFAULT_WORKER_DEADLINE_MS
        : 'ms' in workerDeadline
          ? workerDeadline.ms
          : undefined,
    ]),
  );
  return (moduleId) => byModule.get(moduleId);
};

const WORKER_NAME = /^[a-z][a-z0-9]*(?::[a-z][a-z0-9-]*)*$/;

/** What is wrong with the workers a module supplies, or `undefined` when each is named and timed as a worker may be. */
export const workerProblem = (
  module: string,
  workers: readonly Pick<ModuleWorker, 'name' | 'intervalMs'>[],
): string | undefined => {
  const seen = new Set<string>();
  for (const { name, intervalMs } of workers) {
    if (!WORKER_NAME.test(name)) {
      return `"${module}" has a worker called "${name}", which is not a name like "deliver:scheduled"`;
    }
    if (seen.has(name)) return `"${module}" has two workers called "${name}"`;
    seen.add(name);
    if (
      !Number.isInteger(intervalMs) ||
      intervalMs < WORKER_INTERVAL_MS_MIN ||
      intervalMs > WORKER_INTERVAL_MS_MAX
    ) {
      return `"${module}" has the worker "${name}" run every ${String(intervalMs)} ms: it needs a whole number from ${String(WORKER_INTERVAL_MS_MIN)} to ${String(WORKER_INTERVAL_MS_MAX)}`;
    }
  }
  return undefined;
};

/** An iteration that went past its deadline: the work was cancelled and the iteration is counted as failed. */
class WorkerDeadlineError extends Error {
  constructor(worker: string, module: string, ms: number) {
    super(
      `The worker "${worker}" of the ${module} module ran past its deadline of ${String(ms)} ms and was stopped.`,
    );
    this.name = 'WorkerDeadlineError';
  }
}

/** Calls `callback` after `milliseconds` and returns what cancels the call: the clock of a loop, a test's to drive. */
export type Later = (callback: () => void, milliseconds: number) => () => void;

const timeoutLater: Later = (callback, milliseconds) => {
  const timer = setTimeout(callback, milliseconds);
  return (): void => {
    clearTimeout(timer);
  };
};

export interface WorkersDependencies {
  /** Already leased: every connection the work takes is asked of its module's share (`leasingExecutor`). */
  readonly database: Executor;
  readonly clock: Clock;
  readonly sessionLifetime?: () => WorkspaceAccessLifetime;
  readonly log: Logger;
  readonly bus: EventBus;
  readonly push?: PushSender;
  readonly outbox?: OutboxCounters;
  /** The composition's `portsFor`; left out, a worker has no ports. */
  readonly portsFor?: PortsFor;
  /**
   * How an iteration reads a workspace's grants (D-289), as a request does; left out, it is judged by no grant. A scheduled
   * message that refers to a work item is held to the workspace's grant of projects by it at its delivery (D-391).
   */
  readonly entitlements?: EntitlementPolicy;
  /** What binds a module's `notify` and `publishFact`; left out, a worker's seams refuse every call. */
  readonly seamsFor?: (module: string) => ModuleSeams;
  /** The composition's `entitledFor`; left out, a worker has no workspace to act for. */
  readonly entitledFor?: EntitledFor;
  /** `purlay_worker_failures_total`: one series for each worker the build carries, made at zero by `serverMetrics`. */
  readonly failures: Counter<'module' | 'worker'>;
  /** The modules the administrator has stopped (D-296), as fresh as the TTL: a worker of one of them does not run its iteration. */
  readonly suspended?: () => Promise<ReadonlySet<string>>;
  readonly later?: Later;
  /** Milliseconds from any fixed point, which only go forward: how long an iteration has run; a test's to give. */
  readonly elapsed?: () => number;
}

export interface Workers {
  /** Stops the next iterations and waits for the ones in flight, which their deadlines bound. */
  readonly stop: () => Promise<void>;
}

/**
 * Starts each worker: the first iteration at once and the next one `intervalMs` after the last ends, one flight a worker.
 * A worker's module is the one the composition gave it, which is the one whose share and deadline hold it.
 */
export const startWorkers = (
  workers: readonly RunningWorker[],
  dependencies: WorkersDependencies,
): Workers => {
  const {
    database,
    clock,
    bus,
    push,
    outbox,
    failures,
    suspended,
    portsFor,
    entitledFor,
    seamsFor,
    later = timeoutLater,
    elapsed = (): number => performance.now(),
  } = dependencies;
  let stopped = false;
  const loops = workers.map((worker) => {
    const { module, name, work, deadlineMs } = worker;
    const log = dependencies.log.child({ module, worker: name });
    const ports = portsFor?.(module, database) ?? noPorts;
    const entitled = entitledFor?.(module, database) ?? noEntitledWorkspaces;
    const seams = seamsFor?.(module) ?? noSeams;
    const countFailure = (): void => {
      failures.inc({ module, worker: name });
    };
    const iteration = async (): Promise<void> => {
      // A stopped module claims nothing and sweeps nothing; its rows wait for it (D-296).
      if ((await suspended?.())?.has(module) === true) return;
      const began = elapsed();
      const mostHasGone = (): boolean =>
        deadlineMs !== undefined && elapsed() - began >= deadlineMs * ITERATION_SHARE_OF_DEADLINE;
      const run = async (signal?: AbortSignal): Promise<void> => {
        await withinRequest(
          {
            requestId: `worker:${module}:${name}`,
            startedAt: performance.now(),
            module,
            ...(signal === undefined ? {} : { signal }),
            ...(dependencies.entitlements === undefined
              ? {}
              : { entitlements: dependencies.entitlements }),
          },
          async () => {
            await work({
              database,
              clock,
              log,
              bus,
              signal,
              stopping: () => stopped || mostHasGone(),
              countFailure,
              ...(dependencies.sessionLifetime === undefined
                ? {}
                : { sessionLifetime: dependencies.sessionLifetime }),
              ports,
              entitled,
              seams,
              inWorkspace: async (turn, work) => await inWorkspace(seams, database, turn, work),
              ...(push === undefined ? {} : { push }),
              ...(outbox === undefined ? {} : { outbox }),
            });
          },
        );
      };
      try {
        if (deadlineMs === undefined) {
          await run();
          return;
        }
        const overran = await withDeadline<boolean>(
          deadlineMs,
          async (signal) => {
            await run(signal);
            return false;
          },
          () => true,
        );
        if (overran) throw new WorkerDeadlineError(name, module, deadlineMs);
      } catch (error) {
        failures.inc({ module, worker: name });
        log.error('worker failed; trying again at its next interval', { err: error });
      }
    };
    let cancel: (() => void) | undefined;
    let flight: Promise<void> = Promise.resolve();
    const tick = (): void => {
      if (stopped) return;
      flight = iteration().finally(() => {
        if (!stopped) cancel = later(tick, worker.intervalMs);
      });
    };
    tick();
    return {
      stop: async (): Promise<void> => {
        cancel?.();
        await flight;
      },
    };
  });
  return {
    stop: async (): Promise<void> => {
      stopped = true;
      await Promise.all(
        loops.map(async (loop) => {
          await loop.stop();
        }),
      );
    },
  };
};
