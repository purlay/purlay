/**
 * The Timeline's dependencies (`timeline-links.ts`), pure: which `blocks` links are drawn and which start before their
 * blocker ends, what each item is blocked by, the critical path over the drawn days and the slack after a bar, and the
 * route an arrow takes between two rows.
 */
import { describe, expect, test } from 'bun:test';
import { dayNumber, isWeekend, type Span } from './timeline-model';
import { criticalViewOf, dependenciesOf, linksByItem, routeOf } from './timeline-links';

const bar = (from: string, to: string): Span => ({
  kind: 'bar',
  start: dayNumber(from),
  end: dayNumber(to),
});
const milestone = (day: string): Span => ({
  kind: 'milestone',
  start: dayNumber(day),
  end: dayNumber(day),
});
const blocks = (id: string, sourceId: string, targetId: string) =>
  ({ id, kind: 'blocks', sourceId, targetId }) as const;
const isWorkday = (day: string): boolean => !isWeekend(dayNumber(day));

describe('dependenciesOf', () => {
  const own = new Map<string, Span>([
    ['a', bar('2026-12-07', '2026-12-09')],
    ['b', bar('2026-12-10', '2026-12-11')],
    ['c', bar('2026-12-09', '2026-12-14')],
  ]);

  test('draws a blocks link from the blocker to what it blocks, and leaves a relates link out', () => {
    const deps = dependenciesOf(
      [blocks('l1', 'a', 'b'), { id: 'l2', kind: 'relates', sourceId: 'a', targetId: 'c' }],
      own,
      new Map(),
    );
    expect(deps.map((each) => [each.blocker, each.successor])).toEqual([['a', 'b']]);
  });

  test('is a conflict when the successor starts on the day its blocker ends or before', () => {
    const deps = dependenciesOf([blocks('l1', 'a', 'b'), blocks('l2', 'a', 'c')], own, new Map());
    expect(deps.map((each) => each.conflict)).toEqual([false, true]);
    const before = dependenciesOf([blocks('l3', 'b', 'a')], own, new Map());
    expect(before[0]?.conflict).toBe(true);
  });

  test('draws a milestone blocker from its one day', () => {
    const spans = new Map<string, Span>([
      ['m', milestone('2026-12-09')],
      ['b', bar('2026-12-09', '2026-12-11')],
    ]);
    expect(dependenciesOf([blocks('l1', 'm', 'b')], spans, new Map())[0]?.conflict).toBe(true);
  });

  test('skips a link to an item with no days, to an item not given, and one joining two outside items', () => {
    const outside = new Map<string, Span>([['x', bar('2026-12-01', '2026-12-02')]]);
    const deps = dependenciesOf(
      [
        blocks('l1', 'a', 'undated'),
        blocks('l2', 'ghost', 'b'),
        blocks('l3', 'x', 'y'),
        blocks('l4', 'x', 'b'),
      ],
      own,
      new Map([...outside, ['y', bar('2026-12-03', '2026-12-04')]]),
    );
    expect(deps.map((each) => each.id)).toEqual(['l4']);
  });

  test('says which end is another project’s item, drawn from its own days', () => {
    const outside = new Map<string, Span>([['x', bar('2026-12-01', '2026-12-08')]]);
    const [blocked, blocking] = dependenciesOf(
      [blocks('l1', 'x', 'b'), blocks('l2', 'a', 'x')],
      own,
      outside,
    );
    expect(blocked).toMatchObject({ elsewhere: 'blocker', conflict: false });
    expect(blocking).toMatchObject({ elsewhere: 'successor', conflict: true });
  });
});

describe('linksByItem', () => {
  const own = new Map<string, Span>([
    ['a', bar('2026-12-07', '2026-12-09')],
    ['b', bar('2026-12-08', '2026-12-11')],
    ['c', bar('2026-12-12', '2026-12-14')],
  ]);
  const deps = dependenciesOf(
    [blocks('l1', 'a', 'b'), blocks('l2', 'b', 'c'), blocks('l3', 'a', 'c')],
    own,
    new Map(),
  );

  test('names what each item is blocked by and what it blocks, and which blockers it starts before', () => {
    const by = linksByItem(deps);
    expect(by.get('a')).toMatchObject({ blockedBy: [], blocks: [{ id: 'b' }, { id: 'c' }] });
    expect(by.get('b')?.blockedBy).toEqual([{ id: 'a', elsewhere: false }]);
    expect(by.get('b')?.conflictsWith).toEqual([{ id: 'a', elsewhere: false }]);
    expect(by.get('c')?.conflictsWith).toEqual([]);
    expect(by.get('c')?.blockedBy.map((each) => each.id)).toEqual(['b', 'a']);
  });

  test('holds each dependency under both of its items, once', () => {
    const by = linksByItem(deps);
    expect(by.get('a')?.dependencies.map((each) => each.id)).toEqual(['l1', 'l3']);
    expect(by.get('c')?.dependencies.map((each) => each.id)).toEqual(['l2', 'l3']);
  });
});

describe('criticalViewOf', () => {
  test('is the chain of blockers ending last, its length and its last day', () => {
    const spans = new Map<string, Span>([
      ['a', bar('2026-12-07', '2026-12-08')],
      ['b', bar('2026-12-09', '2026-12-10')],
      ['c', bar('2026-12-11', '2026-12-16')],
      ['side', bar('2026-12-07', '2026-12-07')],
    ]);
    const deps = dependenciesOf(
      [blocks('l1', 'a', 'b'), blocks('l2', 'b', 'c'), blocks('l3', 'side', 'c')],
      spans,
      new Map(),
    );
    const view = criticalViewOf(spans, deps, isWorkday);
    if (view.cycle !== null) throw new Error('no loop here');
    expect([...view.path]).toEqual(['a', 'b', 'c']);
    expect(view.endsOn).toBe(dayNumber('2026-12-16'));
  });

  test('leaves slack after an item off the path, from the day after it to the day before what it blocks starts', () => {
    const spans = new Map<string, Span>([
      ['a', bar('2026-12-07', '2026-12-08')],
      ['c', bar('2026-12-17', '2026-12-18')],
      ['side', bar('2026-12-07', '2026-12-08')],
      ['end', bar('2026-12-21', '2026-12-22')],
    ]);
    const deps = dependenciesOf(
      [blocks('l1', 'a', 'c'), blocks('l2', 'c', 'end'), blocks('l3', 'side', 'end')],
      spans,
      new Map(),
    );
    const view = criticalViewOf(spans, deps, isWorkday);
    if (view.cycle !== null) throw new Error('no loop here');
    // side ends Tue 8 and `end` starts Mon 21: Wed 9 to Sun 20 holds eight working days.
    expect(view.slack.get('side')).toEqual({
      days: 8,
      from: dayNumber('2026-12-09'),
      to: dayNumber('2026-12-20'),
    });
    // Items on the path have none drawn, even where a gap lies after them.
    expect(view.slack.has('a')).toBe(false);
    expect(view.slack.has('c')).toBe(false);
  });

  test('draws no slack for a gap that holds no working day', () => {
    const spans = new Map<string, Span>([
      ['a', bar('2026-12-07', '2026-12-11')],
      ['b', bar('2026-12-14', '2026-12-18')],
      ['side', bar('2026-12-07', '2026-12-11')],
    ]);
    const deps = dependenciesOf(
      [blocks('l1', 'a', 'b'), blocks('l2', 'side', 'b')],
      spans,
      new Map(),
    );
    const view = criticalViewOf(spans, deps, isWorkday);
    if (view.cycle !== null) throw new Error('no loop here');
    expect(view.slack.size).toBe(0);
  });

  test('names one item of a loop of blockers and has no path', () => {
    const spans = new Map<string, Span>([
      ['a', bar('2026-12-07', '2026-12-08')],
      ['b', bar('2026-12-09', '2026-12-10')],
    ]);
    const deps = dependenciesOf([blocks('l1', 'a', 'b'), blocks('l2', 'b', 'a')], spans, new Map());
    expect(criticalViewOf(spans, deps, isWorkday).cycle).toBe('a');
  });

  test('has an empty path when nothing is linked', () => {
    const view = criticalViewOf(new Map(), [], isWorkday);
    if (view.cycle !== null) throw new Error('no loop here');
    expect(view.path.size).toBe(0);
    expect(view.endsOn).toBeNull();
  });

  test('counts a blocker in another project by the days it is drawn over', () => {
    const own = new Map<string, Span>([['b', bar('2026-12-10', '2026-12-11')]]);
    const outside = new Map<string, Span>([['x', bar('2026-12-01', '2026-12-04')]]);
    const deps = dependenciesOf([blocks('l1', 'x', 'b')], own, outside);
    const view = criticalViewOf(new Map([...own, ...outside]), deps, isWorkday);
    if (view.cycle !== null) throw new Error('no loop here');
    expect([...view.path]).toEqual(['x', 'b']);
  });
});

describe('routeOf', () => {
  test('goes right, turns once with rounded elbows and ends under its head, going down', () => {
    const route = routeOf({ x: 100, y: 20 }, { x: 200, y: 60 }, 40);
    expect(route.line).toBe('M100 20H104q4 0 4 4V56q0 4 4 4H194');
    expect(route.head).toBe('M194 56L200 60L194 64Z');
  });

  test('goes up as it goes down, mirrored', () => {
    const route = routeOf({ x: 100, y: 60 }, { x: 200, y: 20 }, 40);
    expect(route.line).toBe('M100 60H104q4 0 4 -4V24q0 -4 4 -4H194');
  });

  test('loops back under the blocker when the successor starts before the blocker ends', () => {
    const route = routeOf({ x: 200, y: 20 }, { x: 150, y: 60 }, 40);
    expect(route.line).toBe('M200 20h8V40H136V60H144');
    expect(route.head).toBe('M144 56L150 60L144 64Z');
  });

  test('runs straight when both ends are on one row, as an arrow to another project’s item does', () => {
    const route = routeOf({ x: 100, y: 20 }, { x: 124, y: 20 }, 40);
    expect(route.line).toBe('M100 20H118');
    expect(route.head).toBe('M118 16L124 20L118 24Z');
  });
});
