/**
 * The Calendar while it loads (design 2026-12-12, D-406): its head's title, the weekday row and five weeks of days with a number
 * and, on some, a chip, so nothing moves when the items arrive. Drawn by the project's screen before the Calendar's own code
 * has come.
 */
import { LoadingStatus } from '../../../ui/skeleton';
import { cn } from '../../../ui/cn';
import { SkeletonBar } from '../parts/work-states';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';

const WEEKDAYS = 7;
const WEEKS = 5;
/** Which days of the skeleton carry a chip, and how long: a month's staggered look, the same every time. */
const CHIP_WIDTHS: readonly (string | null)[] = [null, 'w-3/5', null, 'w-4/5', 'w-2/5'];

export const SkeletonCalendar = ({
  label,
}: {
  /** What is loading, in a sentence, for a screen reader. */
  readonly label: string;
}): React.JSX.Element => (
  <LoadingStatus label={label} className={cn('flex min-h-0 flex-1 flex-col', TABLE_FRAME)}>
    <span
      aria-hidden="true"
      className="flex shrink-0 items-center gap-2 border-b-hairline border-table-divider px-4 py-3"
    >
      <SkeletonBar className="h-4 w-1/4" />
    </span>
    <span aria-hidden="true" className={cn('grid shrink-0 grid-cols-7', TABLE_HEAD)}>
      {Array.from({ length: WEEKDAYS }, (_, at) => (
        <span key={String(at)} className="px-3 py-2">
          <SkeletonBar className="w-8" />
        </span>
      ))}
    </span>
    <span aria-hidden="true" className="flex min-h-0 flex-1 flex-col">
      {Array.from({ length: WEEKS }, (_, week) => (
        <span
          key={String(week)}
          data-skeleton-row=""
          className="grid min-h-calendar-week flex-1 grid-cols-7 border-b-hairline border-table-divider"
        >
          {Array.from({ length: WEEKDAYS }, (_, day) => {
            const chip = CHIP_WIDTHS[(week * WEEKDAYS + day) % CHIP_WIDTHS.length] ?? null;
            return (
              <span
                key={String(day)}
                className="flex flex-col gap-2 border-r-hairline border-table-divider p-2"
              >
                <SkeletonBar className="w-5" />
                {chip === null ? null : <SkeletonBar className={cn('h-5 rounded-1', chip)} />}
              </span>
            );
          })}
        </span>
      ))}
    </span>
  </LoadingStatus>
);
