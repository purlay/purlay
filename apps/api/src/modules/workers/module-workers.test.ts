import { afterEach, describe, expect, jest, test } from 'bun:test';
import { fixedClock } from '../../platform/clock';
import type { EventBus } from '../../platform/events';
import { currentRequest } from '../../platform/logging';
import {
  ENTITLED_PAGE_SIZE,
  noEntitledWorkspaces,
  type EntitledFor,
  type EntitledWorkspaces,
} from '../../platform/entitled-workspaces';
import { sql } from '@purlay/db';
import { noSeams, type ModuleSeams } from '../../platform/ports/module-seams';
import { noPorts, type ModulePorts } from '../../platform/ports/module-ports';
import { UNAVAILABLE_REF } from '../../platform/ports/record-ref';
import { aDatabaseThatMustNotBeTouched, aRecordingLogger } from '../../testing/doubles';
import {
  DEFAULT_WORKER_DEADLINE_MS,
  FAILED_VISIT_LINES_MAX,
  ITERATION_SHARE_OF_DEADLINE,
  perWorkspaceWorker,
  startWorkers,
  workerDeadlinesOf,
  workerProblem,
  type Later,
  type RunningWorker,
  type WorkerWork,
} from './module-workers';

const bus: EventBus = {
  publish: async () => {
    await Promise.resolve();
  },
  subscribe: () => true,
  unsubscribe: () => undefined,
  forget: () => undefined,
};

/** A clock of the test's own: the loop asks for the next iteration, and the test says when it comes. */
const aManualTimer = (): {
  readonly later: Later;
  readonly pending: () => number;
  readonly fire: () => void;
  readonly waits: number[];
} => {
  const waiting: { callback: () => void; cancelled: boolean }[] = [];
  const waits: number[] = [];
  return {
    waits,
    later: (callback, milliseconds) => {
      const entry = { callback, cancelled: false };
      waiting.push(entry);
      waits.push(milliseconds);
      return (): void => {
        entry.cancelled = true;
      };
    },
    pending: () => waiting.filter((entry) => !entry.cancelled).length,
    // Fires the call a loop is waiting on, as a timer does; a cancelled one is not fired.
    fire: (): void => {
      const entry = waiting.find((candidate) => !candidate.cancelled);
      if (entry === undefined) throw new Error('nothing is waiting');
      entry.cancelled = true;
      entry.callback();
    },
  };
};

const aWorker = (work: WorkerWork, overrides: Partial<RunningWorker> = {}): RunningWorker => ({
  module: 'chat',
  name: 'deliver:scheduled',
  intervalMs: 15_000,
  deadlineMs: DEFAULT_WORKER_DEADLINE_MS,
  work,
  ...overrides,
});

const harness = (
  workers: readonly RunningWorker[],
  suspended?: () => Promise<ReadonlySet<string>>,
  entitledFor?: EntitledFor,
  elapsed?: () => number,
): ReturnType<typeof startWorkers> & {
  readonly timer: ReturnType<typeof aManualTimer>;
  readonly lines: Record<string, unknown>[];
  readonly failures: Record<string, string>[];
} => {
  const timer = aManualTimer();
  const { log, lines } = aRecordingLogger();
  const failures: Record<string, string>[] = [];
  const started = startWorkers(workers, {
    database: aDatabaseThatMustNotBeTouched(),
    clock: fixedClock(new Date('2026-01-01T00:00:00Z')),
    log,
    bus,
    failures: {
      inc: (labels) => {
        failures.push(labels);
      },
    },
    ...(suspended === undefined ? {} : { suspended }),
    ...(entitledFor === undefined ? {} : { entitledFor }),
    ...(elapsed === undefined ? {} : { elapsed }),
    later: timer.later,
  });
  return { ...started, timer, lines, failures };
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
};

afterEach(() => {
  jest.useRealTimers();
});

describe('a worker’s ports', () => {
  test('are its module’s, bound to the database it runs on, and none where the process has no composition', async () => {
    const database = aDatabaseThatMustNotBeTouched();
    const asked: [string, unknown][] = [];
    const given = new Map<string, ModulePorts>();
    const later = aManualTimer().later;
    const base = {
      database,
      clock: fixedClock(new Date('2026-01-01T00:00:00Z')),
      log: aRecordingLogger().log,
      bus,
      failures: { inc: (): void => undefined },
      later,
    };
    const work =
      (name: string): WorkerWork =>
      (context) => {
        given.set(name, context.ports);
        return Promise.resolve();
      };
    const own: ModulePorts = {
      of: () => ({}),
      resolveRef: () => Promise.resolve(UNAVAILABLE_REF),
      resolveRefs: (refs) => Promise.resolve(refs.map(() => UNAVAILABLE_REF)),
      on: () => own,
    };
    const withComposition = startWorkers([aWorker(work('composed'))], {
      ...base,
      portsFor: (module, bound) => {
        asked.push([module, bound]);
        return own;
      },
    });
    const without = startWorkers([aWorker(work('bare'))], base);
    await settle();
    expect(given.get('composed')).toBe(own);
    expect(asked).toEqual([['chat', database]]);
    expect(given.get('bare')).toBe(noPorts);
    await withComposition.stop();
    await without.stop();
  });
});

describe('a worker’s seams', () => {
  test('are its module’s, and a visit is run in a transaction of its database with them, or refused where none are wired', async () => {
    const database = aDatabaseThatMustNotBeTouched();
    const asked: string[] = [];
    const own: ModuleSeams = { announce: () => Promise.resolve(), bind: noSeams.bind };
    const handed = new Map<string, Parameters<WorkerWork>[0]>();
    const base = {
      database,
      clock: fixedClock(new Date('2026-01-01T00:00:00Z')),
      log: aRecordingLogger().log,
      bus,
      failures: { inc: (): void => undefined },
      later: aManualTimer().later,
    };
    const work =
      (name: string): WorkerWork =>
      (context) => {
        handed.set(name, context);
        return Promise.resolve();
      };
    const composed = startWorkers([aWorker(work('composed'))], {
      ...base,
      seamsFor: (module) => {
        asked.push(module);
        return own;
      },
    });
    const bare = startWorkers([aWorker(work('bare'))], base);
    await settle();
    expect(handed.get('composed')?.seams).toBe(own);
    expect(asked).toEqual(['chat']);
    expect(handed.get('bare')?.seams).toBe(noSeams);
    await composed.stop();
    await bare.stop();
  });
});

describe('a worker’s workspaces', () => {
  const never = (): Promise<never> => Promise.reject(new Error('a view of a test'));

  test('are its module’s entitled workspaces on its own database, and none without a composition', async () => {
    const database = aDatabaseThatMustNotBeTouched();
    const handed = new Map<string, EntitledWorkspaces>();
    const asked: [string, unknown][] = [];
    const view: EntitledWorkspaces = { has: () => sql<boolean>`true`, turns: never };
    const base = {
      database,
      clock: fixedClock(new Date('2026-01-01T00:00:00Z')),
      log: aRecordingLogger().log,
      bus,
      failures: { inc: (): void => undefined },
      later: aManualTimer().later,
    };
    const work =
      (name: string): WorkerWork =>
      (context) => {
        handed.set(name, context.entitled);
        return Promise.resolve();
      };
    const composed = startWorkers([aWorker(work('composed'))], {
      ...base,
      entitledFor: (module, bound) => {
        asked.push([module, bound]);
        return view;
      },
    });
    const bare = startWorkers([aWorker(work('bare'))], base);
    await settle();
    expect(handed.get('composed')).toBe(view);
    expect(asked).toEqual([['chat', database]]);
    expect(handed.get('bare')).toBe(noEntitledWorkspaces);
    await composed.stop();
    await bare.stop();
  });
});

describe('a worker’s iterations', () => {
  test('begin at once, then at the interval after the last one ended, and never overlap', async () => {
    let calls = 0;
    let finish: (() => void) | undefined;
    const run = harness([
      aWorker(async () => {
        calls += 1;
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      }),
    ]);
    await settle();
    expect(calls).toBe(1);
    expect(run.timer.pending()).toBe(0);
    finish?.();
    await settle();
    expect(run.timer.pending()).toBe(1);
    expect(run.timer.waits).toEqual([15_000]);
    run.timer.fire();
    await settle();
    expect(calls).toBe(2);
    finish?.();
    await run.stop();
  });

  test('run as their module’s: noted as its own, so its share of the pool holds what they take', async () => {
    const seen: (string | undefined)[] = [];
    const run = harness([
      aWorker(async () => {
        seen.push(currentRequest()?.module);
        await Promise.resolve();
      }),
    ]);
    await settle();
    expect(seen).toEqual(['chat']);
    await run.stop();
  });

  test('read a workspace’s grants as a request does, where the process gives the policy (D-391)', async () => {
    const policy = {
      effective: (): ReadonlySet<string> => new Set(['chat']),
      refused: (): void => undefined,
    };
    const seen: unknown[] = [];
    const timer = aManualTimer();
    const work: WorkerWork = async () => {
      seen.push(currentRequest()?.entitlements);
      await Promise.resolve();
    };
    const base = {
      database: aDatabaseThatMustNotBeTouched(),
      clock: fixedClock(new Date('2026-01-01T00:00:00Z')),
      log: aRecordingLogger().log,
      bus,
      failures: { inc: (): void => undefined },
      later: timer.later,
    };
    const given = startWorkers([aWorker(work)], { ...base, entitlements: policy });
    const without = startWorkers([aWorker(work)], base);
    await settle();
    expect(seen).toEqual([policy, undefined]);
    await given.stop();
    await without.stop();
  });

  test('that throw are logged with the module and the worker, counted, and followed by the next at its interval', async () => {
    let calls = 0;
    const run = harness([
      aWorker(async () => {
        calls += 1;
        await Promise.resolve();
        if (calls === 1) throw new Error('temporarily unavailable');
      }),
    ]);
    await settle();
    expect(run.failures).toEqual([{ module: 'chat', worker: 'deliver:scheduled' }]);
    expect(run.lines).toHaveLength(1);
    expect(run.lines[0]).toMatchObject({
      level: 'error',
      module: 'chat',
      worker: 'deliver:scheduled',
    });
    run.timer.fire();
    await settle();
    expect(calls).toBe(2);
    expect(run.failures).toHaveLength(1);
    await run.stop();
  });

  test('that run past the deadline are cancelled, logged and counted, and the next one runs', async () => {
    jest.useFakeTimers();
    let calls = 0;
    let cancelledWith: unknown;
    const run = harness([
      aWorker(
        async () => {
          calls += 1;
          if (calls > 1) return;
          const signal = currentRequest()?.signal;
          await new Promise<void>((resolve) => {
            signal?.addEventListener('abort', () => {
              cancelledWith = signal.reason;
              resolve();
            });
          });
        },
        { deadlineMs: 20 },
      ),
    ]);
    await settle();
    expect(calls).toBe(1);
    jest.advanceTimersByTime(19);
    await settle();
    expect(cancelledWith).toBeUndefined();
    jest.advanceTimersByTime(1);
    await settle();
    expect(cancelledWith).toBeInstanceOf(Error);
    expect(run.failures).toEqual([{ module: 'chat', worker: 'deliver:scheduled' }]);
    expect(String((run.lines[0] as { err?: { message?: string } }).err?.message)).toContain(
      'ran past its deadline of 20 ms',
    );
    expect(run.lines[0]).toMatchObject({ module: 'chat', worker: 'deliver:scheduled' });
    run.timer.fire();
    await settle();
    expect(calls).toBe(2);
    expect(run.failures).toHaveLength(1);
    await run.stop();
  });

  test('of a module that declared no deadline are not cut off', async () => {
    jest.useFakeTimers();
    let signal: AbortSignal | undefined = new AbortController().signal;
    const work = Promise.withResolvers<undefined>();
    const run = harness([
      aWorker(
        async () => {
          signal = currentRequest()?.signal;
          await work.promise;
        },
        { deadlineMs: undefined },
      ),
    ]);
    await settle();
    expect(signal).toBeUndefined();
    // Far past the deadline every other worker has, it is still the one iteration, and no failure.
    jest.advanceTimersByTime(2 * DEFAULT_WORKER_DEADLINE_MS);
    await settle();
    expect(run.failures).toEqual([]);
    expect(run.timer.pending()).toBe(0);
    work.resolve(undefined);
    await settle();
    expect(run.failures).toEqual([]);
    expect(run.timer.pending()).toBe(1);
    await run.stop();
  });

  test('of one worker do not wait on another that is stuck', async () => {
    const ran: string[] = [];
    const run = harness([
      aWorker(
        async () => {
          await new Promise<void>(() => undefined);
        },
        { name: 'stuck' },
      ),
      aWorker(
        async () => {
          ran.push('free');
          await Promise.resolve();
        },
        { name: 'free' },
      ),
    ]);
    await settle();
    expect(ran).toEqual(['free']);
    void run.stop();
  });
});

describe('a worker of a module the administrator has stopped (D-296)', () => {
  test('does no work and counts no failure, while the workers of every other module go on', async () => {
    const ran: string[] = [];
    const run = harness(
      [
        aWorker(async () => {
          ran.push('chat');
          await Promise.resolve();
        }),
        aWorker(
          async () => {
            ran.push('tickets');
            await Promise.resolve();
          },
          { module: 'tickets', name: 'sweep:tickets' },
        ),
      ],
      () => Promise.resolve(new Set(['chat'])),
    );
    await settle();
    expect(ran).toEqual(['tickets']);
    expect(run.failures).toEqual([]);
    await run.stop();
  });

  test('is asked again at its next interval, and works again once the stop is lifted, with nothing lost to the wait', async () => {
    let stopped: ReadonlySet<string> = new Set(['chat']);
    let calls = 0;
    const run = harness(
      [
        aWorker(async () => {
          calls += 1;
          await Promise.resolve();
        }),
      ],
      () => Promise.resolve(stopped),
    );
    await settle();
    expect(calls).toBe(0);
    expect(run.timer.pending()).toBe(1);
    stopped = new Set();
    run.timer.fire();
    await settle();
    expect(calls).toBe(1);
    await run.stop();
  });

  test('stops within an iteration of the stop being read, not at the next restart', async () => {
    let stopped: ReadonlySet<string> = new Set();
    let calls = 0;
    const run = harness(
      [
        aWorker(async () => {
          calls += 1;
          await Promise.resolve();
        }),
      ],
      () => Promise.resolve(stopped),
    );
    await settle();
    run.timer.fire();
    await settle();
    expect(calls).toBe(2);
    stopped = new Set(['chat']);
    run.timer.fire();
    await settle();
    expect(calls).toBe(2);
    await run.stop();
  });
});

describe('stopping the workers', () => {
  test('waits for the iteration in flight, cancels the next, and starts nothing after', async () => {
    let calls = 0;
    let finish: (() => void) | undefined;
    const run = harness([
      aWorker(async () => {
        calls += 1;
        await new Promise<void>((resolve) => {
          finish = resolve;
        });
      }),
    ]);
    await settle();
    let stopped = false;
    const stopping = run.stop().then(() => {
      stopped = true;
    });
    await settle();
    expect(stopped).toBe(false);
    finish?.();
    await stopping;
    expect(stopped).toBe(true);
    expect(run.timer.pending()).toBe(0);
    expect(calls).toBe(1);
  });

  test('also holds a call that was already due when it stopped', async () => {
    let calls = 0;
    const timer = aManualTimer();
    let due: (() => void) | undefined;
    const started = startWorkers(
      [
        aWorker(async () => {
          calls += 1;
          await Promise.resolve();
        }),
      ],
      {
        database: aDatabaseThatMustNotBeTouched(),
        clock: fixedClock(new Date('2026-01-01T00:00:00Z')),
        log: aRecordingLogger().log,
        bus,
        failures: { inc: () => undefined },
        later: (callback, milliseconds) => {
          due = callback;
          return timer.later(callback, milliseconds);
        },
      },
    );
    await settle();
    await started.stop();
    due?.();
    await settle();
    expect(calls).toBe(1);
  });
});

describe('the deadline of a module’s workers', () => {
  const deadlineOf = workerDeadlinesOf([
    { id: 'plain' },
    { id: 'quick', workerDeadline: { ms: 5_000 } },
    { id: 'patient', workerDeadline: { none: 'it waits for a person' } },
  ]);

  test('is the default for a module that says nothing, what it says otherwise, and none where it declared none', () => {
    expect(deadlineOf('plain')).toBe(DEFAULT_WORKER_DEADLINE_MS);
    expect(deadlineOf('quick')).toBe(5_000);
    expect(deadlineOf('patient')).toBeUndefined();
  });

  test('by default is longer than the pool’s wait and shorter than the longest a worker may be given', () => {
    expect(DEFAULT_WORKER_DEADLINE_MS).toBeGreaterThan(20_000);
    expect(DEFAULT_WORKER_DEADLINE_MS).toBeLessThan(3_600_000);
  });
});

describe('what a module may declare as a worker', () => {
  test('is a name like a job’s, once, and an interval from a second to an hour', () => {
    expect(workerProblem('m', [])).toBeUndefined();
    expect(
      workerProblem('m', [
        { name: 'deliver:scheduled', intervalMs: 1_000 },
        { name: 'sweep', intervalMs: 3_600_000 },
      ]),
    ).toBeUndefined();
    for (const name of ['', 'Deliver', 'a b', ':a', 'a:', '1a']) {
      expect(workerProblem('m', [{ name, intervalMs: 5_000 }])).toContain(
        `a worker called "${name}"`,
      );
    }
    expect(
      workerProblem('m', [
        { name: 'a', intervalMs: 5_000 },
        { name: 'a', intervalMs: 5_000 },
      ]),
    ).toBe('"m" has two workers called "a"');
  });
});

/** The workspaces `ids`, in pages as the database gives them. */
const entitledTo =
  (ids: readonly string[]): EntitledFor =>
  () => ({
    ...noEntitledWorkspaces,
    turns: (after, limit) =>
      Promise.resolve(
        ids
          .filter((id) => after === undefined || id > after)
          .slice(0, limit)
          .map((workspaceId) => ({ workspaceId, modules: null })),
      ),
  });

const manyIds = (count: number): string[] =>
  Array.from({ length: count }, (_, at) => `workspace-${String(at).padStart(3, '0')}`);

const WALKER = { module: 'chat', worker: 'deliver:scheduled' };

describe('a worker’s walk of the workspaces', () => {
  const walking = (
    ids: readonly string[],
    visit: (workspaceId: string) => Promise<void>,
    overrides: Partial<RunningWorker> = {},
    elapsed?: () => number,
  ): ReturnType<typeof harness> =>
    harness(
      [
        aWorker(
          perWorkspaceWorker(async ({ workspaceId }) => {
            await visit(workspaceId);
          }),
          overrides,
        ),
      ],
      undefined,
      entitledTo(ids),
      elapsed,
    );
  const walked = async (): Promise<void> => {
    for (let turn = 0; turn < 20; turn += 1) await settle();
  };

  test('goes past a workspace that throws, and says which and in what worker, with nothing of anybody’s', async () => {
    const visited: string[] = [];
    const run = walking(['one', 'two', 'three'], async (id) => {
      visited.push(id);
      if (id === 'two') throw new Error('this one is broken');
      await Promise.resolve();
    });
    await walked();
    expect(visited).toEqual(['one', 'two', 'three']);
    expect(run.failures).toEqual([WALKER]);
    expect(run.lines).toHaveLength(1);
    expect(run.lines[0]).toMatchObject({ level: 'error', ...WALKER, workspaceId: 'two' });
    expect(Object.keys(run.lines[0] ?? {}).sort()).toEqual(
      ['err', 'level', 'module', 'msg', 'requestId', 'time', 'worker', 'workspaceId'].sort(),
    );
    expect(run.timer.pending()).toBe(1);
    await run.stop();
  });

  test('writes a few lines and their number, not one for each, when every workspace fails', async () => {
    const ids = manyIds(FAILED_VISIT_LINES_MAX + 40);
    const run = walking(ids, () => Promise.reject(new Error('the database is gone')));
    await walked();
    await walked();
    expect(run.failures).toHaveLength(ids.length);
    expect(run.lines).toHaveLength(FAILED_VISIT_LINES_MAX + 1);
    expect(run.lines.at(-1)).toMatchObject({
      ...WALKER,
      failedWorkspaces: ids.length,
      unnamed: 40,
    });
    await run.stop();
  });

  test('ends at the deadline, at once, and what the cancelled visit throws is nobody’s fault', async () => {
    jest.useFakeTimers();
    const visited: string[] = [];
    const run = walking(
      ['one', 'two'],
      async (id) => {
        visited.push(id);
        const signal = currentRequest()?.signal;
        await new Promise<void>((_resolve, reject) => {
          signal?.addEventListener('abort', () => {
            reject(new Error('canceling statement due to user request'));
          });
        });
      },
      { deadlineMs: 20 },
    );
    await walked();
    jest.advanceTimersByTime(20);
    await walked();
    expect(visited).toEqual(['one']);
    expect(run.failures).toEqual([WALKER]);
    expect(run.lines).toHaveLength(1);
    expect(run.lines[0]).not.toHaveProperty('workspaceId');
    await run.stop();
  });

  test('visits nothing further once the deadline has passed, though the visit in hand ends well', async () => {
    jest.useFakeTimers();
    const visited: string[] = [];
    const first = Promise.withResolvers<undefined>();
    const run = walking(
      ['one', 'two'],
      async (id) => {
        visited.push(id);
        await first.promise;
      },
      { deadlineMs: 20 },
    );
    await walked();
    jest.advanceTimersByTime(20);
    await walked();
    first.resolve(undefined);
    await walked();
    expect(visited).toEqual(['one']);
    expect(run.failures).toEqual([WALKER]);
    await run.stop();
  });

  test('starts on no further workspace once most of the deadline has gone, which is no failure, and goes on from there', async () => {
    const DEADLINE_MS = 100;
    let now = 0;
    const visited: string[] = [];
    const ids = manyIds(5);
    // Two visits are most of a deadline, so an iteration has room for two of the five.
    const run = walking(
      ids,
      async (id) => {
        visited.push(id);
        now += (DEADLINE_MS * ITERATION_SHARE_OF_DEADLINE) / 2;
        await Promise.resolve();
      },
      { deadlineMs: DEADLINE_MS },
      () => now,
    );
    await walked();
    expect(visited).toEqual(ids.slice(0, 2));
    run.timer.fire();
    await walked();
    expect(visited).toEqual(ids.slice(0, 4));
    run.timer.fire();
    await walked();
    // The last, and round to the first again: all five within three iterations.
    expect(visited).toEqual([...ids, ...ids.slice(0, 1)]);
    expect(run.failures).toEqual([]);
    expect(run.lines).toEqual([]);
    await run.stop();
  });

  test('begins after the workspace a deadline cut off, so one that hangs keeps no other from its turn', async () => {
    jest.useFakeTimers();
    const visited: string[] = [];
    const ids = manyIds(3);
    const hung = Promise.withResolvers<undefined>();
    const run = walking(
      ids,
      async (id) => {
        visited.push(id);
        if (id === ids[0]) await hung.promise;
      },
      { deadlineMs: 20 },
      () => 0,
    );
    await walked();
    jest.advanceTimersByTime(20);
    await walked();
    expect(visited).toEqual(ids.slice(0, 1));
    expect(run.failures).toEqual([WALKER]);
    run.timer.fire();
    await walked();
    expect(visited).toEqual([...ids, ...ids.slice(0, 1)]);
    hung.resolve(undefined);
    await run.stop();
  });

  test('begins at the first again after an iteration that reached them all, and goes round over more than a page', async () => {
    const visited: string[] = [];
    const ids = manyIds(ENTITLED_PAGE_SIZE + 3);
    let room = ids.length - 1;
    let now = 0;
    const run = walking(
      ids,
      async (id) => {
        visited.push(id);
        if (visited.length === room) now += 100;
        await Promise.resolve();
      },
      { deadlineMs: 100 },
      () => now,
    );
    for (let turn = 0; turn < 10; turn += 1) await walked();
    expect(visited).toEqual(ids.slice(0, -1));
    visited.length = 0;
    room = Number.POSITIVE_INFINITY;
    run.timer.fire();
    for (let turn = 0; turn < 10; turn += 1) await walked();
    expect(visited).toEqual([...ids.slice(-1), ...ids.slice(0, -1)]);
    visited.length = 0;
    run.timer.fire();
    for (let turn = 0; turn < 10; turn += 1) await walked();
    expect(visited).toEqual(ids);
    await run.stop();
  });

  test('starts on no further workspace once the process is stopping', async () => {
    const visited: string[] = [];
    const first = Promise.withResolvers<undefined>();
    const run = walking(['one', 'two'], async (id) => {
      visited.push(id);
      await first.promise;
    });
    await walked();
    const stopping = run.stop();
    first.resolve(undefined);
    await stopping;
    expect(visited).toEqual(['one']);
    expect(run.failures).toEqual([]);
  });
});
