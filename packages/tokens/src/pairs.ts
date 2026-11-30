/**
 * Which colours must be readable against which, and by how much.
 *
 * This table is the only place a contrast number is written down. The usage notes
 * in `tokens.json` deliberately carry none: a figure in prose is a second copy, and
 * the second copy is the one that goes stale (`CONTRIBUTING.md` §6.1). What a note
 * may say is *where* a colour goes; whether it is legible there is arithmetic, and
 * the arithmetic is `tokens.test.ts` running this table over every theme.
 *
 * Two thresholds, WCAG 2.x:
 *
 * - **4.5** for text, and for anything that carries meaning as text would.
 * - **3** for a boundary or a ring that must be seen to operate a control
 *   (1.4.11): an input's edge, the focus ring.
 *
 * **Completeness is checked the other way too.** Every colour token must appear in
 * a pair or in `EXEMPT` with a reason, so adding a colour without deciding what it
 * has to be readable against fails the build. That is the whole point of a table
 * over a convention.
 */

const TEXT = 4.5;
const BOUNDARY = 3;
/** A control's own edge, soft by design (D-247): the field's fill and its label already say it is a control. */
const CONTROL_EDGE = 1.6;

export interface Pair {
  /** The colour that is drawn: text, an icon, a border, a ring. */
  readonly foreground: string;
  /** The colour it is drawn on. */
  readonly background: string;
  readonly minimum: number;
  readonly why: string;
  /**
   * The one theme the pair is ever drawn in. Navigation is always drawn in the dark theme
   * (`data-theme="dark"` on the rail and the sidebar), so what sits there is judged there.
   */
  readonly theme?: string;
}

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
const inNav = (pairs: readonly Pair[]): readonly Pair[] => pairs;
const AVATARS = ['avatar-1', 'avatar-2', 'avatar-3', 'avatar-4', 'avatar-5', 'avatar-6'] as const;
const READING = [...SURFACES, 'accent-subtle', 'code-bg'] as const;
/** A data table's grounds under its rows (the Overview, No project): its panel, its group rows, a row under the pointer, the chosen row. */
const TABLE_ROWS = ['table-surface', 'table-group', 'table-hover', 'table-selected'] as const;
/**
 * The projects product's grounds (approved design, 2026-11-30): its page, its raised surfaces, a row under the pointer, a
 * chosen row, a field, the well under a segmented control and the soft accent of a drop zone. In light the page and the raised
 * surface are both white and are told apart by a soft shadow and a translucent edge (spec §1.2: the owner retired the ≥1.5:1
 * edge rule), so no pair asks a surface to stand off its page.
 */
const WORK = [
  'table-page',
  'table-surface',
  'table-hover',
  'table-selected',
  'table-selected-hover',
  'field',
  'surface-well',
  'accent-soft',
  'button-hover',
] as const;
const FACES = ['face-1', 'face-2', 'face-3', 'face-4', 'face-5', 'face-6'] as const;
const HUES = ['red', 'amber', 'green', 'blue', 'violet', 'neutral'] as const;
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
  ...cross(['face-ink'], FACES, TEXT, 'the initials in a person’s face'),
  ...cross(
    ['on-accent'],
    ['primary', 'primary-hover', 'primary-press', 'danger-fill', 'danger-fill-hover'],
    TEXT,
    'white words on a primary or a destructive button, at rest, hovered and pressed, and on the rail’s count',
  ),
  ...cross(
    ['toast-ink', 'toast-ink-muted', 'toast-action'],
    ['toast-bg'],
    TEXT,
    'a toast and a tooltip',
  ),
  ...cross(
    ['check-edge'],
    ['table-page', 'table-surface', 'table-hover'],
    BOUNDARY,
    'a checkbox, whose edge is its only cue',
  ),
  ...cross(['work-focus'], WORK, BOUNDARY, 'the keyboard focus ring in the projects product'),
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
];

/**
 * Colours that are never drawn *as* foreground against a background and so have
 * no ratio of their own — each with the reason, so an exemption is a decision
 * somebody can read and disagree with.
 */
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
  'table-border':
    'translucent ink, so it has the contrast of what it lands on: the edge of a header, a card, a panel; the owner retired the ≥1.5:1 edge rule (spec §1.2), the surfaces are told apart by tone and a soft shadow',
  'edge-strong':
    'translucent: a card’s edge under the pointer, a step firmer than its rest; the card also has its fill and shadow',
  'control-edge':
    'translucent: a secondary button’s edge; the button also has its soft shadow and its words, so the edge is never the only cue',
  'control-edge-hover': 'translucent: the same edge under the pointer',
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
  'toast-danger': 'an icon in a toast, beside the words that say the failure',
  'disabled-bg': 'a disabled control’s fill; WCAG asks no contrast of an inactive control',
  'disabled-ink': 'a disabled control’s words; WCAG asks no contrast of an inactive control',
  skeleton: 'decorative: the shape of what is loading, with a status said to a screen reader',
  'skeleton-hi': 'decorative: the shimmer across a skeleton',
  'button-press':
    'a background a button has only while it is pressed, under the same words as at rest',
  primary: 'a fill; its legibility is `on-accent` on it',
  'primary-hover': 'a fill; its legibility is `on-accent` on it',
  'primary-press': 'a fill; its legibility is `on-accent` on it',
  'danger-fill': 'a fill; its legibility is `on-accent` on it',
  'danger-fill-hover': 'a fill; its legibility is `on-accent` on it',
  'composer-rest':
    'decorative: the composer’s resting edge, one fine line; the box also has its fill, its words and its caret',
  'composer-hover': 'decorative: the composer’s edge under the pointer, a hair firmer than at rest',
  'border-default':
    'decorative: the resting edge of a secondary button and the composer, a step firmer than a divider; the control also has its fill and its words (a field whose edge is the only cue uses `border-strong`)',
  'nav-rail': 'a background; it is the `background` of the pairs above',
  'nav-surface': 'a background; it is the `background` of the pairs above',
  'nav-hover': 'a background; it is the `background` of the pairs above',
  'nav-selected': 'a background; it is the `background` of the pairs above',
  'nav-border': 'decorative: a divider inside navigation that carries no meaning',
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
  scrim: 'translucent, so it has the contrast of what it covers; it dims the page behind a layer',
};
