import { describe, expect, test } from 'bun:test';
import type { MyWorkPage, MyWorkPlacement, WorkItem } from '@purlay/types';
import {
  MY_WORK_CEILING,
  MY_WORK_PAGE_SIZE,
  applyMove,
  blockedEntryOf,
  dropMove,
  dueMarkOf,
  keyShapesOf,
  matchesSearch,
  menuMove,
  newestDone,
  readMyWork,
  sectionOf,
  sectionsOf,
  stepMove,
  zoneCity,
  type MyWorkData,
} from './model';

const item = (
  id: string,
  dueOn: string | null = null,
  extra: Partial<WorkItem> = {},
): WorkItem => ({
  id,
  title: `Title ${id}`,
  body: '',
  bodyFormat: 'plain',
  state: 'open',
  priority: 'none',
  assigneeId: 'me',
  createdBy: null,
  createdAt: '2026-12-01T09:00:00.000Z',
  updatedAt: '2026-12-01T09:00:00.000Z',
  updatedBy: null,
  projectId: null,
  typeId: null,
  statusId: null,
  parentId: null,
  number: null,
  depth: 1,
  rank: null,
  startsOn: null,
  dueOn,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  commentCount: 0,
  ...extra,
});

const at = (section: MyWorkPlacement['section'], rank: string): MyWorkPlacement => ({
  section,
  rank,
  updatedAt: '2026-12-01T09:00:00.000Z',
});

// Due order as the server pages it: a (Dec 4), b (Dec 9), c (Dec 11), d, e, f (no date).
const data: MyWorkData = {
  items: [
    item('a', '2026-12-04'),
    item('b', '2026-12-09'),
    item('c', '2026-12-11'),
    item('d'),
    item('e'),
    item('f'),
  ],
  placements: {
    a: null,
    b: at('today', 'V'),
    c: at('today', 'G'),
    d: null,
    e: at('later', 'a'),
    f: at('today', 'k'),
  },
  blocked: {},
  capped: false,
};

const ids = (items: readonly WorkItem[]): string[] => items.map((each) => each.id);

describe('sections', () => {
  test('To plan keeps the due order; a section is in rank order, byte by byte, then by id', () => {
    const sections = sectionsOf(data);
    expect(ids(sections.plan)).toEqual(['a', 'd']);
    // G < V < k byte by byte (upper case first), never by the reader's collation.
    expect(ids(sections.today)).toEqual(['c', 'b', 'f']);
    expect(ids(sections.next_week)).toEqual([]);
    expect(ids(sections.later)).toEqual(['e']);
  });

  test('two items of one rank are ordered by id', () => {
    const tied: MyWorkData = {
      ...data,
      items: [item('y'), item('x')],
      placements: { y: at('later', 'V'), x: at('later', 'V') },
    };
    expect(ids(sectionsOf(tied).later)).toEqual(['x', 'y']);
  });

  test('an item the page names no placement for is unplaced', () => {
    expect(sectionOf({ ...data, placements: {} }, 'b')).toBe('plan');
    expect(sectionOf(data, 'e')).toBe('later');
  });
});

describe('the due badge, by the workspace day', () => {
  test('before the day is overdue, on it is today, after it or none is nothing', () => {
    expect(dueMarkOf(item('a', '2026-12-08'), '2026-12-09')).toBe('overdue');
    expect(dueMarkOf(item('a', '2026-12-09'), '2026-12-09')).toBe('today');
    expect(dueMarkOf(item('a', '2026-12-10'), '2026-12-09')).toBeNull();
    expect(dueMarkOf(item('a'), '2026-12-09')).toBeNull();
  });

  test('a done item is never late', () => {
    expect(dueMarkOf(item('a', '2026-12-01', { state: 'done' }), '2026-12-09')).toBeNull();
  });
});

describe('moving by the menu or the sheet', () => {
  test('to another section: last there, no neighbour named', () => {
    expect(menuMove(data, 'a', 'next_week')).toEqual({
      kind: 'place',
      itemId: 'a',
      request: { section: 'next_week' },
    });
  });

  test('to To plan: unplaced', () => {
    expect(menuMove(data, 'b', 'plan')).toEqual({ kind: 'unplace', itemId: 'b' });
  });

  test('to where it is already: nothing', () => {
    expect(menuMove(data, 'b', 'today')).toBeNull();
    expect(menuMove(data, 'a', 'plan')).toBeNull();
  });
});

describe('a drop at a slot', () => {
  test('at the top of a section: first', () => {
    expect(dropMove(data, 'a', 'today', 0)).toEqual({
      kind: 'place',
      itemId: 'a',
      request: { section: 'today', after: null },
    });
  });

  test('between two rows: right after the one above, counted without the carried row', () => {
    // Today is c, b, f; f carried to between c and b.
    expect(dropMove(data, 'f', 'today', 1)).toEqual({
      kind: 'place',
      itemId: 'f',
      request: { section: 'today', after: 'c' },
    });
  });

  test('where it already is: nothing', () => {
    expect(dropMove(data, 'b', 'today', 1)).toBeNull();
    expect(dropMove(data, 'c', 'today', 0)).toBeNull();
  });

  test('into To plan: unplaced, wherever it is let go (its order is the due date)', () => {
    expect(dropMove(data, 'b', 'plan', 0)).toEqual({ kind: 'unplace', itemId: 'b' });
  });

  test('inside To plan: nothing moves', () => {
    expect(dropMove(data, 'a', 'plan', 1)).toBeNull();
  });
});

describe('Alt+arrow steps', () => {
  test('in To plan: refused, it has no manual order', () => {
    expect(stepMove(data, 'a', 'up')).toEqual({ kind: 'refused' });
    expect(stepMove(data, 'd', 'down')).toEqual({ kind: 'refused' });
  });

  test('up one place: before the row above', () => {
    expect(stepMove(data, 'f', 'up')).toEqual({
      kind: 'place',
      itemId: 'f',
      request: { section: 'today', before: 'b' },
    });
  });

  test('down one place: after the row below', () => {
    expect(stepMove(data, 'c', 'down')).toEqual({
      kind: 'place',
      itemId: 'c',
      request: { section: 'today', after: 'b' },
    });
  });

  test('down past the last row: first of the next section, an empty one too', () => {
    expect(stepMove(data, 'f', 'down')).toEqual({
      kind: 'place',
      itemId: 'f',
      request: { section: 'next_week', after: null },
    });
  });

  test('up past the first row: last of the section before', () => {
    expect(stepMove(data, 'e', 'up')).toEqual({
      kind: 'place',
      itemId: 'e',
      request: { section: 'next_week' },
    });
  });

  test('up from the top of Do today, or down from the end of Do later: nowhere', () => {
    expect(stepMove(data, 'c', 'up')).toBeNull();
    expect(stepMove(data, 'e', 'down')).toBeNull();
  });
});

describe('a move shown at once', () => {
  test('placed last of a section: a key after its last', () => {
    const moved = applyMove(data, { kind: 'place', itemId: 'a', request: { section: 'today' } });
    expect(ids(sectionsOf(moved).today)).toEqual(['c', 'b', 'f', 'a']);
    expect(ids(sectionsOf(moved).plan)).toEqual(['d']);
  });

  test('placed first, after one, before one: between its neighbours', () => {
    const first = applyMove(data, {
      kind: 'place',
      itemId: 'a',
      request: { section: 'today', after: null },
    });
    expect(ids(sectionsOf(first).today)).toEqual(['a', 'c', 'b', 'f']);
    const after = applyMove(data, {
      kind: 'place',
      itemId: 'f',
      request: { section: 'today', after: 'c' },
    });
    expect(ids(sectionsOf(after).today)).toEqual(['c', 'f', 'b']);
    const before = applyMove(data, {
      kind: 'place',
      itemId: 'c',
      request: { section: 'today', before: 'f' },
    });
    expect(ids(sectionsOf(before).today)).toEqual(['b', 'c', 'f']);
  });

  test('moved last of the section it is in already: it stays where it is', () => {
    expect(applyMove(data, { kind: 'place', itemId: 'c', request: { section: 'today' } })).toBe(
      data,
    );
  });

  test('unplaced: back in To plan at its due place', () => {
    const moved = applyMove(data, { kind: 'unplace', itemId: 'b' });
    expect(ids(sectionsOf(moved).plan)).toEqual(['a', 'b', 'd']);
    expect(ids(sectionsOf(moved).today)).toEqual(['c', 'f']);
  });

  test('a neighbour no longer held: last of the section', () => {
    const moved = applyMove(data, {
      kind: 'place',
      itemId: 'a',
      request: { section: 'today', after: 'gone' },
    });
    expect(ids(sectionsOf(moved).today)).toEqual(['c', 'b', 'f', 'a']);
  });
});

describe('reading every page', () => {
  const page = (
    from: number,
    count: number,
    next: string | null,
  ): Promise<Pick<MyWorkPage, 'data' | 'nextCursor' | 'placements'>> =>
    Promise.resolve({
      data: Array.from({ length: count }, (_, index) => item(`i${String(from + index)}`)),
      nextCursor: next,
      placements: Object.fromEntries(
        Array.from({ length: count }, (_, index) => [`i${String(from + index)}`, null]),
      ),
    });

  test('pages until the last, asking for open work after each cursor', async () => {
    const asked: (string | undefined)[] = [];
    const read = await readMyWork((after) => {
      asked.push(after);
      return after === undefined ? page(0, 2, 'one') : page(2, 1, null);
    });
    expect(asked).toEqual([undefined, 'one']);
    expect(read.items.map((each) => each.id)).toEqual(['i0', 'i1', 'i2']);
    expect(read.capped).toBe(false);
  });

  test('stops at the ceiling with a page still to read: capped', async () => {
    let calls = 0;
    const read = await readMyWork(() => {
      calls += 1;
      return page(calls * 100, 100, `c${String(calls)}`);
    });
    expect(calls).toBe(MY_WORK_CEILING / 100);
    expect(read.items).toHaveLength(MY_WORK_CEILING);
    expect(read.capped).toBe(true);
  });

  test('ten pages at most, however few new items they hold: a cursor that keeps coming is not followed for ever', async () => {
    let calls = 0;
    const read = await readMyWork(() => {
      calls += 1;
      return page(0, 2, `again${String(calls)}`);
    });
    expect(calls).toBe(MY_WORK_CEILING / MY_WORK_PAGE_SIZE);
    expect(read.items).toHaveLength(2);
    expect(read.capped).toBe(true);
  });

  test('keeps why each item of every page is blocked, and nothing for an item not named', async () => {
    const first = { id: 'b1', key: 'TED-9', title: 'Tedarikçi onayı' };
    const read = await readMyWork((after) =>
      after === undefined
        ? page(0, 2, 'one').then((answer) => ({ ...answer, blocked: { i1: { count: 2, first } } }))
        : page(2, 1, null),
    );
    expect(read.blocked).toEqual({ i1: { count: 2, first } });
  });

  test('an item a later page names again is held once', async () => {
    const read = await readMyWork((after) =>
      after === undefined ? page(0, 2, 'one') : page(1, 2, null),
    );
    expect(read.items.map((each) => each.id)).toEqual(['i0', 'i1', 'i2']);
  });
});

describe('blocked', () => {
  test('the first blocker as the tooltip names it, without a project; one with no key by its title', () => {
    const entry = blockedEntryOf({ count: 3, first: { id: 'b1', key: 'TED-9', title: 'Onay' } });
    expect(entry.count).toBe(3);
    expect(entry.first).toEqual({ id: 'b1', key: 'TED-9', title: 'Onay', project: null });
    expect(entry.names).toEqual([entry.first]);
    expect(
      blockedEntryOf({ count: 1, first: { id: 'b2', key: null, title: 'Not' } }).first.key,
    ).toBe('');
  });
});

describe('done lately', () => {
  test('newest finish first, then by id, whatever the order the pages came in', () => {
    const done = (key: string, completedAt: string | null): WorkItem =>
      item(key, null, { state: 'done', completedAt });
    const sorted = newestDone([
      done('b', '2026-12-10T08:00:00.000Z'),
      done('c', '2026-12-14T08:00:00.000Z'),
      done('a', '2026-12-10T08:00:00.000Z'),
      done('d', null),
    ]);
    expect(ids(sorted)).toEqual(['c', 'a', 'b', 'd']);
  });
});

describe('search', () => {
  test('by title or key, ignoring case', () => {
    const one = item('a', null, { title: 'Sözleşme taslağını hazırla' });
    expect(matchesSearch(one, 'IZM-17', 'izm-17')).toBe(true);
    expect(matchesSearch(one, 'IZM-17', 'TASLAĞ')).toBe(true);
    expect(matchesSearch(one, 'IZM-17', 'other')).toBe(false);
    expect(matchesSearch(one, '', '  ')).toBe(true);
    // Folded as the List's search: Turkish case, dotless i, marks.
    const turkish = item('b', null, { title: 'Iğdır deposu İzmir açılış' });
    expect(matchesSearch(turkish, '', 'IGDIR')).toBe(true);
    expect(matchesSearch(turkish, '', 'izmir')).toBe(true);
    expect(matchesSearch(turkish, '', 'ACILIS')).toBe(true);
  });
});

describe("the key column's shapes", () => {
  test('one of each shape, the figures as zeros, an item with no key leaving none', () => {
    expect(
      keyShapesOf(['OBP-122', 'OBP-907', 'OBP-14', '', 'PLATFORMKY-123456789', 'IZM-1']),
    ).toEqual(['IZM-0', 'OBP-00', 'OBP-000', 'PLATFORMKY-000000000']);
    expect(keyShapesOf(['', ''])).toEqual([]);
  });
});

describe("the zone's place", () => {
  test('its city, as people say it', () => {
    expect(zoneCity('Europe/Istanbul')).toBe('Istanbul');
    expect(zoneCity('America/New_York')).toBe('New York');
    expect(zoneCity('America/Argentina/Buenos_Aires')).toBe('Buenos Aires');
    expect(zoneCity('UTC')).toBe('UTC');
  });
});
