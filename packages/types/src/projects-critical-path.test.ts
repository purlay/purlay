import { describe, expect, test } from 'bun:test';
import {
  criticalPath,
  type CriticalPathItem,
  type CriticalPathLink,
} from './projects-critical-path';
import { workingDays } from './projects-health';

const isWeekday = (day: string): boolean => {
  const weekday = new Date(`${day}T00:00:00Z`).getUTCDay();
  return weekday !== 0 && weekday !== 6;
};

const item = (id: string, startsOn: string | null, dueOn: string | null): CriticalPathItem => ({
  id,
  startsOn,
  dueOn,
});
const blocks = (sourceId: string, targetId: string): CriticalPathLink => ({
  kind: 'blocks',
  sourceId,
  targetId,
});

/** Mon 2026-12-07 .. Fri 2026-12-11, Mon 12-14 .. */
describe('criticalPath', () => {
  test('is the chain of blockers ending at the linked item that finishes last', () => {
    const items = [
      item('a', '2026-12-07', '2026-12-08'),
      item('b', '2026-12-09', '2026-12-10'),
      item('c', '2026-12-11', '2026-12-14'),
      item('side', '2026-12-07', '2026-12-07'),
      item('lone', '2027-01-04', '2027-01-08'),
    ];
    const result = criticalPath(
      items,
      [blocks('a', 'b'), blocks('b', 'c'), blocks('side', 'c')],
      isWeekday,
    );
    expect(result.cycle).toBeNull();
    if (result.cycle !== null) return;
    expect(result.path).toEqual(['a', 'b', 'c']);
    expect(result.endsOn).toBe('2026-12-14');
  });

  test('at a join the blocker that finishes latest drives; a tie goes to the smaller id', () => {
    const items = [
      item('x', '2026-12-07', '2026-12-09'),
      item('w', '2026-12-08', '2026-12-09'),
      item('z', '2026-12-10', '2026-12-11'),
    ];
    const result = criticalPath(items, [blocks('x', 'z'), blocks('w', 'z')], isWeekday);
    expect(result).toMatchObject({ cycle: null, path: ['w', 'z'] });
  });

  test('two chains ending the same day: the smaller id ends the path', () => {
    const items = [
      item('a1', '2026-12-07', '2026-12-08'),
      item('a2', '2026-12-09', '2026-12-10'),
      item('b1', '2026-12-07', '2026-12-08'),
      item('b2', '2026-12-09', '2026-12-10'),
    ];
    const result = criticalPath(items, [blocks('b1', 'b2'), blocks('a1', 'a2')], isWeekday);
    expect(result).toMatchObject({ cycle: null, path: ['a1', 'a2'] });
  });

  test('is the same whatever order the items and links come in', () => {
    const items = [
      item('a', '2026-12-07', '2026-12-08'),
      item('b', '2026-12-09', '2026-12-10'),
      item('c', '2026-12-09', '2026-12-10'),
    ];
    const links = [blocks('a', 'b'), blocks('a', 'c')];
    expect(criticalPath(items.toReversed(), links.toReversed(), isWeekday)).toEqual(
      criticalPath(items, links, isWeekday),
    );
  });

  test('slack is the working days between an item ending and its earliest successor starting', () => {
    // Fri 12-11 ends; Mon 12-14 starts: nothing between but the weekend.
    // Tue 12-08 ends; Mon 12-14 starts: Wed, Thu, Fri between.
    const items = [
      item('fri', '2026-12-10', '2026-12-11'),
      item('tue', '2026-12-07', '2026-12-08'),
      item('mon', '2026-12-14', '2026-12-15'),
    ];
    const result = criticalPath(items, [blocks('fri', 'mon'), blocks('tue', 'mon')], isWeekday);
    if (result.cycle !== null) throw new Error('no cycle expected');
    expect(result.slack.get('fri')).toBe(0);
    expect(result.slack.get('tue')).toBe(3);
    expect(result.slack.has('mon')).toBe(false);
  });

  test('a successor that starts on the day its blocker ends, or before, has no slack', () => {
    const items = [
      item('a', '2026-12-07', '2026-12-09'),
      item('same', '2026-12-09', '2026-12-10'),
      item('before', '2026-12-08', '2026-12-10'),
    ];
    const result = criticalPath(items, [blocks('a', 'same'), blocks('a', 'before')], isWeekday);
    if (result.cycle !== null) throw new Error('no cycle expected');
    expect(result.slack.get('a')).toBe(0);
  });

  test('the earliest of several successors bounds the slack', () => {
    const items = [
      item('a', '2026-12-07', '2026-12-07'),
      item('late', '2026-12-18', '2026-12-18'),
      item('soon', '2026-12-10', '2026-12-10'),
    ];
    const result = criticalPath(items, [blocks('a', 'late'), blocks('a', 'soon')], isWeekday);
    if (result.cycle !== null) throw new Error('no cycle expected');
    expect(result.slack.get('a')).toBe(2);
  });

  test('uses the workspace calendar it is given, not a fixed week', () => {
    const items = [item('a', '2026-12-07', '2026-12-07'), item('b', '2026-12-10', '2026-12-10')];
    const holiday = (day: string): boolean => isWeekday(day) && day !== '2026-12-08';
    const result = criticalPath(items, [blocks('a', 'b')], holiday);
    if (result.cycle !== null) throw new Error('no cycle expected');
    expect(result.slack.get('a')).toBe(1);
  });

  test('an item with only a due day, or only a start, is a one-day span; one with neither is skipped', () => {
    const items = [
      item('due', null, '2026-12-07'),
      item('start', '2026-12-10', null),
      item('none', null, null),
      item('end', '2026-12-14', '2026-12-14'),
    ];
    const links = [
      blocks('due', 'start'),
      blocks('start', 'none'),
      blocks('none', 'end'),
      blocks('start', 'end'),
    ];
    const result = criticalPath(items, links, isWeekday);
    if (result.cycle !== null) throw new Error('no cycle expected');
    expect(result.path).toEqual(['due', 'start', 'end']);
    expect(result.slack.get('due')).toBe(2);
    expect(result.slack.has('none')).toBe(false);
  });

  test('relates links, links to unknown items and links between undated items change nothing', () => {
    const items = [
      item('a', '2026-12-07', '2026-12-07'),
      item('b', '2026-12-08', '2026-12-08'),
      item('n1', null, null),
      item('n2', null, null),
    ];
    const links: CriticalPathLink[] = [
      { kind: 'relates', sourceId: 'b', targetId: 'a' },
      blocks('a', 'elsewhere'),
      blocks('n1', 'n2'),
      blocks('n2', 'n1'),
    ];
    expect(criticalPath(items, links, isWeekday)).toEqual({
      cycle: null,
      path: [],
      endsOn: null,
      slack: new Map(),
    });
  });

  test('a loop of blockers names one item of it and no path', () => {
    const items = [
      item('tail', '2026-12-21', '2026-12-22'),
      item('a', '2026-12-07', '2026-12-08'),
      item('b', '2026-12-09', '2026-12-10'),
      item('c', '2026-12-11', '2026-12-14'),
      item('head', '2026-12-01', '2026-12-02'),
    ];
    const links = [
      blocks('head', 'a'),
      blocks('a', 'b'),
      blocks('b', 'c'),
      blocks('c', 'a'),
      blocks('c', 'tail'),
    ];
    const result = criticalPath(items, links, isWeekday);
    expect(result.cycle).not.toBeNull();
    expect(['a', 'b', 'c']).toContain(result.cycle ?? '');
    expect(result).not.toHaveProperty('path');
    expect(criticalPath(items.toReversed(), links.toReversed(), isWeekday)).toEqual(result);
  });

  test('an item that blocks itself is a loop', () => {
    const result = criticalPath(
      [item('a', '2026-12-07', '2026-12-08')],
      [blocks('a', 'a')],
      isWeekday,
    );
    expect(result).toEqual({ cycle: 'a' });
  });

  test('no items, no path', () => {
    expect(criticalPath([], [], isWeekday)).toEqual({
      cycle: null,
      path: [],
      endsOn: null,
      slack: new Map(),
    });
  });
});

/** A seeded generator, so the graphs are the same on every machine. */
const generator = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
};

const dayAfter = (from: string, days: number): string =>
  new Date(Date.parse(`${from}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** A random acyclic graph: links only from a lower index to a higher one. */
const graph = (
  count: number,
  linkCount: number,
  seed: number,
): { items: CriticalPathItem[]; links: CriticalPathLink[] } => {
  const next = generator(seed);
  const items: CriticalPathItem[] = [];
  for (let index = 0; index < count; index += 1) {
    const id = `item-${String(index).padStart(5, '0')}`;
    const start = Math.floor(next() * 300);
    const length = Math.floor(next() * 10);
    const shape = next();
    items.push(
      shape < 0.05
        ? item(id, null, null)
        : item(id, dayAfter('2026-01-05', start), dayAfter('2026-01-05', start + length)),
    );
  }
  const links: CriticalPathLink[] = [];
  const seen = new Set<string>();
  while (links.length < linkCount) {
    const a = Math.floor(next() * count);
    const b = Math.floor(next() * count);
    if (a === b) continue;
    const [low, high] = a < b ? [a, b] : [b, a];
    const key = `${String(low)}>${String(high)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    links.push(blocks(items[low]?.id ?? '', items[high]?.id ?? ''));
  }
  return { items, links };
};

describe('criticalPath over random graphs', () => {
  test('slack is never negative and agrees with an independent count of working days', () => {
    for (const seed of [1, 2, 3, 4, 5]) {
      const { items, links } = graph(200, 400, seed);
      const result = criticalPath(items, links, isWeekday);
      if (result.cycle !== null) throw new Error('the graph has no loop');
      const byId = new Map(items.map((entry) => [entry.id, entry]));
      const endOf = (entry: CriticalPathItem | undefined): string | null =>
        entry === undefined ? null : (entry.dueOn ?? entry.startsOn);
      const startOf = (entry: CriticalPathItem | undefined): string | null =>
        entry === undefined ? null : (entry.startsOn ?? entry.dueOn);
      for (const [id, days] of result.slack) {
        expect(days).toBeGreaterThanOrEqual(0);
        const end = endOf(byId.get(id));
        const starts = links
          .filter((link) => link.sourceId === id)
          .map((link) => startOf(byId.get(link.targetId)))
          .filter((day): day is string => day !== null)
          .toSorted();
        const earliest = starts[0];
        if (end === null || earliest === undefined) throw new Error('slack without a successor');
        expect(days).toBe(workingDays(dayAfter(end, 1), dayAfter(earliest, -1)));
      }
    }
  });

  test('the path is a chain of blocks links, ends at the latest finish among linked items', () => {
    for (const seed of [11, 12, 13, 14, 15]) {
      const { items, links } = graph(300, 500, seed);
      const result = criticalPath(items, links, isWeekday);
      if (result.cycle !== null) throw new Error('the graph has no loop');
      const linked = new Set(links.map((link) => `${link.sourceId}>${link.targetId}`));
      expect(result.path.length).toBeGreaterThan(0);
      result.path.forEach((id, index) => {
        const before = result.path[index - 1];
        if (before !== undefined) expect(linked.has(`${before}>${id}`)).toBe(true);
      });
      const byId = new Map(items.map((entry) => [entry.id, entry]));
      const finish = (id: string | undefined): string => {
        const entry = byId.get(id ?? '');
        return entry?.dueOn ?? entry?.startsOn ?? '';
      };
      const datedEnds = links
        .filter((link) => finish(link.sourceId) !== '' && finish(link.targetId) !== '')
        .flatMap((link) => [link.sourceId, link.targetId])
        .map(finish);
      expect(result.endsOn).toBe(datedEnds.toSorted().at(-1) ?? null);
      expect(finish(result.path.at(-1))).toBe(result.endsOn ?? '');
    }
  });
});

describe('criticalPath at the size of a project', () => {
  test('5 000 items and 10 000 links stay under 50 ms', () => {
    const { items, links } = graph(5_000, 10_000, 7);
    criticalPath(items, links, isWeekday);
    const runs: number[] = [];
    for (let run = 0; run < 5; run += 1) {
      const started = performance.now();
      const result = criticalPath(items, links, isWeekday);
      runs.push(performance.now() - started);
      expect(result.cycle).toBeNull();
    }
    const best = Math.min(...runs);
    console.log(
      `criticalPath 5000 items / 10000 links: best ${best.toFixed(1)} ms, runs ${runs.map((run) => run.toFixed(1)).join(' ')}`,
    );
    expect(best).toBeLessThan(50);
  });
});
