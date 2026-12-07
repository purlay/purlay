/** Writes held back for an Undo, settled before the signed-in person changes (G9.6 V2). */
import { describe, expect, test } from 'bun:test';
import { QueryClient } from '@tanstack/react-query';
import type { Schedule } from '../lib/schedule';
import { HELD_WRITES_WAIT_MS, holdWrite, settleHeldWrites } from './held-writes';

/** A schedule whose time moves only when the test says so. */
const manualSchedule = (): { readonly schedule: Schedule; readonly pass: (ms: number) => void } => {
  let waiting: { readonly fn: () => void; readonly ms: number }[] = [];
  return {
    schedule: (fn, ms) => {
      const entry = { fn, ms };
      waiting.push(entry);
      return (): void => {
        waiting = waiting.filter((each) => each !== entry);
      };
    },
    pass: (ms): void => {
      const due = waiting.filter((each) => each.ms <= ms);
      waiting = waiting.filter((each) => each.ms > ms);
      for (const each of due) each.fn();
    },
  };
};

describe('writes held for an Undo', () => {
  test('are sent and waited on, then nothing held is left to send', async () => {
    const client = new QueryClient();
    const done: string[] = [];
    const release = holdWrite(client, {
      send: async () => {
        done.push('sent');
        await Promise.resolve();
        release();
      },
      drop: () => done.push('dropped'),
    });
    await settleHeldWrites(client);
    expect(done).toEqual(['sent']);
    await settleHeldWrites(client);
    expect(done).toEqual(['sent']);
  });

  test('a refused one is given up silently: the change of person goes on', async () => {
    const client = new QueryClient();
    const done: string[] = [];
    holdWrite(client, {
      send: () => Promise.reject(new Error('offline')),
      drop: () => done.push('dropped'),
    });
    await settleHeldWrites(client);
    expect(done).toEqual(['dropped']);
  });

  test('one that never answers is waited on for a bounded time, then dropped', async () => {
    const client = new QueryClient();
    const time = manualSchedule();
    const done: string[] = [];
    holdWrite(client, {
      send: () => new Promise(() => undefined),
      drop: () => done.push('dropped'),
    });
    let settled = false;
    const settling = settleHeldWrites(client, time.schedule).then(() => {
      settled = true;
    });
    await Promise.resolve();
    time.pass(HELD_WRITES_WAIT_MS - 1);
    await Promise.resolve();
    expect(settled).toBe(false);
    time.pass(HELD_WRITES_WAIT_MS);
    await settling;
    expect(done).toEqual(['dropped']);
  });

  test('another client’s held writes are not its own', async () => {
    const mine = new QueryClient();
    const done: string[] = [];
    holdWrite(new QueryClient(), {
      send: () => {
        done.push('sent');
        return Promise.resolve();
      },
      drop: () => done.push('dropped'),
    });
    await settleHeldWrites(mine);
    expect(done).toEqual([]);
  });

  test('writes that settle before the time is up stop the wait: no timer is left behind', async () => {
    const client = new QueryClient();
    const timers: { ms: number; stopped: boolean }[] = [];
    const schedule: Schedule = (_fn, ms) => {
      const timer = { ms, stopped: false };
      timers.push(timer);
      return (): void => {
        timer.stopped = true;
      };
    };
    holdWrite(client, { send: () => Promise.resolve(), drop: () => undefined });
    await settleHeldWrites(client, schedule);
    expect(timers).toEqual([{ ms: HELD_WRITES_WAIT_MS, stopped: true }]);
  });
});
