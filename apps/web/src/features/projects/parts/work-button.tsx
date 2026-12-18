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
  'press inline-flex shrink-0 items-center justify-center gap-1 whitespace-nowrap border-hairline text-control disabled:cursor-not-allowed disabled:border-transparent disabled:shadow-none';
const BASE = cn(FRAME, 'max-phone:h-10');
/** On a phone a finger's 44 instead (the bar for chosen rows, as a sheet): one height class, never two for the order to settle. */
const BASE_TOUCH = cn(FRAME, 'max-phone:h-touch');

/** A disabled primary is grey like every other disabled tier (owner, 2026-12-05, which reverses the G0a audit's B7a half tone). */
const DISABLED_FILL = 'disabled:bg-disabled-bg disabled:text-disabled-ink';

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
    'not-focus-visible:hover:bg-primary-hover not-focus-visible:active:bg-primary-press',
  ),
  // Its hover is its own, lighter fill in light; the ghost's stays `button-hover` (D-435).
  secondary: cn(
    'border-button-edge bg-table-surface text-ink shadow-control hover:border-button-edge-hover hover:bg-button-secondary-hover active:border-button-edge-hover active:bg-button-press disabled:bg-disabled-bg disabled:text-disabled-ink',
    OPEN_LOOK,
    'aria-expanded:border-button-edge-hover',
  ),
  // A ghost has no edge at rest; open, it takes a secondary's, so it reads apart from a disabled one by more than its ink.
  ghost: cn(
    'border-transparent text-ink-secondary hover:bg-button-hover hover:text-ink active:bg-button-press disabled:bg-disabled-bg disabled:text-disabled-ink',
    OPEN_LOOK,
    'aria-expanded:border-button-edge',
  ),
  danger:
    'work-on-fill border-transparent bg-danger-fill font-semibold text-on-accent not-focus-visible:hover:bg-danger-fill-hover disabled:bg-disabled-bg disabled:text-disabled-ink',
  quiet:
    'border-transparent text-pill-red-ink hover:bg-pill-red-bg disabled:bg-disabled-bg disabled:text-disabled-ink',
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
  primary: 'group-disabled:text-disabled-ink',
  secondary: 'text-ink-secondary group-disabled:text-disabled-ink',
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
    'group-not-has-focus-visible/split:hover:bg-primary-hover group-not-has-focus-visible/split:active:bg-primary-press',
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
  readonly glyph?: WorkGlyphName;
  readonly children: React.ReactNode;
}

export const WorkButton = forwardRef<HTMLButtonElement, WorkButtonProps>(
  (
    { tier = 'secondary', height, phone, glyph, type = 'button', className, children, ...rest },
    ref,
  ) => (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={cn('group', workButtonClasses(tier, height, undefined, phone), className)}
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
  readonly shortcut?: string;
  readonly size?: keyof typeof ICON_SIZE;
  /** Inside the sidebar, whose hover is the navigation's own. */
  readonly inNav?: boolean;
  readonly glyphSize?: 'sm' | 'md';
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
