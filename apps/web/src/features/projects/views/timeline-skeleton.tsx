/**
 * The Timeline while it loads (design 2026-12-12, D-398): the scale's band, then rows of an outline line and a bar at its place
 * on the lane, so nothing moves when the items arrive. Drawn by the project's screen before the Timeline's own code has come.
 */
import { LoadingStatus } from '../../../ui/skeleton';
import { cn } from '../../../ui/cn';
import { SkeletonBar } from '../parts/work-states';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';

/** Each row's outline line, its bar's place on the lane and its length: a plan's staggered look, the same every time. */
const ROWS = [
  { title: 'w-32', indent: '', at: 'ml-6', bar: 'w-40' },
  { title: 'w-40', indent: 'ml-6', at: 'ml-16', bar: 'w-24' },
  { title: 'w-28', indent: 'ml-6', at: 'ml-28', bar: 'w-56' },
  { title: 'w-36', indent: 'ml-6', at: 'ml-48', bar: 'w-32' },
  { title: 'w-24', indent: '', at: 'ml-40', bar: 'w-72' },
  { title: 'w-44', indent: 'ml-6', at: 'ml-56', bar: 'w-28' },
  { title: 'w-32', indent: 'ml-6', at: 'ml-72', bar: 'w-48' },
  { title: 'w-28', indent: 'ml-6', at: 'ml-80', bar: 'w-20' },
  { title: 'w-36', indent: '', at: 'ml-64', bar: 'w-60' },
  { title: 'w-40', indent: 'ml-6', at: 'ml-96', bar: 'w-36' },
] as const;

export const SkeletonTimeline = ({
  label,
}: {
  /** What is loading, in a sentence, for a screen reader. */
  readonly label: string;
}): React.JSX.Element => (
  <LoadingStatus label={label} className={cn('flex min-h-0 flex-1 flex-col', TABLE_FRAME)}>
    <span aria-hidden="true" className={cn('flex h-timeline-head shrink-0', TABLE_HEAD)}>
      <span className="flex w-timeline-outline shrink-0 items-center border-r-hairline border-table-divider px-4 max-phone:w-timeline-outline-phone">
        <SkeletonBar className="w-12" />
      </span>
    </span>
    {ROWS.map((row, at) => (
      <span
        key={String(at)}
        aria-hidden="true"
        data-skeleton-row=""
        className="flex h-timeline-row shrink-0 items-center max-phone:h-touch"
      >
        <span className="flex w-timeline-outline shrink-0 items-center px-4 max-phone:w-timeline-outline-phone">
          <SkeletonBar className={cn(row.title, row.indent, 'max-phone:w-10')} />
        </span>
        <SkeletonBar className={cn('h-timeline-bar rounded-1', row.at, row.bar)} />
      </span>
    ))}
  </LoadingStatus>
);
