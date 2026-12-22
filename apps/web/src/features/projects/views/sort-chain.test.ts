import { describe, expect, test } from 'bun:test';
import type { TreeSort } from '@purlay/types';
import {
  SORT_KEYS,
  SORT_KEY_OF_COLUMN,
  chainAddress,
  chainIn,
  chainOfDefinition,
  definitionSort,
  drawsWholeSort,
  headSort,
  placeInChain,
  withFirst,
  withLast,
  withTurned,
  withoutLink,
} from './sort-chain';

const DUE_ASC = { key: 'due', dir: 'asc' } as const;
const DUE_DESC = { key: 'due', dir: 'desc' } as const;
const PRIORITY_DESC = { key: 'priority', dir: 'desc' } as const;
const PRIORITY_ASC = { key: 'priority', dir: 'asc' } as const;
const TITLE_ASC = { key: 'title', dir: 'asc' } as const;
const EDITED_DESC = { key: 'edited', dir: 'desc' } as const;

describe('a click on a column head (spec §4.1)', () => {
  test('alone: the column alone in its natural direction, then turned, then the manual order', () => {
    const first = headSort([], 'due', false);
    expect(first).toEqual({ chain: [DUE_ASC] });
    expect(headSort([DUE_ASC], 'due', false)).toEqual({ chain: [DUE_DESC] });
    expect(headSort([DUE_DESC], 'due', false)).toEqual({ chain: [] });
  });

  test('priority and last edited read first from the most urgent and the latest', () => {
    expect(headSort([], 'priority', false)).toEqual({ chain: [PRIORITY_DESC] });
    expect(headSort([PRIORITY_DESC], 'priority', false)).toEqual({ chain: [PRIORITY_ASC] });
    expect(headSort([PRIORITY_ASC], 'priority', false)).toEqual({ chain: [] });
    expect(headSort([], 'edited', false)).toEqual({ chain: [EDITED_DESC] });
  });

  test('alone on a column of a longer chain, or another column: that column alone, natural', () => {
    expect(headSort([PRIORITY_DESC, DUE_ASC], 'priority', false)).toEqual({
      chain: [PRIORITY_DESC],
    });
    expect(headSort([PRIORITY_DESC, DUE_DESC], 'due', false)).toEqual({ chain: [DUE_ASC] });
    expect(headSort([DUE_DESC], 'title', false)).toEqual({ chain: [TITLE_ASC] });
  });

  test('with Shift: a new column joins the end, natural; one in the chain turns where it stands', () => {
    expect(headSort([], 'due', true)).toEqual({ chain: [DUE_ASC] });
    expect(headSort([PRIORITY_DESC], 'due', true)).toEqual({ chain: [PRIORITY_DESC, DUE_ASC] });
    expect(headSort([PRIORITY_DESC, DUE_ASC], 'priority', true)).toEqual({
      chain: [PRIORITY_ASC, DUE_ASC],
    });
    expect(headSort([PRIORITY_DESC, DUE_ASC], 'due', true)).toEqual({
      chain: [PRIORITY_DESC, DUE_DESC],
    });
  });

  test('with Shift on a chain of three: a column in it still turns; a fourth is refused, the chain as it was', () => {
    const three: TreeSort = [PRIORITY_DESC, DUE_ASC, TITLE_ASC];
    expect(headSort(three, 'title', true)).toEqual({
      chain: [PRIORITY_DESC, DUE_ASC, { key: 'title', dir: 'desc' }],
    });
    expect(headSort(three, 'status', true)).toEqual({ full: true });
  });
});

describe('the chain in the address', () => {
  test('reads bare keys as natural, named directions as named, and drops what cannot be a link', () => {
    expect(chainIn(null)).toEqual([]);
    expect(chainIn('')).toEqual([]);
    expect(chainIn('priority')).toEqual([PRIORITY_DESC]);
    expect(chainIn('priority.asc,due')).toEqual([PRIORITY_ASC, DUE_ASC]);
    expect(chainIn('due,due.desc')).toEqual([DUE_ASC]);
    expect(chainIn('remaining,manual,due.up,due')).toEqual([DUE_ASC]);
    expect(chainIn('title,due,priority,edited')).toEqual([TITLE_ASC, DUE_ASC, PRIORITY_DESC]);
  });

  test('writes a lone natural key bare, every other chain link by link, the manual order as nothing', () => {
    expect(chainAddress([])).toBeNull();
    expect(chainAddress([DUE_ASC])).toBe('due');
    expect(chainAddress([DUE_DESC])).toBe('due.desc');
    expect(chainAddress([PRIORITY_DESC, DUE_ASC])).toBe('priority.desc,due.asc');
    for (const chain of [[DUE_DESC], [PRIORITY_DESC, DUE_ASC, TITLE_ASC], [EDITED_DESC]])
      expect(chainIn(chainAddress(chain))).toEqual(chain);
  });
});

describe('the chain in a saved view (D-431)', () => {
  test('a lone natural key is `sort`, what an older tab reads; anything else is `sorts`; manual is nothing', () => {
    expect(definitionSort([])).toEqual({});
    expect(definitionSort([DUE_ASC])).toEqual({ sort: 'due' });
    expect(definitionSort([DUE_DESC])).toEqual({ sorts: [DUE_DESC] });
    expect(definitionSort([PRIORITY_DESC, DUE_ASC])).toEqual({ sorts: [PRIORITY_DESC, DUE_ASC] });
  });

  test('remaining, which a view cannot keep, is never written', () => {
    expect(definitionSort([{ key: 'remaining', dir: 'asc' }])).toEqual({});
    expect(definitionSort([{ key: 'remaining', dir: 'asc' }, DUE_DESC])).toEqual({
      sorts: [DUE_DESC],
    });
  });

  test('a view’s chain reads back whole; manual inside a chain ends it, and the view then is not drawn whole', () => {
    expect(chainOfDefinition({ v: 1 })).toEqual([]);
    expect(chainOfDefinition({ v: 1, sort: 'manual' })).toEqual([]);
    expect(chainOfDefinition({ v: 1, sort: 'priority' })).toEqual([PRIORITY_DESC]);
    expect(chainOfDefinition({ v: 1, sorts: [DUE_DESC, TITLE_ASC] })).toEqual([
      DUE_DESC,
      TITLE_ASC,
    ]);
    const cut = { v: 1, sorts: [DUE_DESC, { key: 'manual', dir: 'asc' }, TITLE_ASC] } as const;
    expect(chainOfDefinition({ ...cut, sorts: [...cut.sorts] })).toEqual([DUE_DESC]);
    expect(drawsWholeSort({ ...cut, sorts: [...cut.sorts] })).toBe(false);
    expect(drawsWholeSort({ v: 1, sorts: [DUE_DESC, TITLE_ASC] })).toBe(true);
    expect(drawsWholeSort({ v: 1, sort: 'due' })).toBe(true);
  });
});

describe('the chain as the menus and heads read it', () => {
  test('a menu that sorts by one key puts it first, natural, and keeps the rest after it', () => {
    expect(withFirst([], 'due')).toEqual([DUE_ASC]);
    expect(withFirst([PRIORITY_DESC, DUE_DESC], 'due')).toEqual([DUE_ASC, PRIORITY_DESC]);
    expect(withFirst([PRIORITY_ASC, DUE_DESC], 'title')).toEqual([
      TITLE_ASC,
      PRIORITY_ASC,
      DUE_DESC,
    ]);
  });

  test('a key put first on a chain of three keeps the chain at three: the last one goes', () => {
    expect(withFirst([PRIORITY_DESC, DUE_ASC, TITLE_ASC], 'edited')).toEqual([
      EDITED_DESC,
      PRIORITY_DESC,
      DUE_ASC,
    ]);
    expect(withFirst([PRIORITY_DESC, DUE_ASC, TITLE_ASC], 'title')).toEqual([
      TITLE_ASC,
      PRIORITY_DESC,
      DUE_ASC,
    ]);
  });

  test('a column’s place in the chain, from 1, or none', () => {
    expect(placeInChain([PRIORITY_DESC, DUE_ASC], 'due')).toEqual({ link: DUE_ASC, place: 2 });
    expect(placeInChain([PRIORITY_DESC], 'due')).toBeNull();
    expect(placeInChain([PRIORITY_DESC], undefined)).toBeNull();
  });

  test('every column that sorts names a key the List offers; Last edited by sorts by nothing', () => {
    const keys = [...SORT_KEY_OF_COLUMN.values()];
    expect(keys.every((key) => SORT_KEYS.includes(key))).toBe(true);
    expect(SORT_KEY_OF_COLUMN.get('editedBy')).toBeUndefined();
    // A key from outside that a plain object would answer with a function sorts by nothing (D-431).
    for (const inherited of ['constructor', 'toString', 'valueOf'])
      expect(SORT_KEY_OF_COLUMN.get(inherited)).toBeUndefined();
    expect(SORT_KEYS).not.toContain('remaining');
  });
});

describe('the Sort chain’s own edits (D-432)', () => {
  const chain: TreeSort = [PRIORITY_DESC, DUE_ASC, TITLE_ASC];

  test('a link turns where it stands, the others as they were', () => {
    expect(withTurned(chain, 1)).toEqual([PRIORITY_DESC, DUE_DESC, TITLE_ASC]);
    expect(withTurned([DUE_DESC], 0)).toEqual([DUE_ASC]);
  });

  test('a link is taken out wherever it stands, the middle one too, and the ones after it move up', () => {
    expect(withoutLink(chain, 1)).toEqual([PRIORITY_DESC, TITLE_ASC]);
    expect(withoutLink(chain, 0)).toEqual([DUE_ASC, TITLE_ASC]);
    expect(withoutLink(chain, 2)).toEqual([PRIORITY_DESC, DUE_ASC]);
    expect(withoutLink([DUE_ASC], 0)).toEqual([]);
  });

  test('a key joins the end in its natural direction; a held key, or a fourth, changes nothing', () => {
    expect(withLast([], 'priority')).toEqual([PRIORITY_DESC]);
    expect(withLast([PRIORITY_DESC], 'due')).toEqual([PRIORITY_DESC, DUE_ASC]);
    expect(withLast([PRIORITY_DESC, DUE_ASC], 'due')).toEqual([PRIORITY_DESC, DUE_ASC]);
    expect(withLast(chain, 'edited')).toBe(chain);
  });
});
