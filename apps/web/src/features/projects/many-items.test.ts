/** Many items sent to the server (D-511): how many requests, and what is known of each item when one is lost, too large or refused. */
import { describe, expect, test } from 'bun:test';
import { ApiError } from '../../data/errors';

import { jsonBytes, sendMany } from './many-items';

interface Done {
  readonly itemId: string;
  readonly outcome: 'changed' | 'unchanged';
}
const idsOf = (count: number): readonly string[] =>
  Array.from({ length: count }, (_, at) => `item-${String(at)}`);
const allChanged = (part: readonly string[]): { readonly results: readonly Done[] } => ({
  results: part.map((itemId) => ({ itemId, outcome: 'changed' as const })),
});
const kindsOf = (ends: readonly { readonly kind: string }[]): readonly string[] =>
  ends.map(({ kind }) => kind);
const here = (): boolean => true;

/** A server that answers each request by the next of `answers`, and every one after them with everything changed. */
const aServer = (
  ...answers: readonly ((part: readonly string[]) => { readonly results: readonly Done[] })[]
): {
  readonly asked: (readonly string[])[];
  readonly send: (part: readonly string[]) => Promise<{ readonly results: readonly Done[] }>;
} => {
  const asked: (readonly string[])[] = [];
  return {
    asked,
    // Called in a promise, so a failure thrown is the request's rejection.
    send: (part): Promise<{ readonly results: readonly Done[] }> => {
      asked.push(part);
      const answer = answers[asked.length - 1] ?? allChanged;
      return Promise.resolve(part).then(answer);
    },
  };
};
const failing = (failure: ApiError) => (): never => {
  throw failure;
};
const lost = failing(new ApiError(0, 'NETWORK', 'lost'));
const tooLarge = failing(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'large'));
const busy = (status: number, retryAfter: number | null): (() => never) =>
  failing(
    new ApiError(status, 'RATE_LIMITED', 'slow', {}, undefined, [], null, null, null, retryAfter),
  );

/** Time that passes when it is waited for, and says how long. */
const aClock = (
  onWait: () => void = () => undefined,
): {
  readonly waited: number[];
  readonly schedule: (fn: () => void, ms: number) => () => void;
} => {
  const waited: number[] = [];
  return {
    waited,
    schedule: (fn, ms) => {
      waited.push(ms);
      onWait();
      queueMicrotask(fn);
      return () => undefined;
    },
  };
};

describe('many items sent to the server', () => {
  test('48 go in one request and 501 in two, with a word of how far it is between them alone', async () => {
    const few = aServer();
    const told: number[] = [];
    const onProgress = (done: number): void => {
      told.push(done);
    };
    expect(await sendMany(idsOf(48), { ...few, here, onProgress })).toHaveLength(48);
    expect(few.asked.map((part) => part.length)).toEqual([48]);
    expect(told).toEqual([]);

    const many = aServer();
    const ends = await sendMany(idsOf(501), { ...many, here, onProgress });
    expect(many.asked.map((part) => part.length)).toEqual([500, 1]);
    expect(told).toEqual([500]);
    expect(ends.map((end) => (end.kind === 'done' ? end.answer.itemId : end.kind))).toEqual([
      ...idsOf(501),
    ]);
  });

  test('a body with room for fewer is cut where it is full, and one item that fills it alone goes alone', async () => {
    const server = aServer();
    const room = { bytesOf: (item: string): number => (item === 'item-2' ? 99 : 4), max: 10 };
    await sendMany(idsOf(6), { ...server, here, room });
    expect(server.asked).toEqual([
      ['item-0', 'item-1'],
      ['item-2'],
      ['item-3', 'item-4'],
      ['item-5'],
    ]);
    expect(jsonBytes({ a: 'ş' })).toBe('{"a":"ş"}'.length + 2);
  });

  test('a lost answer is asked for again by the same request, and what is said to be so already may be its own doing', async () => {
    const server = aServer(lost, (part) => ({
      results: part.map((itemId) => ({ itemId, outcome: 'unchanged' as const })),
    }));
    const ends = await sendMany(idsOf(2), { ...server, here });
    expect(server.asked).toEqual([idsOf(2), idsOf(2)]);
    expect(ends).toEqual(
      idsOf(2).map((itemId) => ({
        kind: 'done',
        answer: { itemId, outcome: 'unchanged' },
        again: true,
      })),
    );
  });

  test('lost twice, nobody knows of that request’s items, and the ones after it were never asked', async () => {
    const server = aServer(allChanged, lost, lost);
    const ends = await sendMany(idsOf(1_200), { ...server, here });
    expect(server.asked).toHaveLength(3);
    expect(ends.slice(0, 500).every((end) => end.kind === 'done')).toBe(true);
    expect(ends.slice(500, 1_000).every((end) => end.kind === 'left' && end.asked)).toBe(true);
    expect(ends.slice(1_000).every((end) => end.kind === 'left' && !end.asked)).toBe(true);
  });

  test('an answer that does not name every item is no answer', async () => {
    const short = (part: readonly string[]): { readonly results: readonly Done[] } =>
      allChanged(part.slice(1));
    const server = aServer(short, short);
    const ends = await sendMany(idsOf(2), { ...server, here });
    expect(ends).toMatchObject([
      { kind: 'left', asked: true, failure: { code: 'MALFORMED' } },
      { kind: 'left', asked: true },
    ]);
  });

  test('a request too large is halved until it is taken, and the rest goes in parts of that size', async () => {
    const server = aServer(tooLarge, tooLarge);
    const ends = await sendMany(idsOf(10), { ...server, here });
    expect(server.asked.map((part) => part.length)).toEqual([10, 5, 3, 3, 3, 1]);
    expect(kindsOf(ends)).toEqual(Array.from({ length: 10 }, () => 'done'));
  });

  test('one item too large by itself stops the run: the next would be too', async () => {
    const server = aServer(tooLarge, tooLarge, tooLarge);
    const ends = await sendMany(idsOf(3), { ...server, here });
    expect(server.asked.map((part) => part.length)).toEqual([3, 2, 1]);
    expect(ends).toMatchObject([
      { kind: 'left', asked: false, failure: { code: 'PAYLOAD_TOO_LARGE' } },
      { kind: 'left' },
      { kind: 'left' },
    ]);
  });

  test('a server that says when to come back is given that long, once, and told of; a second refusal stops the run', async () => {
    for (const status of [429, 503]) {
      const clock = aClock();
      const told: number[] = [];
      const once = aServer(busy(status, 7));
      const ends = await sendMany(idsOf(2), {
        ...once,
        here,
        schedule: clock.schedule,
        onProgress: (done) => told.push(done),
      });
      expect(clock.waited).toEqual([7_000]);
      expect(told).toEqual([0]);
      expect(kindsOf(ends)).toEqual(['done', 'done']);

      const twice = aServer(busy(status, 1), busy(status, 1));
      const left = await sendMany(idsOf(2), { ...twice, here, schedule: aClock().schedule });
      expect(twice.asked).toHaveLength(2);
      expect(left).toMatchObject([
        { kind: 'left', asked: false, failure: { code: 'RATE_LIMITED' } },
        { kind: 'left', asked: false },
      ]);
    }
  });

  test('a wait nobody named, or one past a minute, is not waited for', async () => {
    for (const retryAfter of [null, 61]) {
      const clock = aClock();
      const server = aServer(busy(429, retryAfter));
      const ends = await sendMany(idsOf(1), { ...server, here, schedule: clock.schedule });
      expect(clock.waited).toEqual([]);
      expect(kindsOf(ends)).toEqual(['left']);
    }
  });

  test('a session that is over stops it at once: what was done stays done, the rest is never sent', async () => {
    const server = aServer(allChanged, failing(new ApiError(401, 'UNAUTHENTICATED', 'over')));
    const ends = await sendMany(idsOf(1_001), { ...server, here });
    expect(server.asked).toHaveLength(2);
    expect(ends[499]?.kind).toBe('done');
    expect(ends[500]).toMatchObject({ kind: 'left', failure: { code: 'UNAUTHENTICATED' } });
    expect(ends[1_000]).toMatchObject({ kind: 'left' });
  });

  test('once the person has left nothing more is sent: between two requests, and after a wait', async () => {
    let isHere = true;
    const leaves = aServer((part) => {
      isHere = false;
      return allChanged(part);
    });
    const ends = await sendMany(idsOf(501), { ...leaves, here: () => isHere });
    expect(leaves.asked).toHaveLength(1);
    expect(ends[500]).toEqual({ kind: 'left', failure: null, asked: false });

    isHere = true;
    const clock = aClock(() => {
      isHere = false;
    });
    const waits = aServer(busy(429, 1));
    await sendMany(idsOf(1), { ...waits, here: () => isHere, schedule: clock.schedule });
    expect(waits.asked).toHaveLength(1);
  });

  test('a refused item carries the reason its own request would have given', async () => {
    const ends = await sendMany(idsOf(1), {
      here,
      send: () =>
        Promise.resolve({
          results: [
            {
              itemId: 'item-0',
              outcome: 'refused' as const,
              error: {
                code: 'STAGE_HAS_OPEN_ITEMS' as const,
                message: 'open',
                details: { open: 3, container: true },
              },
            },
          ],
        }),
    });
    expect(ends).toMatchObject([
      { kind: 'refused', failure: { code: 'STAGE_HAS_OPEN_ITEMS', openItems: 3 } },
    ]);
  });
});
