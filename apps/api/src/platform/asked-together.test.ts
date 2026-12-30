/** Who waits for a delivery's answer, and for how long: on a clock the test moves. */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { askedTogether } from './asked-together';
import { currentRequest, withinRequest } from './logging';

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

const LIMITS = { readMs: 1_000, waitMs: 1_500 };
const never = (): AbortSignal => new AbortController().signal;

/** Reads the test answers one by one; each answer is the question with the read's number. */
const rig = (): {
  readonly ask: (question: string, key?: string, signal?: AbortSignal) => Promise<string>;
  readonly asked: { readonly key: string; readonly questions: readonly string[] }[];
  readonly answer: (read: number) => void;
  readonly fail: (read: number, error: Error) => void;
} => {
  const asked: { key: string; questions: readonly string[] }[] = [];
  const open: {
    readonly resolve: (answers: readonly string[]) => void;
    readonly reject: (error: Error) => void;
  }[] = [];
  const ask = askedTogether<string, string>(async (key, questions) => {
    asked.push({ key, questions });
    const pending = Promise.withResolvers<readonly string[]>();
    open.push(pending);
    return await pending.promise;
  }, LIMITS);
  return {
    asked,
    ask: async (question, key = 'room', signal = never()): Promise<string> =>
      await ask(key, question, signal),
    answer: (read): void => {
      open[read]?.resolve((asked[read]?.questions ?? []).map((one) => `${one}@${String(read)}`));
    },
    fail: (read, error): void => open[read]?.reject(error),
  };
};

/** What came of it, whether it was answered or refused. */
const outcomeOf = async (pending: Promise<string>): Promise<string> =>
  await pending.catch((error: unknown) => (error instanceof Error ? error.name : 'failed'));

/** Lets everything that waits for nothing but its turn have it. */
const turns = async (): Promise<void> => {
  for (let turn = 0; turn < 30; turn += 1) await Promise.resolve();
};

describe('questions asked together', () => {
  test('everybody of one turn is one read, answered by their places', async () => {
    const { ask, asked, answer } = rig();
    const answers = Promise.all(Array.from({ length: 2_000 }, (_, at) => ask(String(at))));
    await turns();
    answer(0);
    expect(await answers).toEqual(Array.from({ length: 2_000 }, (_, at) => `${String(at)}@0`));
    expect(asked).toHaveLength(1);
  });

  test('who asks while a read runs is never given its answer, and shares the next with the others', async () => {
    const { ask, asked, answer } = rig();
    const first = ask('first');
    await turns();
    const late = [ask('second'), ask('third')];
    await turns();
    expect(asked).toHaveLength(1);
    answer(0);
    expect(await first).toBe('first@0');
    await turns();
    answer(1);
    expect(await Promise.all(late)).toEqual(['second@1', 'third@1']);
    expect(asked.map((one) => one.questions)).toEqual([['first'], ['second', 'third']]);
  });

  test('one key does not wait for another, and starts anew when nobody waits', async () => {
    const { ask, asked, answer } = rig();
    const slow = ask('slow', 'busy');
    const quick = ask('quick', 'quiet');
    await turns();
    answer(1);
    expect(await quick).toBe('quick@1');
    const again = ask('again', 'quiet');
    await turns();
    answer(2);
    answer(0);
    expect(await Promise.all([slow, again])).toEqual(['slow@0', 'again@2']);
    expect(asked.map((one) => one.key)).toEqual(['busy', 'quiet', 'quiet']);
  });

  test('a read that fails refuses who is behind it unasked, and the next to come is asked', async () => {
    const { ask, asked, answer, fail } = rig();
    const first = outcomeOf(ask('first'));
    await turns();
    const behind = outcomeOf(ask('behind'));
    fail(0, new RangeError('gone'));
    expect([await first, await behind]).toEqual(['RangeError', 'RangeError']);
    await turns();
    const next = ask('next');
    await turns();
    answer(1);
    expect(await next).toBe('next@1');
    expect(asked).toHaveLength(2);
  });

  test('a read that answers fewer than it was asked refuses them all: nobody is given another’s answer', async () => {
    const ask = askedTogether<string, string>(() => Promise.resolve(['only one']), LIMITS);
    const outcomes = ['a', 'b'].map((question) => outcomeOf(ask('room', question, never())));
    expect(await Promise.all(outcomes)).toEqual(['Error', 'Error']);
  });

  test('a read that takes too long is ended, and refuses who is behind it too', async () => {
    const { ask, asked } = rig();
    const first = outcomeOf(ask('first'));
    await turns();
    const behind = outcomeOf(ask('behind'));
    let settled = 0;
    void first.then(() => (settled += 1));
    jest.advanceTimersByTime(LIMITS.readMs - 1);
    await turns();
    expect(settled).toBe(0);
    jest.advanceTimersByTime(1);
    expect([await first, await behind]).toEqual(['TimeoutError', 'TimeoutError']);
    expect(asked).toHaveLength(1);
  });

  test('nobody waits longer than their own limit, whatever is ahead of them, and they are not asked after it', async () => {
    const { ask, asked, answer } = rig();
    const first = ask('first');
    await turns();
    jest.advanceTimersByTime(LIMITS.readMs - 1);
    const second = outcomeOf(ask('second'));
    await turns();
    answer(0);
    await first;
    await turns();
    // The second's read has begun; who comes now waits behind it.
    jest.advanceTimersByTime(LIMITS.readMs - 1);
    answer(1);
    expect(await second).toBe('second@1');
    expect(asked).toHaveLength(2);
    const pending = askedTogether<string, string>(() => new Promise(() => undefined), {
      readMs: 60_000,
      waitMs: LIMITS.waitMs,
    });
    const waited = outcomeOf(pending('room', 'waiting', never()));
    jest.advanceTimersByTime(LIMITS.waitMs);
    expect(await waited).toBe('TimeoutError');
  });

  test('one that gives up is refused with its own reason and left out; one that already had is not asked', async () => {
    const { ask, asked, answer } = rig();
    const gone = new DOMException('gone', 'AbortError');
    expect(await outcomeOf(ask('already', 'room', AbortSignal.abort(gone)))).toBe('AbortError');
    const caller = new AbortController();
    const leaving = outcomeOf(ask('leaving', 'room', caller.signal));
    const staying = ask('staying');
    caller.abort(gone);
    expect(await leaving).toBe('AbortError');
    await turns();
    answer(0);
    expect(await staying).toBe('staying@0');
    expect(asked.map((one) => one.questions)).toEqual([['staying']]);
  });

  test('a read is the delivery’s own: not the publisher’s module, and not their deadline', async () => {
    const seen: (string | undefined)[] = [];
    const ask = askedTogether<string, string>((_key, questions) => {
      const scope = currentRequest();
      seen.push(scope?.module, scope?.sessionId, String(scope?.signal?.aborted));
      return Promise.resolve(questions);
    }, LIMITS);
    const publisher = {
      requestId: 'published',
      startedAt: 0,
      module: 'chat',
      sessionId: 'theirs',
      signal: AbortSignal.abort(),
    };
    expect(await withinRequest(publisher, async () => await ask('room', 'told', never()))).toBe(
      'told',
    );
    expect(seen).toEqual(['frame delivery', undefined, 'false']);
  });
});
