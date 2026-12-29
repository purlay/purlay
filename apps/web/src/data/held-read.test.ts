/**
 * Data held over a failed read (D-515): what takes the content's place, and when a held read is made again by itself,
 * over the client the app builds.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import {
  InfiniteQueryObserver,
  QueryObserver,
  focusManager,
  onlineManager,
} from '@tanstack/react-query';
import { createQueryClient } from '../app/query-client';
import { installDom } from '../testing/dom';
import { ApiError } from './errors';
import { HELD_READ_LONGEST_WAIT_MS, HELD_READ_WAIT_MS, failureInPlace } from './held-read';

// A client on a server (no window) sets no timers of its own.
installDom();

const busy = new ApiError(503, 'DATABASE_UNAVAILABLE', 'busy');
const refused = new ApiError(403, 'FORBIDDEN', 'no');

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
};
const onTheClock = async (ms: number): Promise<void> => {
  jest.advanceTimersByTime(ms);
  await flush();
};

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  focusManager.setFocused(undefined);
  onlineManager.setOnline(true);
  jest.useRealTimers();
});

/** A read on screen over a server that answers as `answer` says at each asking, holding `held` to begin with. */
const reading = (
  answer: () => Promise<string>,
  held: string | null = 'held',
): { readonly asked: () => number; readonly read: () => unknown; readonly stop: () => void } => {
  const client = createQueryClient({ retries: 0 });
  // As its provider does: a client hears the window only once it is mounted.
  client.mount();
  if (held !== null) client.setQueryData(['read'], held);
  let asked = 0;
  const observer = new QueryObserver(client, {
    queryKey: ['read'],
    queryFn: (): Promise<string> => {
      asked += 1;
      return answer();
    },
  });
  const stop = observer.subscribe(() => undefined);
  if (held !== null) void observer.refetch();
  return {
    asked: () => asked,
    read: () => observer.getCurrentResult(),
    stop: (): void => {
      stop();
      client.unmount();
      client.clear();
    },
  };
};

describe('what a failed read takes off the screen', () => {
  test.each([
    [new ApiError(0, 'NETWORK', 'x'), false],
    [new ApiError(408, 'REQUEST_TIMEOUT', 'x'), false],
    [new ApiError(429, 'RATE_LIMITED', 'x'), false],
    [new ApiError(500, 'INTERNAL', 'x'), false],
    [new ApiError(401, 'UNAUTHENTICATED', 'x'), true],
    [refused, true],
    [new ApiError(404, 'CHANNEL_NOT_FOUND', 'x'), true],
    [new ApiError(410, 'MALFORMED', 'x'), true],
    [new ApiError(200, 'MALFORMED', 'x'), true],
    [new Error('a bug'), true],
  ])('%s over held data: %p', (error, takes) => {
    expect(failureInPlace({ isError: true, error, data: 'held' })).toBe(takes);
  });

  test('with nothing held every failure does, and no failure does not', () => {
    expect(failureInPlace({ isError: true, error: busy, data: undefined })).toBe(true);
    expect(failureInPlace({ isError: false, error: null, data: undefined })).toBe(false);
  });
});

describe('held data is read again by itself', () => {
  test('after a wait that doubles to a longest, until it is answered', async () => {
    let failing = true;
    const read = reading(() => (failing ? Promise.reject(busy) : Promise.resolve('new')));
    await flush();
    expect(read.asked()).toBe(1);
    let wait = HELD_READ_WAIT_MS;
    for (let asked = 2; asked <= 8; asked += 1) {
      await onTheClock(wait - 1);
      expect(read.asked()).toBe(asked - 1);
      await onTheClock(1);
      expect(read.asked()).toBe(asked);
      wait = Math.min(wait * 2, HELD_READ_LONGEST_WAIT_MS);
    }
    failing = false;
    await onTheClock(HELD_READ_LONGEST_WAIT_MS);
    expect(read.read()).toMatchObject({ data: 'new', isError: false });
    const after = read.asked();
    await onTheClock(HELD_READ_LONGEST_WAIT_MS * 2);
    expect(read.asked()).toBe(after);
    read.stop();
  });

  test('not sooner than a refusal asks', async () => {
    const wait = new ApiError(429, 'RATE_LIMITED', 'x', {}, undefined, [], null, null, null, 30);
    const read = reading(() => Promise.reject(wait));
    await flush();
    await onTheClock(29_999);
    expect(read.asked()).toBe(1);
    await onTheClock(1);
    expect(read.asked()).toBe(2);
    read.stop();
  });

  test('on coming back to the window', async () => {
    const read = reading(() => Promise.reject(busy));
    await flush();
    focusManager.setFocused(false);
    focusManager.setFocused(true);
    await flush();
    expect(read.asked()).toBe(2);
    read.stop();
  });

  test('on coming back to the network', async () => {
    const read = reading(() => Promise.reject(busy));
    await flush();
    onlineManager.setOnline(false);
    onlineManager.setOnline(true);
    await flush();
    expect(read.asked()).toBe(2);
    read.stop();
  });

  test('not after a refusal of the right, nor where nothing is held', async () => {
    const barred = reading(() => Promise.reject(refused));
    const empty = reading(() => Promise.reject(busy), null);
    await flush();
    await onTheClock(HELD_READ_LONGEST_WAIT_MS);
    expect([barred.asked(), empty.asked()]).toEqual([1, 1]);
    barred.stop();
    empty.stop();
  });

  test('not a next page that failed, which the person asks for again', async () => {
    const client = createQueryClient({ retries: 0 });
    let asked = 0;
    const observer = new InfiniteQueryObserver(client, {
      queryKey: ['pages'],
      initialPageParam: 0,
      getNextPageParam: (_page: string, pages: readonly string[]): number => pages.length,
      queryFn: ({ pageParam }): Promise<string> => {
        asked += 1;
        return pageParam === 0 ? Promise.resolve('first') : Promise.reject(busy);
      },
    });
    const stop = observer.subscribe(() => undefined);
    await flush();
    await observer.fetchNextPage();
    await onTheClock(HELD_READ_LONGEST_WAIT_MS);
    expect(asked).toBe(2);
    stop();
    client.clear();
  });
});
