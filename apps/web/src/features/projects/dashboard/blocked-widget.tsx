/**
 * Blocked work (plan G2.7, G2 design §3.6): how many open tasks wait on open work and in how many projects; by project, a bar
 * against the largest, each row opening that project's List with Blocked only; and due first, one per project (what the
 * answer carries: `DashboardProject.blocked.first`), each with its day, its lateness and what blocks it. No workspace-wide
 * list: no endpoint lists every blocked item across projects, so the foot says how a project's own list is reached.
 */
import type { OverviewRow } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { cn } from '../../../ui/cn';
import { useWorkspace } from '../../shell/workspace';
import { daysFrom, shortDay } from '../health-words';
import { WorkGlyph } from '../parts/work-glyph';
import { narrowed, type DashRow } from './model';
import { LocalError, Widget, WidgetHead, useDashboard } from './parts';

/** The due-first rows shown: one per project, the earliest five. */
const DUE_FIRST_SHOWN = 5;

const HEALTH_DOT: Readonly<Record<OverviewRow['health'], string>> = {
  late: 'bg-pill-red-dot',
  at_risk: 'bg-pill-amber-dot',
  on_track: 'bg-pill-green-dot',
  done: 'bg-pill-neutral-dot',
};

/** Undated last, then by key: the one to chase first leads. */
const byDue = (a: DashRow, b: DashRow): number => {
  const left = a.counts.blocked?.first?.dueOn ?? null;
  const right = b.counts.blocked?.first?.dueOn ?? null;
  if (left === right) return 0;
  if (left === null) return 1;
  if (right === null) return -1;
  return left < right ? -1 : 1;
};

export const BlockedWidget = (): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { workspace } = useWorkspace();
  const { rows, filters, today, openItem, failed } = useDashboard();
  if (failed)
    return (
      <Widget id="blocked" mini>
        <WidgetHead id="blocked" title={t('projects.dashboard.blocked.title')} />
        <LocalError text={t('projects.dashboard.blocked.failed')} />
      </Widget>
    );
  const blocked = narrowed(rows, filters).filter((each) => (each.counts.blocked?.count ?? 0) > 0);
  const total = blocked.reduce((sum, each) => sum + (each.counts.blocked?.count ?? 0), 0);
  const largest = Math.max(1, ...blocked.map((each) => each.counts.blocked?.count ?? 0));
  const byProject = blocked.toSorted(
    (a, b) => (b.counts.blocked?.count ?? 0) - (a.counts.blocked?.count ?? 0),
  );
  const dueFirst = blocked
    .filter((each) => each.counts.blocked?.first != null)
    .toSorted(byDue)
    .slice(0, DUE_FIRST_SHOWN);
  return (
    <Widget id="blocked">
      <WidgetHead
        id="blocked"
        title={t('projects.dashboard.blocked.title')}
        {...(total === 0
          ? {}
          : {
              sub: t('projects.dashboard.blocked.summary', {
                count: total,
                projects: t('projects.dashboard.blocked.projects', { count: blocked.length }),
              }),
            })}
      />
      {total === 0 ? (
        <p className="m-0 text-meta text-ink-secondary">{t('projects.dashboard.blocked.empty')}</p>
      ) : (
        <>
          <div className="grid items-start gap-6 laptop:grid-cols-12">
            <div className="flex min-w-0 flex-col gap-1 laptop:col-span-5">
              <h3 className="m-0 mb-1 text-fine-loose font-medium text-ink-secondary">
                {t('projects.dashboard.blocked.byProject')}
              </h3>
              <ul className="m-0 flex list-none flex-col p-0">
                {byProject.map(({ row, counts }) => {
                  const count = counts.blocked?.count ?? 0;
                  return (
                    <li key={row.projectId}>
                      <Link
                        to="project"
                        params={{ slug: workspace.slug, projectId: row.projectId }}
                        search="blocked=1"
                        className="flex min-h-control items-center gap-2-5 rounded-md px-1-5 text-control text-ink hover:bg-table-hover focus-visible:-outline-offset-focus max-phone:min-h-touch"
                      >
                        <span
                          aria-hidden="true"
                          className={cn('size-2 shrink-0 rounded-full', HEALTH_DOT[row.health])}
                        />
                        <span className="min-w-0 flex-1 truncate">{row.name}</span>
                        <span
                          aria-hidden="true"
                          className="h-1-5 w-progress shrink-0 overflow-hidden rounded-bar bg-dash-viz-track max-phone:w-progress-sm"
                        >
                          <i
                            className="block h-full rounded-bar bg-dash-st-review"
                            style={{ width: `${String(Math.round((count / largest) * 100))}%` }}
                          />
                        </span>
                        <span className="min-w-6 text-right font-medium tabular-nums">
                          {format.number(count)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            </div>
            <div className="flex min-w-0 flex-col gap-1 laptop:col-span-7">
              <h3 className="m-0 mb-1 text-fine-loose font-medium text-ink-secondary">
                {t('projects.dashboard.blocked.dueFirst')}
              </h3>
              <ul className="m-0 flex list-none flex-col gap-1 p-0">
                {dueFirst.map(({ row, counts }) => {
                  const first = counts.blocked?.first;
                  if (first == null) return null;
                  const late = first.dueOn !== null && first.dueOn < today;
                  return (
                    <li key={first.id}>
                      <button
                        type="button"
                        onClick={() => {
                          openItem(row.projectId, first.id);
                        }}
                        className="flex w-full items-start gap-3 rounded-md px-1-5 py-1-5 text-left hover:bg-table-hover focus-visible:-outline-offset-focus max-phone:min-h-touch"
                      >
                        <span
                          className={cn(
                            'grid min-w-11 shrink-0 place-items-center rounded-lg px-1-5 py-1 text-fine-loose font-medium tabular-nums',
                            late
                              ? 'bg-danger-subtle text-danger-text'
                              : 'bg-surface-well text-ink-secondary',
                          )}
                        >
                          {first.dueOn === null ? '—' : shortDay(locale, first.dueOn)}
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col gap-0-5">
                          <span className="flex min-w-0 items-center gap-2 text-control text-ink">
                            <span className="shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                              {first.key}
                            </span>
                            <span className="truncate font-medium">{first.title}</span>
                          </span>
                          <span className="truncate text-fine-loose text-ink-secondary">
                            {late && first.dueOn !== null
                              ? `${row.name} · ${t('projects.dashboard.blocked.late', { count: daysFrom(first.dueOn, today) })}`
                              : row.name}
                          </span>
                          <span className="flex min-w-0 items-center gap-1 text-fine-loose text-pill-red-ink">
                            <WorkGlyph name="lock" size="xs" className="shrink-0" />
                            <span className="truncate">
                              {first.blocker.key === null
                                ? first.blocker.title
                                : `${first.blocker.key} ${first.blocker.title}`}
                            </span>
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          <p className="m-0 mt-3 text-fine-loose text-ink-tertiary">
            {t('projects.dashboard.blocked.foot')}
          </p>
        </>
      )}
    </Widget>
  );
};
