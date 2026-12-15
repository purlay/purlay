/**
 * The Board while it loads (D-418): a column per status in its well, its head's pill in its hue, a few cards' bars raised on
 * it, so nothing moves or changes colour when the cards arrive. Drawn by the
 * project's screen before the Board's own code has come, so it reads only the colours (`column-hues.ts`).
 */
import { LoadingStatus } from '../../../ui/skeleton';
import { cn } from '../../../ui/cn';
import { pillLook, type Hue } from '../parts/pill';
import { SkeletonBar } from '../parts/work-states';
import { COLUMN_GROUND, COLUMN_HEAD, COLUMN_WELL } from './column-hues';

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
  <LoadingStatus label={label} className="flex min-h-board-min items-stretch gap-3 overflow-hidden">
    {hues.map((hue, place) => (
      <span
        key={String(place)}
        aria-hidden="true"
        data-skeleton-column=""
        className={cn(
          // The loaded column's own width, so nothing moves when the cards arrive.
          'flex max-w-board-column-max min-w-board-column flex-1 shrink-0 flex-col p-2 max-phone:w-board-column-narrow max-phone:max-w-none max-phone:min-w-0 max-phone:flex-none',
          COLUMN_WELL,
          COLUMN_GROUND,
        )}
      >
        {/* As tall as a column's head: its first line, then the line of its late cards and estimate. */}
        <span className={COLUMN_HEAD.frame}>
          <span className={COLUMN_HEAD.first}>
            {/* The pill's place in its hue, its words still to come. */}
            <span data-skeleton-pill="" className={cn(pillLook(hue, 'group'), 'w-24')} />
          </span>
          <span className={COLUMN_HEAD.second}>
            <SkeletonBar className="h-2 w-16" />
          </span>
          {wipRow ? <span className={COLUMN_HEAD.third} /> : null}
        </span>
        <span className="flex min-h-30 flex-col gap-2">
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
