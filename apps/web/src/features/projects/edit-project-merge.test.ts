/** A list of a project's shape changed by two people at once (#2483): neither one's change is lost. */
import { describe, expect, test } from 'bun:test';
import { SHAPE_LIST, type ShapeRow } from './edit-project-merge';

const row = (key: string, name = key, more: Partial<ShapeRow> = {}): ShapeRow => ({
  id: key,
  key,
  name,
  ...more,
});
const added = (key: string, name: string): ShapeRow => ({ key, name });
const names = (rows: readonly ShapeRow[]): string => rows.map((each) => each.name).join(' ');

const OVER = [row('a'), row('b'), row('c')];

describe('the person’s change laid on the list as it is saved now', () => {
  test.each<
    readonly [what: string, mine: readonly ShapeRow[], now: readonly ShapeRow[], both: string]
  >([
    ['an untouched list is the one saved', OVER, [row('a'), row('x')], 'a x'],
    [
      'their new row and mine both stay',
      [...OVER, added('new-1', 'mine')],
      [...OVER, row('x')],
      'a b c mine x',
    ],
    [
      'my name and their name of another row',
      [row('a', 'A'), row('b'), row('c')],
      [row('a'), row('b', 'B'), row('c')],
      'A B c',
    ],
    [
      'my name goes over theirs of the same row',
      [row('a', 'A'), row('b'), row('c')],
      [row('a', 'Z'), row('b'), row('c')],
      'A b c',
    ],
    ['a row I removed goes', [row('a'), row('c')], [...OVER, row('x')], 'a c x'],
    ['a row they removed goes', [row('a', 'A'), row('b'), row('c')], [row('a'), row('c')], 'A c'],
    [
      'my order, with their row after the one it follows',
      [row('c'), row('a'), row('b')],
      [row('a'), row('x'), row('b'), row('c')],
      'c a x b',
    ],
    ['their order, where I moved nothing', OVER, [row('c'), row('b'), row('a')], 'c b a'],
    ['a row of mine put first stays first', [added('new-1', 'mine'), ...OVER], OVER, 'mine a b c'],
  ])('%s', (_what, mine, now, both) => {
    expect(names(SHAPE_LIST.lay(OVER, mine, now))).toBe(both);
  });

  test('a row they removed as I wrote in it is added anew with my words: its old id is no more', () => {
    expect(
      SHAPE_LIST.lay(OVER, [row('a'), row('b', 'mine'), row('c')], [row('a'), row('c')]),
    ).toEqual([row('a'), { key: 'b', name: 'mine' }, row('c')]);
  });

  test('of one row, each keeps what they changed', () => {
    const was = [row('a', 'a', { contains: false }), row('s', 's', { category: 'open' })];
    expect(
      SHAPE_LIST.lay(
        was,
        [row('a', 'a', { contains: true }), row('s', 's', { category: 'done' })],
        [row('a', 'theirs', { contains: false }), row('s', 'theirs too', { category: 'open' })],
      ),
    ).toEqual([
      row('a', 'theirs', { contains: true }),
      row('s', 'theirs too', { category: 'done' }),
    ]);
  });
});

test('a row written on while its first save was on its way is the one the server made', () => {
  const sent = [row('a'), added('new-1', 'mine')];
  const saved = [row('a'), row('made', 'mine')];
  expect(
    SHAPE_LIST.adopt([added('new-1', 'mine!'), row('a'), added('new-2', 'later')], sent, saved),
  ).toEqual([row('made', 'mine!'), row('a'), added('new-2', 'later')]);
});
