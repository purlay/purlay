import { cn } from '../../../ui/cn';

/**
 * The words after an item's end, from `left` (a gap of their own, `pl-2`, in front). When the days scroll so that their start goes under the sticky outline they
 * stay in sight beside it, whole, instead of reading as half a word: the outer box runs to the lane's end, which is the room
 * the inner one slides in.
 */
export const LaneNote = ({
  left,
  className,
  children,
}: {
  readonly left: string;
  readonly className?: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span
    aria-hidden="true"
    data-timeline-note=""
    style={{ left }}
    className={cn(
      'pointer-events-none absolute inset-y-0 right-0 flex text-fine-loose text-ink-secondary',
      className,
    )}
  >
    <span
      style={{ left: 'var(--timeline-outline)' }}
      className="sticky flex items-center gap-2 pl-2 whitespace-nowrap"
    >
      {children}
    </span>
  </span>
);
