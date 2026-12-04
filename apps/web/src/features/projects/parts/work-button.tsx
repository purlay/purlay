/**
 * The approved design's button hierarchy (spec §1.4.1, polish v5.2), for the Projects screens: one primary per region (filled
 * accent), secondary (raised, an edge you can see and a crisp shadow), ghost (no edge), destructive (filled only in a
 * confirmation step) and its quiet form; and the icon button, which always shows its name as a tip. Chat keeps the shared
 * `ui/button`; these are the Projects product's.
 *
 * Heights are one choice per button, never two classes for the stylesheet's order to settle: a page's head primary is 36, a
 * toolbar's (its primary too) and a field row's 32, a dialog's footer 36 for both its buttons, a small one 28.
 */
import { createContext, forwardRef, useContext } from 'react';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

export type Tier = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';
export type ButtonHeight = 'small' | 'control' | 'primary';

// The keyboard's outline sits on the button (offset 0, `index.css`); a filled one draws it 2px inside its edge in its own ink, so a
// blue line is never lost on a blue fill and nothing is drawn outside the control (left menu v1, decision 13). A disabled primary
// stays a primary, in half tone.
// On a phone every button is a finger's 40 (polish v5.2).
const BASE =
  'press max-phone:h-10 inline-flex shrink-0 items-center justify-center gap-1-5 whitespace-nowrap border-hairline text-control disabled:cursor-not-allowed disabled:border-transparent disabled:shadow-none';

const TIER: Readonly<Record<Tier, string>> = {
  primary:
    'border-transparent bg-primary font-semibold text-on-accent shadow-primary hover:bg-primary-hover active:bg-primary-press disabled:bg-primary-disabled-bg disabled:text-primary-disabled-ink focus-visible:outline-on-accent focus-visible:-outline-offset-focus-filled',
  secondary:
    'border-control-edge bg-table-surface text-ink shadow-control hover:border-control-edge-hover hover:bg-button-hover active:bg-button-press disabled:bg-disabled-bg disabled:text-disabled-ink',
  ghost:
    'border-transparent text-ink-secondary hover:bg-button-hover hover:text-ink active:bg-button-press disabled:bg-disabled-bg disabled:text-disabled-ink',
  danger:
    'border-transparent bg-danger-fill font-semibold text-on-accent hover:bg-danger-fill-hover disabled:bg-disabled-bg disabled:text-disabled-ink focus-visible:outline-on-accent focus-visible:-outline-offset-focus-filled',
  quiet:
    'border-transparent text-pill-red-ink hover:bg-pill-red-bg disabled:bg-disabled-bg disabled:text-disabled-ink',
};

const HEIGHT: Readonly<Record<ButtonHeight, string>> = {
  small: 'h-small rounded-md px-2-5',
  control: 'h-control rounded-md px-3',
  // A secondary beside a primary in a dialog's footer: the primary's height, its own control corners.
  primary: 'h-primary rounded-md px-4',
};

/** The primary's own corners at its own height; at a toolbar's height a little more room either side than a secondary's (14). */
const PRIMARY_AT_PRIMARY = 'h-primary rounded-primary px-4';
const PRIMARY_AT_CONTROL = 'h-control rounded-md px-3-5';

/** A glyph's colour per tier: muted beside a secondary's words, the words' own colour elsewhere. */
const GLYPH_TONE: Readonly<Record<Tier, string>> = {
  primary: 'group-disabled:text-primary-disabled-ink',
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

export const workButtonClasses = (tier: Tier, height?: ButtonHeight): string =>
  cn(BASE, TIER[tier], heightOf(tier, height));

export interface WorkButtonProps extends Omit<
  React.ComponentPropsWithoutRef<'button'>,
  'children'
> {
  readonly tier?: Tier;
  /** The primary tier is a page head's 36 unless told otherwise; every other tier is 32. */
  readonly height?: ButtonHeight;
  readonly glyph?: WorkGlyphName;
  readonly children: React.ReactNode;
}

export const WorkButton = forwardRef<HTMLButtonElement, WorkButtonProps>(
  ({ tier = 'secondary', height, glyph, type = 'button', className, children, ...rest }, ref) => (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={cn('group', workButtonClasses(tier, height), className)}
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
          ICON_SIZE[size],
          inNav
            ? 'text-nav-ink-muted hover:bg-nav-hover hover:text-nav-ink'
            : 'hover:bg-button-hover hover:text-ink active:bg-button-press',
          className,
        )}
      >
        <WorkGlyph name={glyph} size={glyphSize} />
      </button>
    </Tooltip>
  ),
);
WorkIconButton.displayName = 'WorkIconButton';
