/**
 * The Table's filters, read from the address (spec v1.5 §6): a health tab, or `empty` for the projects with no work yet, and
 * "With overdue items". One place, so the table that lists the projects and the head that counts them never disagree.
 */
import type { OverviewRow } from '@purlay/types';
import type { Health } from './health';
import { noWorkWord } from './health-words';

export const HEALTH_PARAM = 'health';
/** The dashboard's Lead and Type filters, which the Table honours too (a lead's id; a Type as `typeOf` keeps it). */
export const LEAD_PARAM = 'lead';
export const TYPE_PARAM = 'type';
/** The "With overdue items" filter (spec v1.5 §6), where the dashboard's Overdue tile lands. */
export const OVERDUE_PARAM = 'overdue';

/**
 * The table's groups: the four healths, and the projects with no work yet apart from them, after On track. A project with
 * nothing to do is not on track, though the health function calls it so: it is neither counted under On track nor filtered
 * by it (G0 minor 13), and its own pill already says "No items yet".
 */
export type Group = Health | 'empty';
export const GROUPS: readonly Group[] = ['late', 'at_risk', 'on_track', 'empty', 'done'];
export const groupOf = (row: OverviewRow): Group =>
  noWorkWord(row) === null ? row.health : 'empty';

/** The group an address filters by (a health, or `empty` for no work yet), or null for all of them; anything else is all. */
export const healthIn = (search: string): Group | null => {
  const named = new URLSearchParams(search).get(HEALTH_PARAM);
  return GROUPS.find((group) => group === named) ?? null;
};

/** Whether the address asks for the projects with overdue items only. */
export const overdueIn = (search: string): boolean =>
  new URLSearchParams(search).get(OVERDUE_PARAM) === '1';

/** The projects with overdue items: what With overdue items keeps, in every group. */
export const withOverdueItems = (rows: readonly OverviewRow[]): readonly OverviewRow[] =>
  rows.filter((row) => row.health !== 'done' && row.overdueItems > 0);

/** The projects the address's filters list, folded groups included: what the table shows and its head counts. */
export const listedIn = (rows: readonly OverviewRow[], search: string): readonly OverviewRow[] => {
  const chosen = healthIn(search);
  return (overdueIn(search) ? withOverdueItems(rows) : rows).filter(
    (row) => chosen === null || groupOf(row) === chosen,
  );
};

/** The Lead filter's value for the projects nobody leads (spec v1.7 §3, "No lead (2)"); a person's is their id. */
export const NO_LEAD = 'none';

/** Whether a project is one the Lead filter keeps: that person's, or nobody's under No lead; every one with no filter. */
export const leadKept = (row: OverviewRow, lead: string | null): boolean =>
  lead === null || (lead === NO_LEAD ? row.leadId === null : row.leadId === lead);

/** The Table's sort, in the address as `sort=due&dir=asc` (spec v1.7 §3); the default writes nothing. */
const SORT_PARAM = 'sort';
const DIR_PARAM = 'dir';
export const SORT_KEYS = ['health', 'project', 'due', 'lead', 'open'] as const;
export type SortKey = (typeof SORT_KEYS)[number];
/** `asc` is a column's first order (health worst first, open items most overdue first), `desc` its reverse. */
type SortDir = 'asc' | 'desc';
export interface TableSort {
  readonly key: SortKey;
  readonly dir: SortDir;
}
export const DEFAULT_SORT: TableSort = { key: 'health', dir: 'asc' };

/** Only the default order draws the health groups; any other lists the projects flat. */
export const isGrouped = (sort: TableSort): boolean => sort.key === 'health' && sort.dir === 'asc';

export const sortIn = (search: string): TableSort => {
  const params = new URLSearchParams(search);
  const key = SORT_KEYS.find((each) => each === params.get(SORT_PARAM));
  if (key === undefined) return DEFAULT_SORT;
  return { key, dir: params.get(DIR_PARAM) === 'desc' ? 'desc' : 'asc' };
};

/** Writes a sort into the address's parameters: the default by taking both away. */
export const withSort = (params: URLSearchParams, sort: TableSort): void => {
  if (sort.key === DEFAULT_SORT.key && sort.dir === DEFAULT_SORT.dir) {
    params.delete(SORT_PARAM);
    params.delete(DIR_PARAM);
    return;
  }
  params.set(SORT_PARAM, sort.key);
  params.set(DIR_PARAM, sort.dir);
};

/** A header pressed: its column's first order, or the reverse when it already sorts. */
export const nextSort = (current: TableSort, key: SortKey): TableSort =>
  current.key === key ? { key, dir: current.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'asc' };

/** Names and project titles in the Turkish alphabet in both languages (Ç after C, İ after I), numbers by their value: the
 * Table's sort and the Lead menu read names in one order. */
export const nameCollator = new Intl.Collator('tr', { numeric: true });
const collator = nameCollator;
const healthRank = (row: OverviewRow): number => GROUPS.indexOf(groupOf(row));
/** A date no project has, after every real one: no due date sorts last. */
const NO_DATE = '9999-12-31';

type Compare = (a: OverviewRow, b: OverviewRow, leadName: (leadId: string) => string) => number;
const FIRST_ORDER: Readonly<Record<SortKey, Compare>> = {
  health: (a, b) => healthRank(a) - healthRank(b),
  project: (a, b) => collator.compare(a.name, b.name),
  due: (a, b) => (a.dueOn ?? NO_DATE).localeCompare(b.dueOn ?? NO_DATE),
  lead: (a, b, leadName) =>
    Number(a.leadId === null) - Number(b.leadId === null) ||
    collator.compare(
      a.leadId === null ? '' : leadName(a.leadId),
      b.leadId === null ? '' : leadName(b.leadId),
    ),
  open: (a, b) => b.overdueItems - a.overdueItems || b.openItems - a.openItems,
};

/**
 * The projects in a sort's order. The second press reverses the whole order, as the design does (No lead and no date come
 * first then); ties keep the health order, worst first, then the server's (a stable sort).
 */
export const sortRows = (
  rows: readonly OverviewRow[],
  sort: TableSort,
  leadName: (leadId: string) => string,
): readonly OverviewRow[] => {
  const sign = sort.dir === 'asc' ? 1 : -1;
  const compare = FIRST_ORDER[sort.key];
  return rows.toSorted((a, b) => sign * compare(a, b, leadName) || healthRank(a) - healthRank(b));
};
