/**
 * What the palette shows for a query: matched, ranked, capped, grouped.
 *
 * **Groups keep their fixed order** — Views, Channels, People, Settings — because a
 * person who has used the palette twice knows where to look, and a list that
 * reorders its sections by score is a list nobody learns. **Inside a group** the best
 * match is first, then the more recently active, then alphabetical, which is also
 * a total order: the same query always gives the same list. Views and Settings are the
 * exception: a short menu in an order of its own, so a query only picks which of it shows.
 *
 * With nothing typed the palette is a menu of where a person probably wants to go:
 * every view and setting, and the few most recent channels and people — not two
 * thousand names.
 *
 * With a query the results are capped (`RESULT_CAP`) across the groups, taking the
 * best matches overall. The cap is there for the reader, not the machine: past fifty
 * results nobody scrolls, they type another letter.
 */
import type { ReactNode } from 'react';
import type { User } from '@purlay/types';
import type { GlyphName } from '../../components/icon';
import { matchText } from './match';
import { compareText } from '../../lib/collation';

/**
 * `actions` holds what can be done to the thing in focus, a section for each subject, first (D-420); `found` holds what the
 * workspace-wide find answered, a section for each source, after what the client already holds; `search` holds one row,
 * searching the messages for what was typed: always last.
 */
export type PaletteGroup =
  'actions' | 'views' | 'places' | 'channels' | 'people' | 'settings' | 'found' | 'search';

/** The order the groups are shown in. */
export const GROUPS = [
  // What can be done to the item in focus or the items chosen, before anywhere to go (D-420).
  'actions',
  'views',
  // A module's own places, by name (a project), each module's a section of its own.
  'places',
  'channels',
  'people',
  'settings',
  'found',
  'search',
] as const satisfies readonly PaletteGroup[];

/** The most results a query can show. */
export const RESULT_CAP = 50;

/** How many recent channels and people an empty query offers. */
export const EMPTY_QUERY_RECENT = 5;

export interface PaletteItem {
  readonly id: string;
  readonly group: PaletteGroup;
  /** What it is called, and what a typed query is matched and emphasised against. */
  readonly label: string;
  /** Extra words a query may match without being shown (a person's username). */
  readonly keywords?: readonly string[];
  /** A quiet second line: where a view leads, what a setting is now. */
  readonly hint?: string;
  readonly glyph: GlyphName;
  /** A person: the row shows their avatar where other rows show the glyph (the glyph is still the fallback for assistive text). */
  readonly avatar?: { readonly name: string; readonly username: string };
  /** A group conversation: its people, drawn as its faces where other rows show the glyph (D-167). */
  readonly faces?: readonly User[];
  /** When it was last active, ISO; `''` when that means nothing (a setting). Newest first. */
  readonly recency: string;
  /** The section of the `found` group it is shown under: the source that found it, and that section's heading. */
  readonly section?: { readonly id: string; readonly label: string };
  /** Do it. A promise means the palette stays open until it settles. */
  readonly run: () => void | Promise<void>;
  /** What its tile draws in place of `glyph`: a module's own glyph (an item action's). */
  readonly tile?: ReactNode;
  /** The key that does it where it came from, printed at the row's end as a cap (an item action's `I`). */
  readonly shortcut?: string;
  /** Off: shown, never run. With a reason it is reached and says why; with none it is passed by, as a menu passes it. */
  readonly off?: PaletteOff;
  /** Enter does it to something rather than opening it (an item's Copy ID, not its Open): the foot says run. */
  readonly runs?: true;
  /** What cannot be taken back (Delete): drawn in the danger ink, as its menu draws it. */
  readonly danger?: boolean;
  /** What was typed is no value a typed step reads: the row says why, and the field is marked wrong. */
  readonly invalid?: true;
  /** Never current until the person goes to it: what Enter would take away unasked (an estimate off several items). */
  readonly held?: true;
  /** The current choice of a step (the stage an item is in): checked. */
  readonly checked?: boolean;
  /** Shown whatever is typed: what an item's key found is not matched again against the words that found it. */
  readonly always?: boolean;
  /**
   * Runs once the palette has gone rather than while it is open (an item action, D-420): `return` once the focus is back where
   * the palette came from, so what it does next (a question asked in a dialog, a row moved) starts from there; `close` in place of
   * that return, for what opens something with a field (the panel at a date), which the return would close.
   */
  readonly after?: 'return' | 'close';
  /** Chosen, it does not run: the palette goes on to a second list, its choices (Move to stage…'s stages). */
  readonly step?: PaletteStep;
}

/** Why a row is off, and whether this row says it: two or more off for one reason say it once, as a menu's note does. */
interface PaletteOff {
  readonly reason: string | null;
  readonly said: boolean;
}

/** A second list a row goes on to: its name, what it acts on, and its choices, worked out when it opens. */
export interface PaletteStep {
  readonly title: string;
  /** What it acts on, as the field's chip says it (KMY-7). */
  readonly subject: string;
  /** Its choices. One that reads what is typed (`reads`) is handed the words and asked again as they change. */
  readonly items: (typed?: string) => readonly PaletteItem[];
  /** Whether what is typed is a value it reads, not words that narrow its choices (an estimate's). */
  readonly reads?: true;
  /** What the field says before anything is typed, where its title does not say how. */
  readonly placeholder?: string;
}

export interface Shown {
  readonly item: PaletteItem;
  /** Positions in `item.label` to emphasise; empty when only a keyword matched. */
  readonly positions: readonly number[];
}

const byGroup = (a: Shown, b: Shown): number =>
  GROUPS.indexOf(a.item.group) - GROUPS.indexOf(b.item.group);

/**
 * Groups whose order is the builder's: a match decides whether a row is shown, not where — Deep
 * Work's whiles stay shortest to longest, where the score put "1 hour" before "30 minutes" for
 * being the shorter label.
 */
const KEEP_ORDER: readonly PaletteGroup[] = ['actions', 'views', 'settings'];

const newestFirst = (a: PaletteItem, b: PaletteItem): number =>
  a.recency < b.recency ? 1 : a.recency > b.recency ? -1 : compareText(a.label, b.label);

export const rank = (items: readonly PaletteItem[], query: string): readonly Shown[] => {
  const q = query.trim();
  if (q === '') {
    const sorted = [...items].sort(newestFirst);
    const recent = (group: PaletteGroup): Shown[] =>
      sorted
        .filter((item) => item.group === group)
        .slice(0, EMPTY_QUERY_RECENT)
        .map((item) => ({ item, positions: [] }));
    const all = (group: PaletteGroup): Shown[] =>
      items.filter((item) => item.group === group).map((item) => ({ item, positions: [] }));
    return [
      ...all('actions'),
      ...all('views'),
      ...recent('places'),
      ...recent('channels'),
      ...recent('people'),
      ...all('settings'),
    ];
  }

  const scored: { shown: Shown; score: number }[] = [];
  const always: Shown[] = [];
  for (const item of items) {
    if (item.always === true) {
      always.push({ item, positions: [] });
      continue;
    }
    const label = matchText(q, item.label);
    let best = label;
    for (const word of item.keywords ?? []) {
      const other = matchText(q, word);
      if (other !== null && (best === null || other.score > best.score)) {
        best = { score: other.score, positions: [] };
      }
    }
    if (best !== null) {
      scored.push({ shown: { item, positions: label?.positions ?? [] }, score: best.score });
    }
  }
  scored.sort((a, b) => b.score - a.score || newestFirst(a.shown.item, b.shown.item));
  // Array.prototype.sort is stable, so the best match of a group stays first inside it.
  const given = new Map(items.map((entry, index) => [entry, index]));
  const place = (shown: Shown): number => given.get(shown.item) ?? 0;
  return [
    ...always,
    ...scored.slice(0, RESULT_CAP - always.length).map((entry) => entry.shown),
  ].sort((a, b) => byGroup(a, b) || (KEEP_ORDER.includes(a.item.group) ? place(a) - place(b) : 0));
};
