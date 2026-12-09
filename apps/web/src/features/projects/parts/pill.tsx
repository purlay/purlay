/**
 * The approved design's marks of meaning (spec §1.5, §5): a pill is a tint with coloured words and a 1px inner edge of their
 * colour (polish v5.2), so it reads as a shape, not a stain; a status is
 * also a glyph (dashed ring, half, three quarters, check) and a health a shape (filled, half, ring), so colour is never the
 * only cue; a priority is bars, or a red square with "!" when urgent.
 */
import type { STATUS_GLYPHS, STATUS_TONES, WorkItemPriority } from '@purlay/types';
import { cn } from '../../../ui/cn';

export type Hue = 'red' | 'amber' | 'green' | 'blue' | 'violet' | 'neutral';
export type StatusTone = (typeof STATUS_TONES)[number];
export type StatusShape = (typeof STATUS_GLYPHS)[number];

/** A status's tone is a pill's hue; "neutral" is the grey of To do. */
export const hueOfTone = (tone: StatusTone): Hue => tone;

const PILL_HUE: Readonly<Record<Hue, string>> = {
  red: 'bg-pill-red-bg text-pill-red-ink',
  amber: 'bg-pill-amber-bg text-pill-amber-ink',
  green: 'bg-pill-green-bg text-pill-green-ink',
  blue: 'bg-pill-blue-bg text-pill-blue-ink',
  violet: 'bg-pill-violet-bg text-pill-violet-ink',
  neutral: 'bg-pill-neutral-bg text-pill-neutral-ink',
};

/** A glyph drawn in the hue's dot colour, outside a pill (a menu, a sub-item row). */
export const DOT_TEXT: Readonly<Record<Hue, string>> = {
  red: 'text-pill-red-dot',
  amber: 'text-pill-amber-dot',
  green: 'text-pill-green-dot',
  blue: 'text-pill-blue-dot',
  violet: 'text-pill-violet-dot',
  neutral: 'text-pill-neutral-dot',
};

const PILL_SIZE = {
  md: 'h-pill gap-1-5 pr-2-25 pl-2 text-pill',
  sm: 'h-pill-sm gap-1 pr-1-75 pl-1-5 text-pill-small',
  group: 'h-group-pill gap-1-5 pr-3 pl-2-5 text-group-pill',
  // On its side, a collapsed Board column's (addendum Q5): as wide as \`md\` is tall, its words bottom to top.
  side: 'w-6 justify-center gap-1-5 pt-2-25 pb-2 text-pill text-sideways',
} as const;

export const pillLook = (hue: Hue, size: keyof typeof PILL_SIZE): string =>
  cn(
    'inline-flex shrink-0 items-center whitespace-nowrap rounded-pill shadow-pill-edge transition duration-hover ease-standard',
    PILL_HUE[hue],
    PILL_SIZE[size],
  );

/** A pill that is only words: a health with its reason, a stage, a priority on a card. */
export const Pill = ({
  hue,
  size = 'md',
  className,
  children,
  title,
}: {
  readonly hue: Hue;
  readonly size?: keyof typeof PILL_SIZE;
  readonly className?: string;
  readonly children: React.ReactNode;
  readonly title?: string;
}): React.JSX.Element => (
  <span className={cn(pillLook(hue, size), className)} {...(title === undefined ? {} : { title })}>
    {children}
  </span>
);

const STATUS_SIZE = {
  xs: { box: 12, className: 'size-icon-sm' },
  sm: { box: 16, className: 'size-icon-compact' },
  md: { box: 16, className: 'size-icon-md' },
} as const;

/**
 * A status's glyph, at 12 or 16px (the design's 14 is the scale's 16, D-387 step 5): a dashed ring (to do), a ring half filled (in progress), three
 * quarters (in review), a filled disc with a check (done). The ring's radius leaves the 1.5 line inside the box.
 */
export const StatusGlyph = ({
  shape,
  size = 'xs',
  className,
}: {
  readonly shape: StatusShape;
  readonly size?: keyof typeof STATUS_SIZE;
  readonly className?: string;
}): React.JSX.Element => {
  const { box: side, className: sized } = STATUS_SIZE[size];
  const c = side / 2;
  const r = c - 1.25;
  const inner = r - 1.75;
  const box = `0 0 ${String(side)} ${String(side)}`;
  const classes = cn('shrink-0', sized, className);
  if (shape === 'dashed') {
    return (
      <svg viewBox={box} aria-hidden="true" focusable="false" className={classes}>
        <circle
          cx={c}
          cy={c}
          r={r}
          fill="none"
          stroke="currentColor"
          className="icon-stroke"
          strokeDasharray="2 1.6"
        />
      </svg>
    );
  }
  if (shape === 'check') {
    return (
      <svg viewBox={box} aria-hidden="true" focusable="false" className={classes}>
        <circle cx={c} cy={c} r={r + 0.75} fill="currentColor" />
        <path
          d={`M${String(c - 2.4)} ${String(c)}l1.7 1.7 3.2-3.4`}
          fill="none"
          className="glyph-tick stroke-table-surface"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    );
  }
  const wedge =
    shape === 'half'
      ? `M${String(c)} ${String(c - inner)}A${String(inner)} ${String(inner)} 0 0 1 ${String(c)} ${String(c + inner)}Z`
      : `M${String(c)} ${String(c - inner)}A${String(inner)} ${String(inner)} 0 1 1 ${String(c - inner)} ${String(c)}L${String(c)} ${String(c)}Z`;
  return (
    <svg viewBox={box} aria-hidden="true" focusable="false" className={classes}>
      <circle cx={c} cy={c} r={r} fill="none" stroke="currentColor" className="icon-stroke" />
      <path d={wedge} fill="currentColor" />
    </svg>
  );
};

export type HealthShape = 'late' | 'at_risk' | 'on_track' | 'done' | 'empty';

const HEALTH_SIZE = {
  md: { box: 12, className: 'size-glyph' },
  sm: { box: 8, className: 'size-glyph-sm' },
} as const;

/**
 * A health's shape (spec §1.5): late a filled red disc, at risk an amber ring half filled from below, on track a green
 * ring, done a grey disc, a project with no items yet a faint grey ring. Decorative: the words beside it, or the name it
 * is part of, say the health.
 */
export const HealthGlyph = ({
  health,
  size = 'md',
  className,
}: {
  readonly health: HealthShape;
  readonly size?: keyof typeof HEALTH_SIZE;
  readonly className?: string;
}): React.JSX.Element => {
  const { box: side, className: sized } = HEALTH_SIZE[size];
  const classes = cn('shrink-0', sized, className);
  const box = `0 0 ${String(side)} ${String(side)}`;
  const c = side / 2;
  switch (health) {
    case 'late':
    case 'done':
      return (
        <svg
          viewBox={box}
          aria-hidden="true"
          focusable="false"
          className={cn(classes, health === 'late' ? 'text-pill-red-dot' : 'text-pill-neutral-dot')}
        >
          <circle cx={c} cy={c} r={c} fill="currentColor" />
        </svg>
      );
    case 'at_risk':
      return (
        <svg
          viewBox={box}
          aria-hidden="true"
          focusable="false"
          className={cn(classes, 'text-pill-amber-dot')}
        >
          <path
            d={`M0 ${String(c)}A${String(c)} ${String(c)} 0 0 0 ${String(side)} ${String(c)}Z`}
            fill="currentColor"
          />
          <circle
            cx={c}
            cy={c}
            r={c - 0.75}
            fill="none"
            stroke="currentColor"
            className="icon-stroke"
          />
        </svg>
      );
    case 'on_track':
      return (
        <svg
          viewBox={box}
          aria-hidden="true"
          focusable="false"
          className={cn(classes, 'text-pill-green-dot')}
        >
          <circle
            cx={c}
            cy={c}
            r={c - 1}
            fill="none"
            stroke="currentColor"
            className="glyph-ring"
          />
        </svg>
      );
    case 'empty':
      return (
        <svg
          viewBox={box}
          aria-hidden="true"
          focusable="false"
          className={cn(classes, 'text-pill-neutral-dot')}
        >
          <circle
            cx={c}
            cy={c}
            r={c - 0.75}
            fill="none"
            stroke="currentColor"
            className="icon-stroke"
            strokeOpacity={0.7}
          />
        </svg>
      );
  }
};

const BAR_HEIGHT = ['h-1-25', 'h-2', 'h-3'] as const;
const LEVEL: Readonly<Record<Exclude<WorkItemPriority, 'none' | 'urgent'>, number>> = {
  low: 1,
  medium: 2,
  high: 3,
};

/** The priorities as every menu of them lists them: the most pressing first, none last (the panel, the bulk bar). */
export const PRIORITIES_MOST_FIRST: readonly WorkItemPriority[] = [
  'urgent',
  'high',
  'medium',
  'low',
  'none',
];

/** A priority's key in its menu: 1 for urgent down to 4 for low, 0 for none (addendum Q1). */
export const priorityKey = (priority: WorkItemPriority): string =>
  priority === 'none' ? '0' : String(PRIORITIES_MOST_FIRST.indexOf(priority) + 1);

/** The priority a key in its menu chooses, if any. */
export const priorityOfKey = (key: string): WorkItemPriority | undefined =>
  PRIORITIES_MOST_FIRST.find((priority) => priorityKey(priority) === key);

/**
 * A priority's mark alone, as a menu draws it before the words (addendum Q1): three rising bars, as many filled as the level; urgent
 * a red square with "!"; none a dash.
 */
export const PriorityGlyph = ({
  priority,
}: {
  readonly priority: WorkItemPriority;
}): React.JSX.Element => {
  if (priority === 'none') {
    return (
      <span aria-hidden="true" className="text-meta-loose text-ink-tertiary">
        —
      </span>
    );
  }
  if (priority === 'urgent') {
    return (
      <span
        aria-hidden="true"
        className="inline-grid size-4 shrink-0 place-items-center rounded-sm bg-danger-fill text-initials text-on-accent"
      >
        !
      </span>
    );
  }
  const filled = LEVEL[priority];
  return (
    <span aria-hidden="true" className="inline-flex h-3 shrink-0 items-end gap-0-5">
      {BAR_HEIGHT.map((height, index) => (
        <i
          key={height}
          className={cn(
            'w-1 rounded-hair',
            height,
            index < filled ? 'bg-ink-secondary' : 'bg-progress-track',
          )}
        />
      ))}
    </span>
  );
};

/** A priority as the List draws it: its mark and its words; urgent in red, none a dash alone. */
export const PriorityMark = ({
  priority,
  label,
}: {
  readonly priority: WorkItemPriority;
  readonly label: string;
}): React.JSX.Element => {
  if (priority === 'none') return <PriorityGlyph priority="none" />;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1-5 whitespace-nowrap text-meta-loose',
        priority === 'urgent' ? 'font-medium text-pill-red-ink' : 'text-ink-secondary',
      )}
    >
      <PriorityGlyph priority={priority} />
      {label}
    </span>
  );
};
