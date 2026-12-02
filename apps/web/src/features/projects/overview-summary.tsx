/**
 * The table's summary strip (owner, 2026-12-02: the table gives the picture before its rows): how many projects are active,
 * how many items are overdue, how many stage and project dates fall in the next seven days, and what finished this month —
 * the dashboard's KPI strip in its look. The healths are counted by the table's own filters right under it.
 */
import type { OverviewRow } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { daysFrom } from './health-words';

const WEEK = 7;

const Tile = ({
  label,
  value,
  foot,
}: {
  readonly label: string;
  readonly value: number;
  readonly foot: string;
}): React.JSX.Element => {
  const { format } = useI18n();
  return (
    <div data-d="kpi static">
      <span data-d="k-label">{label}</span>
      <span data-d="k-mid">
        <span data-d="k-val">{format.number(value)}</span>
      </span>
      <span data-d="k-foot">
        <span data-d="delta">{foot}</span>
      </span>
    </div>
  );
};

export const OverviewSummary = ({
  rows,
  today,
}: {
  readonly rows: readonly OverviewRow[];
  readonly today: string;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const active = rows.filter((row) => row.health !== 'done');
  const overdue = active.reduce((sum, row) => sum + row.overdueItems, 0);
  const withOverdue = active.filter((row) => row.overdueItems > 0).length;
  const inWeek = (day: string | null): boolean =>
    day !== null && daysFrom(today, day) >= 0 && daysFrom(today, day) < WEEK;
  const dates = active.reduce(
    (sum, row) => sum + Number(inWeek(row.dueOn)) + Number(inWeek(row.stageDueOn)),
    0,
  );
  const month = today.slice(0, 7);
  const finished = rows.filter(
    (row) => row.finishedAt !== null && format.isoDay(row.finishedAt).slice(0, 7) === month,
  ).length;
  return (
    <div className="work-dash mt-5">
      <div data-d="kpis four" role="group" aria-label={t('projects.overview.summary.label')}>
        <Tile
          label={t('projects.overview.summary.active')}
          value={active.length}
          foot={t('projects.overview.summary.activeFoot', { count: rows.length - active.length })}
        />
        <Tile
          label={t('projects.overview.summary.overdue')}
          value={overdue}
          foot={t('projects.overview.summary.overdueFoot', { count: withOverdue })}
        />
        <Tile
          label={t('projects.overview.summary.week')}
          value={dates}
          foot={t('projects.overview.summary.weekFoot')}
        />
        <Tile
          label={t('projects.overview.summary.doneMonth')}
          value={finished}
          foot={finished === 0 ? t('projects.overview.summary.none') : ''}
        />
      </div>
    </div>
  );
};
