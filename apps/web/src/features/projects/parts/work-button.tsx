/**
 * The approved design's button hierarchy (spec §1.4.1, polish v5.2), for the Projects screens: one primary per region (filled,
 * a calmer blue than the accent), secondary (white, a soft edge of the containers' family and a crisp shadow, D-400), ghost (no edge), destructive (filled only in a
 * confirmation step) and its quiet form; and the icon button, which always shows its name as a tip. Chat keeps the shared
 * `ui/button`; these are the Projects product's.
 *
 * Heights are one choice per button, never two classes for the stylesheet's order to settle: a primary is 36 by default (an
 * empty state, a dialog), a toolbar's and a head row's beside other controls (the Overview's) 32, a field row's 32, a dialog's
 * footer 36 for both its buttons, a small one 28.
 */
import { createContext, forwardRef, useContext } from 'react';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

export type Tier = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';
export type ButtonHeight = 'small' | 'control' | 'primary';
/** A button's height on a phone, where it is not a finger's 40: the touch 44, where a row of them is a sheet's (G1.5b). */
export type PhoneHeight = 'touch';

// The keyboard's outline sits on the button (offset 0, `index.css`), a filled one's too (owner, 2026-12-03), in the ink that shows
// on a fill (`work-on-fill`, buttons v1): the blue ring on the blue fill was 1:1.
// On a phone every button is a finger's 40 (polish v5.2).
const FRAME =
  'chosen-forced press inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap border-hairline text-control disabled:cursor-not-allowed disabled:border-transparent disabled:shadow-none data-waiting:cursor-not-allowed data-waiting:border-transparent data-waiting:shadow-none';
const BASE = cn(FRAME, 'max-phone:h-10');
/** On a phone a finger's 44 instead (the bar for chosen rows, as a sheet): one height class, never two for the order to settle. */
const BASE_TOUCH = cn(FRAME, 'max-phone:h-touch');

/**
 * A press area grown round a button drawn under its target, its look unchanged (UX §13, WCAG 2.5.8), 2px past each edge it falls
 * short on (3px past the inside of its hairline, where an `::after` is placed from): a phone's 40 is pressed over a finger's 44,
 * and a small one's 28 over a desk's 32 too. One already at its target is left as it is: a desk's 32 and 36, a phone's touch 44.
 * Asked for where the neighbours leave the room; the List draws its own (its rows are their PRs').
 */
type PressArea = 'grown';
/** A phone's 40 over 44; for a link drawn as a button (`workButtonClasses`) too, which has no `press` to ask with. */
export const GROWN_PRESS =
  'max-phone:relative max-phone:after:absolute max-phone:after:-inset-0-75';
/** A small one's 28 over 32 at a desk, and its phone 40 over 44. */
const GROWN_SMALL_PRESS =
  'relative after:absolute after:inset-x-0 after:-inset-y-0-75 max-phone:after:-inset-x-0-75';
/** A small one already the touch 44 on a phone: grown at a desk only. */
const GROWN_SMALL_DESK_PRESS =
  'relative after:absolute after:inset-x-0 after:-inset-y-0-75 max-phone:after:hidden';

const grownPress = (height: ButtonHeight | undefined, phone: PhoneHeight | undefined): string => {
  if (height === 'small') return phone === 'touch' ? GROWN_SMALL_DESK_PRESS : GROWN_SMALL_PRESS;
  return phone === 'touch' ? '' : GROWN_PRESS;
};

/**
 * The band round a word-drawn control (a link in a line of words, a pill, a trail's link): a control's 32 high, a finger's 44 on
 * a phone, centred on it. Its sides are the caller's (`after:inset-x-0`, or a little past its words).
 */
export const BAND_PRESS =
  'relative after:absolute after:top-1/2 after:h-control after:-translate-y-1/2 max-phone:after:h-touch';

/** A disabled primary is grey like every other disabled tier (owner, 2026-12-05, which reverses the G0a audit's B7a half tone). */
const DISABLED_FILL =
  'disabled:bg-disabled-bg disabled:text-disabled-ink data-waiting:bg-disabled-bg data-waiting:text-disabled-ink';

/**
 * Option A, the calm fill (buttons v1, chosen 2026-12-04): a deeper blue than the accent, the words at 500 like every tier, a
 * crisp inner edge for a shadow and no gloss line.
 */
const PRIMARY_FILL = cn(
  'work-on-fill border-transparent bg-primary font-medium text-on-accent shadow-primary',
  DISABLED_FILL,
);

/**
 * A button whose menu, popover or dialog is open (owner, after v0.10.0): the pressed grey, a step past the hover's, and the
 * words in ink, as the bulk bar's `OPEN_PRESSED` already drew it. Read from `aria-expanded`, which the opener sets, not
 * `data-state`, which a tip on the same button sets too. It stays apart from the disabled grey by its ink and its edge, which a
 * disabled button drops (`pairs.ts`, `.tmp/reports/uia-report.md`).
 */
const OPEN_LOOK = 'aria-expanded:bg-button-press aria-expanded:text-ink';

/*
 * A filled button showing the keyboard's ring keeps its resting fill when hovered or held (`pairs.ts`, D-380): the light ring
 * is 3:1 on the resting blue, red and green but under it on the darker hover and press tones. A press still sinks it.
 */
const TIER: Readonly<Record<Tier, string>> = {
  primary: cn(
    PRIMARY_FILL,
    'not-disabled:not-data-waiting:not-focus-visible:hover:bg-primary-hover not-disabled:not-data-waiting:not-focus-visible:active:bg-primary-press',
  ),
  // Its hover is its own, lighter fill in light; the ghost's stays `button-hover` (D-435).
  secondary: cn(
    'border-button-edge bg-table-surface text-ink shadow-control hover:border-button-edge-hover hover:bg-button-secondary-hover active:border-button-edge-hover active:bg-button-press',
    DISABLED_FILL,
    OPEN_LOOK,
    'aria-expanded:border-button-edge-hover',
  ),
  // A ghost has no edge at rest; open, it takes a secondary's, so it reads apart from a disabled one by more than its ink.
  ghost: cn(
    'border-transparent text-ink-secondary hover:bg-button-hover hover:text-ink active:bg-button-press',
    DISABLED_FILL,
    OPEN_LOOK,
    'aria-expanded:border-button-edge',
  ),
  danger: cn(
    'work-on-fill border-transparent bg-danger-fill font-semibold text-on-accent not-disabled:not-data-waiting:not-focus-visible:hover:bg-danger-fill-hover',
    DISABLED_FILL,
  ),
  quiet: cn('border-transparent text-pill-red-ink hover:bg-pill-red-bg', DISABLED_FILL),
};

const HEIGHT: Readonly<Record<ButtonHeight, string>> = {
  // A 28px control's side is 8, as the scale's role table sets it (D-387 step 6).
  small: 'h-small rounded-md px-2',
  control: 'h-control rounded-md px-3',
  // A secondary beside a primary in a dialog's footer: the primary's height, its own control corners.
  primary: 'h-primary rounded-md px-4',
};

/** At a page head's height a control's corners too (buttons v1); at a toolbar's a little more room either side than a secondary's (14). */
const PRIMARY_AT_PRIMARY = 'h-primary rounded-md px-4';
const PRIMARY_AT_CONTROL = 'h-control rounded-md px-3-5';

/** A glyph's colour per tier: muted beside a secondary's words, the words' own colour elsewhere. */
const GLYPH_TONE: Readonly<Record<Tier, string>> = {
  primary: 'group-disabled:text-disabled-ink group-data-waiting:text-disabled-ink',
  secondary:
    'text-ink-secondary group-disabled:text-disabled-ink group-data-waiting:text-disabled-ink',
  ghost: '',
  danger: '',
  quiet: '',
};

/** The primary is a page head's 36 unless told otherwise; every other tier is 32. */
const heightOf = (tier: Tier, height: ButtonHeight | undefined): string => {
  const chosen = height ?? (tier === 'primary' ? 'primary' : 'control');
  if (tier !== 'primary' || chosen === 'small') return HEIGHT[chosen];
  return chosen === 'control' ? PRIMARY_AT_CONTROL : PRIMARY_AT_PRIMARY;
};

/**
 * How an action button ends (buttons v1 §3.2): a filled one turns solid green for "Added", in the ink ring a fill takes; any
 * other turns the green tint. "Try again" is the soft red tint on every tier.
 */
export type Outcome = 'done' | 'failed';
const FILLED_OUTCOME: Readonly<Record<Outcome, string>> = {
  done: 'work-on-fill border-transparent bg-button-success-bg font-medium text-on-accent',
  failed: 'border-transparent bg-pill-red-bg font-medium text-pill-red-ink',
};
const PLAIN_OUTCOME: Readonly<Record<Outcome, string>> = {
  done: 'border-transparent bg-pill-green-bg text-pill-green-ink',
  failed: 'border-transparent bg-pill-red-bg text-pill-red-ink',
};
const outcomeLook = (tier: Tier, outcome: Outcome): string =>
  (tier === 'primary' || tier === 'danger' ? FILLED_OUTCOME : PLAIN_OUTCOME)[outcome];

/** A button's classes, at rest or (an action button) in the look its work ended in, in place of its tier's. */
export const workButtonClasses = (
  tier: Tier,
  height?: ButtonHeight,
  outcome?: Outcome,
  phone?: PhoneHeight,
): string =>
  cn(
    phone === 'touch' ? BASE_TOUCH : BASE,
    outcome === undefined ? TIER[tier] : outcomeLook(tier, outcome),
    heightOf(tier, height),
  );

/**
 * The two parts of a split primary at a toolbar's height (buttons v1 §7): one shape, corners on its outer sides only, a finger's
 * 44 on a phone. A focused part rises above the other inside the split's own stacking, so its ring is never under its neighbour;
 * while either part shows the ring, both keep the resting fill, since the ring reaches over the line onto the other's edge.
 */
type SplitPart = 'main' | 'more';
const SPLIT_PART: Readonly<Record<SplitPart, string>> = {
  main: 'rounded-r-none pr-3 pl-3-5',
  more: 'rounded-l-none px-2 max-phone:size-touch',
};
export const splitPartClasses = (part: SplitPart): string =>
  cn(
    FRAME,
    PRIMARY_FILL,
    'not-disabled:group-not-has-focus-visible/split:hover:bg-primary-hover not-disabled:group-not-has-focus-visible/split:active:bg-primary-press',
    'relative h-control rounded-md focus-visible:z-raised max-phone:h-touch',
    SPLIT_PART[part],
  );

export interface WorkButtonProps extends Omit<
  React.ComponentPropsWithoutRef<'button'>,
  'children'
> {
  readonly tier?: Tier;
  /** The primary tier is a page head's 36 unless told otherwise; every other tier is 32. */
  readonly height?: ButtonHeight;
  /** On a phone: a finger's 40 unless it asks for the touch 44. */
  readonly phone?: PhoneHeight;
  /** Its press area grown past its drawn edge to the target (32 at a desk, 44 on a phone), where its neighbours leave room. */
  readonly press?: PressArea;
  /**
   * Unavailable while a read or a request is out, as `ui/button`'s: it looks as a disabled one does, but is `aria-disabled` and
   * refuses the press, never `disabled`, which would drop the keyboard's focus (D-380, D-434). It outranks `disabled`.
   */
  readonly waiting?: boolean;
  readonly glyph?: WorkGlyphName;
  readonly children: React.ReactNode;
}

export const WorkButton = forwardRef<HTMLButtonElement, WorkButtonProps>(
  (
    {
      tier = 'secondary',
      height,
      phone,
      press,
      waiting = false,
      glyph,
      type = 'button',
      disabled,
      className,
      onClick,
      children,
      ...rest
    },
    ref,
  ) => (
    <button
      {...rest}
      ref={ref}
      type={type}
      disabled={!waiting && disabled}
      aria-disabled={waiting || rest['aria-disabled']}
      data-waiting={waiting ? '' : undefined}
      onClick={(event) => {
        // Refused as a disabled button would: no handler, and no form sent by it or by Enter in a field.
        if (waiting) event.preventDefault();
        else onClick?.(event);
      }}
      className={cn(
        'group',
        workButtonClasses(tier, height, undefined, phone),
        press === 'grown' && grownPress(height, phone),
        className,
      )}
    >
      {glyph === undefined ? null : <WorkGlyph name={glyph} className={GLYPH_TONE[tier]} />}
      {children}
    </button>
  ),
);
WorkButton.displayName = 'WorkButton';

const ICON_SIZE = {
  md: 'size-control',
  sm: 'size-small',
  xs: 'size-6',
} as const;

/**
 * An icon button's press area grown to a control's 32, its look unchanged (UX §13, WCAG 2.5.8; a phone's is already the touch
 * 44): a square centred on one alone. In a run of sm's 28s set 2px apart (a column head's + and ⋯, a card's quick buttons) each
 * grows 2px up and down, the run's ends 4px out on their own side, so none takes its neighbour's edge: an inner one is pressed
 * over 28 × 32, all the gap leaves it.
 */
export type IconPressArea = 'centred' | 'lead' | 'inner' | 'trail';
const ICON_PRESS: Readonly<Record<IconPressArea, string>> = {
  centred:
    'relative after:absolute after:top-1/2 after:left-1/2 after:size-control after:-translate-1/2',
  lead: 'relative after:absolute after:-inset-y-0-5 after:right-0 after:-left-1 max-phone:after:hidden',
  inner: 'relative after:absolute after:inset-x-0 after:-inset-y-0-5 max-phone:after:hidden',
  trail:
    'relative after:absolute after:-inset-y-0-5 after:left-0 after:-right-1 max-phone:after:hidden',
};

/** Whether an element's focus came from the keyboard; where the browser cannot say, it is taken to have. */
const keyboardFocus = (element: Element): boolean => {
  try {
    return element.matches(':focus-visible');
  } catch {
    return true;
  }
};

/** Whether a button is inside a Projects dialog (`WorkDialog`): its tip then opens over the dialog, never under it. */
export const InWorkDialog = createContext(false);

export interface WorkIconButtonProps extends Omit<
  React.ComponentPropsWithoutRef<'button'>,
  'children' | 'aria-label'
> {
  readonly glyph: WorkGlyphName;
  /** Its name: said to a screen reader and shown as its tip after the delay. */
  readonly label: string;
  /** The key that does the same thing, in the tip; none where it is a single key that is off (D-453). */
  readonly shortcut?: string | undefined;
  readonly size?: keyof typeof ICON_SIZE;
  /** Inside the sidebar, whose hover is the navigation's own. */
  readonly inNav?: boolean;
  readonly glyphSize?: 'sm' | 'md';
  /** Its press area grown to a control's 32 where it is drawn smaller and its neighbours leave room. */
  readonly press?: IconPressArea;
  /** No tip, where it could only lie over a neighbouring control: the name is still said. */
  readonly tipless?: boolean;
}

export const WorkIconButton = forwardRef<HTMLButtonElement, WorkIconButtonProps>(
  (
    {
      glyph,
      label,
      shortcut,
      size = 'md',
      inNav = false,
      glyphSize = 'md',
      press,
      tipless = false,
      type = 'button',
      className,
      onFocus,
      ...rest
    },
    ref,
  ) => (
    <Tooltip
      look="slip"
      side="bottom"
      content={label}
      muted={tipless}
      layer={useContext(InWorkDialog) ? 'dialog' : 'page'}
      {...(shortcut === undefined ? {} : { shortcut })}
    >
      <button
        {...rest}
        ref={ref}
        type={type}
        aria-label={label}
        // Its tip shows on the keyboard's focus only: a button focused by script after a click (the drill list's Close)
        // would otherwise open its tip over what the click opened. Preventing the event's default skips the tip's opening.
        onFocus={(event) => {
          if (!keyboardFocus(event.currentTarget)) event.preventDefault();
          onFocus?.(event);
        }}
        className={cn(
          // A finger's 44 on a phone, whatever its size at a desk (polish v5.2).
          'press-icon inline-grid shrink-0 place-items-center rounded-md text-ink-secondary max-phone:size-touch',
          // Disabled reads apart from enabled (a list's first Move up beside its live Move down), and lights up under nothing.
          'disabled:cursor-not-allowed disabled:text-disabled-ink',
          ICON_SIZE[size],
          press === undefined ? null : ICON_PRESS[press],
          inNav
            ? 'text-nav-ink-muted enabled:hover:bg-nav-hover enabled:hover:text-nav-ink'
            : cn(
                'enabled:hover:bg-button-hover enabled:hover:text-ink enabled:active:bg-button-press',
                OPEN_LOOK,
              ),
          className,
        )}
      >
        <WorkGlyph name={glyph} size={glyphSize} />
      </button>
    </Tooltip>
  ),
);
WorkIconButton.displayName = 'WorkIconButton';
