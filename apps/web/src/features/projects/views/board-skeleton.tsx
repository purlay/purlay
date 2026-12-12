/**
 * The Board while it loads (approved Board design v1; D-392): a column per status in its tone, its head's name and count, a
 * few cards' bars on its tinted body, so nothing moves or changes colour when the cards arrive. Drawn by the project's screen
 * before the Board's own code has come, so it reads only the colours (`column-hues.ts`).
 */
import { LoadingStatus } from '../../../ui/skeleton';
import { cn } from '../../../ui/cn';
import type { Hue } from '../parts/pill';
import { SkeletonBar } from '../parts/work-states';
import { COLUMN_HEAD, COLUMN_HUE } from './column-hues';

/** How many cards' bars a column shows, by its place: a board's first columns are usually its fullest. */
const CARDS_BY_PLACE = [3, 2, 2, 1] as const;

export const SkeletonBoard = ({
  label,
  hues,
  wipRow = false,
}: {
  /** What is loading, in a sentence, for a screen reader. */
  readonly label: string;
  /** Each column's hue, in the board's order. */
  readonly hues: readonly Hue[];
  /** Whether some column has a work-in-progress limit, so every head holds the meter's line, as the Board's do (D-396). */
  readonly wipRow?: boolean;
}): React.JSX.Element => (
  <LoadingStatus label={label} className="flex items-start gap-5 overflow-hidden">
    {hues.map((hue, place) => (
      <span
        key={String(place)}
        aria-hidden="true"
        data-skeleton-column=""
        className="flex w-board-column shrink-0 flex-col max-phone:w-board-column-narrow"
      >
        {/* As tall as a column's head: its first line, then the line of its late cards and estimate. */}
        <span className={cn(COLUMN_HEAD.frame, COLUMN_HUE[hue].band)}>
          <span className={COLUMN_HEAD.first}>
            <SkeletonBar className="w-24" />
          </span>
          <span className={COLUMN_HEAD.second}>
            <SkeletonBar className="h-2 w-16" />
          </span>
          {wipRow ? <span className={COLUMN_HEAD.third} /> : null}
        </span>
        <span
          className={cn(
            'flex min-h-30 flex-col gap-3 rounded-3xl rounded-t-none border-x-hairline border-b-hairline p-2',
            COLUMN_HUE[hue].edge,
            COLUMN_HUE[hue].tint,
          )}
        >
          {Array.from({ length: CARDS_BY_PLACE[place % CARDS_BY_PLACE.length] ?? 1 }, (_, at) => (
            <span
              key={String(at)}
              className="flex flex-col gap-2 rounded-2 bg-table-surface p-3 shadow-work-card ring-1 ring-edge-container"
            >
              <SkeletonBar className="h-2 w-12" />
              <SkeletonBar className="w-4/5" />
              <SkeletonBar className="w-2/5" />
            </span>
          ))}
        </span>
      </span>
    ))}
  </LoadingStatus>
);
