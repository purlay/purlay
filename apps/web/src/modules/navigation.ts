/**
 * The navigation registry (D-376, left menu v1 §4): what a module declares about its sidebar, and the pure rules the shell reads
 * the declaration by. A module draws none of its sidebar. It names its levels, their sections and pages, and ships one data
 * source in its own chunk; the shell renders every module's declaration the same way: the levels, the back row, the context
 * header and its switcher, the folds, the keyboard, the focus rule and the motion. Nothing in the shell asks which module it is.
 *
 * - **A level** is a list of sections. Every module has a root level; a module may add **context levels**, each opened by a route
 *   of its own and selected by one of that route's params (Projects: a project's level, by `projectId`).
 * - **The route decides the level**: an address under a context's route opens the sidebar at that context, so a reload, a deep
 *   link, Back and Forward and a notice always agree. The one level change that is not a navigation is the peek (Back from a
 *   context shows the root with the page kept), and it is never written to the address.
 * - **The menu grows by declaration**: a page that is not built is not declared, so no row ever says "soon".
 *
 * Types and pure functions only: a manifest imports this, and a manifest imports no component.
 */
import type { NavGlyphName } from '../components/drawn-glyphs';
import type { PlainKey } from '../i18n/types';

/** A page a level lists: a route of the module, opened with its query where it has one. */
export interface NavPage {
  readonly id: string;
  readonly glyph: NavGlyphName;
  readonly label: PlainKey;
  readonly route: string;
  /**
   * The query the page opens its route with (`view=board`). A page with one is current when the address carries every pair of
   * it; a page without one is current on its route when no other page of the level that shares the route is.
   */
  readonly search?: string;
  /** Other routes the page stands for (Overview while New project is open): it is current on them too. */
  readonly alsoOn?: readonly string[];
  /** The id of a count the module's source hands up, drawn after the name; a count of 0 or none is left off. */
  readonly counter?: string;
}

/** The one action a section may carry in its head (Projects: New project, the `+`). */
interface NavAction {
  readonly route: string;
  readonly glyph: NavGlyphName;
  readonly label: PlainKey;
}

export interface NavSection {
  readonly id: string;
  /** Its name over its rows; a section without one is the level's first block of pages. */
  readonly label?: PlainKey;
  /** Whether the person may fold it, and how it starts; a fold is remembered per person and workspace. */
  readonly fold?: 'open' | 'folded';
  /** Shown only when the module's source allows it for the viewer (a guest makes no project). */
  readonly action?: NavAction;
  /** Pages declared here, static. */
  readonly pages?: readonly NavPage[];
  /** Rows the module's source hands up for this section's id (the projects in use, the archived ones). */
  readonly rows?: true;
}

export interface NavLevel {
  readonly sections: readonly NavSection[];
}

/** A level opened by a route of the module, for the thing that route's param names. */
export interface NavContext extends NavLevel {
  readonly id: string;
  readonly route: string;
  readonly param: string;
  /** The back row's word (the crumb's, so the place has one name) and what it says to a screen reader. */
  readonly back: PlainKey;
  readonly backLabel: PlainKey;
  /** The context header opens a switcher: its name, its find field's name and what it says when nothing matches. */
  readonly switcher: {
    readonly label: PlainKey;
    readonly find: PlainKey;
    readonly noMatch: PlainKey;
  };
}

export interface NavDeclaration {
  readonly root: NavLevel;
  readonly contexts: readonly NavContext[];
}

/** A row the module's source hands up: a link with its mark and its name, and the level it opens, if any. */
export interface NavRow {
  readonly id: string;
  readonly label: string;
  /** What a screen reader hears after the name (", late"): what the mark says without words. */
  readonly spoken?: string;
  /** The whole name with its state, for a name the column cuts. */
  readonly title?: string;
  readonly mark: React.ReactNode;
  readonly route: string;
  readonly params: Readonly<Record<string, string>>;
  /** The context level the row opens (`project`): the row selects that context's param with its id. */
  readonly opens?: string;
}

/** A rows section as the source has it: waiting, failed with Retry where it stands, or its rows. */
export type NavRows =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly words: string; readonly retry: () => void }
  | {
      readonly kind: 'ready';
      readonly rows: readonly NavRow[];
      /** What the section says with no row. */
      readonly empty?: string;
      /** Another page to ask for. */
      readonly more?: { readonly label: string; readonly busy: boolean; readonly load: () => void };
      /** How many the folded section holds, beside its name, and the words a screen reader hears for it. */
      readonly count?: { readonly value: number; readonly spoken: string };
      /** The section opens itself until the person folds it (every project archived: the archive is what there is). */
      readonly unfold?: boolean;
    };

/** The state word of a context header, in its tone (a late project's days late in the health red). */
export interface NavHeaderStatus {
  readonly words: string;
  readonly tone: 'late' | 'risk' | 'on' | 'quiet';
}

export type NavHeader =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed'; readonly words: string; readonly retry: () => void }
  | {
      readonly kind: 'ready';
      readonly name: string;
      readonly mark: React.ReactNode;
      /** The thing's short key (`IZM`), never cut. */
      readonly key: string;
      readonly status?: NavHeaderStatus;
      /** One more fact ("Due Dec 9", "Archived"), cut before the key and the status are. */
      readonly meta?: string;
    };

/** One choice of the context switcher. */
export interface NavOption {
  readonly id: string;
  readonly name: string;
  readonly key: string;
  readonly mark: React.ReactNode;
}

/** Everything the shell draws from the module's data, handed up by its source as it changes. */
export interface NavData {
  readonly counters: Readonly<Record<string, number | undefined>>;
  readonly rows: Readonly<Record<string, NavRows>>;
  /** Which sections' actions the viewer may take, by section id. */
  readonly actions: Readonly<Record<string, boolean>>;
  /** The open context's header, or null at the root. */
  readonly header: NavHeader | null;
  /** The switcher's choices, asked for only while it is open. */
  readonly options: readonly NavOption[] | null;
  /**
   * Asks ahead for what opening this row's or choice's context will read, by its id, when the person reaches for it (a row
   * hovered or focused, a choice made active): its page then opens on its data, in the task that chose it, rather than drawing
   * a skeleton and the data a moment later. What is already fresh is not asked for again.
   */
  readonly prefetch?: (id: string) => void;
}

export const NO_NAV_DATA: NavData = {
  counters: {},
  rows: {},
  actions: {},
  header: null,
  options: null,
};

/** Where the sidebar stands: the root, or a context level for one thing. */
export type NavPlace =
  | { readonly level: 'root' }
  | { readonly level: 'context'; readonly context: NavContext; readonly value: string };

/** The module's source: a component of its own chunk, given where the sidebar stands, that hands the data up. */
export type NavSource = React.ComponentType<{
  readonly place: NavPlace;
  /** The folded sections that are open now: a section's rows are asked for only once it is. */
  readonly open: ReadonlySet<string>;
  /** The switcher is open: its choices are wanted. */
  readonly switching: boolean;
  readonly onData: (data: NavData) => void;
}>;

/** The route the address is on, and its params and query, as the router has them. */
export interface NavAddress {
  readonly route: string;
  readonly params: Readonly<Record<string, string>>;
  readonly search: string;
}

/** The level an address opens: a context whose route it is on, with that param, else the root. */
export const placeOf = (declaration: NavDeclaration, address: NavAddress): NavPlace => {
  const context = declaration.contexts.find((each) => each.route === address.route);
  const value = context === undefined ? undefined : address.params[context.param];
  return context === undefined || value === undefined || value === ''
    ? { level: 'root' }
    : { level: 'context', context, value };
};

const pairsOf = (search: string): readonly (readonly [string, string])[] => [
  ...new URLSearchParams(search).entries(),
];

const carries = (address: NavAddress, search: string): boolean => {
  const present = new URLSearchParams(address.search);
  return pairsOf(search).every(([name, value]) => present.get(name) === value);
};

const onRouteOf = (page: NavPage, route: string): boolean =>
  page.route === route || (page.alsoOn?.includes(route) ?? false);

/**
 * The id of the page that is current among a level's pages, or null: exactly one place is current. A page with a query wins on
 * its route when the address carries it; the page of the same route without a query is current otherwise.
 */
export const currentPageOf = (pages: readonly NavPage[], address: NavAddress): string | null => {
  const onRoute = pages.filter((page) => onRouteOf(page, address.route));
  const queried = onRoute.find(
    (page) =>
      page.search !== undefined && page.route === address.route && carries(address, page.search),
  );
  if (queried !== undefined) return queried.id;
  return onRoute.find((page) => page.search === undefined)?.id ?? null;
};

/** Every page a level declares, in reading order. */
export const pagesOf = (level: NavLevel): readonly NavPage[] =>
  level.sections.flatMap((section) => section.pages ?? []);

/** The sections that start folded or open, as the declaration says, before the person chose. */
export const foldsOf = (declaration: NavDeclaration): ReadonlyMap<string, boolean> =>
  new Map(
    [declaration.root, ...declaration.contexts]
      .flatMap((level) => level.sections)
      .filter((section) => section.fold !== undefined)
      .map((section) => [section.id, section.fold === 'open']),
  );

/** The keys that walk a level, and where each leaves focus among `count` items from `index`; null when the key is not one. */
export type WalkKey = 'ArrowUp' | 'ArrowDown' | 'Home' | 'End';

export const isWalkKey = (key: string): key is WalkKey =>
  key === 'ArrowUp' || key === 'ArrowDown' || key === 'Home' || key === 'End';

/** One step up or down stops at the ends: a level is a list, not a wheel. */
export const walk = (key: WalkKey, index: number, count: number): number => {
  if (count === 0) return -1;
  switch (key) {
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    case 'ArrowUp':
      return Math.max(0, index - 1);
    case 'ArrowDown':
      return Math.min(count - 1, index + 1);
  }
};

/**
 * Folds a name for the switcher's find the way the person's language reads it: case and marks ignored, Turkish's dotted and
 * dotless i (İ, I, ı, i) one letter, so "izmir" finds "İzmir" and "isik" finds "Işık".
 */
const foldName = (name: string): string =>
  name.replace(/[İIı]/g, 'i').normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('en');

/** The options a find leaves, in their order: every word typed is in the name or the key. */
export const findOptions = <O extends { readonly name: string; readonly key: string }>(
  options: readonly O[],
  query: string,
): readonly O[] => {
  const words = foldName(query)
    .split(/\s+/)
    .filter((word) => word !== '');
  if (words.length === 0) return options;
  return options.filter((option) => {
    const haystack = `${foldName(option.name)} ${foldName(option.key)}`;
    return words.every((word) => haystack.includes(word));
  });
};
