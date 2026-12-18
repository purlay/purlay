/**
 * Which colours must be readable against which, and by how much.
 *
 * This table is the only place a contrast number is written down. The usage notes
 * in `tokens.json` deliberately carry none: a figure in prose is a second copy, and
 * the second copy is the one that goes stale (`CONTRIBUTING.md` §6.1). What a note
 * may say is *where* a colour goes; whether it is legible there is arithmetic, and
 * the arithmetic is `tokens.test.ts` running this table over every theme.
 *
 * Two thresholds, WCAG 2.x, and both are hard (D-401):
 *
 * - **4.5** for text, and for anything that carries meaning as text would.
 * - **3** for a boundary or a ring that must be seen to operate a control
 *   (1.4.11): an input's edge, the focus ring.
 *
 * A pair under its floor fails `tokens:check` unless a named exception in `exceptions.json` covers it, with its reason
 * and its record. What is taste rather than accessibility is a `surface` pair (a raised surface a tone off its page, a
 * row under the pointer off its container) and every `maximum` (an edge that must not read black): both are measured
 * and reported by `bun run design:report`, never refused.
 *
 * **Completeness is checked the other way too.** Every colour token must appear in
 * a pair or in `EXEMPT` with a reason, so adding a colour without deciding what it
 * has to be readable against fails the build. That is the whole point of a table
 * over a convention.
 */

const TEXT = 4.5;
const BOUNDARY = 3;
/**
 * A control's own edge. It was 1.6, soft by design (D-247): the field's fill and its label already say it is a control.
 * An input's boundary is accessibility (WCAG 1.4.11), so it is held to 3:1 like any other (D-401); the soft edges that
 * stay under it are named exceptions.
 */
const CONTROL_EDGE = BOUNDARY;

export interface Pair {
  /** The colour that is drawn: text, an icon, a border, a ring. */
  readonly foreground: string;
  /** The colour it is drawn on. */
  readonly background: string;
  readonly minimum: number;
  /**
   * The most it may stand apart, where a firmer colour would be wrong rather than merely strong: a control's edge past
   * this reads as a black line (the owner, "fix the black borders", D-390).
   */
  readonly maximum?: number;
  readonly why: string;
  /**
   * A surface step rather than a reading: a tone that keeps two grounds apart. Its floor is taste, measured and
   * reported, never refused (D-401).
   */
  readonly tier?: 'surface';
  /**
   * The one theme the pair is ever drawn in. Navigation is always drawn in the dark theme
   * (`data-theme="dark"` on the rail and the sidebar), so what sits there is judged there.
   */
  readonly theme?: string;
}

/** A surface step: measured and reported, never refused (D-401). */
const surface = (pair: Pair): Pair => ({ ...pair, tier: 'surface' });

const cross = (
  foregrounds: readonly string[],
  backgrounds: readonly string[],
  minimum: number,
  why: string,
): readonly Pair[] =>
  foregrounds.flatMap((foreground) =>
    backgrounds.map((background) => ({ foreground, background, minimum, why })),
  );

const SURFACES = ['surface-000', 'surface-050', 'surface-100', 'surface-200'] as const;
/**
 * Navigation follows the page's theme (D-180, which changes D-118): its own grounds in each — a light
 * neutral in the light theme, the dark navy in the dark — and every shared control inside it speaks the
 * inks of the theme it is in, so each pair is computed in both themes like any other.
 */
const NAV = ['nav-rail', 'nav-surface', 'nav-hover', 'nav-selected'] as const;
/**
 * The projects product's left menu: its own ground, a row under the pointer and its current row (polish v5.2). Its ground is
 * its own since the page took a tint (D-390): chat's sidebar keeps `nav-surface` and `nav-hover`.
 */
const WORK_NAV = ['work-nav-surface', 'work-nav-hover', 'work-nav-selected'] as const;
const inNav = (pairs: readonly Pair[]): readonly Pair[] => pairs;
const AVATARS = ['avatar-1', 'avatar-2', 'avatar-3', 'avatar-4', 'avatar-5', 'avatar-6'] as const;
const READING = [...SURFACES, 'accent-subtle', 'code-bg'] as const;
/** A data table's grounds under its rows (the Overview, No project): its panel, its group rows, a row under the pointer, the chosen row. */
const TABLE_ROWS = [
  'table-surface',
  'table-head',
  'table-group',
  'table-hover',
  'table-selected',
] as const;
/**
 * The projects product's grounds (approved design, 2026-11-30): its page, its raised surfaces, a row under the pointer, a
 * chosen row, a field, the well under a segmented control and the soft accent of a drop zone.
 */
const WORK = [
  'table-page',
  'table-surface',
  'table-head',
  'table-group',
  'table-hover',
  'table-selected',
  'table-selected-hover',
  'field',
  'surface-well',
  'surface-raised-2',
  'accent-soft',
  'button-hover',
  'button-secondary-hover',
] as const;
/**
 * How far a raised surface of the projects product (a panel, a dialog, a menu, a card) stands from its page by tone alone
 * (D-368, approved design §1.2). In dark it is a step lighter: the design draws 1.10:1, held here as a floor so the surface
 * cannot sink into the page unseen. It was 1.6:1, for the grey slab the owner then rejected. Midnight takes dark's values for
 * these tokens (D-368: the Projects screens are designed in light and dark only, and midnight is unverified for them).
 *
 * Light holds no tone step: the page is white again, as its containers are (D-400, the owner: the tint of D-390 read too dark
 * behind the work). A container stands off it by its hairline and its shadow, and the hairline is held below
 * (`CONTAINER_EDGE_ON_WHITE`), so the separation still has a floor; the left menu keeps its tone off the page (`MENU_FROM_PAGE`).
 *
 * The rule that a panel's edge (`table-border`) stand 1.5:1 from its page is retired (D-368, design §1.2, the owner's call):
 * the edge is translucent ink, which has no ratio of its own, and a boundary is never a control's only cue there — a
 * checkbox's edge and the focus ring, which are, keep their 3:1 below; a button's and a field's edges are held in a soft band
 * (D-400).
 */
const PANEL_FROM_PAGE = { dark: 1.09, midnight: 1.09 } as const;
/** A container's hairline on the white page in light, the separation a tone gave before (D-400). */
const CONTAINER_EDGE_ON_WHITE = 1.3;
/**
 * The grounds a toolbar or a header puts a button on (D-390): the page, a container, a header band and a hovered row. A chosen
 * row and a pressed button are not among them: the control there has its fill and its words.
 */
const CONTROL_GROUNDS = ['table-page', 'table-surface', 'table-head', 'table-hover'] as const;
/**
 * A secondary button's edge (D-400, which softens D-390's): of the containers' family, never a dark outline. A button is found by
 * its words, its glyph and its place in a toolbar, so WCAG 1.4.11 asks no 3:1 line of it (the line is not what identifies it); the
 * floor keeps the edge drawn on every ground a toolbar or a header puts it on, the ceiling keeps it soft.
 */
const BUTTON_EDGE = { minimum: 1.3, maximum: 1.8 } as const;
/** The same edge under the pointer, pressed or open: a step firmer, still a soft grey (D-400). */
const BUTTON_EDGE_HOVER = { minimum: 1.4, maximum: 2.5 } as const;
/** The fill a button takes under the pointer stands a step off the container it sits in, so the hover is seen by its fill too. */
const BUTTON_HOVER_STEP = 1.05;
/**
 * A field's edge, in chat, settings and the projects product alike (D-400): found by its edge, its label and its placeholder, as
 * D-247 already holds for chat's fields; the accent edge and its inner line say it is focused, at 3:1 (`work-focus`, `focus-ring`).
 * A floor so a field is still found, a ceiling so its line reads as a field's and not as a dark outline, in every theme.
 */
const FIELD_EDGE = { minimum: 1.6, maximum: 2.4 } as const;
/** The same edge under the pointer, a step firmer and still short of 3:1 (D-400). */
const FIELD_EDGE_HOVER = { minimum: 2, maximum: 3 } as const;
/**
 * A field's bottom edge (D-400): its 3:1 boundary (WCAG 1.4.11), the one side drawn firm while the others stay soft, on every
 * ground a field or the composer sits on and on the field's own fill. A ceiling keeps it the lightest grey that reaches 3:1.
 */
const FIELD_EDGE_BOTTOM = { minimum: BOUNDARY, maximum: 3.8 } as const;
/** Where a field sits: the projects product's page and containers, its own fill, chat's and settings' surfaces. */
const FIELD_GROUNDS = [
  'table-page',
  'table-surface',
  'field',
  'surface-100',
  'surface-050',
] as const;
/** The hues a Board column's count can wear as a solid badge (D-400); red's was made for an urgent priority (D-390). */
const SOLID_HUES = ['amber', 'green', 'blue', 'violet', 'neutral', 'teal', 'pink'] as const;
const FACES = ['face-1', 'face-2', 'face-3', 'face-4', 'face-5', 'face-6'] as const;
const HUES = ['red', 'amber', 'green', 'blue', 'violet', 'neutral', 'teal', 'pink'] as const;
/**
 * Grounds that sit side by side and must not merge (D-390): each pair is a surface step, not a text's ratio, held so a
 * change of one tone cannot make two areas one. The menu stands off the page, its row under the pointer off its current
 * row, a row under the pointer off its container, and a blue badge's edge off a chosen row, whose blue it shares.
 */
const STEP = 1.08;
const MENU_FROM_PAGE = 1.09;
/**
 * A Board column's body while a card is carried over it, tinted toward its status's hue (D-402; D-392 tinted it always): the
 * cards on it, its Add item and its keyboard ring are drawn there. At rest the column is its well (`board-well`, D-421).
 */
const BOARD_TINTS = HUES.map((hue) => `board-tint-${hue}`);
/**
 * A Timeline bar's edge (D-398): its hue's dot, except green and amber, whose dot is too light on white in the light theme and
 * take their words' colour there (`bar-edge-*`). The grounds a bar sits on: a row, a weekend column, a row under the pointer.
 */
const TIMELINE_BAR_EDGES = [
  'pill-neutral-dot',
  'pill-blue-dot',
  'pill-violet-dot',
  'pill-red-dot',
  'pill-teal-dot',
  'pill-pink-dot',
  'bar-edge-green',
  'bar-edge-amber',
];
const TIMELINE_GROUNDS = ['table-surface', 'timeline-weekend', 'table-hover'];
/** A card on its column stands off the tint as a raised surface off its page (D-368, D-390), in every theme. */
const CARD_FROM_COLUMN = { light: 1.09, dark: 1.09, midnight: 1.09 } as const;
/**
 * A Board column's well at rest (`board-well`, D-418, D-421). In light it is a grey a tone off the white page. In dark it sits a
 * step below the page, recessed, not between the page and the card: those two are 1.12:1 apart, too close for a tone between
 * them to stand off both. That leaves the well 1.02:1 off the page and the card 1.10:1 off the well, which the owner could not
 * tell apart (D-421). The floors are the steps the client contract knows (`bundle.test.ts`); they are refused, not reported,
 * so the dark well cannot drift back to 1.02:1. No ceiling: the contract keeps those for a control's edge alone; `#000`, which
 * stood 1.09:1 off the page and read as a hole in it, was turned down by eye (D-421).
 */
const WELL_FROM_PAGE = { light: 1.09, dark: 1.05, midnight: 1.05 } as const;
const CARD_FROM_WELL = { light: 1.09, dark: 1.09, midnight: 1.09 } as const;
const SYNTAX = [
  'syntax-keyword',
  'syntax-string',
  'syntax-number',
  'syntax-comment',
  'syntax-function',
  'syntax-operator',
] as const;

export const PAIRS: readonly Pair[] = [
  ...cross(
    ['ink', 'ink-muted', 'ink-subtle'],
    READING,
    TEXT,
    'message text, secondary text and meta',
  ),
  ...cross(
    ['ink-placeholder'],
    ['surface-050', 'surface-100'],
    TEXT,
    'the hint inside an empty field: dimmer than typed text, still readable',
  ),
  ...cross(['ink'], AVATARS, TEXT, 'the initials in an avatar'),
  // `accent` is a fill; its words are `accent-text`, on whatever the message sits on,
  // including a mention's tint and the active row (D-110).
  ...cross(
    ['accent-text'],
    [...SURFACES, 'accent-subtle'],
    TEXT,
    'link text, the active row, a count',
  ),
  ...cross(
    ['on-accent'],
    ['accent', 'accent-hover'],
    TEXT,
    'text on a primary button, at rest and hovered',
  ),
  // WCAG asks nothing of an inactive control, but the words must stay legible on the grey (owner, 2026-12-05, a disabled
  // primary is grey like every other tier).
  ...cross(
    ['disabled-ink'],
    ['disabled-bg'],
    BOUNDARY,
    'a disabled button’s words on its grey fill, the primary’s too',
  ),
  ...cross(['on-status'], ['danger', 'warning', 'success'], TEXT, 'text on a status fill'),
  ...cross(
    ['danger-text', 'warning-text', 'success-text'],
    SURFACES,
    TEXT,
    'status written as text',
  ),
  ...cross(
    [
      'ink',
      'ink-muted',
      'ink-subtle',
      'accent-text',
      'danger-text',
      'warning-text',
      'success-text',
    ],
    ['accent-arrive'],
    TEXT,
    'a row the person just added, read through the fill that fades under it',
  ),
  ...cross(['danger-text'], ['danger-subtle'], TEXT, 'a status pill: failed'),
  ...cross(['warning-text'], ['warning-subtle'], TEXT, 'a status pill: open, Deep Work'),
  ...cross(['success-text'], ['success-subtle'], TEXT, 'a status pill: resolved'),
  ...cross(
    [
      'ink',
      'ink-muted',
      'accent-text',
      'table-danger-text',
      'table-warning-text',
      'table-success-text',
    ],
    TABLE_ROWS,
    TEXT,
    'a data table: a project, its health in words, its dates and its reason, on every ground a row can have (a table speaks no `ink-subtle`: its lighter grounds would not carry it)',
  ),
  ...cross(
    [
      'ink',
      'ink-muted',
      'ink-subtle',
      'accent-text',
      'danger-text',
      'warning-text',
      'success-text',
    ],
    ['table-page'],
    TEXT,
    'a project screen’s header, its health and its reason, written on the page around the panels',
  ),
  ...cross(
    ['ink', 'ink-secondary', 'ink-tertiary', 'accent-text', 'pill-red-ink', 'pill-amber-ink'],
    WORK,
    TEXT,
    'the projects product: a name, its secondary and tertiary words, a link, an overdue date, a warning, on every ground they sit on',
  ),
  ...HUES.map((hue): Pair => ({
    foreground: `pill-${hue}-ink`,
    background: `pill-${hue}-bg`,
    minimum: TEXT,
    why: 'a pill: a health, a status, a priority, said in words on its own tint',
  })),
  ...cross(['pill-blue-ink'], ['pill-blue-bg'], TEXT, 'a mention in a comment'),
  ...cross(
    ['solid-red-ink'],
    ['solid-red-bg'],
    TEXT,
    'an urgent priority’s words on its solid badge',
  ),
  // Held in light alone (D-437): in dark the menu and the page are parted by the menu's hairline, as chat's always were.
  ...cross(
    ['work-nav-surface'],
    ['table-page'],
    MENU_FROM_PAGE,
    'the projects product’s left menu a tone apart from its white page in light; a surface’s ratio, not a text’s (D-390)',
  ).map((pair): Pair => ({ ...surface(pair), theme: 'light' })),
  ...cross(
    ['work-nav-hover'],
    ['work-nav-selected'],
    STEP,
    'a menu row under the pointer told apart from the current one (D-390)',
  ).map(surface),
  ...cross(
    ['table-hover'],
    ['table-surface'],
    STEP,
    'a row under the pointer told apart from the container it sits in (D-390)',
  ).map(surface),
  ...cross(
    ['pill-blue-edge'],
    ['table-selected', 'table-selected-hover'],
    1.4,
    'a blue badge keeps its shape on a chosen row, whose blue its fill shares (D-390)',
  ).map(surface),
  ...cross(
    ['check-fill'],
    ['table-surface', 'table-hover', 'table-selected', 'table-selected-hover'],
    BOUNDARY,
    'a ticked checkbox, its fill its only cue, on every ground a row can have, a chosen row hovered too (D-390)',
  ),
  ...cross(['on-accent'], ['check-fill'], BOUNDARY, 'the tick on a ticked checkbox (D-390)'),
  ...cross(
    ['button-edge'],
    CONTROL_GROUNDS,
    BUTTON_EDGE.minimum,
    'a secondary button’s soft edge on the page, in a container, on a header band and on a hovered row; its words and glyph identify it (D-400)',
  ).map((pair): Pair => ({ ...pair, maximum: BUTTON_EDGE.maximum })),
  ...cross(
    ['button-edge-hover'],
    [...CONTROL_GROUNDS, 'button-hover', 'button-secondary-hover', 'button-press'],
    BUTTON_EDGE_HOVER.minimum,
    'the same edge under the pointer, pressed or open, a step firmer and still a soft grey (D-400)',
  ).map((pair): Pair => ({ ...pair, maximum: BUTTON_EDGE_HOVER.maximum })),
  ...cross(
    ['button-hover', 'button-secondary-hover'],
    ['table-surface'],
    BUTTON_HOVER_STEP,
    'a button under the pointer, its fill a step off the container it sits in; its edge firms with it (D-400, D-435)',
  ),
  ...cross(
    ['field-edge'],
    FIELD_GROUNDS,
    FIELD_EDGE.minimum,
    'a field’s edge, in chat, settings and the projects product: found by it, never a dark outline (D-400)',
  ).map((pair): Pair => ({ ...pair, maximum: FIELD_EDGE.maximum })),
  ...cross(
    ['field-edge-hover'],
    FIELD_GROUNDS,
    FIELD_EDGE_HOVER.minimum,
    'a field’s edge under the pointer, a step firmer and short of 3:1 (D-400)',
  ).map((pair): Pair => ({ ...pair, maximum: FIELD_EDGE_HOVER.maximum })),
  ...cross(
    ['field-edge-bottom'],
    [...FIELD_GROUNDS, 'surface-000'],
    FIELD_EDGE_BOTTOM.minimum,
    'a field’s and the composer’s bottom edge: the 3:1 boundary of a place to type, on its fill and on what is around it (D-400)',
  ).map((pair): Pair => ({ ...pair, maximum: FIELD_EDGE_BOTTOM.maximum })),
  ...SOLID_HUES.map((hue): Pair => ({
    foreground: `solid-${hue}-ink`,
    background: `solid-${hue}-bg`,
    minimum: TEXT,
    why: 'a Board column’s count on its solid badge in the status’s hue (D-400)',
  })),
  ...cross(
    ['nav-ink-muted'],
    ['work-nav-count'],
    TEXT,
    'a count in the projects product’s left menu, on its tinted badge (D-400)',
  ),
  ...cross(['face-ink'], FACES, TEXT, 'the initials in a person’s face'),
  ...cross(
    ['on-accent'],
    ['primary', 'primary-hover', 'primary-press', 'danger-fill', 'danger-fill-hover'],
    TEXT,
    'white words on a primary or a destructive button, at rest, hovered and pressed, and on the rail’s count',
  ),
  ...cross(
    ['on-accent'],
    ['button-success-bg'],
    TEXT,
    'white words on an action button that has just done its work (“Added”), in every theme',
  ),
  ...cross(
    ['focus-on-fill'],
    ['primary', 'button-success-bg', 'danger-fill'],
    BOUNDARY,
    'the keyboard focus ring on a filled button, against its own fill at rest, when it turns green, and on a destructive one',
  ),
  ...cross(
    ['focus-on-fill'],
    WORK,
    BOUNDARY,
    'the keyboard focus ring on a filled button, against the page around it',
  ),
  // In light the ring is under 3:1 on these darker tones, so a ringed button keeps its resting fill (`work-button.tsx`, D-380);
  // the browser proves that (`projects-buttons.e2e.ts`). In dark and midnight the fill does change under the ring.
  ...['dark', 'midnight'].flatMap((theme) =>
    cross(
      ['focus-on-fill'],
      ['primary-hover', 'primary-press', 'danger-fill-hover'],
      BOUNDARY,
      'the keyboard focus ring on a filled button hovered or held, where its fill turns to the hover or press tone',
    ).map((pair): Pair => ({ ...pair, theme })),
  ),
  ...cross(
    ['toast-ink', 'toast-ink-muted', 'toast-action'],
    ['toast-bg'],
    TEXT,
    'a toast and a tooltip',
  ),
  ...cross(
    ['toast-danger'],
    ['toast-bg'],
    BOUNDARY,
    'the icon of a failure in a toast, a graphic that carries meaning (WCAG 1.4.11)',
  ),
  ...cross(
    ['ink', 'ink-secondary'],
    ['button-press'],
    TEXT,
    'a secondary button’s words while it is pressed',
  ),
  ...(Object.entries(PANEL_FROM_PAGE) as [string, number][]).map(([theme, minimum]): Pair => ({
    foreground: 'table-surface',
    background: 'table-page',
    minimum,
    why: 'a raised surface of the projects product, a tone apart from its page (D-368); not a text’s ratio, a surface’s',
    theme,
    tier: 'surface',
  })),
  {
    foreground: 'edge-container',
    background: 'table-page',
    minimum: CONTAINER_EDGE_ON_WHITE,
    why: 'a raised container on the white page of light: its hairline, with its shadow, is what parts it from the page (D-400)',
    theme: 'light',
  },
  ...cross(
    ['check-edge'],
    ['table-page', 'table-surface', 'table-hover', 'table-selected', 'table-selected-hover'],
    BOUNDARY,
    'a checkbox, whose edge is its only cue, on every ground a row can have, a chosen row hovered too',
  ),
  ...Object.entries(CARD_FROM_COLUMN).flatMap(([theme, minimum]) =>
    BOARD_TINTS.map((background): Pair => ({
      foreground: 'table-surface',
      background,
      minimum,
      why: 'a Board card a tone off its column while a card is carried over it and the column is tinted (D-402); a surface’s ratio, not a text’s',
      theme,
      tier: 'surface',
    })),
  ),
  ...cross(
    ['ink', 'ink-secondary', 'ink-tertiary'],
    BOARD_TINTS,
    TEXT,
    'a Board column’s body while a card is carried over it: its Add item and the line an empty column says (D-402)',
  ),
  ...cross(
    ['work-focus'],
    BOARD_TINTS,
    BOUNDARY,
    'the keyboard ring on a card of a Board column that is tinted as the drop target (D-402)',
  ),
  ...cross(
    ['pill-red-dot'],
    BOARD_TINTS,
    BOUNDARY,
    'the ring of a Board card whose move was refused, in a column tinted as the drop target; drawn beside its shadow since D-419',
  ),
  ...Object.entries(WELL_FROM_PAGE).map(([theme, minimum]): Pair => ({
    foreground: 'board-well',
    background: 'table-page',
    minimum,
    why: 'a Board column’s well at rest, a tone off the page: below it in dark, recessed but never black (D-418, D-421)',
    theme,
  })),
  ...Object.entries(CARD_FROM_WELL).map(([theme, minimum]): Pair => ({
    foreground: 'table-surface',
    background: 'board-well',
    minimum,
    why: 'a Board card a raised step off the well it rests in, in every theme (D-418, D-421)',
    theme,
  })),
  ...cross(
    ['ink', 'ink-secondary', 'ink-tertiary'],
    ['board-well'],
    TEXT,
    'a Board column’s well at rest: its Add item, the line an empty column says and the hint under it (D-418)',
  ),
  ...cross(
    ['work-focus', 'pill-red-dot', 'check-fill'],
    ['board-well'],
    BOUNDARY,
    'on a Board well at rest: the open card’s ring and the drop target’s, a refused card’s ring, a chosen card’s line (D-416)',
  ),
  ...cross(
    ['ink-tertiary', 'pill-green-ink'],
    ['progress-track'],
    BOUNDARY,
    'a small bar’s done share on its empty part, grey while partly done and green when all is: a Board card’s, the Overview’s and the List table’s (#1858); the count is also said in words',
  ),
  ...HUES.flatMap((hue) =>
    ['table-surface', 'table-page'].map((background): Pair => ({
      foreground: `pill-${hue}-dot`,
      background,
      minimum: BOUNDARY,
      why: 'the 2px line in its hue under a Board column’s head and on a folded one, on the white page of light and the page and the raised surface of dark (D-402); the name and the count say the status in words',
    })),
  ),
  ...cross(['work-focus'], WORK, BOUNDARY, 'the keyboard focus ring in the projects product'),
  ...cross(
    ['work-focus'],
    WORK_NAV,
    BOUNDARY,
    'the keyboard focus ring in the projects product’s left menu, the current row too',
  ),
  ...cross(
    ['focus-on-inverse'],
    ['toast-bg'],
    BOUNDARY,
    'the keyboard focus line on a toast’s action, on the dark toast in both themes',
  ),
  ...cross(
    ['nav-ink', 'nav-ink-muted', 'accent-text'],
    WORK_NAV,
    TEXT,
    'the projects product’s left menu: a place’s name, its count and its glyph, at rest, under the pointer and current',
  ),
  ...cross(['focus-ring'], TABLE_ROWS, BOUNDARY, 'the keyboard focus ring on a table row'),
  ...cross(
    ['ink', 'ink-muted', 'table-danger-text', 'table-warning-text', 'table-success-text'],
    ['table-head'],
    TEXT,
    'a table’s column names, and a quiet status pill, on the band above its rows',
  ),
  ...cross(['ink'], ['match'], TEXT, 'the words a search matched, marked in the text'),
  ...cross(SYNTAX, ['code-bg'], TEXT, 'code, the usual casualty (UX §9)'),
  ...inNav([
    ...cross(
      ['nav-ink', 'nav-ink-muted'],
      NAV,
      TEXT,
      'a channel, a person, a section in the sidebar',
    ),
    ...cross(
      ['ink', 'ink-muted', 'ink-subtle', 'accent-text', 'danger-text'],
      NAV,
      TEXT,
      'a shared control or state drawn inside navigation',
    ),
    ...cross(['focus-ring'], NAV, BOUNDARY, 'the keyboard focus ring inside navigation'),
  ]),
  ...cross(['border-strong'], READING, CONTROL_EDGE, 'the edge of a control'),
  ...cross(['focus-ring'], READING, BOUNDARY, 'the keyboard focus ring (UX §8)'),
  ...cross(
    ['composer-edge'],
    SURFACES,
    BOUNDARY,
    'the edge of a chosen option card (Preferences, the setup wizard)',
  ),
  ...cross(
    ['composer-focus'],
    SURFACES,
    CONTROL_EDGE,
    'the focused composer’s edge, a neutral grey a step firmer than its resting one; the caret is the other cue',
  ),
  // The Overview's dashboard (approved v1.5): every cell of the due calendar prints its count on its own level.
  ...cross(
    ['dash-heat-ink-lo'],
    ['dash-heat-0', 'dash-heat-1', 'dash-heat-2', 'dash-heat-3'],
    TEXT,
    'a day’s count and date on the four lighter levels of the due calendar',
  ),
  ...cross(
    ['dash-heat-ink-4'],
    ['dash-heat-4'],
    TEXT,
    'a day’s count and date on the fourth level of the due calendar, light ink in every theme (v1.6)',
  ),
  ...cross(
    ['dash-heat-ink-hi'],
    ['dash-heat-5'],
    TEXT,
    'a day’s count and date on the darkest level of the due calendar',
  ),
  ...cross(
    ['dash-burn-done', 'dash-burn-scope', 'dash-burn-proj', 'dash-st-prog', 'dash-st-review'],
    ['table-surface'],
    BOUNDARY,
    'a chart’s line or a status segment on the widget: a graphical object that carries the reading (1.4.11)',
  ),
  // The Timeline (D-398): a bar is its tint and its edge, and the edge is what draws its shape on every ground a row has.
  ...cross(
    TIMELINE_BAR_EDGES,
    TIMELINE_GROUNDS,
    BOUNDARY,
    'a Timeline bar’s edge and its progress line, on a row, a weekend column and a row under the pointer (D-398)',
  ),
  ...cross(
    ['timeline-today'],
    [...TIMELINE_GROUNDS, 'table-selected'],
    BOUNDARY,
    'the Timeline’s today line, on every ground a row can have, a chosen row too (D-398)',
  ),
  ...cross(
    ['timeline-summary'],
    TIMELINE_GROUNDS,
    BOUNDARY,
    'the span a stage’s work covers on the Timeline, its only shape (D-398)',
  ),
  ...cross(
    ['ink-secondary', 'ink-tertiary', 'danger-text'],
    ['timeline-weekend'],
    TEXT,
    'the words after a Timeline bar, and a late count, where they fall on a weekend column (D-398)',
  ),
  // Dependency arrows and the critical path (D-403): a line carries the reading, so it holds 3:1 on every ground a row can have.
  ...cross(
    ['timeline-arrow', 'timeline-conflict', 'timeline-critical'],
    [...TIMELINE_GROUNDS, 'table-selected'],
    BOUNDARY,
    'a Timeline dependency arrow, a conflict’s dashed one and the critical path’s ring and arrow, on a row, a weekend column, a row under the pointer and a chosen row (D-403)',
  ),
  ...cross(
    ['timeline-conflict', 'timeline-critical'],
    [...TIMELINE_GROUNDS, 'table-selected'],
    TEXT,
    'the words after a Timeline bar that say it starts before its blocker ends, and Critical, on every ground the lane has (D-403)',
  ),
  ...cross(
    ['timeline-today-ink'],
    ['timeline-today'],
    TEXT,
    'the Timeline’s Today label on its blue: white in the light theme, the page’s near-black on the dark themes’ lighter blue (D-398)',
  ),
];

/**
 * Colours that are never drawn *as* foreground against a background and so have
 * no ratio of their own — each with the reason, so an exemption is a decision
 * somebody can read and disagree with.
 */
const DASH_VIZ =
  'a chart’s fill of a health on the dashboard, never its only cue: every mark carries its name and count beside it or in a legend row, and At risk is hatched in print';

export const EXEMPT: Readonly<Record<string, string>> = {
  'surface-000': 'a background; it is the `background` of the pairs above',
  'surface-050': 'a background; it is the `background` of the pairs above',
  'surface-100': 'a background; it is the `background` of the pairs above',
  'surface-200': 'a background; it is the `background` of the pairs above',
  'table-surface': 'a background; it is the `background` of the pairs above',
  'table-head': 'a background; it is the `background` of the pairs above',
  'table-group': 'a background; it is the `background` of the pairs above',
  'table-hover': 'a background; it is the `background` of the pairs above',
  'table-selected': 'a background; it is the `background` of the pairs above',
  'avatar-1': 'a background; it is the `background` of the pairs above',
  'avatar-2': 'a background; it is the `background` of the pairs above',
  'avatar-3': 'a background; it is the `background` of the pairs above',
  'avatar-4': 'a background; it is the `background` of the pairs above',
  'avatar-5': 'a background; it is the `background` of the pairs above',
  'avatar-6': 'a background; it is the `background` of the pairs above',
  'code-bg': 'a background; it is the `background` of the pairs above',
  'accent-subtle': 'a background; it is the `background` of the pairs above',
  'accent-arrive': 'a background; it is the `background` of the pairs above',
  'danger-subtle': 'a background; it is the `background` of the pairs above',
  'warning-subtle': 'a background; it is the `background` of the pairs above',
  'success-subtle': 'a background; it is the `background` of the pairs above',
  match: 'a background; it is the `background` of the pairs above',
  accent: 'a fill; its legibility is `on-accent` on it, and its words are `accent-text`',
  'accent-hover': 'a fill; its legibility is `on-accent` on it',
  'border-subtle': 'decorative: a divider that carries no meaning, so it is allowed to be faint',
  'table-divider':
    'decorative: the line between a table’s rows, softer than its edge (`table-border`), which carries the panel’s boundary',
  // The projects product's edges, rings and tints (D-368): translucent ink, so each has the contrast of what it lands on and
  // none of its own; the ≥1.5:1 edge rule is retired by the approved design (§1.2), and a boundary is never a control's only
  // cue there (a checkbox's edge and the focus ring, which are, are pairs above).
  'table-border':
    'translucent: the edge of a header, a card, a panel, a dialog (D-368: the ≥1.5:1 edge rule retired, design §1.2); the surfaces are told apart by tone and a soft shadow',
  'edge-strong':
    'translucent: a card’s edge under the pointer, a step firmer than its rest; the card also has its fill and shadow',
  'ink-faint':
    'never for words that must be read: the dash of an empty value and a tab that is not here yet, whose name is also in its tooltip',
  'work-scrim':
    'translucent, so it has the contrast of what it covers; it dims the page behind a dialog',
  'tint-hover': 'translucent: the fill under a row’s chevron when the pointer is on it',
  'field-ring':
    'translucent: the glow outside a focused search; the field’s accent edge carries the focus',
  'input-ring':
    'translucent: the glow outside a focused field; the field’s accent edge carries the focus',
  'comment-ring':
    'translucent: the glow outside the focused comment box; its accent edge carries the focus',
  'drop-edge':
    'translucent: the dashed edge of the place a dragged card will land, beside its accent fill',
  'template-art-on':
    'translucent: the drawing on a chosen template card, whose edge and tick say it is chosen',
  'refusal-hover': 'translucent: the fill under the close button of a refusal',
  'disabled-bg': 'a background; it is the `background` of the `disabled-ink` pair',
  skeleton: 'decorative: the shape of what is loading, with a status said to a screen reader',
  'skeleton-hi': 'decorative: the shimmer across a skeleton',
  'composer-rest':
    'decorative: the composer’s resting edge, one fine line; the box also has its fill, its words and its caret',
  'composer-hover': 'decorative: the composer’s edge under the pointer, a hair firmer than at rest',
  'border-default':
    'decorative: the resting edge of a secondary button and the composer, a step firmer than a divider; the control also has its fill and its words (a field’s edge is `field-edge`, D-400; a checkbox’s and a radio’s `border-strong`)',
  'nav-rail': 'a background; it is the `background` of the pairs above',
  'nav-surface': 'a background; it is the `background` of the pairs above',
  'nav-hover': 'a background; it is the `background` of the pairs above',
  'nav-selected': 'a background; it is the `background` of the pairs above',
  'nav-border': 'decorative: a divider inside navigation that carries no meaning',
  'work-nav-border':
    'decorative: the projects product’s divider inside navigation, a step firmer than chat’s, carrying no meaning',
  'work-nav-selected': 'a background; it is the `background` of the pairs above',
  'work-nav-surface': 'a background; it is the `background` of the pairs above',
  'work-nav-hover': 'a background; it is the `background` of the pairs above',
  'switch-track':
    'the track of a switch that is off, under its white knob: the switch also has its words beside it and its knob’s place, and it looks as it did before the control edge turned opaque (D-390)',
  ...Object.fromEntries(
    HUES.map((hue) => [
      `pill-${hue}-edge`,
      'decorative: a badge’s hairline in its own hue; its fill and its words carry it',
    ]),
  ),
  'progress-track':
    'decorative: a bar’s empty part; the percentage or the count is said in words beside it, and the done share drawn on it is a pair above',
  'split-divider':
    'decorative: the line between a split button’s two parts; each part is a button with its own name and its own focus ring',
  danger:
    'a fill; its legibility is `on-status` on it, and it never carries meaning without a label',
  warning:
    'a fill; its legibility is `on-status` on it, and it never carries meaning without a label',
  success:
    'a fill; its legibility is `on-status` on it, and it never carries meaning without a label',
  'brand-google-blue':
    "a brand mark's slice of Google's \"G\", the same in every theme as Google's sign-in branding asks; it is drawn beside a label and carries no meaning or text",
  'brand-google-green':
    "a brand mark's slice of Google's \"G\", the same in every theme as Google's sign-in branding asks; it is drawn beside a label and carries no meaning or text",
  'brand-google-yellow':
    "a brand mark's slice of Google's \"G\", the same in every theme as Google's sign-in branding asks; it is drawn beside a label and carries no meaning or text",
  'brand-google-red':
    "a brand mark's slice of Google's \"G\", the same in every theme as Google's sign-in branding asks; it is drawn beside a label and carries no meaning or text",
  'pill-red-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'pill-amber-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'pill-green-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'pill-blue-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'pill-violet-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'pill-neutral-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'pill-teal-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'pill-pink-dot':
    'a health or status glyph’s colour, never its only cue: its shape says it (filled, half, ring, dashed, check) and its words are beside it or in its name',
  'timeline-hatch':
    'the stripes of a Timeline bar whose start is assumed from its estimate, and of the slack after a bar on the critical path view: a texture, never the only cue — the words after the bar say the start is assumed or how many working days of slack (D-398, D-403)',
  scrim: 'translucent, so it has the contrast of what it covers; it dims the page behind a layer',
  'dash-viz-late': DASH_VIZ,
  'dash-viz-risk': DASH_VIZ,
  'dash-viz-on': DASH_VIZ,
  'dash-viz-done': DASH_VIZ,
  'dash-viz-empty': DASH_VIZ,
  'dash-viz-track':
    'the empty rail a chart is drawn on (the ring, a person’s bar, a stage to come): a background, the marks on it carry the reading',
  'dash-viz-grid':
    'a chart’s guide line, recessive by design: the values are labelled and in the table view',
  'dash-st-todo':
    'the To do segment of the status bar, the light end of a one-hue ramp: its labelled legend row with the count is its accessible equivalent',
  'dash-burn-fill':
    'the area under the done line, translucent: the line above it carries the reading',
  'dash-hatch': 'a weekend’s hatch over a calendar cell: the weekday headers say it too',
  'dash-weekend': 'a weekend column’s shade in the timeline: the day headers say it too',
  'dash-overdue-column':
    'the Overdue column’s ground in the timeline: its header says Overdue in words',
  'dash-chip-hover':
    'translucent hover fill of the filter chip’s clear button: the icon is drawn on the chip itself',
  'dash-print-hatch':
    'the At risk hatch in print and forced colours, drawn over its own fill so the mark tells apart without colour',
};
