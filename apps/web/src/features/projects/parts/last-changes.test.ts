/**
 * The person's last changes and Cmd/Ctrl+Z (D-530): the newest first, each once, whichever of the toast and the key was first;
 * one still on its way is waited for, and refused, nothing older is taken back in its stead.
 */
import { afterEach, beforeEach, describe, expect, jest, setSystemTime, test } from 'bun:test';
import { personLeft } from '../../../lib/page-person';
import {
  asChange,
  asUndo,
  duringChange,
  lastChangesOf,
  LAST_CHANGES_MAX,
  LAST_CHANGES_MS,
  LONGEST_WAIT_MS,
  offerUndo,
  takeBackLast,
  withdrawUndo,
  type TakeBack,
} from './last-changes';

let back: string[] = [];
beforeEach(() => {
  personLeft();
  lastChangesOf('w1');
  back = [];
});
afterEach(() => {
  setSystemTime();
});

const NEVER = (): void => {
  throw new Error('it did not fail');
};

const turns = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};

/** Offers the way back of a change called `name`; answers with its toast's button. */
const offer = (name: string, wait?: Promise<void>, workspace = 'w1'): (() => void) => {
  const by: TakeBack = () => Promise.resolve('undone');
  return offerUndo(workspace, {
    by,
    gone: () => back.push(`${name} gone`),
    failed: () => back.push(`${name} failed`),
    run: async () => {
      back.push(name);
      await wait;
      if (wait !== undefined) back.push(`${name} over`);
    },
  });
};

describe('the last changes', () => {
  test('are taken back the newest first, each once, and then the key is somebody else’s', async () => {
    expect(takeBackLast()).toBe(false);
    offer('one');
    offer('two');
    expect(takeBackLast()).toBe(true);
    // The first press acts at once, before its toast goes.
    expect(back).toEqual(['two', 'two gone']);
    await turns();
    expect(takeBackLast()).toBe(true);
    await turns();
    expect(back).toEqual(['two', 'two gone', 'one', 'one gone']);
    expect(takeBackLast()).toBe(false);
  });

  test('one taken back by its toast is gone from the key, and one taken back by the key from its toast', async () => {
    offer('one');
    const two = offer('two');
    two();
    two();
    await turns();
    expect(back).toEqual(['two', 'two gone']);
    takeBackLast();
    await turns();
    expect(back).toEqual(['two', 'two gone', 'one', 'one gone']);

    const three = offer('three');
    takeBackLast();
    await turns();
    three();
    await turns();
    expect(back.filter((each) => each === 'three')).toHaveLength(1);
  });

  test('two quick presses take back two, the second once the first is over', async () => {
    const answer = Promise.withResolvers<undefined>();
    offer('one');
    offer('two', answer.promise);
    takeBackLast();
    takeBackLast();
    // A third is the page's still, with nothing left to take back.
    expect(takeBackLast()).toBe(true);
    await turns();
    expect(back).toEqual(['two', 'two gone']);
    answer.resolve(undefined);
    await turns();
    expect(back).toEqual(['two', 'two gone', 'two over', 'one', 'one gone']);
  });

  test('a change whose answer is on its way is waited for, then taken back; a second press takes the one before it', async () => {
    offer('one');
    const answer = Promise.withResolvers<boolean>();
    void asChange(answer.promise, () => {
      offer('two');
    });
    takeBackLast();
    takeBackLast();
    await turns();
    expect(back).toEqual([]);
    answer.resolve(true);
    await turns();
    expect(back).toEqual(['two', 'two gone', 'one', 'one gone']);
  });

  test('refused while the press waits, nothing older is taken back in its stead', async () => {
    offer('one');
    const answer = Promise.withResolvers<boolean>();
    void asChange(answer.promise, () => undefined);
    takeBackLast();
    answer.resolve(false);
    await turns();
    expect(back).toEqual([]);
    takeBackLast();
    await turns();
    expect(back).toEqual(['one', 'one gone']);
  });

  test('one that failed unexpectedly holds no press up, and its failure is not swallowed', async () => {
    offer('one');
    const answer = Promise.withResolvers<boolean>();
    const change = asChange(answer.promise, () => undefined);
    takeBackLast();
    takeBackLast();
    answer.reject(new Error('lost'));
    const failure = await change.catch((error: unknown) => error);
    expect(String(failure)).toContain('lost');
    await turns();
    expect(back).toEqual(['one', 'one gone']);
  });

  test('a change sent again after its answer, or in parts, keeps its one place', async () => {
    const first = Promise.withResolvers<undefined>();
    const again = Promise.withResolvers<undefined>();
    void asChange(first.promise, () => {
      void asChange(again.promise, () => {
        offer('sent again');
      });
    });
    takeBackLast();
    first.resolve(undefined);
    await turns();
    expect(back).toEqual([]);
    again.resolve(undefined);
    await turns();
    expect(back).toEqual(['sent again', 'sent again gone']);

    const rest = Promise.withResolvers<undefined>();
    void duringChange(async (whole) => {
      await whole.part(() => duringChange(() => Promise.resolve()));
      await rest.promise;
      whole.end(() => {
        offer('whole');
      });
    });
    takeBackLast();
    await turns();
    expect(back).toHaveLength(2);
    rest.resolve(undefined);
    await turns();
    expect(back.at(-2)).toBe('whole');
  });

  test('what an Undo sends takes no place, so no press takes back an Undo', async () => {
    offer('one');
    asUndo(() => {
      void asChange(Promise.resolve(true), () => {
        offer('not kept');
      });
    });
    await turns();
    takeBackLast();
    await turns();
    expect(back).toEqual(['one', 'one gone']);
  });

  test('the same way back said again is the same change, whose newest toast goes', async () => {
    const by: TakeBack = () => Promise.resolve('undone');
    const run = async (): Promise<void> => {
      back.push('run');
      await Promise.resolve();
    };
    offerUndo('w1', { by, run, gone: () => back.push('first toast'), failed: NEVER });
    offerUndo('w1', { by, run, gone: () => back.push('second toast'), failed: NEVER });
    takeBackLast();
    await turns();
    expect(back).toEqual(['run', 'second toast']);
    expect(takeBackLast()).toBe(false);
  });

  test('are kept for ten minutes, and twenty of them', () => {
    const began = new Date('2027-03-01T09:00:00Z');
    setSystemTime(began);
    offer('old');
    setSystemTime(new Date(began.getTime() + LAST_CHANGES_MS + 1));
    expect(takeBackLast()).toBe(false);
    for (let at = 0; at <= LAST_CHANGES_MAX; at += 1) offer(String(at));
    let taken = 0;
    while (taken < 40 && takeBackLast()) {
      taken += 1;
      if (taken > LAST_CHANGES_MAX) break;
    }
    expect(taken).toBeGreaterThanOrEqual(LAST_CHANGES_MAX);
  });

  test('are forgotten with the person and with the workspace, one whose answer is on its way too', async () => {
    offer('one');
    personLeft();
    expect(takeBackLast()).toBe(false);

    offer('two');
    const answer = Promise.withResolvers<undefined>();
    void asChange(answer.promise, () => {
      offer('late');
    });
    takeBackLast();
    lastChangesOf('w2');
    answer.resolve(undefined);
    await turns();
    expect(back).toEqual([]);
    expect(takeBackLast()).toBe(false);
    // Said after the person has gone on to another workspace: the toast's alone.
    const button = offer('elsewhere', undefined, 'w1');
    expect(takeBackLast()).toBe(false);
    button();
    expect(back).toEqual(['elsewhere', 'elsewhere gone']);
  });

  test('one whose way back is over is withdrawn', () => {
    const by: TakeBack = () => Promise.resolve('undone');
    offerUndo('w1', { by, run: () => Promise.resolve(), gone: () => undefined, failed: NEVER });
    withdrawUndo(by);
    expect(takeBackLast()).toBe(false);
  });

  test('a change that breaks off without telling its end holds no press up', async () => {
    offer('one');
    const sent = duringChange(async () => {
      await Promise.resolve();
      throw new Error('broke off');
    });
    takeBackLast();
    expect(await sent.catch((failure: unknown) => String(failure))).toContain('broke off');
    await turns();
    expect(back).toEqual([]);
    takeBackLast();
    await turns();
    expect(back).toEqual(['one', 'one gone']);
  });

  test('a way back that breaks off is told, may be offered again, and holds the next press up no longer', async () => {
    offer('one');
    const by: TakeBack = () => Promise.resolve('undone');
    const failures: unknown[] = [];
    let breaks = true;
    const again = (): (() => void) =>
      offerUndo('w1', {
        by,
        gone: () => undefined,
        run: async () => {
          await Promise.resolve();
          if (breaks) throw new Error('broke off');
          back.push('two');
        },
        failed: (failure) => {
          failures.push(failure);
          again();
        },
      });
    const button = again();
    button();
    await turns();
    expect(failures).toHaveLength(1);
    takeBackLast();
    await turns();
    expect(failures).toHaveLength(2);
    breaks = false;
    takeBackLast();
    takeBackLast();
    await turns();
    expect(back).toEqual(['two', 'one', 'one gone']);
  });

  describe('with no answer in time', () => {
    beforeEach(() => {
      jest.useFakeTimers();
    });
    afterEach(() => {
      jest.useRealTimers();
    });
    const unanswered: string[] = [];
    const press = (): boolean => takeBackLast((what) => unanswered.push(what));
    beforeEach(() => {
      unanswered.length = 0;
    });

    test('a press waiting for a change says so and is over, and the change keeps its place until it is answered', async () => {
      offer('one');
      const answer = Promise.withResolvers<boolean>();
      void asChange(answer.promise, () => {
        offer('two');
      });
      press();
      await turns();
      jest.advanceTimersByTime(LONGEST_WAIT_MS);
      await turns();
      expect(unanswered).toEqual(['change']);
      expect(back).toEqual([]);
      answer.resolve(true);
      await turns();
      // The press was given up: its change is not taken back behind the person's back.
      expect(back).toEqual([]);
      press();
      press();
      await turns();
      expect(back).toEqual(['two', 'two gone', 'one', 'one gone']);
    });

    test('an Undo nobody answers says so, and the next press is done', async () => {
      offer('one');
      offer('two', new Promise(() => undefined));
      press();
      press();
      await turns();
      expect(back).toEqual(['two', 'two gone']);
      jest.advanceTimersByTime(LONGEST_WAIT_MS);
      await turns();
      expect(unanswered).toEqual(['undo']);
      expect(back).toEqual(['two', 'two gone', 'one', 'one gone']);
    });
  });
});
