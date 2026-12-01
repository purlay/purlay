/**
 * The approved design's button hierarchy (spec §1.4.1), for the Projects screens: one primary per region (filled accent,
 * 36px), secondary (raised, a soft edge and shadow, 32px), ghost (no edge), destructive (filled only in a confirmation step)
 * and its quiet form; a small size (28px) of any tier; and the icon button, which always shows its name as a tip.
 * Chat keeps the shared `ui/button`; these are the Projects product's.
 */
import { forwardRef } from 'react';
import { cn } from '../../../ui/cn';
import { Tooltip } from '../../../ui/tooltip';
import { WorkGlyph, type WorkGlyphName } from './work-glyph';

export type Tier = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';

// The ring sits 2 outside, as the design's every button's (spec: "2 px ring, 2 px offset"), not inset over the hairline.
const BASE =
  'press focus-visible:outline-offset-focus inline-flex shrink-0 items-center justify-center gap-1-5 whitespace-nowrap border-hairline text-control disabled:cursor-not-allowed disabled:border-transparent disabled:bg-disabled-bg disabled:text-disabled-ink disabled:shadow-none';

const TIER: Readonly<Record<Tier, string>> = {
  primary:
    'h-primary rounded-primary border-transparent bg-primary px-4 font-semibold text-on-accent shadow-primary hover:bg-primary-hover active:bg-primary-press',
  secondary:
    'h-control rounded-md border-control-edge bg-table-surface px-3 text-ink shadow-control hover:border-control-edge-hover hover:bg-button-hover active:bg-button-press',
  ghost:
    'h-control rounded-md border-transparent px-3 text-ink-secondary hover:bg-button-hover hover:text-ink active:bg-button-press',
  danger:
    'h-control rounded-md border-transparent bg-danger-fill px-3 font-semibold text-on-accent hover:bg-danger-fill-hover',
  quiet: 'h-control rounded-md border-transparent px-3 text-pill-red-ink hover:bg-pill-red-bg',
};

/** A glyph's colour per tier: muted beside a secondary's words, the words' own colour elsewhere. */
const GLYPH_TONE: Readonly<Record<Tier, string>> = {
  primary: '',
  secondary: 'text-ink-secondary group-disabled:text-disabled-ink',
  ghost: '',
  danger: '',
  quiet: '',
};

export const workButtonClasses = (tier: Tier, small = false): string =>
  cn(BASE, TIER[tier], small && 'h-small px-2-5 text-meta');

export interface WorkButtonProps extends Omit<
  React.ComponentPropsWithoutRef<'button'>,
  'children'
> {
  readonly tier?: Tier;
  readonly small?: boolean;
  readonly glyph?: WorkGlyphName;
  readonly children: React.ReactNode;
}

export const WorkButton = forwardRef<HTMLButtonElement, WorkButtonProps>(
  (
    { tier = 'secondary', small = false, glyph, type = 'button', className, children, ...rest },
    ref,
  ) => (
    <button
      {...rest}
      ref={ref}
      type={type}
      className={cn('group', workButtonClasses(tier, small), className)}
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
      ...rest
    },
    ref,
  ) => (
    <Tooltip
      look="slip"
      side="bottom"
      content={label}
      {...(shortcut === undefined ? {} : { shortcut })}
    >
      <button
        {...rest}
        ref={ref}
        type={type}
        aria-label={label}
        className={cn(
          'press-icon inline-grid shrink-0 place-items-center rounded-md text-ink-tertiary',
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
