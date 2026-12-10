import { describe, expect, test } from 'bun:test';
import { RAISED_CONTAINER, TABLE_FRAME, TABLE_GROUP, TABLE_HEAD } from './table-frame';

/** Each class in `wanted` is one of the list's classes, whole, not a part of a longer one. */
const expectClasses = (list: string, wanted: readonly string[]): void => {
  const classes = list.split(' ');
  for (const one of wanted) expect(classes).toContain(one);
};

describe('the surfaces work sits on (D-388)', () => {
  test('a raised container is white on the tinted page, with its own edge and shadow', () => {
    expectClasses(RAISED_CONTAINER, [
      'bg-table-surface',
      'border-edge-container',
      'shadow-container',
    ]);
  });

  test('a table of work is such a container, clipped to its corners', () => {
    expectClasses(TABLE_FRAME, ['overflow-clip', ...RAISED_CONTAINER.split(' ')]);
  });

  test('a table’s column names sit on a band of the page’s tone, over a firmer rule', () => {
    expectClasses(TABLE_HEAD, ['bg-table-head', 'border-b-hairline', 'border-edge-strong']);
  });

  test('a group’s heading row takes the page’s tone, so its rows read as paper on a shelf', () => {
    expectClasses(TABLE_GROUP, ['bg-table-group']);
  });
});
