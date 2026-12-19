/**
 * The summary above a project's List and Board (G1.density, dashboard spec v1.7 §8): "34 open · 6 overdue · 4 due this week · 2 of
 * 4 stages · status bar · 18 of 52 items done". It counts items, as the head's progress does, and is given the head's done and
 * total and the Overdue filter's number, so the three never disagree. The same in both densities; on a phone it wraps.
 */
import { memo } from 'react';
import type { ProjectDetail, ProjectStatus, SnapshotItem, StatusTone } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { RAISED_CONTAINER } from './table-frame';
import { SkeletonBar } from './work-states';
import { useWorkSummary } from './work-summary';

interface SummaryStripProps {
  readonly project: ProjectDetail;
  readonly items: readonly SnapshotItem[];
  readonly today: string;
  /** The head's progress: work done, of all work. */
  readonly done: number;
  readonly total: number;
  /** The Overdue filter's count. */
  readonly overdue: number;
  /** The head's current stage. */
  readonly currentStageId: string | undefined;
  /** Over the Board: 4 px more below, the Board's 20 against the List's 16 (prototype v1.7). */
  readonly board: boolean;
  /** How many finished items Hide finished keeps out (0 while it does not), said with Show (addendum A3). */
  readonly hiddenFinished: number;
  readonly onShowFinished: () => void;
}

/**
 * A status's part of the bar in its tone's dot colour, as its pill's glyph; a done status is green, as the work it counts is done;
 * an open neutral status (To do) is the empty track, so the bar fills as work moves on.
 */
const FILL: Readonly<Record<StatusTone, string>> = {
  neutral: 'bg-dash-viz-track',
  blue: 'bg-pill-blue-dot',
  violet: 'bg-pill-violet-dot',
  green: 'bg-pill-green-dot',
  amber: 'bg-pill-amber-dot',
  red: 'bg-pill-red-dot',
  teal: 'bg-pill-teal-dot',
  pink: 'bg-pill-pink-dot',
};
const fillOf = (status: ProjectStatus): string =>
  status.category === 'done' ? FILL.green : FILL[status.tone];

/** The statuses in the bar's order, furthest along first: the done ones, then the open ones from the last to the first. */
const barOrder = (
  statuses: readonly ProjectStatus[],
  counts: readonly number[],
): readonly { readonly status: ProjectStatus; readonly count: number }[] => {
  const placed = statuses.map((status, at) => ({ status, count: counts[at] ?? 0 }));
  return [
    ...placed.filter((part) => part.status.category === 'done'),
    ...placed.filter((part) => part.status.category === 'open').toReversed(),
  ].filter((part) => part.count > 0);
};

const Figure = ({
  value,
  label,
  late = false,
}: {
  readonly value: string;
  readonly label: string;
  readonly late?: boolean;
}): React.JSX.Element => (
  <span className="flex items-baseline gap-1 whitespace-nowrap">
    <b className={cn('text-summary-figure tabular-nums', late ? 'text-pill-red-ink' : 'text-ink')}>
      {value}
    </b>{' '}
    {label}
  </span>
);

/** The strip's frame, the same whether it holds the counts or waits for them. */
const stripClasses = (board: boolean): string =>
  cn(
    'mt-5 flex min-h-12 shrink-0 flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2 text-meta text-ink-tertiary max-phone:py-3',
    RAISED_CONTAINER,
    board && 'mb-1',
  );

const SummaryStripView = ({
  project,
  items,
  today,
  done,
  total,
  overdue,
  currentStageId,
  board,
  hiddenFinished,
  onShowFinished,
}: SummaryStripProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const summary = useWorkSummary(project, items, today, currentStageId);
  const parts = barOrder(project.statuses, summary.byStatus);
  return (
    <div
      role="group"
      aria-label={t('projects.summary.label')}
      data-work-summary
      className={stripClasses(board)}
    >
      <Figure value={format.number(total - done)} label={t('projects.summary.open')} />
      {hiddenFinished === 0 ? null : (
        // A stand-up sees what is missing and gets it back in one click.
        <span className="inline-flex items-baseline gap-1 whitespace-nowrap">
          {t('projects.summary.finishedHidden', { count: hiddenFinished })}
          <span aria-hidden="true">·</span>
          <button
            type="button"
            onClick={onShowFinished}
            className="rounded-sm font-medium text-accent-text hover:underline"
          >
            {t('projects.summary.showFinished')}
          </button>
        </span>
      )}
      <Figure
        value={format.number(overdue)}
        label={t('projects.summary.overdue')}
        late={overdue > 0}
      />
      <Figure value={format.number(summary.dueThisWeek)} label={t('projects.summary.dueWeek')} />
      {summary.stage === null ? null : (
        <Figure
          value={t('projects.summary.stagePlace', {
            at: summary.stage.at,
            of: summary.stage.of,
          })}
          label={t('projects.summary.stages')}
        />
      )}
      <span
        role="img"
        aria-label={
          parts.length === 0
            ? t('projects.summary.barEmpty')
            : parts
                .map((part) =>
                  t('projects.summary.barPart', { status: part.status.name, count: part.count }),
                )
                .join(', ')
        }
        data-summary-bar
        className={cn(
          'flex h-2 min-w-summary-bar-min flex-1 basis-summary-bar gap-0-5 overflow-hidden rounded-sm',
          // The gaps between the parts show the surface; with no work the bar is the empty track alone.
          total === 0 && 'bg-dash-viz-track',
        )}
      >
        {total === 0
          ? null
          : parts.map((part) => (
              <span
                key={part.status.id}
                data-segment={part.status.name}
                className={cn('block h-full', fillOf(part.status))}
                style={{ width: `${String((part.count / total) * 100)}%` }}
              />
            ))}
      </span>
      <Figure
        value={format.number(done)}
        label={t('projects.summary.itemsDone', { count: total })}
      />
    </div>
  );
};

/** A patch gives it new items, so it runs on every change; its counts are weighed from the told rows alone (`useWorkSummary`). */
export const SummaryStrip = memo(SummaryStripView);

/** The bars a figure's place holds while the project loads, as wide as its words tend to be. */
const WAITING_FIGURES = ['w-14', 'w-20', 'w-28', 'w-20'] as const;

/**
 * The strip while the project's items are read: its frame and a line of the figures' height, so the view under it stands where
 * it will (D-369). A project with no items has no strip: its empty state then takes the place, not moving anything under it.
 */
export const SummaryStripWaiting = ({ board }: { readonly board: boolean }): React.JSX.Element => (
  <div aria-hidden="true" data-work-summary-waiting="" className={stripClasses(board)}>
    {WAITING_FIGURES.map((width, at) => (
      <span key={String(at)} className="flex items-center text-summary-figure">
        <SkeletonBar className={width} />
        {'\u00a0'}
      </span>
    ))}
    <span className="flex h-2 min-w-summary-bar-min flex-1 basis-summary-bar rounded-sm bg-dash-viz-track" />
    <span className="flex items-center text-summary-figure">
      <SkeletonBar className="w-24" />
      {'\u00a0'}
    </span>
  </div>
);
