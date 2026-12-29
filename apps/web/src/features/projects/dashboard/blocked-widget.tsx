/**
 * Blocked work (plan G2.7, G2 design §3.6): how many open tasks wait on open work and in how many projects; by project, a bar
 * against the largest, each row opening that project's List with Blocked only; and due first, one per project (what the
 * answer carries: `DashboardProject.blocked.first`), each with its day, its lateness and what blocks it, and — when it waits through
 * others — what holds it at the end of its chain (the overview's `cause`, plan G5.4). Every blocked task is listed on asking, from the dashboard's own list of what the card counts (`project-dashboard/items?kind=blocked`).
 */
import { useState } from 'react';
import { useInfiniteQuery } from '@tanstack/react-query';
import type { OverviewRow } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useProjectsApi } from '../projects-api';
import { WorkButton } from '../parts/work-button';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { cn } from '../../../ui/cn';
import { useWorkspace } from '../../shell/workspace';
import { daysFrom, shortDay, waitingWords } from '../health-words';
import { keepAcrossDayTurn } from '../today';
import { WorkGlyph } from '../parts/work-glyph';
import { narrowed, type DashRow } from './model';
import { LocalError, Widget, WidgetHead, useDashboard } from './parts';
import { failureInPlace } from '../../../data/held-read';

/** The drill's page: the blocked tasks the card counts, due first, one more on each ask. */
const DRILL_PAGE = 100;

/**
 * Every blocked task of the projects the dashboard shows, due first, each with what blocks it first: read when asked, from the
 * dashboard's list of exactly what Blocked work counts, a blocked stage never (`kind=blocked`, its `blocked` map naming the
 * blockers), never per row.
 */
const BlockedDrill = ({
  shown,
  total,
}: {
  readonly shown: ReadonlySet<string>;
  /** How many blocked tasks the dashboard counts, which the list says it has not reached while pages remain. */
  readonly total: number;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { rows, openItem, today } = useDashboard();
  const queryKey = keys.projectDashboardItems(workspace.id, today, 'blocked');
  const page = useInfiniteQuery({
    queryKey,
    queryFn: ({ pageParam, signal }) =>
      api.projectDashboardItems(
        workspace.id,
        {
          today,
          kind: 'blocked',
          limit: DRILL_PAGE,
          ...(pageParam === undefined ? {} : { after: pageParam }),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (last) => last.nextCursor ?? undefined,
    // At the workspace's midnight the rows stay while the new day's are read (D-422).
    placeholderData: keepAcrossDayTurn(queryKey),
  });
  if (failureInPlace(page)) return <LocalError text={t('projects.dashboard.blocked.failed')} />;
  if (page.data === undefined)
    return (
      <div aria-hidden="true" className="flex flex-col gap-1">
        {[0, 1, 2].map((at) => (
          <span key={at} className="h-control skeleton-shimmer rounded-md" />
        ))}
      </div>
    );
  const loaded = page.data.pages;
  const blockers = Object.fromEntries(loaded.flatMap((each) => Object.entries(each.blocked ?? {})));
  const items = loaded.flatMap((each) => each.data).filter((item) => shown.has(item.projectId));
  return (
    <>
      <ul
        aria-label={t('projects.dashboard.blocked.every')}
        className="m-0 flex list-none flex-col p-0"
      >
        {items.map((item) => {
          const blocker = blockers[item.id]?.first;
          const late = item.dueOn !== null && item.dueOn < today;
          return (
            <li key={item.id}>
              <button
                type="button"
                onClick={() => {
                  openItem(item.projectId, item.id);
                }}
                className="flex min-h-control w-full items-center gap-2 rounded-md px-2 text-left text-control hover:bg-table-hover focus-visible:-outline-offset-focus max-phone:min-h-touch"
              >
                <span className="shrink-0 text-fine-loose text-ink-tertiary tabular-nums">
                  {item.key}
                </span>
                <span className="min-w-0 flex-1 truncate text-ink">{item.title}</span>
                {blocker === undefined ? null : (
                  <span className="hidden min-w-0 max-w-tip items-center gap-1 truncate text-fine-loose text-pill-red-ink laptop:inline-flex">
                    <WorkGlyph name="lock" size="xs" className="shrink-0" />
                    <span className="truncate">
                      {blocker.key === null ? blocker.title : `${blocker.key} ${blocker.title}`}
                    </span>
                  </span>
                )}
                <span className="shrink-0 truncate text-fine-loose text-ink-secondary">
                  {rows.find((row) => row.row.projectId === item.projectId)?.row.name ?? ''}
                </span>
                <span
                  className={cn(
                    'w-14 shrink-0 text-right text-fine-loose tabular-nums',
                    late ? 'font-medium text-danger-text' : 'text-ink-secondary',
                  )}
                >
                  {item.dueOn === null ? '—' : shortDay(locale, item.dueOn)}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {page.hasNextPage ? (
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="m-0 min-w-0 flex-1 text-fine-loose text-ink-tertiary">
            {t('projects.dashboard.blocked.shown', {
              shown: format.number(items.length),
              total: format.number(total),
            })}
          </p>
          <WorkButton
            tier="ghost"
            height="small"
            press="grown"
            phone="touch"
            disabled={page.isFetchingNextPage}
            onClick={() => {
              void page.fetchNextPage();
            }}
          >
            {t('projects.items.more')}
          </WorkButton>
        </div>
      ) : null}
    </>
  );
};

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
  const [every, setEvery] = useState(false);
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
                        className="flex min-h-control items-center gap-2 rounded-md px-2 text-control text-ink hover:bg-table-hover focus-visible:-outline-offset-focus max-phone:min-h-touch"
                      >
                        <span
                          aria-hidden="true"
                          className={cn('size-2 shrink-0 rounded-pill', HEALTH_DOT[row.health])}
                        />
                        <span className="min-w-0 flex-1 truncate">{row.name}</span>
                        <span
                          aria-hidden="true"
                          className="h-2 w-progress shrink-0 overflow-hidden rounded-pill bg-dash-viz-track max-phone:w-progress-sm"
                        >
                          <i
                            className="block h-full rounded-pill bg-dash-st-review"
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
                  // Followed down its chain when it waits through others: what holds it at the end (design §6.15).
                  const chain =
                    row.cause?.item.id === first.id && row.cause.via > 0
                      ? waitingWords(t, locale, row.cause)
                      : null;
                  return (
                    <li key={first.id}>
                      <button
                        type="button"
                        onClick={() => {
                          openItem(row.projectId, first.id);
                        }}
                        className="flex w-full items-start gap-3 rounded-md p-2 text-left hover:bg-table-hover focus-visible:-outline-offset-focus max-phone:min-h-touch"
                      >
                        <span
                          className={cn(
                            'grid min-w-11 shrink-0 place-items-center rounded-row px-2 py-1 text-fine-loose font-medium tabular-nums',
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
                          {chain === null ? null : (
                            <span
                              data-chain=""
                              className="truncate text-fine-loose text-ink-tertiary"
                            >
                              {chain}
                            </span>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          {every ? (
            <div className="mt-4">
              <BlockedDrill
                shown={new Set(blocked.map((each) => each.row.projectId))}
                total={total}
              />
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1">
            <p className="m-0 min-w-0 flex-1 text-fine-loose text-ink-tertiary">
              {t('projects.dashboard.blocked.foot')}
            </p>
            <WorkButton
              tier="ghost"
              height="small"
              press="grown"
              phone="touch"
              aria-expanded={every}
              className="max-phone:w-full"
              onClick={() => {
                setEvery((was) => !was);
              }}
            >
              {every
                ? t('projects.dashboard.blocked.fewer')
                : t('projects.dashboard.blocked.showEvery', { count: total })}
            </WorkButton>
          </div>
        </>
      )}
    </Widget>
  );
};
