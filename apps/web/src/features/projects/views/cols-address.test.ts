/**
 * The List's columns in the address and in a saved view, a project's own fields among them (D-433, D-457, #2273): where a field
 * stands is kept by its `f:` key, a link written before fields had places reads word for word, and a key the project has no
 * field for never costs the others their places.
 */
import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { SavedViewDefinition, type ProjectField } from '@purlay/types';
import { colsAddress, colsIn } from './cols-address';
import { knownFields } from './known-fields';
import { STANDARD_ORDER, columnOrder, shownOrder } from './list-columns';
import { keepsMoreThanDrawn } from './saved-sort';
import {
  PLAIN_STATE,
  addressOf,
  definitionOf,
  hiddenOf,
  isModified,
  stateIn,
  stateOfDefinition,
  type ViewState,
} from './view-state';

const CLIENT = 'f:0199155c-7301-7b7f-8c11-2a4d3f9e1b70';
const BUDGET = 'f:0199155c-7302-7b7f-8c11-2a4d3f9e1b70';
const GONE = 'f:0199155c-7399-7b7f-8c11-2a4d3f9e1b70';
const TO_DO = '0199155c-7401-7b7f-8c11-2a4d3f9e1b70';
const FIELDS: readonly ProjectField[] = [
  { id: CLIENT.slice(2), name: 'Müşteri', kind: 'text' },
  { id: BUDGET.slice(2), name: 'Bütçe', kind: 'text' },
];
const LIST = 'list';

const shownIn = (state: ViewState): readonly string[] =>
  shownOrder(columnOrder(state.order), new Set(hiddenOf(state)));
/** What an address that says `cols` (and `hide`) shows over `base`. */
const asked = (cols: string, base: ViewState = PLAIN_STATE, hide?: string): ViewState =>
  stateIn(
    `?${new URLSearchParams({ cols, ...(hide === undefined ? {} : { hide }) }).toString()}`,
    base,
    LIST,
  );
/** The state its own changes over `base` read back as. */
const again = (base: ViewState, state: ViewState): ViewState => {
  const search = new URLSearchParams();
  for (const [param, value] of Object.entries(addressOf(base, state, LIST)))
    if (value !== null) search.set(param, value);
  return stateIn(`?${search.toString()}`, base, LIST);
};

describe('an address from before fields had places', () => {
  test('reads word for word: the columns it names in their order, no field named, so each stands after them', () => {
    const state = asked('due,status,priority');
    expect(shownIn(state)).toEqual(['due', 'status', 'priority']);
    expect(state.order).toEqual([
      'due',
      'assignee',
      'start',
      'status',
      'priority',
      'estimate',
      'labels',
      'createdBy',
      'editedBy',
      'edited',
    ]);
    expect(state.hidden).toEqual([
      'assignee',
      'createdBy',
      'edited',
      'editedBy',
      'estimate',
      'labels',
      'start',
    ]);
    expect(addressOf(PLAIN_STATE, state, LIST).cols).toBe('due,status,priority');
  });

  test('over a view that places a field, it names no field, so it places none', () => {
    const base = asked(`status,${CLIENT},assignee,due,priority,estimate`);
    expect(asked('status,assignee,due,priority,estimate', base)).toEqual(PLAIN_STATE);
  });
});

describe('a field’s place', () => {
  test('is written among the columns it stands between, and reads back as itself', () => {
    const state = asked(`status,${CLIENT},assignee,due,priority,estimate`);
    expect(shownIn(state)).toEqual(['status', CLIENT, 'assignee', 'due', 'priority', 'estimate']);
    expect(addressOf(PLAIN_STATE, state, LIST).cols).toBe(
      `status,${CLIENT},assignee,due,priority,estimate`,
    );
    expect(isModified(PLAIN_STATE, state, LIST)).toBe(true);
    expect(again(PLAIN_STATE, state)).toEqual(state);
    // The columns out of sight keep their own places: Start, shown again, stands after Assignee.
    expect(state.order?.slice(0, 4)).toEqual(['status', CLIENT, 'assignee', 'start']);
  });

  test('may be the first after Item, and several stand in the order they are named', () => {
    const state = asked(`${BUDGET},${CLIENT},status,due`);
    expect(shownIn(state)).toEqual([BUDGET, CLIENT, 'status', 'due']);
    expect(again(PLAIN_STATE, state)).toEqual(state);
  });

  test('is kept while the field is hidden, so it comes back where it stood', () => {
    const base = asked(`status,${CLIENT},assignee,due,priority,estimate`);
    const hidden: ViewState = { ...base, hidden: [...hiddenOf(base), CLIENT].toSorted() };
    const read = again(base, hidden);
    expect(read).toEqual(hidden);
    expect(shownIn(read)).toEqual(['status', 'assignee', 'due', 'priority', 'estimate']);
    expect(addressOf(base, hidden, LIST).cols).toBeNull();
    expect(columnOrder(read.order).indexOf(CLIENT)).toBe(1);
  });

  test('stands alone where every column of the List is hidden', () => {
    const state = asked(CLIENT);
    expect(shownIn(state)).toEqual([CLIENT]);
    expect(again(PLAIN_STATE, state)).toEqual(state);
    expect(colsAddress({ hidden: [...STANDARD_ORDER] })).toBe('-');
  });

  test('is kept by a saved view, with its width, and opens again as saved', () => {
    const state: ViewState = {
      ...asked(`status,${CLIENT},assignee,due,priority,estimate`),
      widths: [[CLIENT, 200]],
    };
    const saved = definitionOf(state, LIST);
    expect(saved.columns?.order?.slice(0, 2)).toEqual(['status', CLIENT]);
    expect(saved.columns?.widths).toEqual({ [CLIENT]: 200 });
    expect(stateOfDefinition(saved, LIST)).toEqual(state);
  });
});

describe('a key with no field behind it', () => {
  test('a word no build knows is dropped as it is read, the others in their places', () => {
    expect(shownIn(asked(`status,stickers,${CLIENT},f:nonsense,due`))).toEqual([
      'status',
      CLIENT,
      'due',
    ]);
    expect(colsIn('stickers,f:nonsense', PLAIN_STATE)).toBeNull();
  });

  test('a field since deleted goes with its width, the others in their places', () => {
    const read = stateIn(
      `?${new URLSearchParams({
        cols: `status,${GONE},${BUDGET},assignee,due,priority,estimate,${CLIENT}`,
        w: `${GONE}.200,${BUDGET}.160,due.120`,
      }).toString()}`,
      PLAIN_STATE,
      LIST,
    );
    const known = knownFields(read, FIELDS);
    expect(shownIn(known)).toEqual([
      'status',
      BUDGET,
      'assignee',
      'due',
      'priority',
      'estimate',
      CLIENT,
    ]);
    expect(known.widths).toEqual([
      ['due', 120],
      [BUDGET, 160],
    ]);
  });

  test('the only field a view placed, deleted, leaves the standard List, unmodified', () => {
    const known = knownFields(
      stateIn(
        `?${new URLSearchParams({ cols: `${STANDARD_SHOWN},${GONE}`, w: `${GONE}.200` }).toString()}`,
        PLAIN_STATE,
        LIST,
      ),
      FIELDS,
    );
    expect(known).toEqual(PLAIN_STATE);
    expect(isModified(PLAIN_STATE, known, LIST)).toBe(false);
  });
});

describe('a view that places and sizes a field and asks "or" sets and relative days (#2273, #2285, #2387)', () => {
  const clientIs = { field: CLIENT.slice(2), options: [GONE.slice(2)] };
  const saved: SavedViewDefinition = {
    v: 1,
    columns: {
      // The whole order, as this build writes it, each hidden column where the standard List has it.
      order: [
        'status',
        CLIENT,
        'assignee',
        BUDGET,
        'start',
        'due',
        'priority',
        'estimate',
        'labels',
        'createdBy',
        'editedBy',
        'edited',
      ],
      widths: { [CLIENT]: 200, [BUDGET]: 120 },
    },
    filter: {
      statuses: [TO_DO],
      due: { kind: 'range', range: 'next_week' },
      any: [{ priorities: ['urgent'] }, { fields: [clientIs] }],
    },
  };

  test('is read whole, kept in the address, and saved as it was', () => {
    expect(Value.Check(SavedViewDefinition, saved)).toBe(true);
    const base = stateOfDefinition(saved, LIST);
    expect(keepsMoreThanDrawn(saved)).toBe(false);
    expect(shownIn(base).slice(0, 4)).toEqual(['status', CLIENT, 'assignee', BUDGET]);
    expect(base.widths).toEqual([
      [CLIENT, 200],
      [BUDGET, 120],
    ]);
    expect(base.filter).toEqual(saved.filter ?? {});
    // Asked by a link alone, with no view under it, it is the same view.
    const linked = again(PLAIN_STATE, base);
    expect(isModified(base, linked, LIST)).toBe(false);
    for (const state of [base, linked]) {
      const kept = definitionOf(state, LIST);
      expect(kept.columns).toEqual(saved.columns);
      expect(kept.filter).toEqual(saved.filter);
    }
  });

  test('changed in one, keeps the other', () => {
    const base = stateOfDefinition(saved, LIST);
    const moved = again(base, { ...base, order: [BUDGET, CLIENT, ...STANDARD_ORDER] });
    expect(shownIn(moved).slice(0, 2)).toEqual([BUDGET, CLIENT]);
    expect(moved.filter).toEqual(base.filter);
    const asks = again(base, { ...base, filter: { due: { kind: 'range', range: 'today' } } });
    expect(asks.filter).toEqual({ due: { kind: 'range', range: 'today' } });
    expect([asks.order, asks.widths]).toEqual([base.order, base.widths]);
  });

  test('loses a deleted field from its columns and from its "or" at once, the rest in place', () => {
    const base = stateOfDefinition(saved, LIST);
    const left = knownFields(base, FIELDS.slice(1));
    expect(shownIn(left).slice(0, 3)).toEqual(['status', 'assignee', BUDGET]);
    expect(left.widths).toEqual([[BUDGET, 120]]);
    expect(JSON.stringify(left.filter)).not.toContain(CLIENT.slice(2));
    expect(left.filter).toMatchObject({
      statuses: [TO_DO],
      due: { kind: 'range', range: 'next_week' },
    });
    // The field gone from the columns alone, the filter is the very same.
    const filter = { due: { kind: 'range', range: 'today' } } as const;
    expect(knownFields({ ...base, filter }, FIELDS.slice(1)).filter).toBe(filter);
  });
});

test('a Board’s kept fields are its card’s, never the List’s order', () => {
  const definition: SavedViewDefinition = { v: 1, columns: { order: [CLIENT] } };
  const board = stateOfDefinition(definition);
  expect(board.card).toEqual([CLIENT]);
  expect(board.order).toBeUndefined();
  expect(addressOf(PLAIN_STATE, board).cols).toBe(CLIENT);
});

const STANDARD_SHOWN = 'status,assignee,due,priority,estimate';
