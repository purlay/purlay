import { describe, expect, test } from 'bun:test';
import {
  ITEM_COLUMN,
  LIST_COLUMNS,
  STANDARD_ORDER,
  columnOf,
  columnOrder,
  columnTemplate,
  drawnColumns,
  LEGACY_ADDED,
  PERSON_COLUMNS,
  hiddenInLegacy,
  keepsUnknownColumns,
  movedAmongShown,
  placedAmongShown,
  shownOrder,
  snapWidth,
  widthOf,
  widthsAddress,
  widthsIn,
  widthsOf,
  widthsRecord,
  withShownOrder,
  withWidth,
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
      'createdBy',
      'editedBy',
      'edited',
    ]);
    expect(ITEM_COLUMN).toBe('title');
    expect(STANDARD_ORDER[0]).toBe('status');
    expect(STANDARD_ORDER).not.toContain('title');
    expect(columnOf('title')).toMatchObject({ width: 360, min: 240, max: 720 });
    expect(columnOf('estimate')).toMatchObject({ width: 80, min: 64, max: 140, end: true });
    expect(columnOf('assignee')).toMatchObject({ width: 148, min: 44, max: 280 });
  });

  test('the lists that name columns are read off the model: the hidden by default, the people, the sort keys', () => {
    const keys = [...LIST_COLUMNS.keys()];
    expect(DEFAULT_HIDDEN).toEqual(keys.filter((key) => columnOf(key)?.shown === false).toSorted());
    expect(DEFAULT_HIDDEN).toEqual(['createdBy', 'edited', 'editedBy', 'start']);
    expect(PERSON_COLUMNS).toEqual(['assignee', 'createdBy', 'editedBy']);
    // Every column sorts but Last edited by, which no sort key orders (D-432).
    expect(keys.filter((key) => !SORT_KEY_OF_COLUMN.has(key))).toEqual(['editedBy']);
  });

  test('a key no column has, an inherited property among them, is no column', () => {
    for (const key of ['constructor', 'toString', 'valueOf', 'hasOwnProperty', 'labels', 'check'])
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
      'createdBy',
      'editedBy',
      'edited',
    ]);
  });

  test('unknown keys, Item, inherited names and repeats are ignored, never unreadable', () => {
    expect(
      columnOrder(['constructor', 'labels', 'title', 'due', 'due', 'toString', 'status']).slice(
        0,
        3,
      ),
    ).toEqual(['due', 'status', 'assignee']);
  });

  // The standard List hides Start: Due is shown right after it, Assignee right before it.
  const STANDARD_HIDDEN = new Set(['createdBy', 'edited', 'editedBy', 'start']);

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
    expect(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'labels', 'due')).toBe(STANDARD_ORDER);
    expect(placedAmongShown(STANDARD_ORDER, STANDARD_HIDDEN, 'due', 'labels')).toBe(STANDARD_ORDER);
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

  test('the shown columns as an address lists them, Item left out', () => {
    expect(
      shownOrder(STANDARD_ORDER, new Set(['start', 'createdBy', 'editedBy', 'edited'])),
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
    expect(snapWidth('labels', 120)).toBeNull();
    expect(snapWidth('constructor', 120)).toBeNull();
  });

  test('kept widths read only own known keys, snapped, defaults dropped, sorted', () => {
    const kept: Record<string, number> = JSON.parse(
      '{"constructor":200,"toString":120,"valueOf":64,"due":120,"title":360,"status":1000,"labels":200}',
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

  test('setting a width back to the default drops it', () => {
    const widths = withWidth(widthsOf({ due: 120 }), 'status', 200);
    expect(widths).toEqual([
      ['due', 120],
      ['status', 200],
    ]);
    expect(withWidth(widths, 'due', null)).toEqual([['status', 200]]);
    expect(withWidth(widths, 'status', 128)).toEqual([['due', 120]]);
    expect(withWidth(widths, 'labels', 200)).toBe(widths);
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
    expect(widthsIn('title.440,due.121,labels.200,constructor.100,due,x.y,status.')).toEqual([
      ['due', 120],
      ['title', 440],
    ]);
    expect(widthsIn('')).toEqual([]);
  });
});

describe('the frame', () => {
  const launch = drawnColumns(
    STANDARD_ORDER,
    new Set(['start', 'createdBy', 'editedBy', 'edited']),
  );

  test('wide enough: every column at its width, Item takes the slack, nothing pinned', () => {
    expect(columnTemplate(launch, [], 1038)).toEqual({
      template: '36px minmax(360px, 1fr) 128px 148px 96px 100px 80px',
      pinned: false,
      width: 948,
      pinnedWidth: 0,
    });
  });

  test('narrower than the columns: Item pinned, at most 40 % of the frame', () => {
    expect(columnTemplate(launch, [], 880)).toEqual({
      template: '36px minmax(352px, 1fr) 128px 148px 96px 100px 80px',
      pinned: true,
      width: 940,
      // The box and the capped Item: what a focused cell is scrolled clear of.
      pinnedWidth: 388,
    });
    // 948 px of columns fit 1 000: nothing to pin.
    expect(columnTemplate(launch, [], 1000).pinned).toBe(false);
  });

  test('pinned columns that would take more than half the frame unpin', () => {
    expect(columnTemplate(launch, [], 340).pinned).toBe(false);
    expect(columnTemplate(launch, [], 340).template).toContain('minmax(360px, 1fr)');
  });

  test('a frame not measured yet pins nothing', () => {
    expect(columnTemplate(launch, [], 0).pinned).toBe(false);
  });

  test('a kept width is drawn', () => {
    expect(columnTemplate(launch, widthsOf({ due: 120, title: 440 }), 2000).template).toBe(
      '36px minmax(440px, 1fr) 128px 148px 120px 100px 80px',
    );
  });
});

describe('saved views', () => {
  test('a view saved before the model had no Start or Estimate: they stay hidden in it, whatever else it hides', () => {
    expect(LEGACY_ADDED).toEqual(['estimate', 'start']);
    expect(hiddenInLegacy(['createdBy'])).toEqual(['createdBy', 'estimate', 'start']);
    expect(hiddenInLegacy(['createdBy', 'start'])).toEqual(['createdBy', 'estimate', 'start']);
    expect(hiddenInLegacy([])).toEqual(['estimate', 'start']);
  });

  test('columns naming a key this build has no column for are kept for a later build', () => {
    expect(keepsUnknownColumns(undefined)).toBe(false);
    expect(keepsUnknownColumns({ order: ['due', 'status'] })).toBe(false);
    expect(keepsUnknownColumns({ widths: { title: 440 } })).toBe(false);
    expect(keepsUnknownColumns({ order: ['labels'] })).toBe(true);
    expect(keepsUnknownColumns({ widths: { labels: 200 } })).toBe(true);
    expect(keepsUnknownColumns({ widths: { constructor: 200 } })).toBe(true);
  });
});
