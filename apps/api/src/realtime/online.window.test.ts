/**
 * The changes of a short window are told together (D-136): one change a person, the latest; a departure waits no
 * longer than its grace; a window that fails does not take the next with it; a stopping node tells what it holds.
 */
import { describe, expect, test } from 'bun:test';
import { PRESENCE_GRACE_MS, type PresenceChange } from '@purlay/types';
import { aRecordingLogger } from '../testing/doubles';
import type { Timers } from '../platform/timers';
import { onlinePresence, PRESENCE_NODE_TTL_MS, type PresenceDirectory } from './online';
import { PRESENCE_WINDOW_MS } from './presence-telling';

/** A shared record that answers nothing but what a test gives it. */
const aRecord = (given: Partial<PresenceDirectory>): PresenceDirectory => ({
  join: () => Promise.resolve(null),
  leave: () => Promise.resolve(null),
  active: () => Promise.resolve(null),
  retell: () => Promise.resolve(null),
  among: () => Promise.resolve([]),
  version: () => Promise.resolve(0),
  release: () => Promise.resolve(),
  sweep: () => Promise.resolve([]),
  ...given,
});

const aNode = (
  failing: () => boolean = () => false,
  directory?: PresenceDirectory,
): {
  readonly online: ReturnType<typeof onlinePresence>;
  readonly windows: (readonly PresenceChange[])[];
  /** Runs, in order, every timer waiting that was armed for this long. */
  readonly fire: (ms: number) => void;
  /** How many timers are still armed. */
  readonly waiting: () => number;
} => {
  const armed: { ms: number; run: () => void; done: boolean }[] = [];
  const timers: Timers = {
    set: (run, ms): number => armed.push({ ms, run, done: false }) - 1,
    clear: (handle): void => {
      const timer = armed[handle as number];
      if (timer !== undefined) timer.done = true;
    },
  };
  const windows: (readonly PresenceChange[])[] = [];
  const online = onlinePresence({
    clock: { now: () => new Date(1_000_000) },
    timers,
    log: aRecordingLogger().log,
    ...(directory === undefined ? {} : { directory }),
    announce: (changes) => {
      if (failing()) return Promise.reject(new Error('no database'));
      windows.push(changes);
      return Promise.resolve();
    },
  });
  return {
    online,
    windows,
    waiting: (): number => armed.filter((timer) => !timer.done).length,
    fire: (ms): void => {
      for (const timer of armed.filter((t) => t.ms === ms && !t.done)) {
        timer.done = true;
        timer.run();
      }
    },
  };
};

const told = (window: readonly PresenceChange[] = []): [string, boolean][] =>
  window.map((change) => [change.userId, change.online]);
const RENEW_MS = PRESENCE_NODE_TTL_MS / 3;
const GRACE_LEFT = PRESENCE_GRACE_MS - PRESENCE_WINDOW_MS;

describe('presence told in windows', () => {
  test('everybody who arrives in one window is told in one telling', () => {
    const node = aNode();
    const people = Array.from({ length: 500 }, (_, at) => String(at));
    for (const person of people) node.online.arrived(person);
    expect(node.windows).toHaveLength(0);
    node.fire(PRESENCE_WINDOW_MS);
    expect(node.windows).toHaveLength(1);
    expect(node.windows[0]).toHaveLength(500);
  });

  test('two changes of one person in a window are one, the latest', async () => {
    const node = aNode();
    node.online.arrived('alice');
    await node.online.retell('alice');
    node.fire(PRESENCE_WINDOW_MS);
    expect(node.windows).toHaveLength(1);
    expect(node.windows[0]?.map((change) => change.userId)).toEqual(['alice']);
  });

  test('a departure waits its grace and no window on top of it', () => {
    const node = aNode();
    node.online.arrived('alice');
    node.fire(PRESENCE_WINDOW_MS);
    node.online.left('alice');
    node.fire(GRACE_LEFT);
    node.fire(PRESENCE_WINDOW_MS);
    expect(node.windows.map(told)).toEqual([[['alice', true]], [['alice', false]]]);
  });

  test('somebody back before the window of their departure closes is told as here, once', () => {
    const node = aNode();
    node.online.arrived('alice');
    node.fire(PRESENCE_WINDOW_MS);
    node.online.left('alice');
    node.fire(GRACE_LEFT);
    node.online.arrived('alice');
    node.fire(PRESENCE_WINDOW_MS);
    expect(node.windows.map(told)).toEqual([[['alice', true]], [['alice', true]]]);
    expect(node.windows[1]?.[0]?.version).toBeGreaterThan(node.windows[0]?.[0]?.version ?? 0);
  });

  test('a window that fails is tried again and does not take the next with it', async () => {
    let fail = true;
    const node = aNode(() => fail);
    node.online.arrived('alice');
    node.fire(PRESENCE_WINDOW_MS);
    await Bun.sleep(0);
    fail = false;
    node.online.arrived('bob');
    node.fire(PRESENCE_WINDOW_MS);
    expect(node.windows.map(told)).toEqual([[['bob', true]]]);
    node.fire(1_000);
    node.fire(PRESENCE_WINDOW_MS);
    expect(node.windows.map(told)).toEqual([[['bob', true]], [['alice', true]]]);
  });

  test('a stopping node tells the departure its window holds, and arms nothing', async () => {
    const node = aNode();
    node.online.arrived('alice');
    node.fire(PRESENCE_WINDOW_MS);
    node.online.left('alice');
    node.fire(GRACE_LEFT);
    node.online.stop();
    await node.online.settled();
    expect(node.windows.map(told)).toEqual([[['alice', true]], [['alice', false]]]);
    expect(node.waiting()).toBe(0);
  });

  test('a stopping node tells whom it swept from the shared record into its window', async () => {
    const swept = { userId: 'gone', online: false, away: false, version: 2_000_000 };
    const node = aNode(() => false, aRecord({ sweep: () => Promise.resolve([swept]) }));
    node.fire(RENEW_MS);
    await Bun.sleep(0);
    node.online.stop();
    await node.online.settled();
    expect(node.windows.map(told)).toEqual([[['gone', false]]]);
    expect(node.waiting()).toBe(0);
  });

  test('what the shared record answers after a node stopped is told by its drain, with no timer', async () => {
    const answer = Promise.withResolvers<number | null>();
    const node = aNode(() => false, aRecord({ join: () => answer.promise }));
    node.online.arrived('alice');
    node.online.stop();
    const drained = node.online.settled();
    answer.resolve(2_000_000);
    await drained;
    expect(node.windows.map(told)).toEqual([[['alice', true]]]);
    expect(node.waiting()).toBe(0);
  });

  test('a drain tells the window still open instead of waiting for it', async () => {
    const node = aNode();
    node.online.arrived('alice');
    await node.online.settled();
    expect(node.windows.map(told)).toEqual([[['alice', true]]]);
  });
});
