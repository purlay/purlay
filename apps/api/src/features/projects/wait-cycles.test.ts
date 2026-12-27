/** Which of the links that come back close a circle (D-508): held against a graph searched the plain way, over random graphs. */
import { describe, expect, test } from 'bun:test';
import { closingLinks, type ReturningLink, type WaitEdge } from './wait-cycles';

const NO_BOUND = Number.POSITIVE_INFINITY;
const edge = (from: string, to: string): WaitEdge => ({ from, to });
const link = (from: string, to: string): ReturningLink => ({ id: `${from}>${to}`, from, to });

/** Whether `goal` is reached from `start`, edge by edge. */
const reaches = (edges: readonly WaitEdge[], start: string, goal: string): boolean => {
  const seen = new Set([start]);
  const next = [start];
  for (let at = next.pop(); at !== undefined; at = next.pop())
    for (const { from, to } of edges)
      if (from === at && !seen.has(to)) {
        seen.add(to);
        next.push(to);
      }
  return seen.has(goal);
};
const hasCircle = (edges: readonly WaitEdge[]): boolean =>
  edges.some(({ from, to }) => reaches(edges, to, from));

/** The same numbers every run (a linear congruential generator): a failure is found again by its seed. */
const numbersFrom = (seed: number): ((below: number) => number) => {
  let state = seed;
  return (below) => {
    state = (state * 1_103_515_245 + 12_345) % 2_147_483_648;
    return Math.floor((state / 2_147_483_648) * below);
  };
};

describe('the links that close a circle', () => {
  test('a link into an item that nothing leads back from stays, however many there are', () => {
    const returning = Array.from({ length: 45 }, (_, n) => link(`outside ${String(n)}`, 'back'));
    expect(closingLinks([edge('back', 'on')], returning, NO_BOUND)?.drop).toEqual([]);
  });

  test('the one that closes it goes and the one beside it stays, through links and through a parent', () => {
    const edges = [edge('back', 'parent'), edge('parent', 'a'), edge('a', 'b')];
    expect(closingLinks(edges, [link('other', 'back'), link('b', 'back')], NO_BOUND)?.drop).toEqual(
      ['b>back'],
    );
  });

  test('one circle through two of them loses the first alone', () => {
    const edges = [edge('x', 'a'), edge('y', 'b')];
    const returning = [link('b', 'x'), link('a', 'y')];
    expect(closingLinks(edges, returning, NO_BOUND)?.drop).toEqual(['b>x']);
  });

  test('a circle that was there without them is not theirs', () => {
    expect(
      closingLinks([edge('a', 'b'), edge('b', 'a')], [link('a', 'back')], NO_BOUND)?.drop,
    ).toEqual([]);
  });

  test('two thousand random graphs: no circle is left, and every link dropped would close one with those kept', () => {
    let dropped = 0;
    for (let seed = 1; seed <= 2_000; seed += 1) {
      const below = numbersFrom(seed);
      // Items 0 to 3 come back; the rest were there. Both sides without a circle: an edge goes to a higher number.
      const edges: WaitEdge[] = [];
      for (let n = 0; n < 12; n += 1) {
        const [low, high] = [below(9), below(9)].toSorted((a, b) => a - b);
        if (low === undefined || high === undefined || low === high) continue;
        edges.push(edge(String(low), String(high)));
      }
      const returning = new Map<string, ReturningLink>();
      for (let n = 0; n < 6; n += 1) {
        const back = link(String(4 + below(5)), String(below(4)));
        returning.set(back.id, back);
      }
      const links = [...returning.values()];
      const { drop } = closingLinks(edges, links, NO_BOUND) ?? { drop: ['not judged'] };
      const kept = [...edges, ...links.filter(({ id }) => !drop.includes(id))];
      expect({ seed, circle: hasCircle(kept) }).toEqual({ seed, circle: false });
      for (const id of drop) {
        const gone = links.find((each) => each.id === id);
        if (gone === undefined) throw new Error('a link that did not come back');
        // It closed a circle in the graph as it came back.
        expect({ seed, id, closed: reaches([...edges, ...links], gone.to, gone.from) }).toEqual({
          seed,
          id,
          closed: true,
        });
      }
      dropped += drop.length;
    }
    // Enough of them had a circle for the above to say something.
    expect(dropped).toBeGreaterThan(1_000);
  });

  test('a graph without a circle is looked at once, however many links come back; past the bound it is not judged', () => {
    const edges = Array.from({ length: 50_000 }, (_, n) =>
      edge(`i${String(n)}`, `i${String(n + 1)}`),
    );
    const returning = Array.from({ length: 5_000 }, (_, n) =>
      link(`o${String(n)}`, `i${String(n)}`),
    );
    expect(closingLinks(edges, returning, NO_BOUND)).toEqual({ drop: [], looked: 55_000 });
    expect(closingLinks(edges, returning, 54_999)).toBeUndefined();
  });
});
