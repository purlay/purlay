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
