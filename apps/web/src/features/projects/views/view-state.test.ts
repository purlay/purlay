import { describe, expect, test } from 'bun:test';
import {
  PLAIN_STATE,
  addressOf,
  definitionFits,
  definitionOf,
  densityOf,
  hiddenOf,
  isModified,
  readDefinition,
  sharingParts,
  stateIn,
  stateOfDefinition,
  type ViewState,
} from './view-state';
import type { SavedViewDefinition, TreeSort } from '@purlay/types';
import { STANDARD_ORDER } from './list-columns';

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

// Not by status: a Board's own columns, which it holds as no grouping (`firstLevel`).
const SAVED: ViewState = {
  only: 'mine',
  filter: { statuses: [STATUS], hideFinished: true },
  grouping: 'priority',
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
      grouping: 'priority',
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

  test('label= is the labels a view filters by: ids kept sorted, so the same choice is the same address', () => {
    const state = stateIn(`?label=${OTHER_STATUS},${STATUS}`, PLAIN_STATE);
    expect(state.filter).toEqual({ labels: [OTHER_STATUS, STATUS] });
    expect(addressOf(PLAIN_STATE, state).label).toBe(`${STATUS},${OTHER_STATUS}`);
    const back = stateIn(applied('', addressOf(PLAIN_STATE, state)), PLAIN_STATE);
    expect(back.filter).toEqual({ labels: [STATUS, OTHER_STATUS] });
    expect(isModified(state, back)).toBe(false);
    expect(isModified(state, stateIn(`?label=${STATUS},${OTHER_STATUS}`, state))).toBe(false);
    // An empty label= over a view that filters by labels clears them.
    expect(stateIn('?label=', state).filter).toEqual({});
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
      group: 'priority',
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
    // Nothing asked: the default set (Start, Labels, Created by, Last edited by, Last edited), and nothing written for it.
    expect(hiddenOf(stateIn('', PLAIN_STATE))).toEqual([
      'createdBy',
      'edited',
      'editedBy',
      'labels',
      'start',
    ]);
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
      isModified(PLAIN_STATE, {
        ...PLAIN_STATE,
        hidden: ['editedBy', 'start', 'createdBy', 'edited', 'labels'],
      }),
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

  test('a Board’s hidden columns (D-464): sorted keys as lanes=, empty=hidden, round trips through the address and the definition', () => {
    const lanes: ViewState = {
      ...PLAIN_STATE,
      lanes: { hidden: [OTHER_STATUS, 'nobody', STATUS].sort(), empty: 'hidden' },
    };
    const address = addressOf(PLAIN_STATE, lanes);
    expect(address.lanes).toBe([OTHER_STATUS, 'nobody', STATUS].sort().join(','));
    expect(address.empty).toBe('hidden');
    expect(stateIn(applied('', address), PLAIN_STATE)).toEqual(lanes);
    expect(definitionOf(lanes)).toEqual({
      v: 1,
      lanes: { hidden: [OTHER_STATUS, 'nobody', STATUS].sort(), empty: 'hidden' },
    });
    expect(stateOfDefinition(definitionOf(lanes))).toEqual(lanes);
    // Either part alone, and neither: the clause is never written empty.
    expect(definitionOf(stateIn('?empty=hidden', PLAIN_STATE))).toEqual({
      v: 1,
      lanes: { empty: 'hidden' },
    });
    expect(definitionOf(stateIn(`?lanes=${STATUS}`, PLAIN_STATE))).toEqual({
      v: 1,
      lanes: { hidden: [STATUS] },
    });
    expect(stateIn('?lanes=&empty=shown', PLAIN_STATE)).toEqual(PLAIN_STATE);
    expect(definitionOf(PLAIN_STATE).lanes).toBeUndefined();
    // The same choice in another order is the same address: nothing modified.
    expect(isModified(lanes, stateIn(`?lanes=${STATUS},nobody,${OTHER_STATUS}`, lanes))).toBe(
      false,
    );
  });

  test('a Board’s hidden columns from outside (D-464): keys that cannot be one dropped, repeats once, at most 32', () => {
    expect(stateIn('?lanes=f:status,İş,,nobody,nobody,a b', PLAIN_STATE).lanes).toEqual({
      hidden: ['nobody'],
    });
    expect(stateIn(`?lanes=${'a'.repeat(65)}`, PLAIN_STATE).lanes).toBeUndefined();
    const many = Array.from({ length: 40 }, (_, at) => `k${String(at).padStart(2, '0')}`);
    const capped = stateIn(`?lanes=${many.join(',')}`, PLAIN_STATE).lanes?.hidden ?? [];
    expect(capped).toEqual(many.slice(0, 32));
    expect(readDefinition(definitionOf({ ...PLAIN_STATE, lanes: { hidden: capped } }))).not.toBe(
      null,
    );
    // A definition another client saved in its own order reads as this build's, so it is not Modified on opening.
    const saved = stateOfDefinition({ v: 1, lanes: { hidden: ['nobody', STATUS] } });
    expect(saved.lanes).toEqual({ hidden: [STATUS, 'nobody'].sort() });
    expect(isModified(saved, stateIn('', saved))).toBe(false);
  });

  test('over a saved view’s hidden columns an empty lanes= and empty= clear them, and Reset brings them back (D-464)', () => {
    const view = stateOfDefinition({ v: 1, lanes: { hidden: [STATUS], empty: 'hidden' } });
    const shown = { ...view, lanes: undefined };
    const address = addressOf(view, shown);
    expect(address.lanes).toBe('');
    expect(address.empty).toBe('');
    const read = stateIn(applied('', address), view);
    expect(read.lanes).toBeUndefined();
    expect(isModified(view, read)).toBe(true);
    expect(stateIn('', view)).toEqual(view);
  });

  test('a definition this build can read is read; a newer version or a broken one is not, and never throws', () => {
    expect(readDefinition({ v: 1, sort: 'due' })).toEqual({ v: 1, sort: 'due' });
    expect(readDefinition({ v: 2, sort: 'due', zoom: 'week' })).toBeNull();
    expect(readDefinition({ v: 1, sort: 'sideways' })).toBeNull();
    expect(readDefinition(null)).toBeNull();
    expect(readDefinition('v1')).toBeNull();
    // A Board's hidden columns are read (D-464); beside a clause of a later build the whole definition is not, so the screen
    // keeps it out of its writes (view-bar.test.tsx, "a view of a newer definition … is never saved over").
    expect(readDefinition({ v: 1, lanes: { hidden: ['nobody'] } })).toEqual({
      v: 1,
      lanes: { hidden: ['nobody'] },
    });
    expect(
      readDefinition({ v: 1, lanes: { hidden: ['nobody'] }, swimlanes: 'priority' }),
    ).toBeNull();
    expect(readDefinition({ v: 1, lanes: { hidden: ['nobody'], order: ['nobody'] } })).toBeNull();
  });

  test('a view with the List table’s columns, a grouping and a chain of sorts opens as itself, its chain drawn whole (D-431, D-432, D-433, D-439)', () => {
    const table = {
      v: 1,
      group: 'label',
      sorts: [
        { key: 'due', dir: 'desc' },
        { key: 'title', dir: 'asc' },
      ],
      columns: { order: ['title', 'due'], widths: { title: 440 } },
    };
    const read = readDefinition(table);
    if (read === null)
      throw new Error('a definition with sorts and columns is one this build reads');
    const state = stateOfDefinition(read, 'list');
    const chain: TreeSort = [
      { key: 'due', dir: 'desc' },
      { key: 'title', dir: 'asc' },
    ];
    expect(state).toEqual({
      only: null,
      filter: {},
      grouping: 'label',
      sort: chain,
      order: ['due', ...STANDARD_ORDER.filter((key) => key !== 'due')],
      widths: [['title', 440]],
    });
    // What this build writes of it is what it draws, the grouping by labels included (`keepsMoreThanDrawn`).
    expect(definitionOf(state, 'list')).toEqual({
      v: 1,
      group: 'label',
      sorts: [
        { key: 'due', dir: 'desc' },
        { key: 'title', dir: 'asc' },
      ],
      columns: {
        order: ['due', ...STANDARD_ORDER.filter((key) => key !== 'due')],
        widths: { title: 440 },
      },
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

describe('the List’s columns in the address and the definition (D-433)', () => {
  const LIST = 'list';
  const LAUNCH = ['status', 'assignee', 'due', 'priority', 'estimate'];
  const shownIn = (state: ViewState): readonly string[] => {
    const hidden = new Set(hiddenOf(state));
    return (state.order ?? STANDARD_ORDER).filter((key) => !hidden.has(key));
  };

  test('the standard List writes nothing for its columns in the address, and shows the launch set', () => {
    expect(addressOf(PLAIN_STATE, PLAIN_STATE, LIST)).toMatchObject({
      cols: null,
      w: null,
      fields: null,
    });
    expect(shownIn(stateIn('', PLAIN_STATE, LIST))).toEqual(LAUNCH);
    expect(definitionOf(PLAIN_STATE, LIST)).toEqual({
      v: 1,
      columns: { order: [...STANDARD_ORDER] },
    });
  });

  test('cols= is the shown columns in order; hidden and order read back, and the address round-trips', () => {
    const state = stateIn('?cols=due,status,start', PLAIN_STATE, LIST);
    expect(shownIn(state)).toEqual(['due', 'status', 'start']);
    expect(hiddenOf(state)).toEqual([
      'assignee',
      'createdBy',
      'edited',
      'editedBy',
      'estimate',
      'labels',
      'priority',
    ]);
    expect(addressOf(PLAIN_STATE, state, LIST).cols).toBe('due,status,start');
    expect(addressOf(PLAIN_STATE, state, LIST).fields).toBeNull();
    expect(isModified(PLAIN_STATE, state, LIST)).toBe(true);
    expect(stateIn(applied('', addressOf(PLAIN_STATE, state, LIST)), PLAIN_STATE, LIST)).toEqual(
      state,
    );
  });

  test('cols=- shows no column past Item; unknown keys, Item and repeats are dropped', () => {
    expect(shownIn(stateIn('?cols=-', PLAIN_STATE, LIST))).toEqual([]);
    expect(
      shownIn(stateIn('?cols=constructor,title,due,stickers,due,toString', PLAIN_STATE, LIST)),
    ).toEqual(['due']);
    expect(addressOf(PLAIN_STATE, stateIn('?cols=-', PLAIN_STATE, LIST), LIST).cols).toBe('-');
  });

  test('cols= naming no column this build has is no ask: the view keeps its own columns, unmodified', () => {
    for (const written of ['constructor', 'stickers,toString', 'title', ',,']) {
      const state = stateIn(`?cols=${written}`, PLAIN_STATE, LIST);
      expect(shownIn(state)).toEqual(LAUNCH);
      expect(isModified(PLAIN_STATE, state, LIST)).toBe(false);
    }
    const own: ViewState = {
      ...PLAIN_STATE,
      hidden: ['createdBy', 'edited', 'editedBy', 'estimate'],
    };
    expect(shownIn(stateIn('?cols=stickers', own, LIST))).toEqual(shownIn(own));
  });

  test('cols= naming Labels shows it, and the address round-trips', () => {
    const state = stateIn('?cols=due,labels', PLAIN_STATE, LIST);
    expect(shownIn(state)).toEqual(['due', 'labels']);
    expect(addressOf(PLAIN_STATE, state, LIST).cols).toBe('due,labels');
    expect(stateIn(applied('', addressOf(PLAIN_STATE, state, LIST)), PLAIN_STATE, LIST)).toEqual(
      state,
    );
  });

  test('the launch set asked outright is the standard List: not modified, nothing written', () => {
    const state = stateIn(`?cols=${LAUNCH.join(',')}`, PLAIN_STATE, LIST);
    expect(isModified(PLAIN_STATE, state, LIST)).toBe(false);
    expect(state).toEqual(PLAIN_STATE);
  });

  test('an old fields= link still reads, Start and Estimate out of it as before they shipped, and is written back as cols=', () => {
    const state = stateIn('?fields=status,due', PLAIN_STATE, LIST);
    expect(shownIn(state)).toEqual(['assignee', 'priority', 'createdBy', 'editedBy', 'edited']);
    expect(addressOf(PLAIN_STATE, state, LIST)).toMatchObject({
      fields: null,
      cols: 'assignee,priority,createdBy,editedBy,edited',
    });
    // Naming the default set, it is the List of then: Estimate is not drawn.
    expect(shownIn(stateIn('?fields=createdBy,edited,editedBy', PLAIN_STATE, LIST))).toEqual([
      'status',
      'assignee',
      'due',
      'priority',
    ]);
  });

  test('asked cols= wins over an asked fields=', () => {
    expect(shownIn(stateIn('?fields=-&cols=due', PLAIN_STATE, LIST))).toEqual(['due']);
  });

  test('a Board keeps fields= and never writes cols= or w=', () => {
    const state: ViewState = { ...PLAIN_STATE, hidden: ['estimate'], widths: [['due', 120]] };
    expect(addressOf(PLAIN_STATE, state)).toMatchObject({
      fields: 'estimate',
      cols: null,
      w: null,
    });
    expect(definitionOf({ ...state, order: ['due'] })).toEqual({
      v: 1,
      fields: { hidden: ['estimate'] },
    });
  });

  test('w= keeps changed widths, snapped; an empty w= over a view clears its widths', () => {
    const state = stateIn('?w=due.121,title.440,stickers.200', PLAIN_STATE, LIST);
    expect(state.widths).toEqual([
      ['due', 120],
      ['title', 440],
    ]);
    expect(addressOf(PLAIN_STATE, state, LIST).w).toBe('due.120,title.440');
    const saved = stateOfDefinition({ v: 1, columns: { widths: { due: 120 } } });
    const reset: ViewState = { ...saved, widths: [] };
    expect(addressOf(saved, reset, LIST).w).toBe('');
    expect(stateIn(applied('', addressOf(saved, reset, LIST)), saved, LIST).widths).toBeUndefined();
  });

  test('over a saved view, cols= keeps its hidden columns in their places', () => {
    const saved = stateOfDefinition({
      v: 1,
      fields: { hidden: ['assignee', 'createdBy', 'edited', 'editedBy'] },
      columns: { order: ['due', 'assignee', 'status', 'start'] },
    });
    // Nothing asked: the view's own columns, unmodified.
    expect(stateIn('', saved, LIST)).toEqual(saved);
    expect(isModified(saved, stateIn('', saved, LIST), LIST)).toBe(false);
    // Status moved before Due: Assignee, hidden, keeps its slot.
    const moved = stateIn('?cols=status,due,start,priority,estimate', saved, LIST);
    expect(moved.order?.slice(0, 4)).toEqual(['status', 'assignee', 'due', 'start']);
    expect(definitionOf(moved, LIST).columns?.order?.slice(0, 4)).toEqual([
      'status',
      'assignee',
      'due',
      'start',
    ]);
  });

  test('a List view keeps its whole order, always, and only the widths changed', () => {
    const state: ViewState = {
      ...PLAIN_STATE,
      order: ['due', ...STANDARD_ORDER.filter((key) => key !== 'due')],
      widths: [['title', 440]],
    };
    const definition = definitionOf(state, LIST);
    expect(definition.columns).toEqual({ order: [...(state.order ?? [])], widths: { title: 440 } });
    expect(stateOfDefinition(definition, LIST)).toEqual(state);
    // The standard order is written too: `columns` is what says this build wrote the view (D-433).
    expect(definitionOf(PLAIN_STATE, LIST).columns).toEqual({ order: [...STANDARD_ORDER] });
    expect(definitionOf(PLAIN_STATE).columns).toBeUndefined();
  });

  test('kept widths are read by their own keys alone: constructor, toString and valueOf are no width', () => {
    const kept = readDefinition(
      JSON.parse(
        '{"v":1,"columns":{"order":["constructor","due"],"widths":{"constructor":200,"toString":120,"valueOf":64,"due":120}}}',
      ),
    );
    if (kept === null) throw new Error('the pattern lets these keys through (D-431)');
    const state = stateOfDefinition(kept, LIST);
    expect(state.widths).toEqual([['due', 120]]);
    expect(state.order?.[0]).toBe('due');
  });

  test('a legacy view opens unmodified, and Save writes back what it showed, with columns', () => {
    const shapes: readonly SavedViewDefinition[] = [
      { v: 1 },
      { v: 1, fields: { hidden: [] } },
      { v: 1, fields: { hidden: ['priority'] } },
      { v: 1, sort: 'due', group: 'status' },
    ];
    for (const shape of shapes) {
      const base = stateOfDefinition(shape, LIST);
      expect(isModified(base, stateIn('', base, LIST), LIST)).toBe(false);
      const saved = definitionOf(base, LIST);
      expect(saved.columns).toEqual({ order: [...STANDARD_ORDER] });
      // Read back as this build's, it shows the same columns: nothing gained, nothing lost.
      expect(shownIn(stateOfDefinition(saved, LIST))).toEqual(shownIn(base));
    }
  });

  test('a List view saved without columns is read as the List of then, whatever its time: Start and Estimate stay hidden', () => {
    // No timestamp is read: a rename, a share or a duplicate (a new row) of an old view changes none of this.
    expect(shownIn(stateOfDefinition({ v: 1 }, LIST))).toEqual([
      'status',
      'assignee',
      'due',
      'priority',
    ]);
    const base = stateOfDefinition({ v: 1, fields: { hidden: ['priority'] } }, LIST);
    expect(hiddenOf(base)).toEqual(['estimate', 'labels', 'priority', 'start']);
    expect(isModified(base, stateIn('', base, LIST), LIST)).toBe(false);
    // Hiding nothing then meant every column of then: the who-and-when columns show, Start and Estimate do not.
    expect(shownIn(stateOfDefinition({ v: 1, fields: { hidden: [] } }, LIST))).toEqual([
      'status',
      'assignee',
      'due',
      'priority',
      'createdBy',
      'editedBy',
      'edited',
    ]);
  });

  test('a List view with columns is this build’s: the model’s defaults apply, Estimate shown, Start hidden', () => {
    expect(
      shownIn(stateOfDefinition({ v: 1, columns: { order: [...STANDARD_ORDER] } }, LIST)),
    ).toEqual(['status', 'assignee', 'due', 'priority', 'estimate']);
    const showsStart = stateOfDefinition(
      {
        v: 1,
        fields: { hidden: ['createdBy', 'edited', 'editedBy'] },
        columns: { widths: { due: 120 } },
      },
      LIST,
    );
    expect(shownIn(showsStart)).toContain('start');
    // A later build's column key keeps it this build's view too: the guard, not the legacy rule, handles it (D-431).
    expect(
      shownIn(stateOfDefinition({ v: 1, columns: { order: ['later', 'due'] } }, LIST)),
    ).toContain('estimate');
  });

  test('a List view saved with an order that lacks Labels reads it hidden; one whose order names it shows it (D-439)', () => {
    const before = STANDARD_ORDER.filter((key) => key !== 'labels');
    const old = stateOfDefinition({ v: 1, columns: { order: before } }, LIST);
    expect(hiddenOf(old)).toContain('labels');
    expect(shownIn(old)).not.toContain('labels');
    expect(isModified(old, stateIn('', old, LIST), LIST)).toBe(false);
    // Hiding other fields keeps Labels out of an old view too.
    const hidesOther = stateOfDefinition(
      { v: 1, fields: { hidden: ['priority'] }, columns: { order: before } },
      LIST,
    );
    expect(hiddenOf(hidesOther)).toEqual(['labels', 'priority']);
    // An order that names Labels, the field not hidden, is the person's choice: shown.
    const shows = stateOfDefinition(
      {
        v: 1,
        fields: { hidden: ['createdBy', 'edited', 'editedBy'] },
        columns: { order: [...STANDARD_ORDER] },
      },
      LIST,
    );
    expect(shownIn(shows)).toContain('labels');
    expect(hiddenOf(shows)).not.toContain('labels');
    // A legacy view, with no columns at all, keeps it hidden too.
    expect(hiddenOf(stateOfDefinition({ v: 1 }, LIST))).toContain('labels');
    expect(hiddenOf(stateOfDefinition({ v: 1, fields: { hidden: [] } }, LIST))).toContain('labels');
  });

  test('a Board’s fields are read as kept, with or without columns: its estimate is no new List column', () => {
    expect(hiddenOf(stateOfDefinition({ v: 1, fields: { hidden: ['comments'] } }))).toEqual([
      'comments',
    ]);
    expect(hiddenOf(stateOfDefinition({ v: 1 }))).not.toContain('estimate');
  });
});

describe('the bound a definition is held to (D-377, spec §9.1)', () => {
  test('a definition over 4 096 octets does not fit; one at the bound does', () => {
    const people = (count: number): (string | null)[] =>
      Array.from(
        { length: count },
        (_, at) => `0199155c-8100-7b7f-8c11-${String(at).padStart(12, '0')}`,
      );
    const crowded: SavedViewDefinition = { v: 1, filter: { assignees: people(120) } };
    expect(definitionFits(crowded)).toBe(false);
    expect(definitionFits({ v: 1, filter: { assignees: people(10) } })).toBe(true);
    const order = [...STANDARD_ORDER];
    expect(definitionFits({ v: 1, columns: { order } })).toBe(true);
  });
});

describe('a new view state beside the last one (D-445)', () => {
  test('keeps each part that says the same as the same object, and takes each changed part', () => {
    const sort: TreeSort = [{ key: 'due', dir: 'asc' }];
    const was = { grouping: 'status', sort, filter: { mine: true }, order: ['due'] };
    const now = {
      grouping: 'priority',
      sort: [{ key: 'due', dir: 'asc' }] as TreeSort,
      filter: { mine: true },
      order: ['status'],
    };
    const shared = sharingParts(was, now);
    expect(shared).toEqual(now);
    expect(shared.sort).toBe(was.sort);
    expect(shared.filter).toBe(was.filter);
    expect(shared.order).toBe(now.order);
    expect(shared.grouping).toBe('priority');
  });
});
