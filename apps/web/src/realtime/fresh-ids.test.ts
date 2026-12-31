/** What the tabs of a browser write down of the ids they took (#2660); two tabs at work are `engine.test.ts`'s and the browser's. */
import { describe, expect, test } from 'bun:test';
import { messageId } from '@purlay/types';
import { claimFor } from '../data/browser-storage';
import { fakeSchedule, memoryStorage, type MemoryStorage } from '../testing/fakes';
import { createFreshIds, freshIdsKey, type FreshId } from './fresh-ids';

const T0 = Date.parse('2026-10-09T12:00:00.000Z');
const ME = '00000000-0000-4000-8000-0000000000e1';
const at = (seconds: number): Date => new Date(T0 + seconds * 1_000);

const claimed = (initial: Readonly<Record<string, string>> = {}): MemoryStorage => {
  const storage = memoryStorage();
  claimFor(storage, ME);
  for (const [key, value] of Object.entries(initial)) storage.setItem(key, value);
  return storage;
};
/** What a tab is answered for `oldId`, so many seconds on, in a browser without locks. */
const agreed = (storage: MemoryStorage | null, oldId: string, seconds = 100): FreshId => {
  let answer: FreshId | undefined;
  createFreshIds({
    storage,
    locks: null,
    userId: ME,
    schedule: fakeSchedule().schedule,
    now: () => at(seconds),
  })(oldId, new AbortController().signal, (fresh) => {
    answer = fresh;
  });
  if (answer === undefined) throw new Error('no id was agreed on');
  return answer;
};

describe('which id came after which', () => {
  test('the first takes one, and whoever asks after it is given the same', () => {
    const storage = claimed();
    const old = messageId(at(0));
    const taken = agreed(storage, old);
    expect(taken.minted).toBe(true);
    expect(agreed(storage, old, 5_000)).toEqual({ id: taken.id, minted: false });
    expect(agreed(storage, messageId(at(1)))).toMatchObject({ minted: true });
  });

  test('what is not such a list, or not such a pair, is as nothing written: it neither stops a send nor leads it round', () => {
    const [old, later] = [messageId(at(0)), messageId(at(90))];
    for (const text of [
      '{',
      'null',
      '{"a":1}',
      JSON.stringify([old, [old], [old, 'later'], [later, old], [old, old], [old, later, later]]),
    ]) {
      const { id, minted } = agreed(claimed({ [freshIdsKey(ME)]: text }), old);
      expect({ text, minted }).toEqual({ text, minted: true });
      expect(id).not.toBe(later);
    }
  });

  test('the newest two hundred are kept', () => {
    const storage = claimed();
    const olds = Array.from({ length: 201 }, (_, second) => messageId(at(second)));
    const fresh = olds.map((old) => agreed(storage, old, 1_000).id);
    expect(JSON.parse(storage.getItem(freshIdsKey(ME)) ?? '')).toHaveLength(200);
    expect(agreed(storage, olds[200] ?? '', 1_000).id).toBe(fresh[200] ?? '');
    expect(agreed(storage, olds[0] ?? '', 1_000).minted).toBe(true);
  });

  test('nothing is written for somebody who signed out, and storage that is full or missing stops no send', () => {
    const old = messageId(at(0));
    const left = memoryStorage();
    expect(agreed(left, old).minted).toBe(true);
    expect(left.length).toBe(0);
    const full: MemoryStorage = {
      ...claimed(),
      setItem: () => {
        throw new DOMException('full', 'QuotaExceededError');
      },
    };
    expect(agreed(full, old).minted).toBe(true);
    expect(agreed(null, old).minted).toBe(true);
  });
});
