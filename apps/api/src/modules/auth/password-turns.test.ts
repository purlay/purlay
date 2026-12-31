import { describe, expect, test } from 'bun:test';
import type { Network } from '../../platform/client-key';
import type { Timers } from '../../platform/timers';
import {
  LONGEST_WAIT_MS,
  PASSWORDS_AT_ONCE,
  passwordTurns,
  WAITING_IN_ALL,
  WAITING_PER_NETWORK,
  type PasswordTurns,
  type Turn,
} from './password-turns';

/** Timers that run out when the test says so. */
const handTimers = (): { timers: Timers; runOut: () => void; set: () => number } => {
  const held = new Map<number, { readonly run: () => void; readonly ms: number }>();
  let id = 0;
  return {
    timers: {
      set: (run, ms): number => {
        id += 1;
        held.set(id, { run, ms });
        return id;
      },
      clear: (handle): void => {
        held.delete(handle as number);
      },
    },
    runOut: (): void => {
      for (const { run, ms } of held.values()) if (ms === LONGEST_WAIT_MS) run();
    },
    set: () => held.size,
  };
};

/** Asks for a turn, and says in `got` whose it is as soon as it is given. */
const asking = (
  turns: PasswordTurns,
  got: string[],
): {
  readonly held: ReadonlyMap<string, Turn>;
  readonly ask: (network: string, name?: string, signal?: AbortSignal) => void;
  readonly done: (name: string) => Promise<void>;
} => {
  const held = new Map<string, Turn>();
  return {
    held,
    ask: (network: string, name = network, signal?: AbortSignal): void => {
      void turns.take({ network: network as Network, signal }).then((outcome) => {
        if ('release' in outcome) held.set(name, outcome);
        got.push('release' in outcome ? name : `${name} refused`);
      });
    },
    done: async (name: string): Promise<void> => {
      held.get(name)?.release();
      await Bun.sleep(0);
    },
  };
};

const settled = async (): Promise<void> => {
  await Bun.sleep(0);
};

describe('the turns passwords are weighed in', () => {
  test('two at once, the third when one is done', async () => {
    const got: string[] = [];
    const { ask, done } = asking(passwordTurns(), got);
    for (const name of ['first', 'second', 'third', 'fourth']) ask('office', name);
    await settled();
    expect(PASSWORDS_AT_ONCE).toBe(2);
    expect(got).toEqual(['first', 'second']);
    await done('first');
    expect(got).toEqual(['first', 'second', 'third']);
  });

  test('a turn given back twice is one turn', async () => {
    const got: string[] = [];
    const { ask, done, held } = asking(passwordTurns({ atOnce: 1 }), got);
    for (const name of ['first', 'second', 'third']) ask('office', name);
    await settled();
    held.get('first')?.release();
    await done('first');
    expect(got).toEqual(['first', 'second']);
  });

  test('networks take turns: one person is next, however many wait from an office', async () => {
    const got: string[] = [];
    const { ask, done } = asking(passwordTurns({ atOnce: 1 }), got);
    for (const name of ['a1', 'a2', 'a3', 'a4']) ask('office', name);
    ask('home', 'h1');
    ask('home', 'h2');
    ask('cafe', 'c1');
    await settled();
    for (const name of ['a1', 'a2', 'h1', 'c1', 'a3', 'h2']) await done(name);
    expect(got).toEqual(['a1', 'a2', 'h1', 'c1', 'a3', 'h2', 'a4']);
  });

  test('one network fills its own places and leaves the others theirs', async () => {
    const got: string[] = [];
    const { ask } = asking(passwordTurns({ atOnce: 1 }), got);
    for (let n = 0; n <= WAITING_PER_NETWORK; n += 1) ask('office', `a${String(n)}`);
    ask('office', 'one more');
    ask('home');
    await settled();
    expect(got).toEqual(['a0', 'one more refused']);
  });

  test('the whole line is bounded, and a place left is free again', async () => {
    const got: string[] = [];
    const { ask, done } = asking(passwordTurns({ atOnce: 1 }), got);
    ask('held');
    for (let n = 0; n < WAITING_IN_ALL; n += 1) ask(`network ${String(n)}`);
    ask('late');
    await settled();
    expect(got).toEqual(['held', 'late refused']);
    await done('held');
    ask('later');
    await settled();
    expect(got).toEqual(['held', 'late refused', 'network 0']);
  });

  test('whoever hangs up is gone: their place goes to nobody and the next is not passed over', async () => {
    const got: string[] = [];
    const { ask, done } = asking(passwordTurns({ atOnce: 1 }), got);
    const hungUp = new AbortController();
    ask('office', 'held');
    ask('office', 'gone', hungUp.signal);
    ask('office', 'next');
    await settled();
    hungUp.abort();
    await settled();
    expect(got).toEqual(['held', 'gone refused']);
    await done('held');
    expect(got).toEqual(['held', 'gone refused', 'next']);
    ask('office', 'never there', hungUp.signal);
    await done('next');
    ask('office', 'after');
    await settled();
    expect(got.slice(3)).toEqual(['never there refused', 'after']);
  });

  test('nobody waits past the longest wait, and no timer outlives its wait', async () => {
    const got: string[] = [];
    const clock = handTimers();
    const { ask, done } = asking(passwordTurns({ atOnce: 1, timers: clock.timers }), got);
    ask('office', 'held');
    ask('office', 'patient');
    await settled();
    clock.runOut();
    await settled();
    expect(got).toEqual(['held', 'patient refused']);
    ask('office', 'next');
    await done('held');
    expect(got).toEqual(['held', 'patient refused', 'next']);
    expect(clock.set()).toBe(0);
  });

  test('a server that stops lets those who wait go, and nobody waits again', async () => {
    const got: string[] = [];
    const turns = passwordTurns({ atOnce: 1 });
    const { ask, done } = asking(turns, got);
    ask('office', 'held');
    ask('office', 'a');
    ask('home', 'h');
    await settled();
    turns.close();
    ask('home', 'late');
    await settled();
    expect(got.toSorted()).toEqual(['a refused', 'h refused', 'held', 'late refused']);
    await done('held');
  });
});
