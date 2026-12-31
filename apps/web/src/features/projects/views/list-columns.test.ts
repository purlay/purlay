import { describe, expect, test } from 'bun:test';
import { CALC_COLUMNS } from '@purlay/types';
import {
  ITEM_COLUMN,
  LIST_COLUMNS,
  STANDARD_ORDER,
  columnOf,
  columnOrder,
  columnTemplate,
  draggedWidth,
  drawnColumns,
  gripOf,
  placedAtShown,
  LEGACY_ADDED,
  PERSON_COLUMNS,
  hiddenInLegacy,
  hiddenSinceSaved,
  keepsUnknownColumns,
  labelChipsFit,
  standardWidthOf,
  movedAmongShown,
  placedAmongShown,
  shownOrder,
  shownPlace,
  snapWidth,
  widthOf,
  widthsAddress,
  widthsIn,
  widthsOf,
  widthsRecord,
  withFields,
  withShownOrder,
  withWidth,
  withoutStandingFields,
} from './list-columns';
import { DEFAULT_HIDDEN } from '../parts/view-fields';
import { SORT_KEY_OF_COLUMN } from './sort-chain';

describe('the column model', () => {
  test('Item is first and locked; the standard order and widths are the design table', () => {
    expect([...LIST_COLUMNS.keys()]).toEqual([
      'title',
      'status',
      'assignee',
      'start',
      'due',
      'priority',
      'estimate',
      'labels',
      'createdBy',
      'editedBy',
      'edited',
    ]);
    expect(ITEM_COLUMN).toBe('title');
    expect(STANDARD_ORDER[0]).toBe('status');
    expect(STANDARD_ORDER).not.toContain('title');
    // The columns the contract lets a calculation stand under are these, no more and no fewer (D-542).
    expect<readonly string[]>(CALC_COLUMNS).toEqual(STANDARD_ORDER);
    expect(columnOf('title')).toMatchObject({ width: 360, min: 240, max: 720 });
    expect(columnOf('estimate')).toMatchObject({ width: 100, min: 64, max: 140, end: true });
    expect(columnOf('assignee')).toMatchObject({ width: 148, min: 44, max: 280 });
    expect(columnOf('labels')).toMatchObject({ width: 120, min: 96, max: 360, shown: false });
  });

  test('the lists that name columns are read off the model: the hidden by default, the people, the sort keys', () => {
    const keys = [...LIST_COLUMNS.keys()];
    expect(DEFAULT_HIDDEN).toEqual(keys.filter((key) => columnOf(key)?.shown === false).toSorted());
    expect(DEFAULT_HIDDEN).toEqual(['createdBy', 'edited', 'editedBy', 'labels', 'start']);
    expect(PERSON_COLUMNS).toEqual(['assignee', 'createdBy', 'editedBy']);
    // Every column sorts but Labels and Last edited by, which no sort key orders (D-432, D-439).
    expect(keys.filter((key) => !SORT_KEY_OF_COLUMN.has(key))).toEqual(['labels', 'editedBy']);
  });

  test('a key no column has, an inherited property among them, is no column', () => {
    for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'stickers', 'check'])
      expect(columnOf(key)).toBeUndefined();
  });

  test('every width is on the 4 px step within its bounds', () => {
    for (const column of LIST_COLUMNS.values()) {
      for (const width of [column.width, column.min, column.max]) expect(width % 4).toBe(0);
      expect(column.min).toBeLessThanOrEqual(column.width);
      expect(column.width).toBeLessThanOrEqual(column.max);
    }
  });
});

describe('order', () => {
  test('nothing asked is the standard order', () => {
    expect(columnOrder(undefined)).toEqual(STANDARD_ORDER);
  });

  test('keys missing from a kept order are appended at its end, in the standard order', () => {
    expect(columnOrder(['due', 'status'])).toEqual([
      'due',
      'status',
      'assignee',
      'start',
      'priority',
      'estimate',
      'labels',
      'createdBy',
      'editedBy',
      'edited',
    ]);
  });

  test('unknown keys, Item, inherited names and repeats are ignored, never unreadable', () => {
    expect(
      columnOrder(['constructor', 'stickers', 'title', 'due', 'due', 'toString', 'status']).slice(
        0,
        3,
      ),
    ).toEqual(['due', 'status', 'assignee']);
  });

  // The standard List hides Start: Due is shown right after it, Assignee right before it.
  const STANDARD_HIDDEN = new Set(['createdBy', 'edited', 'editedBy', 'labels', 'start']);

  test('a shown column moves one shown place, past a hidden one, never past either end', () => {
    // Due over the hidden Start to Assignee's place; Start keeps its own (the address names only shown columns, D-433).
    expect(movedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'due', -1).slice(0, 4)).toEqual([
      'status',
      'due',
      'start',
      'assignee',
    ]);
    expect(movedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'status', 1).slice(0, 2)).toEqual([
      'assignee',
      'status',
    ]);
    expect(movedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'status', -1)).toBe(STANDARD_ORDER);
    expect(movedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'estimate', 1)).toBe(STANDARD_ORDER);
    // A hidden column, or a key no column has, does not move.
    expect(movedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'start', -1)).toBe(STANDARD_ORDER);
    expect(movedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'labels', 1)).toBe(STANDARD_ORDER);
    expect(movedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'stickers', 1)).toBe(STANDARD_ORDER);
  });

  test('a shown column dropped on a row is placed before it; on a hidden row, before the next shown one', () => {
    const shown = (order: readonly string[]): readonly string[] =>
      shownOrder(order, STANDARD_HIDDEN);
    expect(shown(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'due', 'status'))).toEqual([
      'due',
      'status',
      'assignee',
      'priority',
      'estimate',
    ]);
    // Dropped on the hidden Start: before Due, the next shown column.
    expect(shown(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'status', 'start'))).toEqual([
      'assignee',
      'status',
      'due',
      'priority',
      'estimate',
    ]);
    // On the last hidden rows: at the end.
    expect(shown(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'status', 'edited'))).toEqual([
      'assignee',
      'due',
      'priority',
      'estimate',
      'status',
    ]);
    expect(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'due', 'due')).toBe(STANDARD_ORDER);
    expect(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'start', 'status')).toBe(
      STANDARD_ORDER,
    );
    expect(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'stickers', 'due')).toBe(
      STANDARD_ORDER,
    );
    expect(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'due', 'stickers')).toBe(
      STANDARD_ORDER,
    );
  });

  test('the shown columns written in the places shown columns hold; a hidden one keeps its own', () => {
    expect(withShownOrder(['status', 'start', 'due'], ['due', 'status'])).toEqual([
      'due',
      'start',
      'status',
    ]);
  });

  test('the columns drawn: the box, Item, then the shown ones in order', () => {
    expect(drawnColumns(['due', 'status', 'assignee'], new Set(['assignee']))).toEqual([
      'check',
      'title',
      'due',
      'status',
    ]);
  });

  test('a shown column’s place counts from 1 with Item first; the box is not one, a hidden column has none', () => {
    const hidden = new Set(['assignee']);
    const order = ['due', 'assignee', 'status'];
    expect(shownPlace(order, hidden, ITEM_COLUMN)).toBe(1);
    expect(shownPlace(order, hidden, 'due')).toBe(2);
    expect(shownPlace(order, hidden, 'status')).toBe(3);
    expect(shownPlace(order, hidden, 'assignee')).toBe(0);
  });

  test('the shown columns as an address lists them, Item left out', () => {
    expect(
      shownOrder(STANDARD_ORDER, new Set(['start', 'labels', 'createdBy', 'editedBy', 'edited'])),
    ).toEqual(['status', 'assignee', 'due', 'priority', 'estimate']);
  });
});

describe('widths', () => {
  test('a width is snapped to the 4 px step and kept within its column', () => {
    expect(snapWidth('due', 101)).toBe(100);
    expect(snapWidth('due', 102)).toBe(104);
    expect(snapWidth('due', 10)).toBe(80);
    expect(snapWidth('due', 900)).toBe(160);
    expect(snapWidth('title', 440)).toBe(440);
    expect(snapWidth('labels', 10)).toBe(96);
    expect(snapWidth('labels', 900)).toBe(360);
    expect(snapWidth('stickers', 120)).toBeNull();
    expect(snapWidth('constructor', 120)).toBeNull();
  });

  test('kept widths read only own known keys, snapped, defaults dropped, sorted', () => {
    const kept: Record<string, number> = JSON.parse(
      '{"constructor":200,"toString":120,"valueOf":64,"due":120,"title":360,"status":1000,"stickers":200}',
    ) as Record<string, number>;
    expect(widthsOf(kept)).toEqual([
      ['due', 120],
      ['status', 240],
    ]);
    expect(widthsOf(undefined)).toEqual([]);
  });

  test('a width is the kept one, else the column default', () => {
    const widths = widthsOf({ due: 120 });
    expect(widthOf(widths, 'due')).toBe(120);
    expect(widthOf(widths, 'status')).toBe(128);
  });

  test('Item is 312 wide, not 360, while Labels is drawn beside it', () => {
    expect(standardWidthOf('title')).toBe(360);
    expect(standardWidthOf('title', ['check', 'title', 'status'])).toBe(360);
    expect(standardWidthOf('title', ['check', 'title', 'status', 'labels'])).toBe(312);
    expect(standardWidthOf('status', ['check', 'title', 'labels'])).toBe(128);
    expect(standardWidthOf('stickers')).toBe(0);
    expect(widthOf([], 'title', ['check', 'title', 'labels'])).toBe(312);
    expect(widthOf([['title', 440]], 'title', ['check', 'title', 'labels'])).toBe(440);
  });

  test('a Labels cell draws one chip at least, then one more for each 84 px', () => {
    expect(labelChipsFit(96)).toBe(1);
    expect(labelChipsFit(120)).toBe(1);
    expect(labelChipsFit(192)).toBe(2);
    expect(labelChipsFit(360)).toBe(4);
  });

  test('setting a width back to the default drops it', () => {
    const widths = withWidth(widthsOf({ due: 120 }), 'status', 200);
    expect(widths).toEqual([
      ['due', 120],
      ['status', 200],
    ]);
    expect(withWidth(widths, 'due', null)).toEqual([['status', 200]]);
    expect(withWidth(widths, 'status', 128)).toEqual([['due', 120]]);
    expect(withWidth(widths, 'stickers', 200)).toBe(widths);
  });

  test('widths as a definition keeps them: a record of own keys, none when nothing changed', () => {
    const record = widthsRecord(widthsOf({ due: 120, title: 440 }));
    expect(record).toEqual({ due: 120, title: 440 });
    expect(Object.getPrototypeOf(record)).toBe(Object.prototype);
    expect(widthsRecord([])).toBeUndefined();
  });

  test('widths as the address writes them, and read back', () => {
    const widths = widthsOf({ due: 120, title: 440 });
    expect(widthsAddress(widths)).toBe('due.120,title.440');
    expect(widthsAddress([])).toBeNull();
    expect(widthsIn('title.440,due.121,stickers.200,constructor.100,due,x.y,status.')).toEqual([
      ['due', 120],
      ['title', 440],
    ]);
    expect(widthsIn('')).toEqual([]);
  });
});

describe('the frame', () => {
  const launch = drawnColumns(
    STANDARD_ORDER,
    new Set(['start', 'labels', 'createdBy', 'editedBy', 'edited']),
  );

  test('wide enough: every column at its width, Item takes the slack, nothing pinned', () => {
    expect(columnTemplate(launch, [], 1038)).toEqual({
      template: '36px minmax(360px, 1fr) 128px 148px 96px 96px 100px',
      pinned: false,
      width: 964,
      pinnedWidth: 0,
    });
  });

  test('narrower than the columns: Item pinned, at most 40 % of the frame', () => {
    expect(columnTemplate(launch, [], 880)).toEqual({
      template: '36px minmax(352px, 1fr) 128px 148px 96px 96px 100px',
      pinned: true,
      width: 956,
      // The box and the capped Item: what a focused cell is scrolled clear of.
      pinnedWidth: 388,
    });
    // 964 px of columns fit 1 000: nothing to pin.
    expect(columnTemplate(launch, [], 1000).pinned).toBe(false);
  });

  test('the launch set with Labels fits the 1 038 px a 1440 window with its sidebar gives the List: nothing pinned', () => {
    const withLabels = drawnColumns(
      STANDARD_ORDER,
      new Set(['start', 'createdBy', 'editedBy', 'edited']),
    );
    expect(columnTemplate(withLabels, [], 1038)).toEqual({
      template: '36px minmax(312px, 1fr) 128px 148px 96px 96px 100px 120px',
      pinned: false,
      width: 1036,
      pinnedWidth: 0,
    });
  });

  test('pinned columns that would take more than half the frame unpin', () => {
    expect(columnTemplate(launch, [], 340).pinned).toBe(false);
    expect(columnTemplate(launch, [], 340).template).toContain('minmax(360px, 1fr)');
  });

  test('a frame not measured yet pins nothing', () => {
    expect(columnTemplate(launch, [], 0).pinned).toBe(false);
  });

  test('a project’s fields and the head’s "+" are tracks of their own widths after the columns, and count in their room (D-457)', () => {
    const own = new Map([
      ['f:0199155c-7302-7b7f-8c11-2a4d3f9e1b70', 132],
      ['add-field', 36],
    ]);
    const fielded = [...launch, ...own.keys()];
    expect(columnTemplate(fielded, [], 1038, own)).toEqual({
      template: '36px minmax(360px, 1fr) 128px 148px 96px 96px 100px 132px 36px',
      pinned: true,
      width: 1132,
      pinnedWidth: 396,
    });
    // Every column's grip runs to the frame, the fields after it counted; a field's stands as any other's.
    expect(gripOf(fielded, [], 1038, 'due', own)?.edge).toBe('end');
    expect(gripOf(fielded, [], 1038, 'f:0199155c-7302-7b7f-8c11-2a4d3f9e1b70', own)).toMatchObject({
      edge: 'end',
      from: 132,
    });
  });

  test('a kept width is drawn', () => {
    expect(columnTemplate(launch, widthsOf({ due: 120, title: 440 }), 2000).template).toBe(
      '36px minmax(440px, 1fr) 128px 148px 120px 96px 100px',
    );
  });
});

describe('a head carried among the others (D-440)', () => {
  const hidden = new Set(['start', 'labels', 'createdBy', 'editedBy', 'edited']);

  test('lands at a place among the shown columns, counted without it; the hidden keep theirs', () => {
    expect(shownOrder(placedAtShown(STANDARD_ORDER, hidden, 'priority', 0), hidden)).toEqual([
      'priority',
      'status',
      'assignee',
      'due',
      'estimate',
    ]);
    expect(shownOrder(placedAtShown(STANDARD_ORDER, hidden, 'status', 4), hidden)).toEqual([
      'assignee',
      'due',
      'priority',
      'estimate',
      'status',
    ]);
    // Past either end is the end.
    expect(shownOrder(placedAtShown(STANDARD_ORDER, hidden, 'status', 99), hidden).at(-1)).toBe(
      'status',
    );
    expect(placedAtShown(STANDARD_ORDER, hidden, 'due', 2)).toBe(STANDARD_ORDER);
    expect(placedAtShown(STANDARD_ORDER, hidden, 'start', 0)).toBe(STANDARD_ORDER);
    expect(placedAtShown(STANDARD_ORDER, hidden, 'title', 0)).toBe(STANDARD_ORDER);
    expect(placedAtShown(STANDARD_ORDER, hidden, 'constructor', 0)).toBe(STANDARD_ORDER);
  });
});

describe('a grip (D-440)', () => {
  const drawn = drawnColumns(
    STANDARD_ORDER,
    new Set(['start', 'labels', 'createdBy', 'editedBy', 'edited']),
  );
  // The launch set: 36 + 360 + 128 + 148 + 96 + 96 + 100 = 964 px.

  test('with room to spare, Item takes it: each column’s grip is on its start edge, growing it only by the room', () => {
    expect(gripOf(drawn, [], 1038, 'due')).toEqual({
      edge: 'start',
      from: 96,
      least: 80,
      most: 160,
    });
    // 74 px to spare: Status grows to 128 + 72 on the step, short of its 240.
    expect(gripOf(drawn, [], 1038, 'status')).toEqual({
      edge: 'start',
      from: 128,
      least: 96,
      most: 200,
    });
    expect(gripOf(drawn, [], 1038, ITEM_COLUMN)).toBeNull();
    expect(gripOf(drawn, [], 1038, 'check')).toBeNull();
    expect(gripOf(drawn, [], 1038, 'start')).toBeNull();
  });

  test('with no room, every grip is on the end edge, Item’s too, narrowing only until the columns fit', () => {
    // 964 in 900: 64 over.
    expect(gripOf(drawn, [], 900, 'status')).toEqual({
      edge: 'end',
      from: 128,
      least: 96,
      most: 240,
    });
    expect(gripOf(drawn, [], 940, 'status')).toEqual({
      edge: 'end',
      from: 128,
      least: 104,
      most: 240,
    });
    // Pinned there (360 is 40 % of 900): no wider than that while it is.
    expect(gripOf(drawn, [], 900, ITEM_COLUMN)).toEqual({
      edge: 'end',
      from: 360,
      least: 296,
      most: 360,
    });
    // Not pinned (in a frame of 300 the pinned columns would take more than half), it widens to its own most.
    expect(columnTemplate(drawn, [], 300).pinned).toBe(false);
    expect(gripOf(drawn, [], 300, ITEM_COLUMN)?.most).toBe(720);
  });

  test('a pinned Item is dragged from its pinned width, up to its cap of 40 % of the frame', () => {
    // A 700 px frame pins Item at 280.
    expect(columnTemplate(drawn, [], 700).pinned).toBe(true);
    expect(gripOf(drawn, [], 700, ITEM_COLUMN)).toEqual({
      edge: 'end',
      from: 280,
      least: 240,
      most: 280,
    });
  });

  test('a drag follows the pointer on the edge, on the 4 px step, within the bounds', () => {
    const end = { edge: 'end', from: 128, least: 96, most: 240 } as const;
    expect(draggedWidth(end, 13)).toBe(140);
    expect(draggedWidth(end, -500)).toBe(96);
    expect(draggedWidth(end, 500)).toBe(240);
    const start = { edge: 'start', from: 128, least: 96, most: 216 } as const;
    // The start edge moves left to grow.
    expect(draggedWidth(start, -40)).toBe(168);
    expect(draggedWidth(start, -400)).toBe(216);
    expect(draggedWidth(start, 30)).toBe(100);
    expect(draggedWidth(start, 40)).toBe(96);
  });
});

describe('saved views', () => {
  test('a view saved before the model had no Start or Estimate: they stay hidden in it, whatever else it hides', () => {
    expect(LEGACY_ADDED).toEqual(['estimate', 'labels', 'start']);
    expect(hiddenInLegacy(['createdBy'])).toEqual(['createdBy', 'estimate', 'labels', 'start']);
    expect(hiddenInLegacy(['createdBy', 'start'])).toEqual([
      'createdBy',
      'estimate',
      'labels',
      'start',
    ]);
    expect(hiddenInLegacy([])).toEqual(['estimate', 'labels', 'start']);
  });

  test('a saved order lacking Labels keeps it hidden; one naming it leaves hidden as it was', () => {
    const before = STANDARD_ORDER.filter((key) => key !== 'labels');
    expect(hiddenSinceSaved(['createdBy'], before)).toEqual(['createdBy', 'labels']);
    expect(hiddenSinceSaved([], [...before, 'labels'])).toEqual([]);
    expect(hiddenSinceSaved(['labels', 'createdBy'], [...before, 'labels'])).toEqual([
      'createdBy',
      'labels',
    ]);
  });

  test('columns naming a key this build has no column for are kept for a later build', () => {
    expect(keepsUnknownColumns(undefined)).toBe(false);
    expect(keepsUnknownColumns({ order: ['due', 'status'] })).toBe(false);
    expect(keepsUnknownColumns({ widths: { title: 440 } })).toBe(false);
    expect(keepsUnknownColumns({ order: ['labels'] })).toBe(false);
    expect(keepsUnknownColumns({ order: ['stickers'] })).toBe(true);
    expect(keepsUnknownColumns({ widths: { stickers: 200 } })).toBe(true);
    expect(keepsUnknownColumns({ widths: { constructor: 200 } })).toBe(true);
  });
});

describe('a project’s own fields among the columns (D-457, #2273)', () => {
  const A = 'f:0199155c-7301-7b7f-8c11-2a4d3f9e1b70';
  const B = 'f:0199155c-7302-7b7f-8c11-2a4d3f9e1b70';
  const C = 'f:0199155c-7303-7b7f-8c11-2a4d3f9e1b70';
  const FIELDS = [A, B, C];
  const NONE: ReadonlySet<string> = new Set();

  test('a view that places none draws them after every column, in the project’s order; a placed one stands where it was put', () => {
    expect(withFields(STANDARD_ORDER, FIELDS)).toEqual([...STANDARD_ORDER, A, B, C]);
    expect(withFields(['status', B, 'due'], FIELDS)).toEqual(['status', B, 'due', A, C]);
    // A field since deleted has no column, and costs no other its place.
    expect(withFields(['status', A, 'due'], [B])).toEqual(['status', 'due', B]);
  });

  test('an order keeps only the fields that left their standing place, and comes back whole', () => {
    const full = withFields(STANDARD_ORDER, FIELDS);
    expect(withoutStandingFields(full, NONE, FIELDS)).toEqual([...STANDARD_ORDER]);
    for (const [key, step] of [
      [B, -1],
      [C, -1],
      [A, 1],
      ['estimate', 1],
    ] as const) {
      const moved = movedAmongShown(full, NONE, key, step);
      const kept = withoutStandingFields(moved, NONE, FIELDS);
      expect(withFields(kept, FIELDS)).toEqual([...moved]);
      expect(kept.length).toBeLessThan(moved.length);
      // Moved back, the view says nothing of it.
      const back = movedAmongShown(moved, NONE, key, step === 1 ? -1 : 1);
      expect(withoutStandingFields(back, NONE, FIELDS)).toEqual([...STANDARD_ORDER]);
    }
    // Only hidden columns after it: to the eye it stands last, so the view need not say so.
    const hidden = new Set(['labels', 'edited']);
    expect(withoutStandingFields(['status', A, 'labels', B, 'edited', C], hidden, FIELDS)).toEqual([
      'status',
      'labels',
      'edited',
    ]);
    expect(withoutStandingFields(['status', B, 'labels', A, C], hidden, FIELDS)).toEqual([
      'status',
      B,
      'labels',
    ]);
  });

  test('a field’s width is on the step, within a field’s bounds, and dropped at the standard its own track says', () => {
    const own = new Map([[A, 132]]);
    expect(widthOf([], A, undefined, own)).toBe(132);
    expect(widthOf([[A, 200]], A, undefined, own)).toBe(200);
    expect(snapWidth(A, 30)).toBe(80);
    expect(snapWidth(A, 9000)).toBe(480);
    expect(withWidth([], A, 161, own)).toEqual([[A, 160]]);
    expect(withWidth([[A, 160]], A, 132, own)).toEqual([]);
    expect(widthsIn(`${A}.161,f:x.200,due.120`)).toEqual([
      ['due', 120],
      [A, 160],
    ]);
  });

  test('a field’s track takes the view’s width, and its grip stands as any column’s', () => {
    const own = new Map([[A, 132]]);
    const drawn = ['check', 'title', 'status', A];
    expect(columnTemplate(drawn, [], 0, own).template).toEndWith(' 132px');
    expect(columnTemplate(drawn, [[A, 200]], 0, own).template).toEndWith(' 200px');
    // No room to spare: the grip is on the end edge, within the field's bounds.
    expect(gripOf(drawn, [[A, 200]], 300, A, own)).toMatchObject({
      edge: 'end',
      from: 200,
      least: 80,
      most: 480,
    });
  });

  test('a view that places or sizes a field keeps nothing this build does not draw', () => {
    expect(keepsUnknownColumns({ order: ['status', A], widths: { [A]: 200 } })).toBe(false);
    expect(keepsUnknownColumns({ order: ['status', 'stickers'] })).toBe(true);
  });
});
