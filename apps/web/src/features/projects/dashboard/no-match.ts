/**
 * A filter that keeps nothing (spec v1.7 §4): where the card goes, the one sentence that says why, and the nearest wider
 * results. Pure: the dashboard and the Table each say what a set of filters would show, and this reads only that.
 */
import { NO_LEAD } from '../overview-filter';
import { narrowed, scoped, type DashboardFilters, type DashRow } from './model';

/** A filter the card can take away on its own. */
export type NoMatchFilter = 'lead' | 'type' | 'health';
const FILTERS: readonly NoMatchFilter[] = ['lead', 'type', 'health'];

/** The healths a sentence about one lead can name: an active project is never done, and "no work yet" is no adjective. */
type ActiveHealth = 'late' | 'at_risk' | 'on_track';
const isActiveHealth = (health: DashboardFilters['health']): health is ActiveHealth =>
  health === 'late' || health === 'at_risk' || health === 'on_track';

/**
 * Why nothing is kept. Each specific sentence is used only where it is true: the Lead and Type alone keep nothing, or the
 * health alone empties the lead's projects; every other case says no project meets every filter at once.
 */
export type NoMatchWhy =
  | { readonly kind: 'leadsNone'; readonly lead: string }
  | { readonly kind: 'leadType'; readonly lead: string; readonly count: number }
  | {
      readonly kind: 'leadHealth';
      readonly lead: string;
      readonly count: number;
      readonly health: ActiveHealth;
    }
  | { readonly kind: 'every' };

export interface NoMatch {
  /** `whole`: the Lead and Type keep no project, and the card is the whole body; `underHero`: the health alone empties them. */
  readonly place: 'whole' | 'underHero';
  readonly why: NoMatchWhy;
  /** One filter taken away and what would then be shown: only those that show something and leave a filter on. */
  readonly closest: readonly { readonly filter: NoMatchFilter; readonly count: number }[];
}

const isActive = ({ row }: DashRow): boolean => row.health !== 'done';

const whyOf = (
  rows: readonly DashRow[],
  filters: DashboardFilters,
  place: NoMatch['place'],
): NoMatchWhy => {
  const lead = filters.lead;
  if (lead === null || lead === NO_LEAD) return { kind: 'every' };
  const led = scoped(rows, { lead, type: null, health: null });
  if (led.length === 0) return { kind: 'leadsNone', lead };
  const count = led.filter(isActive).length;
  if (count === 0) return { kind: 'every' };
  if (place === 'whole' && filters.type !== null) return { kind: 'leadType', lead, count };
  if (place === 'underHero' && filters.type === null && isActiveHealth(filters.health))
    return { kind: 'leadHealth', lead, count, health: filters.health };
  return { kind: 'every' };
};

/**
 * The card a set of filters calls for, or null when they keep something. `shownWith` says how many projects the screen
 * would show under other filters, so each Closest count is what its link lands on.
 */
export const noMatchOf = (
  rows: readonly DashRow[],
  filters: DashboardFilters,
  shownWith: (filters: DashboardFilters) => number,
): NoMatch | null => {
  const set = FILTERS.filter((filter) => filters[filter] !== null);
  if (set.length === 0) return null;
  const place =
    (filters.lead !== null || filters.type !== null) && scoped(rows, filters).length === 0
      ? 'whole'
      : filters.health !== null && narrowed(rows, filters).length === 0
        ? 'underHero'
        : null;
  if (place === null) return null;
  // Taking away the only filter is Clear filters: no link of its own.
  const closest =
    set.length < 2
      ? []
      : set.flatMap((filter) => {
          const count = shownWith({ ...filters, [filter]: null });
          return count > 0 ? [{ filter, count }] : [];
        });
  return { place, why: whyOf(rows, filters, place), closest };
};
