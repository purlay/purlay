/**
 * The mention count, and the console's count of accounts waiting (D-560): the only two badges in the product
 * (`UX.md` §2).
 *
 * "Nothing else gets a badge": an unread channel is bold, not badged, because a
 * count on everything is a count on nothing. This one is a pill (`rounded-pill`, which
 * avatars, chips and the jump field share), `h-badge` tall and at least as wide: one digit
 * is a circle, two are not.
 *
 * The number alone says nothing to a screen reader, so the label is required —
 * "2 unread mentions", built by the caller in the right language and plural.
 */
import { cn } from './cn';

const badgeClasses =
  'inline-flex h-badge min-w-badge items-center justify-center rounded-pill px-1 text-caption font-medium tabular-nums';

/** A mention is the person's own, in the accent; something that waits for a decision is in the warning's colours. */
const toneClasses = {
  mention: 'bg-accent text-on-accent',
  waiting: 'bg-warning-subtle text-warning-text',
} as const;

interface BadgeProps {
  readonly count: number;
  /** "2 unread mentions" — what the number means. */
  readonly label: string;
  readonly tone?: keyof typeof toneClasses;
}

export const Badge = ({ count, label, tone = 'mention' }: BadgeProps): React.JSX.Element => (
  <span role="img" aria-label={label} className={cn(badgeClasses, toneClasses[tone])}>
    <span aria-hidden="true">{count}</span>
  </span>
);
