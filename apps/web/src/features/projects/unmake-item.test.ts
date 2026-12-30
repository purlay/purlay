/** What has become of an item just made, told from the project as the server has it (D-530). */
import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { id, item, recordOf } from './testing/project-world';
import { timesMade } from './own-writes';
import { sinceMade } from './unmake-item';

const TOP = item(1);
const UNDER = item(2, { parentId: TOP.id, depth: 2 });
const MADE = [TOP, UNDER].map(recordOf);
const LATER = '2026-12-09T09:00:00.000Z';
const told = (...now: readonly SnapshotItem[]): string => sinceMade(now, TOP.id, timesMade(MADE));

describe('an item made, asked of before it is taken back', () => {
  test('is as it was made, or as the maker’s own writes are known to have left it', () => {
    expect(told(item(9), TOP, UNDER)).toBe('as-made');
    const times = timesMade(MADE).set(TOP.id, LATER);
    expect(sinceMade([{ ...TOP, updatedAt: LATER }, UNDER], TOP.id, times)).toBe('as-made');
  });

  test('is touched by a change, a comment or an item under it, at any depth', () => {
    expect(told(TOP, { ...UNDER, updatedAt: LATER, updatedBy: id(800) })).toBe('touched');
    expect(told(TOP, { ...UNDER, commentCount: 1 })).toBe('touched');
    expect(told(TOP, UNDER, item(3, { parentId: UNDER.id, depth: 3 }))).toBe('touched');
  });

  test('is gone where the project does not hold it, an empty project too', () => {
    expect(told()).toBe('gone');
    expect(told(item(9), UNDER)).toBe('gone');
  });

  test('is told by walking the project a few times, however many items it has', () => {
    let asked = 0;
    const many = Array.from({ length: 2_000 }, (_, at) =>
      Object.defineProperty({ ...item(1), id: id(1_000 + at) }, 'parentId', {
        get: () => {
          asked += 1;
          return null;
        },
      }),
    );
    expect(told(TOP, UNDER, ...many)).toBe('as-made');
    expect(asked).toBeLessThan(10 * many.length);
  });
});
