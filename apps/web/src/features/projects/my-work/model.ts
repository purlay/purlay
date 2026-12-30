/**
 * My work's sections, worked out from what `GET my-work` answers (D-386): pure, so every way of moving an item — a drag, the Move
 * to menu, the phone's sheet, Alt+arrow — asks the same rules and sends the same request.
 *
 * - **Four sections, three stored.** To plan is every item with no placement, in the order the server pages them (due day, then
 *   id, the undated last): it has no manual order, so a step inside it is refused and a drop inside it moves nothing. Do today,
 *   Do next week and Do later are in rank order, the keys compared byte by byte as the server's `COLLATE "C"` does, then by id.
 * - **A move names a neighbour, never a number.** A slot is `after` the row above it (`null`: first); a step up is `before` the
 *   row above; a move by the menu names none and goes last. Into To plan is an unplace: its place there is its due date.
 * - **Shown at once** (`applyMove`): a key between the neighbours' from `projects-rank.ts`, the server's own arithmetic, so the
 *   order drawn is the order the server will answer; its answer then replaces the guess.
 */
import {
  MY_WORK_SECTIONS,
  rankAfter,
  rankBetween,
  type BlockedBy,
  type MyWorkPage,
  type MyWorkPlacement,
  type MyWorkSection,
  type PlaceMyWorkRequest,
  type WorkItem,
  searchFold,
} from '@purlay/types';
import type { BlockedEntry } from '../blocking';

/** The screen's sections in order: To plan, then the three a person places work in. */
export type SectionKey = 'plan' | MyWorkSection;
export const SECTION_KEYS: readonly SectionKey[] = ['plan', ...MY_WORK_SECTIONS];

/** The most open items the screen reads (D-386): ten pages of a hundred; more is said above the list. */
export const MY_WORK_CEILING = 1000;
/** A page of `GET my-work`, the most it answers at once. */
export const MY_WORK_PAGE_SIZE = 100;

/** The rows Done lately draws at most (D-413): the newest finishes, the rest said as a count. */
export const DONE_LATELY_SHOWN = 10;

/** Done work newest finish first, then by id: the server pages it in due order, which says nothing of when it was done. */
export const newestDone = (items: readonly WorkItem[]): readonly WorkItem[] =>
  items.toSorted((one, two) => {
    const a = one.completedAt ?? '';
    const b = two.completedAt ?? '';
    if (a !== b) return a < b ? 1 : -1;
    return one.id < two.id ? -1 : one.id > two.id ? 1 : 0;
  });

/** Every page of the person's open work, read into one. */
export interface MyWorkData {
  /** In due order, as the server pages them. */
  readonly items: readonly WorkItem[];
  readonly placements: Readonly<Record<string, MyWorkPlacement | null>>;
  /** The blocked items by id, each with its open blockers' count and first (plan G2): an item not named is not blocked. */
  readonly blocked: Readonly<Record<string, BlockedBy>>;
  /** Whether a page was left unread at the ceiling. */
  readonly capped: boolean;
}

export type Sections = Readonly<Record<SectionKey, readonly WorkItem[]>>;

/** A move as it is sent: placed with a neighbour named or none, or unplaced. */
export type Move =
  | { readonly kind: 'place'; readonly itemId: string; readonly request: PlaceMyWorkRequest }
  | { readonly kind: 'unplace'; readonly itemId: string };

/** Reads pages until the last, or ten of them (the ceiling); an item named twice (a page boundary moved under the read) is held once. */
export const readMyWork = async (
  page: (
    after: string | undefined,
  ) => Promise<Pick<MyWorkPage, 'data' | 'nextCursor' | 'placements' | 'blocked'>>,
): Promise<MyWorkData> => {
  const items: WorkItem[] = [];
  const seen = new Set<string>();
  const placements: Record<string, MyWorkPlacement | null> = {};
  const blocked: Record<string, BlockedBy> = {};
  let after: string | undefined;
  let pages = 0;
  do {
    const read = await page(after);
    pages += 1;
    for (const each of read.data) {
      if (seen.has(each.id)) continue;
      seen.add(each.id);
      items.push(each);
      placements[each.id] = read.placements[each.id] ?? null;
      const why = read.blocked?.[each.id];
      if (why !== undefined) blocked[each.id] = why;
    }
    after = read.nextCursor ?? undefined;
  } while (after !== undefined && pages < MY_WORK_CEILING / MY_WORK_PAGE_SIZE);
  return { items, placements, blocked, capped: after !== undefined };
};

const byRank = (
  placements: MyWorkData['placements'],
): ((one: WorkItem, two: WorkItem) => number) => {
  const rankOf = (each: WorkItem): string => placements[each.id]?.rank ?? '';
  return (one, two) => {
    const a = rankOf(one);
    const b = rankOf(two);
    if (a !== b) return a < b ? -1 : 1;
    return one.id < two.id ? -1 : one.id > two.id ? 1 : 0;
  };
};

export const sectionOf = (data: MyWorkData, itemId: string): SectionKey =>
  data.placements[itemId]?.section ?? 'plan';

export const sectionsOf = (data: MyWorkData): Sections => {
  const grouped: Record<SectionKey, WorkItem[]> = { plan: [], today: [], next_week: [], later: [] };
  for (const each of data.items) grouped[sectionOf(data, each.id)].push(each);
  const order = byRank(data.placements);
  for (const section of MY_WORK_SECTIONS) grouped[section].sort(order);
  return grouped;
};

/** The counts of a list in none of the person's sections: the items they made or follow (D-532). */
export const NO_SECTIONS: Readonly<Record<SectionKey, number>> = {
  plan: 0,
  today: 0,
  next_week: 0,
  later: 0,
};

/**
 * Why an item is blocked as the List's tooltip and sentence name it (`../blocking.ts`): the page names the first open blocker
 * alone, by its key and title, never its project, so the tooltip says it and "and n more".
 */
export const blockedEntryOf = (why: BlockedBy): BlockedEntry => {
  const first = {
    id: why.first.id,
    key: why.first.key ?? '',
    title: why.first.title,
    project: null,
  };
  return { count: why.count, first, names: [first] };
};

/** Overdue or Today, the due date read by the workspace's day (D-375, MW3); never for done work. */
export const dueMarkOf = (item: WorkItem, today: string): 'overdue' | 'today' | null => {
  if (item.state !== 'open' || item.dueOn === null) return null;
  if (item.dueOn < today) return 'overdue';
  return item.dueOn === today ? 'today' : null;
};

/** The move of the Move to menu and the phone's sheet: last of the section chosen, or unplaced; none where it is. */
export const menuMove = (data: MyWorkData, itemId: string, to: SectionKey): Move | null => {
  if (sectionOf(data, itemId) === to) return null;
  return to === 'plan'
    ? { kind: 'unplace', itemId }
    : { kind: 'place', itemId, request: { section: to } };
};

/** The move of a drop at `index` of `to`'s rows counted without the carried one; none where it already is. */
export const dropMove = (
  data: MyWorkData,
  itemId: string,
  to: SectionKey,
  index: number,
): Move | null => {
  const from = sectionOf(data, itemId);
  if (to === 'plan') return from === 'plan' ? null : { kind: 'unplace', itemId };
  const rows = sectionsOf(data)[to];
  const others = rows.filter((each) => each.id !== itemId);
  const after = index <= 0 ? null : (others[Math.min(index, others.length) - 1]?.id ?? null);
  if (from === to) {
    const was = rows.findIndex((each) => each.id === itemId);
    const above = was <= 0 ? null : (rows[was - 1]?.id ?? null);
    if (above === after) return null;
  }
  return { kind: 'place', itemId, request: { section: to, after } };
};

/** Alt+Up or Alt+Down: one place, across a section's edge; refused in To plan, which has no manual order. */
export const stepMove = (
  data: MyWorkData,
  itemId: string,
  step: 'up' | 'down',
): Move | { readonly kind: 'refused' } | null => {
  const from = sectionOf(data, itemId);
  if (from === 'plan') return { kind: 'refused' };
  const rows = sectionsOf(data)[from];
  const at = rows.findIndex((each) => each.id === itemId);
  const placed = MY_WORK_SECTIONS.indexOf(from);
  if (step === 'up') {
    const above = rows[at - 1];
    if (above !== undefined)
      return { kind: 'place', itemId, request: { section: from, before: above.id } };
    // Not up into To plan: an item there takes no Alt+Down back (M moves it there).
    const previous = MY_WORK_SECTIONS[placed - 1];
    return previous === undefined
      ? null
      : { kind: 'place', itemId, request: { section: previous } };
  }
  const below = rows[at + 1];
  if (below !== undefined)
    return { kind: 'place', itemId, request: { section: from, after: below.id } };
  const next = MY_WORK_SECTIONS[placed + 1];
  return next === undefined
    ? null
    : { kind: 'place', itemId, request: { section: next, after: null } };
};

/** The key a placement takes among its new neighbours, as the server would draw it. */
const rankFor = (data: MyWorkData, itemId: string, request: PlaceMyWorkRequest): string | null => {
  const rows = sectionsOf(data)[request.section].filter((each) => each.id !== itemId);
  const rankAt = (index: number): string | null =>
    data.placements[rows[index]?.id ?? '']?.rank ?? null;
  const last = (): string => rankAfter(rankAt(rows.length - 1));
  if (request.before !== undefined) {
    const at = rows.findIndex((each) => each.id === request.before);
    return at === -1 ? last() : rankBetween(rankAt(at - 1), rankAt(at));
  }
  if (request.after === null) return rankBetween(null, rankAt(0));
  if (request.after !== undefined) {
    const at = rows.findIndex((each) => each.id === request.after);
    return at === -1 ? last() : rankBetween(rankAt(at), rankAt(at + 1));
  }
  // Neither: last, or where it is when it is in that section already.
  return sectionOf(data, itemId) === request.section ? null : last();
};

/** The data with a move shown: the same data where nothing changes. */
export const applyMove = <Data extends MyWorkData>(data: Data, move: Move): Data => {
  if (move.kind === 'unplace')
    return { ...data, placements: { ...data.placements, [move.itemId]: null } };
  const rank = rankFor(data, move.itemId, move.request);
  if (rank === null) return data;
  const was = data.placements[move.itemId];
  return {
    ...data,
    placements: {
      ...data.placements,
      [move.itemId]: {
        section: move.request.section,
        rank,
        updatedAt: was?.updatedAt ?? new Date(0).toISOString(),
      },
    },
  };
};

/** Whether an item answers what is typed in the search: its key or its title, folded as the List's search folds them. */
export const matchesSearch = (item: WorkItem, key: string, typed: string): boolean => {
  const asked = searchFold(typed.trim());
  return asked === '' || searchFold(`${item.title} ${key}`).includes(asked);
};

/**
 * The keys a list must find room for, one of each shape: the key's figures are tabular, every digit as wide as `0`, so
 * `OBP-122` and `OBP-907` take the same room and `OBP-000` stands for both. The widest of them sizes the list's key column
 * (audit F10), however many items there are; an item with no key (`''`) needs none.
 */
export const keyShapesOf = (keys: Iterable<string>): readonly string[] =>
  [
    ...new Set([...keys].filter((key) => key !== '').map((key) => key.replace(/[0-9]/g, '0'))),
  ].sort();

/** A zone's place as people say it: `Europe/Istanbul` is Istanbul, `America/New_York` New York; UTC is UTC. */
export const zoneCity = (zone: string): string =>
  (zone.split('/').at(-1) ?? zone).replaceAll('_', ' ');
