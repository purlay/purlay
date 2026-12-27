/**
 * Which links are to go so that a wait graph has no circle again, when links that were away come back into it together (D-508,
 * `trash-links.ts`). Pure: edges in, link ids out.
 *
 * A walk for each link would read the graph once a link. This splits it into its circles' own parts instead (the strongly connected
 * components, Tarjan 1972), which one pass over the edges does: a link between two parts closes nothing and is never looked at
 * again, and in a part, every link into an item from the same part closes a circle, by what a part is. So the links into one item
 * go, that part alone is split again, and so on until none is left. Each split drops a link that closes a circle at that moment,
 * and no other is ever dropped.
 */

/** One item waits on another: `from` blocks `to`, or `from` is under `to`. */
export interface WaitEdge {
  readonly from: string;
  readonly to: string;
}

/** A link that comes back, and may go. */
export interface ReturningLink extends WaitEdge {
  readonly id: string;
}

/** The links to drop, and how many edges were looked at to know. */
interface Closing {
  readonly drop: readonly string[];
  readonly looked: number;
}

/** A number in an array of them; past its end there is none, which no caller asks for. */
const at = (numbers: Int32Array, index: number): number => numbers[index] ?? 0;

/** Items and edges by number. The edges that leave item `n` are `leaving[starts[n]]` up to `leaving[starts[n + 1]]`. */
interface Graph {
  readonly items: number;
  readonly to: Int32Array;
  readonly starts: Int32Array;
  readonly leaving: Int32Array;
}

const graphOf = (edges: readonly WaitEdge[]): Graph => {
  const numbers = new Map<string, number>();
  const numberOf = (id: string): number => {
    const number = numbers.get(id) ?? numbers.size;
    numbers.set(id, number);
    return number;
  };
  const from = Int32Array.from(edges, (edge) => numberOf(edge.from));
  const to = Int32Array.from(edges, (edge) => numberOf(edge.to));
  const starts = new Int32Array(numbers.size + 1);
  for (const item of from) starts[item + 1] = at(starts, item + 1) + 1;
  for (let item = 0; item < numbers.size; item += 1)
    starts[item + 1] = at(starts, item + 1) + at(starts, item);
  const next = starts.slice();
  const leaving = new Int32Array(edges.length);
  from.forEach((item, edge) => {
    const place = at(next, item);
    leaving[place] = edge;
    next[item] = place + 1;
  });
  return { items: numbers.size, to, starts, leaving };
};

/** Finds the parts of some items in which every one reaches every other, over the edges between them that are not gone. */
interface CircleFinder {
  /** Those of more than one item. */
  readonly within: (members: readonly number[]) => readonly number[][];
  /** The edges looked at so far, by every look. */
  readonly looked: () => number;
}

/** Tarjan's, with its path in an array: a chain of fifty thousand items is deeper than the stack. */
const circleFinder = (graph: Graph, gone: Uint8Array): CircleFinder => {
  // Which look an item is part of: an edge to an item of none, or of another, is not followed.
  const look = new Int32Array(graph.items);
  const met = new Int32Array(graph.items);
  const lowest = new Int32Array(graph.items);
  const cursor = new Int32Array(graph.items);
  const open = new Uint8Array(graph.items);
  let looks = 0;
  let looked = 0;
  let order = 0;

  const lower = (item: number, to: number): void => {
    lowest[item] = Math.min(at(lowest, item), to);
  };
  const enter = (item: number, stack: number[]): void => {
    order += 1;
    met[item] = order;
    lowest[item] = order;
    open[item] = 1;
    stack.push(item);
  };
  /** Follows the item's next edge and answers the item it first meets there, if it does. */
  const follow = (item: number): number | undefined => {
    const place = at(cursor, item);
    cursor[item] = place + 1;
    looked += 1;
    const edge = at(graph.leaving, place);
    const next = at(graph.to, edge);
    if (gone[edge] === 1 || look[next] !== looks) return undefined;
    if (met[next] === 0) return next;
    if (open[next] === 1) lower(item, at(met, next));
    return undefined;
  };
  /** The part that ends at the item once its edges are followed: itself and what was met after it, if it is the first of it. */
  const leave = (item: number, stack: number[]): number[] => {
    if (lowest[item] !== met[item]) return [];
    const part = stack.splice(stack.lastIndexOf(item));
    for (const member of part) open[member] = 0;
    return part;
  };
  /** The item's edges are followed: the one before it on the path reaches what it reaches. */
  const goBack = (path: number[], item: number): void => {
    path.pop();
    const above = path.at(-1);
    if (above !== undefined) lower(above, at(lowest, item));
  };
  const walkFrom = (root: number): number[][] => {
    const found: number[][] = [];
    const stack: number[] = [];
    const path = [root];
    enter(root, stack);
    for (let item = path.at(-1); item !== undefined; item = path.at(-1)) {
      if (at(cursor, item) < at(graph.starts, item + 1)) {
        const next = follow(item);
        if (next === undefined) continue;
        path.push(next);
        enter(next, stack);
        continue;
      }
      goBack(path, item);
      const part = leave(item, stack);
      if (part.length > 1) found.push(part);
    }
    return found;
  };
  return {
    within: (members): number[][] => {
      looks += 1;
      for (const member of members) {
        look[member] = looks;
        met[member] = 0;
        cursor[member] = at(graph.starts, member);
      }
      return members.flatMap((member) => (met[member] === 0 ? walkFrom(member) : []));
    },
    looked: (): number => looked,
  };
};

/**
 * The returning links to drop, so that `edges` with the rest of them has no circle; or `undefined` once more than `lookMax` edges
 * were looked at. A circle of `edges` alone is none of theirs, and stays.
 */
export const closingLinks = (
  edges: readonly WaitEdge[],
  returning: readonly ReturningLink[],
  lookMax: number,
): Closing | undefined => {
  // The returning links come first, so an edge's number below `returning.length` is that link's.
  const graph = graphOf([...returning, ...edges]);
  const gone = new Uint8Array(returning.length);
  const circles = circleFinder(graph, gone);
  /** The returning links between two items of a circle. */
  const closingIn = (circle: readonly number[]): readonly number[] => {
    const inside = new Set(circle);
    return circle
      .flatMap((item) => [
        ...graph.leaving.subarray(at(graph.starts, item), at(graph.starts, item + 1)),
      ])
      .filter((edge) => gone[edge] === 0 && inside.has(at(graph.to, edge)));
  };
  /** Drops the returning links into one item of the circle, the first link's; answers whether there was one. */
  const open = (circle: readonly number[]): boolean => {
    const closing = closingIn(circle);
    if (closing.length === 0) return false;
    const first = closing.reduce((earliest, edge) => Math.min(earliest, edge));
    for (const edge of closing) if (graph.to[edge] === graph.to[first]) gone[edge] = 1;
    return true;
  };
  const pending: (readonly number[])[] = [Array.from({ length: graph.items }, (_, item) => item)];
  for (let members = pending.pop(); members !== undefined; members = pending.pop()) {
    pending.push(...circles.within(members).filter(open));
    if (circles.looked() > lookMax) return undefined;
  }
  return {
    drop: returning.filter((_link, edge) => gone[edge] === 1).map(({ id }) => id),
    looked: circles.looked(),
  };
};
