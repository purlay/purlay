import { describe, expect, test } from 'bun:test';
import {
  PLAIN_STATE,
  addressOf,
  definitionOf,
  densityOf,
  hiddenOf,
  isModified,
  readDefinition,
  stateIn,
  stateOfDefinition,
  type ViewState,
} from './view-state';
import type { TreeSort } from '@purlay/types';

const STATUS = '0199155c-8100-7b7f-8c11-2a4d3f9e1b01';
const OTHER_STATUS = '0199155c-8100-7b7f-8c11-2a4d3f9e1b02';
const ADA = '0199155c-8100-7b7f-8c11-2a4d3f9e1b04';

const DUE: TreeSort = [{ key: 'due', dir: 'asc' }];
const TITLE: TreeSort = [{ key: 'title', dir: 'asc' }];
const PRIORITY: TreeSort = [{ key: 'priority', dir: 'desc' }];

/** The address a change writes, as the screen's `go` applies it over what is there. */
const applied = (search: string, changes: Readonly<Record<string, string | null>>): string => {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  const written = params.toString();
  return written === '' ? '' : `?${written}`;
};

const SAVED: ViewState = {
  only: 'mine',
  filter: { statuses: [STATUS], hideFinished: true },
  grouping: 'status',
  sort: DUE,
};

describe('a standard view in the address (plan G1.V, spec §2)', () => {
  test('with nothing asked it is the plain view; what is asked is read as before', () => {
    expect(stateIn('', PLAIN_STATE)).toEqual(PLAIN_STATE);
    expect(stateIn(`?view=board&sort=due&only=overdue&status=${STATUS}`, PLAIN_STATE)).toEqual({
      only: 'overdue',
      filter: { statuses: [STATUS] },
      grouping: null,
      sort: DUE,
    });
  });

  test('a change is written as today: a value, or nothing for the default', () => {
    const next = { ...PLAIN_STATE, sort: PRIORITY, grouping: 'assignee' as const };
    expect(applied('?view=board', addressOf(PLAIN_STATE, next))).toBe(
      '?view=board&group=assignee&sort=priority',
    );
    expect(applied('?sort=due', addressOf(PLAIN_STATE, PLAIN_STATE))).toBe('');
  });

  test('a filtered standard view is modified; the plain one is not', () => {
    expect(isModified(PLAIN_STATE, PLAIN_STATE)).toBe(false);
    expect(isModified(PLAIN_STATE, stateIn('?only=mine', PLAIN_STATE))).toBe(true);
  });
});

describe('a saved view in the address', () => {
  test('a parameter left out is the view’s own value', () => {
    expect(stateIn('?view=x', SAVED)).toEqual(SAVED);
  });

  test('a parameter given wins over the view, and an empty one clears what the view holds', () => {
    expect(stateIn('?sort=title&status=&only=', SAVED)).toEqual({
      only: null,
      filter: { hideFinished: true },
      grouping: 'status',
      sort: TITLE,
    });
    // `sort=` back to Manual order, `group=` back to the stage tree: the defaults, cleared explicitly.
    expect(stateIn('?sort=&group=', SAVED)).toMatchObject({ sort: [], grouping: null });
  });

  test('a change writes only what differs from the view, and an explicit empty value for a cleared clause', () => {
    const cleared: ViewState = { ...SAVED, only: null, sort: [] };
    expect(applied('', addressOf(SAVED, cleared))).toBe('?only=&sort=');
    const back = applied('?only=&sort=', addressOf(SAVED, SAVED));
    expect(back).toBe('');
    expect(stateIn(back, SAVED)).toEqual(SAVED);
  });

  test('every change round-trips: what is written reads back as the state asked for', () => {
    const states: ViewState[] = [
      PLAIN_STATE,
      SAVED,
      { only: 'overdue', filter: { assignees: [ADA, null] }, grouping: null, sort: [] },
      {
        ...PLAIN_STATE,
        sort: [
          { key: 'priority', dir: 'desc' },
          { key: 'due', dir: 'asc' },
          { key: 'assignee', dir: 'desc' },
        ],
      },
      { ...PLAIN_STATE, sort: [{ key: 'due', dir: 'desc' }] },
      { ...SAVED, filter: { statuses: [STATUS, OTHER_STATUS], due: { kind: 'none' } } },
    ];
    for (const base of states) {
      for (const next of states) {
        expect(stateIn(applied('', addressOf(base, next)), base)).toEqual(next);
      }
    }
  });

  test('modified compares the canonical form: the same statuses in another order are the same view', () => {
    const base: ViewState = { ...PLAIN_STATE, filter: { statuses: [STATUS, OTHER_STATUS] } };
    expect(isModified(base, stateIn(`?status=${OTHER_STATUS},${STATUS}`, base))).toBe(false);
    expect(isModified(base, stateIn(`?status=${STATUS}`, base))).toBe(true);
  });

  test('the item open in the panel and the search are never part of a view', () => {
    expect(isModified(SAVED, stateIn(`?item=${ADA}&new=item`, SAVED))).toBe(false);
  });
});

describe('the saved definition (D-377, version 1)', () => {
  test('a state is saved with its defaults left out, and opens as the same state', () => {
    expect(definitionOf(PLAIN_STATE)).toEqual({ v: 1 });
    const definition = definitionOf(SAVED);
    expect(definition).toEqual({
      v: 1,
      only: 'mine',
      filter: { statuses: [STATUS], hideFinished: true },
      group: 'status',
      sort: 'due',
    });
    expect(stateOfDefinition(definition)).toEqual(SAVED);
  });

  test('Blocked only is saved as filter.blocked, with Overdue, opens as the same state, and reads back from the address', () => {
    const blocked = { ...PLAIN_STATE, only: 'overdue' as const, filter: { blocked: true } };
    const definition = definitionOf(blocked);
    expect(definition).toEqual({ v: 1, only: 'overdue', filter: { blocked: true } });
    expect(readDefinition(definition)).toEqual(definition);
    expect(stateOfDefinition(definition)).toEqual(blocked);
    expect(isModified(PLAIN_STATE, blocked)).toBe(true);
    expect(stateIn('?only=overdue&blocked=1', PLAIN_STATE)).toEqual(blocked);
  });

  test('the fields a view hides: by default the who and when columns, kept in a definition only where they differ', () => {
    // Nothing asked: the default set (Created by, Last edited by, Last edited), and nothing written for it.
    expect(hiddenOf(stateIn('', PLAIN_STATE))).toEqual(['createdBy', 'edited', 'editedBy']);
    expect(definitionOf(SAVED).fields).toBeUndefined();
    // Every column shown is `-`, a list is kept sorted, so the same choice is the same address.
    expect(hiddenOf(stateIn('?fields=-', PLAIN_STATE))).toEqual([]);
    expect(hiddenOf(stateIn('?fields=status,due', PLAIN_STATE))).toEqual(['due', 'status']);
    // No more than a saved view keeps, so Save never sends a definition the server refuses.
    const many = Array.from(
      { length: 40 },
      (_, at) => `field${String.fromCharCode(97 + (at % 26))}${'x'.repeat(Math.floor(at / 26))}`,
    );
    expect(hiddenOf(stateIn(`?fields=${many.join(',')}`, PLAIN_STATE))).toHaveLength(32);
    const shown: ViewState = { ...PLAIN_STATE, hidden: [] };
    expect(isModified(PLAIN_STATE, shown)).toBe(true);
    expect(addressOf(PLAIN_STATE, shown).fields).toBe('-');
    expect(
      isModified(PLAIN_STATE, { ...PLAIN_STATE, hidden: ['editedBy', 'createdBy', 'edited'] }),
    ).toBe(false);
    // Saved where it differs, and opened as the same state.
    const priorityOff: ViewState = { ...SAVED, hidden: ['priority'] };
    expect(definitionOf(priorityOff).fields).toEqual({ hidden: ['priority'] });
    expect(hiddenOf(stateOfDefinition(definitionOf(priorityOff)))).toEqual(['priority']);
    // Over a saved view that shows everything, the address left out is that view's own choice.
    const everything = stateOfDefinition({ v: 1, fields: { hidden: [] } });
    expect(hiddenOf(stateIn('', everything))).toEqual([]);
    expect(isModified(everything, stateIn('', everything))).toBe(false);
  });

  test('a Board’s density (D-394): comfortable by default and never written, the others kept in the address and the definition', () => {
    expect(densityOf(stateIn('', PLAIN_STATE))).toBe('comfortable');
    expect(definitionOf(SAVED).density).toBeUndefined();
    const compact: ViewState = { ...PLAIN_STATE, density: 'compact' };
    expect(addressOf(PLAIN_STATE, compact).density).toBe('compact');
    expect(isModified(PLAIN_STATE, compact)).toBe(true);
    expect(stateIn('?density=compact', PLAIN_STATE)).toEqual(compact);
    // Comfortable asked outright is the default: the same view, nothing written.
    expect(isModified(PLAIN_STATE, { ...PLAIN_STATE, density: 'comfortable' })).toBe(false);
    expect(definitionOf({ ...PLAIN_STATE, density: 'comfortable' })).toEqual({ v: 1 });
    // A word the definition cannot keep is the default, so Save never sends what the server refuses.
    expect(densityOf(stateIn('?density=default', PLAIN_STATE))).toBe('comfortable');
    // Saved where it differs, opened as the same state; over a spacious view, comfortable is an explicit change back.
    const spacious = stateOfDefinition({ v: 1, density: 'spacious' });
    expect(definitionOf(spacious)).toEqual({ v: 1, density: 'spacious' });
    expect(densityOf(stateIn('', spacious))).toBe('spacious');
    const back = { ...spacious, density: 'comfortable' as const };
    expect(addressOf(spacious, back).density).toBe('');
    expect(densityOf(stateIn(applied('', addressOf(spacious, back)), spacious))).toBe(
      'comfortable',
    );
  });

  test('a definition this build can read is read; a newer version or a broken one is not, and never throws', () => {
    expect(readDefinition({ v: 1, sort: 'due' })).toEqual({ v: 1, sort: 'due' });
    expect(readDefinition({ v: 2, sort: 'due', zoom: 'week' })).toBeNull();
    expect(readDefinition({ v: 1, sort: 'sideways' })).toBeNull();
    expect(readDefinition(null)).toBeNull();
    expect(readDefinition('v1')).toBeNull();
  });

  test('a view with the List table’s columns and a grouping this build lacks opens as the nearest state; its chain of sorts is drawn whole (D-431, D-432)', () => {
    const table = {
      v: 1,
      group: 'priority',
      sorts: [
        { key: 'due', dir: 'desc' },
        { key: 'title', dir: 'asc' },
      ],
      columns: { order: ['title', 'due'], widths: { title: 440 } },
    };
    const read = readDefinition(table);
    if (read === null)
      throw new Error('a definition with sorts and columns is one this build reads');
    const state = stateOfDefinition(read);
    const chain: TreeSort = [
      { key: 'due', dir: 'desc' },
      { key: 'title', dir: 'asc' },
    ];
    expect(state).toEqual({ only: null, filter: {}, grouping: null, sort: chain });
    // What this build writes of it is only what it draws: why the bar never saves over such a view (`keepsMoreThanDrawn`).
    expect(definitionOf(state)).toEqual({
      v: 1,
      sorts: [
        { key: 'due', dir: 'desc' },
        { key: 'title', dir: 'asc' },
      ],
    });
  });
});

describe('a chain of sorts in the address and the definition (D-432)', () => {
  const CHAIN: TreeSort = [
    { key: 'priority', dir: 'desc' },
    { key: 'due', dir: 'asc' },
  ];

  test('one key in its natural direction is a bare key, as old links wrote it; anything else names each direction', () => {
    expect(stateIn('?sort=due', PLAIN_STATE).sort).toEqual(DUE);
    expect(stateIn('?sort=created', PLAIN_STATE).sort).toEqual([{ key: 'created', dir: 'asc' }]);
    expect(applied('', addressOf(PLAIN_STATE, { ...PLAIN_STATE, sort: DUE }))).toBe('?sort=due');
    expect(applied('', addressOf(PLAIN_STATE, { ...PLAIN_STATE, sort: CHAIN }))).toBe(
      '?sort=priority.desc%2Cdue.asc',
    );
    const turned: TreeSort = [{ key: 'due', dir: 'desc' }];
    expect(applied('', addressOf(PLAIN_STATE, { ...PLAIN_STATE, sort: turned }))).toBe(
      '?sort=due.desc',
    );
    expect(stateIn('?sort=priority.desc,due.asc', PLAIN_STATE).sort).toEqual(CHAIN);
  });

  test('the same order written two ways is the same view: a bare key and its natural direction', () => {
    const base = stateIn('?sort=due', PLAIN_STATE);
    expect(isModified(base, stateIn('?sort=due.asc', PLAIN_STATE))).toBe(false);
    expect(isModified(base, stateIn('?sort=due.desc', PLAIN_STATE))).toBe(true);
    const saved = stateOfDefinition({ v: 1, sort: 'due' });
    expect(
      isModified(saved, stateOfDefinition({ v: 1, sorts: [{ key: 'due', dir: 'asc' }] })),
    ).toBe(false);
  });

  test('what cannot be a chain is dropped: an unknown key or direction, remaining, a key twice, a fourth key; manual is none', () => {
    expect(
      stateIn(
        '?sort=due.sideways,nonsense,remaining,title,title.desc,start,created,edited',
        PLAIN_STATE,
      ).sort,
    ).toEqual([
      { key: 'title', dir: 'asc' },
      { key: 'start', dir: 'asc' },
      { key: 'created', dir: 'asc' },
    ]);
    expect(stateIn('?sort=manual', PLAIN_STATE).sort).toEqual([]);
    expect(stateIn('?sort=due.asc.x', PLAIN_STATE).sort).toEqual([]);
  });

  test('a view keeps one natural key as `sort`, what an older tab reads, and anything else as `sorts`', () => {
    expect(definitionOf({ ...PLAIN_STATE, sort: PRIORITY })).toEqual({ v: 1, sort: 'priority' });
    expect(definitionOf({ ...PLAIN_STATE, sort: [{ key: 'priority', dir: 'asc' }] })).toEqual({
      v: 1,
      sorts: [{ key: 'priority', dir: 'asc' }],
    });
    expect(definitionOf({ ...PLAIN_STATE, sort: CHAIN })).toEqual({
      v: 1,
      sorts: [
        { key: 'priority', dir: 'desc' },
        { key: 'due', dir: 'asc' },
      ],
    });
    for (const sort of [DUE, PRIORITY, CHAIN, [{ key: 'edited', dir: 'asc' }] as TreeSort]) {
      const definition = definitionOf({ ...PLAIN_STATE, sort });
      expect(readDefinition(definition)).toEqual(definition);
      expect(stateOfDefinition(definition).sort).toEqual(sort);
    }
  });
});
