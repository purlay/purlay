/**
 * The pure parts of a request of many changes that no request reaches in a test's time (D-511): how a long run shares the room
 * between two neighbours, and how far the walks of the wait graph go. What a request comes to is held against single changes in
 * `http/many-same.integration.test.ts`.
 */
import { describe, expect, test } from 'bun:test';
import {
  RANK_LENGTH_MAX,
  WAIT_GRAPH_VISIT_MAX,
  WORK_ITEMS_PER_REQUEST_MAX,
  rankAfter,
} from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { RankRoomNeeded, type Ranked, type SiblingSet } from '../rank';
import { ordersOf } from './orders';
import { ClosesCircle, waitsOf } from './waits';

const PROJECT = 'project';
const TOP: SiblingSet = { projectId: PROJECT, parentId: null };
const UNDER: SiblingSet = { projectId: PROJECT, parentId: 'stage' };

/** Siblings as makes one after another leave them. */
const siblings = (...ids: readonly string[]): readonly Ranked[] => {
  let last: string | null = null;
  return ids.map((id) => ({ id, rank: (last = rankAfter(last)) }));
};

/** The ids of a set in the order its keys give, the kept ones by theirs. */
const orderOf = (kept: readonly Ranked[], keys: ReadonlyMap<string, string>): readonly string[] => {
  const all = new Map(kept.map(({ id, rank }) => [id, rank ?? '']));
  for (const [id, key] of keys) all.set(id, key);
  expect(new Set(all.values()).size).toBe(all.size);
  return [...all].toSorted(([, a], [, b]) => (a < b ? -1 : 1)).map(([id]) => id);
};

describe('the keys of the items a request places', () => {
  test('the most items between two neighbours take short keys, in the order asked', () => {
    const kept = siblings('low', 'high');
    const orders = ordersOf([[TOP, kept]]);
    const run = Array.from({ length: WORK_ITEMS_PER_REQUEST_MAX }, (_, at) => `new-${String(at)}`);
    let after = 'low';
    for (const id of run) {
      orders.place(id, TOP, after);
      after = id;
    }
    const keys = orders.keys();
    expect(orderOf(kept, keys)).toEqual(['low', ...run, 'high']);
    // One key made after another would pass the bound: shared evenly, the longest is far from it.
    expect(Math.max(...[...keys.values()].map((key) => key.length))).toBeLessThan(
      RANK_LENGTH_MAX / 4,
    );
  });

  test('first, last, and into another set, each read as the ones before it leave them', () => {
    const [top, under] = [siblings('a', 'b', 'c'), siblings('x')];
    const orders = ordersOf([
      [TOP, top],
      [UNDER, under],
    ]);
    orders.place('c', TOP, null);
    orders.place('a', UNDER, undefined);
    orders.place('b', UNDER, 'a');
    expect(orders.before(TOP, 'c')).toBeNull();
    expect(orders.before(UNDER, 'b')).toBe('a');
    expect([orders.holds(TOP, 'a'), orders.holds(UNDER, 'a')]).toEqual([false, true]);
    const keys = orders.keys();
    expect(orderOf([], new Map([...keys].filter(([id]) => id === 'c')))).toEqual(['c']);
    expect(orderOf(under, new Map([...keys].filter(([id]) => id !== 'c')))).toEqual([
      'x',
      'a',
      'b',
    ]);
  });

  test('every set with no room is named at once: neighbours that tie, one never given a key, and a last one at the bound', () => {
    const third: SiblingSet = { projectId: PROJECT, parentId: 'third' };
    const roomy: SiblingSet = { projectId: PROJECT, parentId: 'roomy' };
    const orders = ordersOf([
      [
        TOP,
        [
          { id: 'a', rank: 'V' },
          { id: 'b', rank: 'V' },
        ],
      ],
      [UNDER, [{ id: 'c', rank: null }]],
      [third, [{ id: 'd', rank: 'z'.repeat(RANK_LENGTH_MAX) }]],
      [roomy, siblings('e')],
    ]);
    orders.place('one', TOP, 'a');
    orders.place('two', UNDER, null);
    orders.place('three', third, undefined);
    orders.place('four', roomy, undefined);
    let refused: unknown;
    try {
      orders.keys();
    } catch (error) {
      refused = error;
    }
    expect(refused).toBeInstanceOf(RankRoomNeeded);
    expect((refused as RankRoomNeeded).sets).toEqual([TOP, UNDER, third]);
  });

  test('a set that was not read is a fault, not an order', () => {
    expect(() => {
      ordersOf([[TOP, []]]).place('a', UNDER, null);
    }).toThrow('not read');
  });
});

const NONE_MOVES: ReadonlySet<string> = new Set();

describe('the walks of the wait graph in one request', () => {
  const codeOf = (walk: () => void): unknown => {
    try {
      walk();
    } catch (error) {
      return error instanceof AppError ? error.body.code : error;
    }
    return 'passes';
  };
  const chain = (length: number): { readonly from: string; readonly to: string }[] =>
    Array.from({ length }, (_, at) => ({ from: String(at), to: String(at + 1) }));

  test('an item under one that waits on it closes a circle, whose path is named from the parent', () => {
    const waits = waitsOf(chain(3), () => null, NONE_MOVES);
    const refused = codeOf(() => {
      waits.requireNoCircle('3', '0');
    });
    expect(refused).toBeInstanceOf(ClosesCircle);
    expect((refused as ClosesCircle).path).toEqual(['0', '1', '2', '3']);
  });

  test('of two ways round, the path named is the one through the lower id', () => {
    const waits = waitsOf(
      [
        { from: '0', to: '2' },
        { from: '0', to: '1' },
        { from: '2', to: '3' },
        { from: '1', to: '3' },
      ],
      () => null,
      NONE_MOVES,
    );
    const refused = codeOf(() => {
      waits.requireNoCircle('3', '0');
    });
    expect((refused as ClosesCircle).path).toEqual(['0', '1', '3']);
  });

  test('what was walked is walked again once an item on the way is somewhere else', () => {
    const parents = new Map<string, string>();
    const waits = waitsOf(chain(1), (id) => parents.get(id) ?? null, new Set(['1']));
    waits.requireNoCircle('stage', '0');
    parents.set('1', 'stage');
    waits.moved('1');
    expect(
      codeOf(() => {
        waits.requireNoCircle('stage', '0');
      }),
    ).toBeInstanceOf(ClosesCircle);
  });

  test('a graph too large to walk refuses the move, and one just within the bound does not', () => {
    for (const [length, says] of [
      [WAIT_GRAPH_VISIT_MAX - 1, 'passes'],
      [WAIT_GRAPH_VISIT_MAX + 1, 'WAIT_GRAPH_TOO_LARGE'],
    ] as const) {
      const waits = waitsOf(chain(length), () => null, NONE_MOVES);
      expect(
        codeOf(() => {
          waits.requireNoCircle('elsewhere', '0');
        }),
      ).toBe(says);
    }
  });

  test('all the walks of a request together are bounded too', () => {
    // Each parent of its own at the head of one long chain: every walk is within its bound, and their sum is not.
    const links = chain(WAIT_GRAPH_VISIT_MAX - 10);
    const waits = waitsOf(links, (id) => (id.startsWith('parent') ? '0' : null), NONE_MOVES);
    const says = Array.from({ length: 60 }, (_, at) =>
      codeOf(() => {
        waits.requireNoCircle('elsewhere', `parent-${String(at)}`);
      }),
    );
    expect(says[0]).toBe('passes');
    expect(says.at(-1)).toBe('WAIT_GRAPH_TOO_LARGE');
  });
});
