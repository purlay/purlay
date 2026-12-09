/**
 * The navigation registry (D-376, D-379, left menu v1 §4): what a module declares about its sidebar, and the pure rules the shell
 * reads the declaration by. A module draws none of its sidebar. It names its sections and pages, and ships one data source in its
 * own chunk; the shell renders every module's declaration the same way: the folds, the keyboard, the focus rule and the motion.
 * Nothing in the shell asks which module it is.
 *
 * - **One level**: the sidebar stays at the module's root. A thing the module lists (a project) is a row that links to its
 *   route, and the row is the current place while the address is there (D-379: a project's views are the screen's, not the
 *   sidebar's).
 * - **The menu grows by declaration**: a page that is not built is not declared, so no row ever says "soon".
 *
 * Types and pure functions only: a manifest imports this, and a manifest imports no component.
 */
import type { NavGlyphName } from '../components/drawn-glyphs';
import type { PlainKey, CountKey } from '../i18n/types';

/** A page the sidebar lists: a route of the module, current on that route whatever the query. */
export interface NavPage {
  readonly id: string;
  readonly glyph: NavGlyphName;
  readonly label: PlainKey;
  readonly route: string;
  /** Other routes the page stands for (Overview while New project is open): it is current on them too. */
  readonly alsoOn?: readonly string[];
  /** The id of a count the module's source hands up, drawn after the name; a count of 0 or none is left off. */
  readonly counter?: string;
  /** What a screen reader hears for the count after the name ("12 open"), where the number alone would not say what it counts. */
  readonly counterSpoken?: CountKey;
}

/** The one action a section may carry in its head (Projects: New project, the `+`). */
interface NavAction {
  readonly route: string;
  readonly glyph: NavGlyphName;
  readonly label: PlainKey;
}

export interface NavSection {
  readonly id: string;
  /** Its name over its rows; a section without one is the sidebar's first block of pages. */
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

export interface NavDeclaration {
  readonly root: NavLevel;
}

/** A row the module's source hands up: a link to its route with its mark and its name. */
export interface NavRow {
  readonly id: string;
  readonly label: string;
  /** What a screen reader hears after the name (", late"): what the mark says without words. */
  readonly spoken?: string;
  /** The whole name with its state, for a name the column cuts. */
  readonly title?: string;
  readonly mark: React.ReactNode;
  readonly route: string;
  /** The params it opens its route with, beside the workspace's slug; the row is current where the address has them all. */
  readonly params: Readonly<Record<string, string>>;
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

/** Everything the shell draws from the module's data, handed up by its source as it changes. */
export interface NavData {
  readonly counters: Readonly<Record<string, number | undefined>>;
  readonly rows: Readonly<Record<string, NavRows>>;
  /** Which sections' actions the viewer may take, by section id. */
  readonly actions: Readonly<Record<string, boolean>>;
  /**
   * Asks ahead for what opening this row will read, by its id, when the person reaches for it (hovered or focused): its page then
   * opens on its data, in the task that chose it, rather than drawing a skeleton and the data a moment later. What is already
   * fresh is not asked for again.
   */
  readonly prefetch?: (id: string) => void;
}

export const NO_NAV_DATA: NavData = {
  counters: {},
  rows: {},
  actions: {},
};

/** The module's source: a component of its own chunk that hands the data up. */
export type NavSource = React.ComponentType<{
  /** The folded sections that are open now: a section's rows are asked for only once it is. */
  readonly open: ReadonlySet<string>;
  readonly onData: (data: NavData) => void;
}>;

/** The route the address is on, and its params and query, as the router has them. */
export interface NavAddress {
  readonly route: string;
  readonly params: Readonly<Record<string, string>>;
  readonly search: string;
}

const onRouteOf = (page: NavPage, route: string): boolean =>
  page.route === route || (page.alsoOn?.includes(route) ?? false);

/** The id of the page that is current among the sidebar's pages, or null: the first whose route the address is on. */
export const currentPageOf = (pages: readonly NavPage[], address: NavAddress): string | null =>
  pages.find((page) => onRouteOf(page, address.route))?.id ?? null;

/**
 * Whether a row is the current place: the address is on its route and has every one of its params, whatever the query (a
 * project's row stays current with a view chosen or an item open under it).
 */
export const isCurrentRow = (row: Pick<NavRow, 'route' | 'params'>, address: NavAddress): boolean =>
  row.route === address.route &&
  Object.entries(row.params).every(([name, value]) => address.params[name] === value);

/** Every page the sidebar declares, in reading order. */
export const pagesOf = (level: NavLevel): readonly NavPage[] =>
  level.sections.flatMap((section) => section.pages ?? []);

/** The sections that start folded or open, as the declaration says, before the person chose. */
export const foldsOf = (declaration: NavDeclaration): ReadonlyMap<string, boolean> =>
  new Map(
    declaration.root.sections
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
