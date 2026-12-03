import { describe, expect, test } from 'bun:test';
import {
  RANK_LENGTH_MAX,
  RANK_PATTERN,
  isRank,
  rankAfter,
  rankBetween,
  rankFits,
  rankSpread,
} from './projects-rank';

/** Byte order, as the column's `COLLATE "C"` compares: what every key here is held to. */
const before = (a: string, b: string): boolean =>
  Buffer.compare(Buffer.from(a), Buffer.from(b)) < 0;

const expectInOrder = (keys: readonly string[]): void => {
  for (let at = 1; at < keys.length; at++) {
    const previous = keys[at - 1] ?? '';
    const key = keys[at] ?? '';
    expect(before(previous, key)).toBe(true);
  }
  for (const key of keys) expect(isRank(key)).toBe(true);
};

describe('rankBetween (design §6.28)', () => {
  test('the first key of an empty set is the middle digit', () => {
    expect(rankBetween(null, null)).toBe('V');
  });

  test('between two keys, strictly', () => {
    const key = rankBetween('A', 'C');
    expectInOrder(['A', key, 'C']);
    expect(key).toBe('B');
  });

  test('before the first', () => {
    const key = rankBetween(null, 'V');
    expectInOrder([key, 'V']);
  });

  test('after the last', () => {
    const key = rankBetween('V', null);
    expectInOrder(['V', key]);
  });

  test('two adjacent keys grow the key by a digit, and never end it on the zero digit', () => {
    const key = rankBetween('A', 'B');
    expectInOrder(['A', key, 'B']);
    expect(key).toHaveLength(2);
    expect(key.endsWith('0')).toBe(false);
  });

  test('a key that is a prefix of the next is still parted', () => {
    const key = rankBetween('A', 'A1');
    expectInOrder(['A', key, 'A1']);
    expect(key.endsWith('0')).toBe(false);
  });

  test('before a key of zeros and a digit, at the very bottom', () => {
    const key = rankBetween(null, '01');
    expectInOrder([key, '01']);
  });

  test('moving into the same gap again and again stays in order, and grows only slowly', () => {
    let low = 'A';
    const high = 'B';
    for (let move = 0; move < 40; move++) {
      const key = rankBetween(low, high);
      expectInOrder([low, key, high]);
      low = key;
    }
    expect(low.length).toBeLessThan(RANK_LENGTH_MAX);
  });

  test('moving to the top again and again stays in order', () => {
    let first = 'V';
    for (let move = 0; move < 200; move++) {
      const key = rankBetween(null, first);
      expectInOrder([key, first]);
      first = key;
    }
  });

  test('keys out of order, or equal, are refused', () => {
    expect(() => rankBetween('B', 'A')).toThrow();
    expect(() => rankBetween('B', 'B')).toThrow();
  });
});

describe('rankAfter: a make, or a move, goes last (design §6.28)', () => {
  test('the first of a set', () => {
    expect(rankAfter(null)).toBe('V');
  });

  test('five thousand made one after another stay in order and short', () => {
    const keys: string[] = [];
    let last: string | null = null;
    for (let made = 0; made < 5_000; made++) {
      last = rankAfter(last);
      keys.push(last);
    }
    expectInOrder(keys);
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(4);
  });

  test('after a long key, a short one', () => {
    const long = `V${'1'.repeat(40)}`;
    const key = rankAfter(long);
    expectInOrder([long, key]);
    expect(key.length).toBeLessThanOrEqual(4);
  });

  test('after a key of four largest digits, keys made one after another grow only every few dozen makes', () => {
    let last: string | null = 'zzzzV';
    const keys: string[] = [];
    for (let made = 0; made < 250; made++) {
      last = rankAfter(last);
      keys.push(last);
    }
    expectInOrder(['zzzzV', ...keys]);
    expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(10);
  });

  test('after the largest key there is, still one after it', () => {
    const top = 'z'.repeat(RANK_LENGTH_MAX - 1);
    const key = rankAfter(top);
    expectInOrder([top, key]);
  });
});

describe('rankSpread: a set given evenly spaced keys (the backfill, the renumber)', () => {
  test('none', () => {
    expect(rankSpread(0)).toEqual([]);
  });

  test('one is the middle', () => {
    expect(rankSpread(1)).toEqual(['V']);
  });

  test('in order, distinct, valid, at one width, for every size up to the project limit', () => {
    for (const count of [2, 3, 61, 62, 63, 300, 3_843, 3_844, 5_000]) {
      const keys = rankSpread(count);
      expect(keys).toHaveLength(count);
      expectInOrder(keys);
      expect(Math.max(...keys.map((key) => key.length))).toBeLessThanOrEqual(4);
    }
  });

  test('a gap is left between every two neighbours, so a move between them needs no longer key', () => {
    const keys = rankSpread(5_000);
    for (let at = 1; at < keys.length; at++) {
      const key = rankBetween(keys[at - 1] ?? null, keys[at] ?? null);
      expect(key.length).toBeLessThanOrEqual(4);
    }
  });
});

describe('the bound', () => {
  test('a key fits within the length bound, or the set is renumbered', () => {
    expect(rankFits('V')).toBe(true);
    expect(rankFits('V'.repeat(RANK_LENGTH_MAX))).toBe(true);
    expect(rankFits('V'.repeat(RANK_LENGTH_MAX + 1))).toBe(false);
  });

  test('the pattern is the database check’s', () => {
    expect(RANK_PATTERN.source).toBe('^[0-9A-Za-z]{1,48}$');
    expect(isRank('')).toBe(false);
    expect(isRank('a-b')).toBe(false);
    expect(isRank('ş')).toBe(false);
  });
});
