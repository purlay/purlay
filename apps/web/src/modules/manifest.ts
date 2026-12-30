/**
 * What a module tells the shell about itself (D-250, `docs/MODULES.md` §6): data and one loader, nothing the
 * shell would have to draw with. A manifest holds route paths, the entries the rail and the palette list, the
 * shortcut rows and the settings pages the module owns; its screens stay behind `load`, an `import()` of the
 * module's own chunk, so the shell that reads every manifest carries none of a screen.
 *
 * **A manifest imports no component, only types.** The router reads the manifests to build its route table, so a
 * manifest that imported a component which imports the router would be a cycle that fails at start-up.
 */
import type { AuditAction, Message } from '@purlay/types';
import type { RailGlyphName } from '../components/drawn-glyphs';
import type { GlyphName } from '../components/icon';
import type { PaletteItem } from '../features/palette/rank';
import type { KeyLabels } from '../features/shortcuts/platform';
import type { CountKey, DateKey, NamedKey, PlainKey, TitleKey, TitledKey } from '../i18n/types';
import type { NavDeclaration, NavSource } from './navigation';

/** A route of a module is inside a workspace, so the shell around it is `Shell` and its params carry the slug. */
type ModuleRoutePath = `/w/:slug/${string}`;

/** The names of a pattern's params: `/w/:slug/c/:channelId` has `slug` and `channelId`. */
export type ParamNames<P extends string> = P extends `${string}:${infer Name}/${infer Rest}`
  ? Name | ParamNames<Rest>
  : P extends `${string}:${infer Name}`
    ? Name
    : never;

/** What a module's chunk exports for its routes: one screen each, given the params its pattern names. */
export type ModuleScreens<Routes extends Readonly<Record<string, string>>> = {
  readonly [Name in keyof Routes]: (props: {
    readonly params: Readonly<Record<ParamNames<Routes[Name]>, string>>;
  }) => React.ReactNode;
};

/** A place the palette lists: a route of the module (or of the core), a glyph and a name. */
interface ModuleLink {
  readonly route: string;
  readonly glyph: GlyphName;
  readonly label: PlainKey;
  /** Offered to full members alone: a guest is not shown the place (Fikirler, D-450; New project, which only they may make). */
  readonly fullMembers?: true;
}

/**
 * A place on the rail (D-437, D-438): the module's door, or a place drawn under the hairline while the module is open. Each is
 * a route that exists without the rail (D-110): the rail adds no destination.
 */
interface RailPlace {
  readonly route: string;
  /** The design's own drawing where it has one (`RAIL_GLYPHS`), else the icon set's glyph at the rail's size. */
  readonly glyph: GlyphName | RailGlyphName;
  readonly label: PlainKey;
  /** The query the place opens its route with (`category=mentions`): a view of a page, a place of its own on the rail. */
  readonly search?: string;
  /** Other routes the place stands for (Overview while New project is open): it is current on them too. */
  readonly alsoOn?: readonly string[];
  /**
   * The module's product door (design §6.10): drawn among the doors at the rail's head, with its name under its glyph, and
   * marked while any screen of the module is open, its places then under the hairline. At most one per module.
   */
  readonly door?: true;
  /** The id of a count the module's `counts` hands up, drawn at the place's corner; a count of 0 or none is left off. */
  readonly counter?: string;
  /** What a screen reader hears for the count after the name ("4 open items"): the number alone would not say what it counts. */
  readonly counterSpoken?: CountKey;
  /** Drawn for full members alone: a guest has no such place, and its screen says it is not open to them (D-451). */
  readonly fullMembers?: true;
}

/**
 * The rail's place that opens the command palette rather than a page (design §6.34, D-437): Projects' Search, whose palette
 * finds projects, work and messages. It has no route of its own; its tip names the chord that opens the palette too.
 */
interface RailPalette {
  readonly opens: 'palette';
  readonly glyph: GlyphName | RailGlyphName;
  readonly label: PlainKey;
}

/** The module's door: the one place that stands for the module on the rail. */
type RailDoor = RailPlace & { readonly door: true };

/** A place drawn under the rail's hairline while the module is open, or the palette's: never a second door. */
type RailBeyondDoor = (RailPlace & { readonly door?: never }) | RailPalette;

/**
 * Nothing on the rail, or the module's one door first and then its entries. The rail draws a module only through its door
 * (`railOf`), so entries without one would draw nothing, silently: the type refuses that, and a second door, at compile time.
 */
export type ModuleRail = readonly [] | readonly [RailDoor, ...RailBeyondDoor[]];

/** The counts a module hands up for its rail places, by the ids its entries name (`counter`), as they change. */
export type RailCounts = Readonly<Record<string, number | undefined>>;

/** The module's count source: a component of its own chunk, mounted only while its places are open, that hands them up. */
export type RailCountSource = React.ComponentType<{
  readonly onCounts: (counts: RailCounts) => void;
}>;

/**
 * A module's palette rows, handed up whenever they change (the palette's own `PaletteItem` rows), with what had the focus when
 * the palette opened and what is typed: what a module offers for the thing in focus, or for a thing named by its key (D-420).
 *
 * **Its contract with the palette:** it hands up its rows (`onItems`) after every render in which `query` changed, an empty
 * list included, so the palette knows its rows are for the words typed. Until it has, its chunk still loading included, the
 * palette pins no row for those words (the current option kept by what it is, #1795): the first row is current but not pinned,
 * so a source that never answers leaves it free to move. A source that fails to render is dropped from the palette's rows, and
 * holds nothing.
 */
export type PaletteSource = React.ComponentType<{
  readonly onItems: (items: readonly PaletteItem[]) => void;
  readonly from: Element | null;
  readonly query: string;
}>;

/** One row of the shortcuts reference, in the group it names, after the row it names (or last). */
export interface ModuleShortcut {
  readonly group: PlainKey;
  readonly label: PlainKey;
  readonly after?: PlainKey;
  /** Where the keys do this, said under the row: the same keys do something else elsewhere (Alt+↑ on a List row, in chat). */
  readonly scope?: PlainKey;
  /** The module's route whose own keys these are (Fikirler's C): opened there, the reference lists the row first in its group. */
  readonly place?: string;
  /** Alternatives; each is the keys pressed together, in order. */
  readonly keys: (k: KeyLabels) => readonly (readonly string[])[];
}

export type SettingsGroup = 'account' | 'workspace' | 'server';
export type SettingsAudience = 'everyone' | 'admins' | 'owners' | 'serverAdmin';

/** A settings page the module owns, after the page it names (or last), with its own deferred screen. */
export interface ModuleSettingsPage {
  /** A module-owned screen, loaded only after the core authorizes its settings entry. */
  readonly load: () => Promise<{ readonly default: React.ComponentType }>;
  readonly id: string;
  readonly group: SettingsGroup;
  readonly glyph: GlyphName;
  readonly for: SettingsAudience;
  readonly after?: string;
}

/**
 * A module's section of the server's administration (D-479), drawn after the core's own Workspaces, for the server's
 * administrator alone and where the server runs the module.
 */
export interface ModuleAdministration {
  readonly id: string;
  readonly label: PlainKey;
  readonly body: PlainKey;
  readonly glyph: GlyphName;
  readonly load: () => Promise<{ readonly default: React.ComponentType }>;
}

/** What a module's chunk exports: `screens`, one per route, by the route's name. */
export interface ModuleChunk {
  readonly screens: Readonly<Record<string, (props: never) => React.ReactNode>>;
}

/**
 * How the Updates section of the inbox says and opens one kind of notice the module writes (D-286): the sentence, which takes
 * who did it; the sentence that also names the subject, said when the notice carries its title (`params.title`); and the place
 * in the workspace the subject opens at (a route of the module with its query, without the slash), by the subject's id.
 */
export type ModuleNotice = NoticeSentences & {
  readonly path: (subjectId: string) => string;
  /**
   * How many more a notice of several is about (`params.others`), where "and 2 more items" beside its sentence would say too much: a
   * sentence with a reason, which is the named one's alone (D-521).
   */
  readonly more?: CountKey;
  /** Written only to those who run the workspace, so nobody else is offered a place for it (D-479). */
  readonly for?: 'admins';
  /** The person was named in it: the inbox's Mentions lists it beside the conversations' mentions (G0 M5, D-372). */
  readonly mention?: true;
  /**
   * Sentences by one of the notice's `params`, where one kind says several things (a finish or a reopen, D-372): the value's
   * own words, else `words` and `titled` (an older server sends no such value).
   */
  readonly byParam?: {
    readonly param: string;
    readonly values: Readonly<Record<string, NoticeSentences>>;
  };
};

/**
 * What a notice says: words that take who did it, or, `unsigned`, words that name nobody, drawn with no face beside them (a
 * reminder of the reader's own act, D-450 §14; an item that repeats, D-521). `dated` is said beside them where the notice carries the
 * subject's due date (`params.dueOn`, D-522), and `glyph` is drawn in place of the bell of an update.
 */
export type NoticeSentences = (
  | { readonly words: NamedKey; readonly titled?: TitledKey; readonly unsigned?: never }
  | { readonly unsigned: true; readonly words: PlainKey; readonly titled?: TitleKey }
) & { readonly dated?: DateKey; readonly glyph?: GlyphName };

export interface ModuleManifest {
  /** The id the server lists in `MODULES` (D-250). */
  readonly id: string;
  /** The module's own chunk, by `import()`. */
  readonly load: () => Promise<ModuleChunk>;
  /** Ask for the chunk in the first commit of one of its routes, beside the request for the session. */
  readonly preload?: true;
  readonly routes: Readonly<Record<string, ModuleRoutePath>>;
  /** The routes whose screen has a conversation's header: what stands in for one has its bar, any other's has a page's. */
  readonly conversations?: readonly string[];
  readonly rail: ModuleRail;
  /** What only the module's data knows for its rail places (My work's open items): loaded once its places are open. */
  readonly railCounts?: () => Promise<{ readonly default: RailCountSource }>;
  /**
   * The module's own sidebar (design §6.10, left menu v1, D-376), drawn by the shell between the workspace's band and the
   * account row while a screen of the module is open, and on a core screen where the workspace has no chat. Declared, not
   * drawn: the sections and pages are data here (`modules/navigation.ts`), and what only the module's data knows (the projects
   * by name, a count) comes from `source`, a component of its own chunk that hands it up,
   * as `paletteSource` does. A module without one leaves the column to chat's lists.
   */
  readonly sidebar?: {
    readonly levels: NavDeclaration;
    readonly source: () => Promise<{ readonly default: NavSource }>;
    /** What the module adds to the band at the column's head, beside the workspace's name (Projects' New item). */
    readonly head?: () => Promise<{ readonly default: React.ComponentType }>;
  };
  /** The places the palette lists; its id is `view:<route>`. */
  readonly palette: readonly ModuleLink[];
  /**
   * What the palette offers that only the module's data knows (a project by its name, New item on a project's screen): a
   * component of its own chunk, loaded when the palette opens, that hands its rows up. The shell carries only the import.
   */
  readonly paletteSource?: { readonly load: () => Promise<{ readonly default: PaletteSource }> };
  readonly shortcuts: readonly ModuleShortcut[];
  readonly settings: readonly ModuleSettingsPage[];
  readonly administration?: ModuleAdministration;
  /**
   * The audit actions the module records (D-265), which the audit page offers to filter by only where the server runs the
   * module. The API manifest lists the same ones; both read the module's list in `@purlay/types`.
   */
  readonly auditActions: readonly AuditAction[];
  /**
   * The notices the module writes to the core's inbox, by kind, as the API manifest's `notifications` declares them. A kind
   * this client does not know is drawn plainly and opens nothing, so a newer server never breaks an older page.
   */
  readonly notices: Readonly<Record<string, ModuleNotice>>;
  /** What it adds to a chat message's More menu, where chat runs too. */
  readonly messageAction?: ModuleMessageAction;
  /** What it makes from anywhere on a phone: chat's header and the drawer's head draw it (D-450: Fikirler's New idea). */
  readonly phoneCreate?: ModulePhoneCreate;
  /**
   * Its screens never open the release notes after an update (G0c UX-M5): a work screen is not where a product's changes are
   * read, and the notes stay due for the next screen of a module that does not keep them quiet.
   */
  readonly quietReleaseNotes?: true;
}

/**
 * What a module's item in a message's menu is drawn with: its manifest's entry (its glyph and key, drawn from there alone),
 * the message, as the feed holds it, and a way to give the focus back to the message's row from a dialog the item opened, once
 * the menu that held it has gone.
 */
export type MessageActionItem = React.ComponentType<{
  readonly action: ModuleMessageAction;
  readonly message: Message;
  readonly refocus: () => void;
}>;

/**
 * An item a module adds to a chat message's More menu, after Bana hatırlat…, on a message that is not deleted (D-460: Fikre
 * dönüştür). Its name, glyph and key are here, so chat draws the item the moment the menu opens; the item itself, what it asks
 * and what it does, is `load`, a small chunk of the module's own, which chat asks for when a message's bar is shown, before its
 * menu can open. Until it is there the item is drawn as it will be and cannot be chosen.
 */
export interface ModuleMessageAction {
  readonly label: PlainKey;
  readonly glyph: GlyphName;
  /** A letter that chooses it while the menu is open (`chosenByKey`). */
  readonly shortcut?: string;
  /** Offered to full members alone: a guest is not shown it, and its chunk is never asked for. */
  readonly fullMembers?: true;
  /**
   * Offered on a public channel's message alone: a private channel's and a direct message's stay where they were said (the
   * owner, 2026-12-22, D-460), and the server refuses them too.
   */
  readonly publicChannelsOnly?: true;
  readonly load: () => Promise<{ readonly default: MessageActionItem }>;
}

/**
 * The dialog a module's `phoneCreate` opens, in the module layer over the screen it was asked from (`module-layer.tsx`):
 * `onClose` takes it away, `returnFocus` gives the focus back to what opened it, which a closed drawer no longer holds.
 */
export type PhoneCreateDialog = React.ComponentType<{
  readonly onClose: () => void;
  readonly returnFocus: () => void;
}>;

/**
 * What a module makes from anywhere on a phone (D-450: Fikirler's New idea): a filled button in chat's phone header and a
 * button under the phone drawer's band, whatever module's screen is open. Neither is drawn on a desk, where the module's own screen
 * has its button and its key. Its name and glyph are here, so both are drawn at once; the dialog is `load`, a small chunk of
 * the module's own, asked for on the press.
 */
export interface ModulePhoneCreate {
  readonly label: PlainKey;
  readonly glyph: GlyphName;
  /** Offered to full members alone: a guest is not shown it, and its chunk is never asked for. */
  readonly fullMembers?: true;
  readonly load: () => Promise<{ readonly default: PhoneCreateDialog }>;
}

/** A shortcut row, its group and label by key, and the row it sits after; the keys are a function of the platform's names. */
export const shortcut = (
  group: PlainKey,
  label: PlainKey,
  keys: ModuleShortcut['keys'],
  after?: PlainKey,
  scope?: PlainKey,
  place?: string,
): ModuleShortcut => ({
  group,
  label,
  keys,
  ...(after === undefined ? {} : { after }),
  ...(scope === undefined ? {} : { scope }),
  ...(place === undefined ? {} : { place }),
});

/** Says what a manifest must be and keeps what it is: the literal routes and ids, which the types are made of. */
export const defineModule = <const M extends ModuleManifest>(manifest: M): M => manifest;
