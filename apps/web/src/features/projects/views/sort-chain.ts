/**
 * The List's chain of sorts as people make it and as it is written down (D-432): from the column heads (a click sorts by a
 * column alone, Shift adds it), in the address (`sort=due`, `sort=priority.desc,due.asc`) and in a saved view (`sort` for one key
 * in its natural direction, what an older tab reads, else `sorts`). Pure, so every rule is read case by case in its test.
 */
import {
  SAVED_VIEW_SORTS,
  TREE_SORTS_MAX,
  isFieldRef,
  naturalDirection,
  type SavedSort,
  type SavedViewDefinition,
  type SortDirection,
  type SortKey,
  type SortLink,
  type TreeSort,
} from '@purlay/types';
import { LIST_COLUMNS } from './list-columns';

/**
 * The keys the List sorts by, in the Sort menu's order: the design's first two after Manual order (Due, Priority), then the rest.
 * What is left (`remaining`) is not offered: nothing in the product sets it yet, so it would sort by nothing (QC m3e M3).
 */
export const SORT_KEYS: readonly SortKey[] = [
  'due',
  'priority',
  'start',
  'title',
  'created',
  'status',
  'assignee',
  'estimate',
  'edited',
  'createdBy',
];

/**
 * The key a List column sorts by, read off the column model; a column that sorts by nothing (Last edited by) has none. A `Map`, as
 * a column's key may come from an address or a saved view, where `constructor` is a key a plain object would answer (D-431).
 */
export const SORT_KEY_OF_COLUMN: ReadonlyMap<string, SortKey> = new Map(
  [...LIST_COLUMNS.values()].flatMap((column) =>
    column.sortKey === undefined ? [] : [[column.key, column.sortKey] as const],
  ),
);

/** The key any column of the List sorts by, a project's field by its own (D-457, F6), or none. */
export const sortKeyOfColumn = (column: string): SortKey | undefined =>
  isFieldRef(column) ? column : SORT_KEY_OF_COLUMN.get(column);

/**
 * A key the List sorts by: one of its own, or any project's field by `f:` and its id (D-457, F6). Whether the field is still the
 * project's is the screen's to read (`known-fields.ts`), as a filter's statuses are: the chain itself knows no project.
 */
const offered = (key: string | undefined): SortKey | undefined =>
  key !== undefined && isFieldRef(key) ? key : SORT_KEYS.find((each) => each === key);

const DIRECTIONS: readonly SortDirection[] = ['asc', 'desc'];
const LINKS = ',';
const WAY = '.';

/**
 * A chain read from the address's `sort`: links parted by commas, each a key (its natural direction) or `key.asc` / `key.desc`.
 * A key the List does not sort by, a key named twice (the first stands) and links past the third are dropped; anything else,
 * `manual` among it, is the manual order.
 */
export const chainIn = (text: string | null): TreeSort => {
  if (text === null) return [];
  const chain: SortLink[] = [];
  for (const part of text.split(LINKS)) {
    const [named, way, ...rest] = part.split(WAY);
    const key = offered(named);
    const dir = way === undefined ? undefined : DIRECTIONS.find((each) => each === way);
    if (key === undefined || rest.length > 0 || (way !== undefined && dir === undefined)) continue;
    if (chain.some((link) => link.key === key)) continue;
    chain.push({ key, dir: dir ?? naturalDirection(key) });
    if (chain.length === TREE_SORTS_MAX) break;
  }
  return chain;
};

/** Whether a chain is one key in its natural direction: what a bare key, and a saved view's `sort`, say. */
const lone = (chain: TreeSort): SortKey | null => {
  const [first, second] = chain;
  return first !== undefined && second === undefined && first.dir === naturalDirection(first.key)
    ? first.key
    : null;
};

/** A chain as the address writes it, `null` for the manual order: a bare key for one in its natural direction. */
export const chainAddress = (chain: TreeSort): string | null => {
  if (chain.length === 0) return null;
  return lone(chain) ?? chain.map((link) => `${link.key}${WAY}${link.dir}`).join(LINKS);
};

/**
 * A key as a saved view keeps it; every key the List sorts by is one, a field's as `f:` and its id (`remaining` is not, and is
 * never offered).
 */
const keptKey = (key: SortKey): SavedSort['key'] | undefined =>
  isFieldRef(key) ? key : SAVED_VIEW_SORTS.find((each) => each === key);

/**
 * A chain as a saved view keeps it: nothing for the manual order, `sort` for one key in its natural direction (what a tab of an
 * older build reads, so a view saved that way opens everywhere), else `sorts` (D-431).
 */
export const definitionSort = (
  chain: TreeSort,
):
  Record<string, never> | { readonly sort: SavedSort['key'] } | { readonly sorts: SavedSort[] } => {
  const links = chain.flatMap((link): SavedSort[] => {
    const key = keptKey(link.key);
    return key === undefined ? [] : [{ key, dir: link.dir }];
  });
  const [first] = links;
  if (first === undefined) return {};
  return lone(chain) === null || links.length > 1 ? { sorts: links } : { sort: first.key };
};

/**
 * The chain a saved view asks, as the List draws it. `sort` is one key in its natural direction; `sorts` is drawn up to the
 * first link the List cannot draw: `manual` inside a chain (the web never writes it; its ties would be the manual order, which
 * the List keeps only after priority) ends it there.
 */
export const chainOfDefinition = (definition: SavedViewDefinition): TreeSort => {
  if (!('sorts' in definition)) {
    const key = offered(definition.sort);
    return key === undefined ? [] : [{ key, dir: naturalDirection(key) }];
  }
  const chain: SortLink[] = [];
  for (const link of definition.sorts) {
    const key = offered(link.key);
    if (key === undefined) break;
    chain.push({ key, dir: link.dir });
  }
  return chain;
};

/**
 * Whether a saved view's sort is drawn exactly: false for a chain the List cuts short (`chainOfDefinition`), and for a lone key it
 * does not sort by. A project's own field (`f:` and its id, D-457) is one it sorts by since F6.
 */
export const drawsWholeSort = (definition: SavedViewDefinition): boolean => {
  if ('sorts' in definition)
    return chainOfDefinition(definition).length === definition.sorts.length;
  return (
    definition.sort === undefined ||
    definition.sort === 'manual' ||
    chainOfDefinition(definition).length === 1
  );
};

/** What a click on a head asks: the chain it makes, or that the chain is full and nothing was added. */
export type HeadSort = { readonly chain: TreeSort } | { readonly full: true };

/**
 * A click on a sortable head (spec §4.1, the approved prototype's `toggleSort`). Alone: the column alone in its natural
 * direction; on the lone sort already in that direction, turned; on the lone sort turned, the manual order. With Shift (`add`):
 * a column in the chain turns where it stands; one that is not joins its end in its natural direction, or, the chain holding three
 * already, nothing changes and the person is told.
 */
export const headSort = (chain: TreeSort, key: SortKey, add: boolean): HeadSort => {
  const natural = naturalDirection(key);
  const at = chain.findIndex((link) => link.key === key);
  const turned = (link: SortLink): SortLink => ({ key, dir: link.dir === 'asc' ? 'desc' : 'asc' });
  if (add) {
    if (at !== -1)
      return { chain: chain.map((link, place) => (place === at ? turned(link) : link)) };
    if (chain.length >= TREE_SORTS_MAX) return { full: true };
    return { chain: [...chain, { key, dir: natural }] };
  }
  const only = chain[0];
  if (only !== undefined && chain.length === 1 && only.key === key)
    return { chain: only.dir === natural ? [turned(only)] : [] };
  return { chain: [{ key, dir: natural }] };
};

/** Where a column stands in the chain: its link and its place from 1, or nothing for a column the chain does not hold. */
export const placeInChain = (
  chain: TreeSort,
  key: SortKey | undefined,
): { readonly link: SortLink; readonly place: number } | null => {
  const at = key === undefined ? -1 : chain.findIndex((link) => link.key === key);
  const link = chain[at];
  return link === undefined ? null : { link, place: at + 1 };
};

/**
 * The Sort chain's own edits (D-432, kept under the menu by D-457): a link turned where it stands, a link taken out wherever it
 * stands (the ones after it move up), and a key added at the end in its natural direction, unless the chain holds it or three
 * already.
 */
export const withTurned = (chain: TreeSort, at: number): TreeSort =>
  chain.map((link, place) =>
    place === at ? { key: link.key, dir: link.dir === 'asc' ? 'desc' : 'asc' } : link,
  );

export const withoutLink = (chain: TreeSort, at: number): TreeSort =>
  chain.filter((_, place) => place !== at);

export const withLast = (chain: TreeSort, key: SortKey): TreeSort =>
  chain.length >= TREE_SORTS_MAX || chain.some((link) => link.key === key)
    ? chain
    : [...chain, { key, dir: naturalDirection(key) }];

/**
 * The chain with `key` first, in its natural direction, and the rest kept after it in their order (spec §10: a menu that sorts
 * by one key keeps the others and names them), three at most: a new key on a full chain drops its last. The Board, which reads
 * the first key alone, and a phone's options use it.
 */
export const withFirst = (chain: TreeSort, key: SortKey): TreeSort =>
  [{ key, dir: naturalDirection(key) }, ...chain.filter((link) => link.key !== key)].slice(
    0,
    TREE_SORTS_MAX,
  );
