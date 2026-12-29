/**
 * The drill list (spec v1.5 §3, v1.7 §2): a click on a heat cell, the overdue or no-date tile, a status, a person, or the hero's
 * Finished and Due in 7 days opens a sheet from the right edge listing exactly the tasks the number counts, with chips by
 * project. Finished first lists the projects the week delivered, Due in 7 days the stage and project dates of those days; Done
 * this month lists the projects delivered and the stages closed since the 1st, with no task list. A parallel panel, not a
 * dialog: no scrim, the dashboard stays usable beside it. Windowed — only the rows in view and four either side are drawn — and
 * it reads the next page as the end comes near. Esc or × closes it and focus goes back to what opened it.
 *
 * Every count it says is worked out from the filters as they are now, never the number clicked, so a filter changed with the
 * sheet open keeps its counts and its rows in step.
 */
import { lengthPx } from '@purlay/tokens';
import { useEffect, useMemo, useRef, useState } from 'react';
import { addDays, type DashboardItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { shortDay, daysFrom } from '../health-words';
import { Face } from '../parts/face';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { Glyph, Icon, useDashboard, dd } from './parts';
import { deliveredOf } from './changes';
import {
  DUE_WEEK_DAYS,
  deliveredThisMonth,
  drillByProject,
  dueEvents,
  isFiltered,
  narrowed,
  scoped,
  stagesClosedSince,
  type Delivered,
} from './model';
import { drillKey, useDashboardItems, type Drill, type TaskDrill } from './queries';
import { weekdayDay } from './days';
import { useWorkspaceDays } from '../workspace-days';

/** A row's height, the stylesheet's `drow`: the window is arithmetic on it. */
const ROW_HEIGHT = lengthPx['space-14'];
const OVERSCAN = 4;
const WINDOWED_ABOVE = 40;

export interface OpenDrill {
  readonly drill: Drill;
  readonly count: number;
  readonly trigger: HTMLElement | null;
}

/** A project's name without its place ("İzmir Alsancak" of "Yeni şube — İzmir Alsancak"), as a chip and a row say it. */
const shortName = (name: string | undefined): string => name?.split(' — ')[0] ?? '';

/** "Finished Mon, Nov 30, due Nov 26. 14 items. Lead Elif Şahin": the parts a delivered project has, joined. */
const deliveredLine = (
  t: Translate,
  locale: 'en' | 'tr',
  today: string,
  project: Delivered,
  lead: string | null,
): string => {
  const date = weekdayDay(locale, project.day);
  const finished =
    project.dueOn === null
      ? project.day === today
        ? t('projects.dashboard.drill.finishedToday')
        : t('projects.dashboard.drill.finishedOn', { date })
      : project.day === today
        ? t('projects.dashboard.drill.finishedTodayDue', { due: shortDay(locale, project.dueOn) })
        : t('projects.dashboard.drill.finishedOnDue', {
            date,
            due: shortDay(locale, project.dueOn),
          });
  return [
    finished,
    project.items === null ? null : t('projects.dashboard.items', { count: project.items }),
    lead === null ? null : t('projects.dashboard.drill.lead', { name: lead }),
  ]
    .filter((part) => part !== null)
    .join('. ');
};

/** The projects delivered, each with its outcome; one the overview no longer holds (archived) cannot be opened. */
const DeliveredRows = ({
  projects,
  onOpen,
}: {
  readonly projects: readonly Delivered[];
  readonly onOpen: (projectId: string) => void;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { today, nameOf } = useDashboard();
  return (
    <>
      {projects.map((project) => {
        const outcome = deliveredLine(
          t,
          locale,
          today,
          project,
          project.leadId === null ? null : nameOf(project.leadId),
        );
        const inner = (
          <>
            <Glyph health="done" />
            <span data-d="t">{project.name}</span>
            <span data-d={dd('tag', project.lateDays === null ? 'ok' : 'late')}>
              {project.lateDays === null
                ? t('projects.dashboard.drill.onTime')
                : t('projects.dashboard.drill.daysLate', { count: project.lateDays })}
            </span>
            <span data-d="m" title={outcome}>
              {outcome}
            </span>
          </>
        );
        return project.items === null ? (
          <div key={project.projectId} data-d="dproj">
            {inner}
          </div>
        ) : (
          <button
            key={project.projectId}
            type="button"
            data-d="dproj"
            onClick={() => {
              onOpen(project.projectId);
            }}
          >
            {inner}
          </button>
        );
      })}
    </>
  );
};

const STATUS_WORD = {
  todo: 'projects.dashboard.status.todo',
  doing: 'projects.dashboard.status.doing',
  review: 'projects.dashboard.status.review',
} as const;

export const DrillSheet = ({
  open,
  onClose,
}: {
  readonly open: OpenDrill | null;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const { rows, filters, today, since, nameOf, personOf, openItem, openProject, openTable, week } =
    useDashboard();
  const drill = open?.drill ?? null;
  const taskDrill: TaskDrill | null = drill === null || drill.kind === 'month' ? null : drill;
  const query = useDashboardItems(taskDrill);
  const [project, setProject] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const key = drill === null ? '' : drillKey(drill);

  useEffect(() => {
    setProject(null);
    setScrollTop(0);
    list.current?.scrollTo({ top: 0 });
    if (open !== null) requestAnimationFrame(() => close.current?.focus());
  }, [key, open]);

  useEffect(() => {
    if (open === null) return;
    const onKey = (event: KeyboardEvent): void => {
      // A menu open over the page takes its own Escape; a tip's does not stop the sheet closing.
      if (event.key === 'Escape' && document.querySelector('[role="menu"]') === null) {
        event.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKey);
    return (): void => {
      document.removeEventListener('keydown', onKey);
    };
  }, [open, onClose]);

  const shown = useMemo(() => narrowed(rows, filters), [rows, filters]);
  const allowed = useMemo(() => new Set(shown.map(({ row }) => row.projectId)), [shown]);
  const names = useMemo(() => new Map(rows.map(({ row }) => [row.projectId, row])), [rows]);
  const loaded: readonly DashboardItem[] = useMemo(
    () =>
      (query.data?.pages ?? [])
        .flatMap((page) => page.data)
        .filter((item) => allowed.has(item.projectId)),
    [query.data, allowed],
  );
  // Each project's count is the dashboard's own, never the rows read so far: a list longer than a page is counted right.
  const byProject = useMemo(
    () => (taskDrill === null ? [] : drillByProject(shown, taskDrill)),
    [taskDrill, shown],
  );
  const listed = byProject.reduce((total, [, count]) => total + count, 0);
  const delivered = useMemo(
    () => (drill?.kind === 'finished' ? deliveredOf(week.changes, rows, filters.health) : []),
    [drill?.kind, week.changes, rows, filters.health],
  );
  const dates = useMemo(
    () =>
      drill?.kind === 'due7'
        ? dueEvents(shown, today, DUE_WEEK_DAYS).filter((event) => !event.overdue)
        : [],
    [drill?.kind, shown, today],
  );
  const items = project === null ? loaded : loaded.filter((item) => item.projectId === project);
  const from = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN);
  const to = Math.min(items.length, Math.ceil((scrollTop + viewport) / ROW_HEIGHT) + OVERSCAN);

  useEffect(() => {
    const node = list.current;
    if (node === null) return;
    setViewport(node.clientHeight);
  }, [open, items.length]);
  // The next page as the end of what is drawn comes near, so a long list reads as one.
  useEffect(() => {
    if (to >= items.length - OVERSCAN * 2 && query.hasNextPage && !query.isFetchingNextPage)
      void query.fetchNextPage();
  }, [to, items.length, query]);

  const title = ((): string => {
    if (drill === null) return '';
    switch (drill.kind) {
      case 'overdue':
        return t('projects.dashboard.drill.overdue');
      case 'no_due':
        return t('projects.dashboard.drill.noDue');
      case 'person':
        return t('projects.dashboard.drill.person', { name: nameOf(drill.person) });
      case 'status':
        return t('projects.dashboard.drill.status', { status: t(STATUS_WORD[drill.status]) });
      case 'due':
        return t('projects.dashboard.drill.due', { date: weekdayDay(locale, drill.due) });
      case 'finished':
        return t('projects.dashboard.drill.finished');
      case 'due7':
        return t('projects.dashboard.drill.due7');
      case 'month':
        return t('projects.dashboard.drill.month');
    }
  })();
  const firstOfMonth = `${today.slice(0, 8)}01`;
  const month = useMemo(
    () =>
      drill?.kind === 'month'
        ? {
            delivered: deliveredThisMonth(scoped(rows, filters), today, dayOf),
            stages: stagesClosedSince(scoped(rows, filters), firstOfMonth),
          }
        : null,
    [drill?.kind, rows, filters, today, format, firstOfMonth],
  );
  const sub = ((): string => {
    if (drill === null) return '';
    switch (drill.kind) {
      case 'overdue':
        return t('projects.dashboard.drill.overdueSub');
      case 'person':
        return t('projects.dashboard.drill.personSub');
      case 'no_due':
        return t('projects.dashboard.drill.noDueSub');
      case 'status':
      case 'due':
        return byProject.length === 1
          ? t('projects.dashboard.drill.countSubOne', { count: listed })
          : t('projects.dashboard.drill.countSub', {
              count: listed,
              projects: byProject.length,
            });
      case 'finished':
        return t('projects.dashboard.drill.finishedSub', {
          items: t('projects.dashboard.items', { count: listed }),
          count: delivered.length,
          date: shortDay(locale, since),
        });
      case 'due7':
        return t('projects.dashboard.drill.due7Sub', {
          count: listed,
          date: weekdayDay(locale, addDays(today, DUE_WEEK_DAYS - 1)),
        });
      case 'month':
        return t('projects.dashboard.drill.monthSub', {
          projects: t('projects.dashboard.drill.projects', {
            count: month?.delivered.length ?? 0,
          }),
          stages: t('projects.dashboard.drill.stages', { count: month?.stages.length ?? 0 }),
          date: shortDay(locale, firstOfMonth),
        });
    }
  })();
  const goToProject = (projectId: string): void => {
    openProject(projectId);
    onClose();
  };

  const total =
    project === null
      ? listed
      : (byProject.find(([projectId]) => projectId === project)?.[1] ?? items.length);
  const top =
    drill?.kind === 'finished' && delivered.length > 0 ? (
      <div data-d="dtop">
        <h3>{t('projects.dashboard.drill.delivered')}</h3>
        <DeliveredRows projects={delivered} onOpen={goToProject} />
        <h3 data-d="list-h">{t('projects.dashboard.drill.itemsFinished')}</h3>
      </div>
    ) : drill?.kind === 'due7' && dates.length > 0 ? (
      <div data-d="dtop">
        <h3>{t('projects.dashboard.drill.dates')}</h3>
        {dates.map((event) => {
          const projectName = shortName(names.get(event.projectId)?.name);
          return (
            <button
              key={`${event.projectId}-${event.kind}-${event.label}`}
              type="button"
              data-d="dproj"
              onClick={() => {
                goToProject(event.projectId);
              }}
            >
              <Glyph health={event.health} />
              <span data-d="t">{event.label}</span>
              <span data-d="tag">{weekdayDay(locale, event.day)}</span>
              <span data-d="m">
                {t('projects.dashboard.drill.dateOpen', {
                  project: projectName,
                  count: event.open,
                })}
              </span>
            </button>
          );
        })}
        <h3 data-d="list-h">{t('projects.dashboard.drill.itemsHead')}</h3>
      </div>
    ) : null;

  const itemMeta = (item: DashboardItem): React.JSX.Element => {
    const projectName = <span>{shortName(names.get(item.projectId)?.name)}</span>;
    if (drill?.kind === 'finished')
      return (
        <>
          <span data-d="fin">
            {item.completedOn === null || item.completedOn === today
              ? t('projects.dashboard.drill.finishedToday')
              : t('projects.dashboard.drill.finishedOn', {
                  date: weekdayDay(locale, item.completedOn),
                })}
          </span>
          {projectName}
        </>
      );
    const due =
      item.dueOn === null ? (
        <span data-d="nd">{t('projects.dashboard.heat.noDate')}</span>
      ) : item.dueOn < today ? (
        <span data-d="od">
          {t('projects.dashboard.att.daysLate', { count: daysFrom(item.dueOn, today) })}
        </span>
      ) : drill?.kind === 'due7' ? (
        <span data-d="dd">
          {item.dueOn === today
            ? t('projects.dashboard.drill.dueToday')
            : t('projects.dashboard.drill.dueOn', { date: weekdayDay(locale, item.dueOn) })}
        </span>
      ) : (
        <span>{t('projects.dashboard.att.due', { date: shortDay(locale, item.dueOn) })}</span>
      );
    return (
      <>
        {due}
        <span>{item.status}</span>
        {projectName}
      </>
    );
  };

  const head = (
    <div data-d="drill-h">
      <div data-d="min0">
        <h2 id="drill-title">{title}</h2>
        <div data-d="sub">{sub}</div>
      </div>
      <WorkIconButton
        ref={close}
        glyph="close"
        label={t('projects.dashboard.drill.close')}
        onClick={onClose}
      />
    </div>
  );

  return (
    // The sheet slides in from past the window's right edge: a frame the size of the window clips it there, so while it is
    // closed it never makes the page scroll sideways.
    <div data-d="drill-frame">
      <aside
        data-d={dd('drill', open !== null && 'on')}
        aria-hidden={open === null}
        aria-labelledby="drill-title"
        {...(open === null ? { inert: true } : {})}
      >
        {head}
        {month === null ? null : (
          <div data-d="dstatic" role="region" aria-labelledby="drill-title">
            <h3 data-d="ch17-day">{t('projects.dashboard.drill.delivered')}</h3>
            {month.delivered.length === 0 ? (
              <p data-d="wk-equal">{t('projects.dashboard.drill.noneYet')}</p>
            ) : (
              <DeliveredRows projects={month.delivered} onOpen={goToProject} />
            )}
            <h3 data-d="ch17-day">{t('projects.dashboard.drill.stagesClosed')}</h3>
            {month.stages.length === 0 ? (
              <p data-d="wk-equal">{t('projects.dashboard.drill.noStage')}</p>
            ) : (
              month.stages.map((stage) => (
                <button
                  key={`${stage.projectId}-${stage.title}-${stage.day}`}
                  type="button"
                  data-d="dproj"
                  onClick={() => {
                    goToProject(stage.projectId);
                  }}
                >
                  <Icon name="check" />
                  <span data-d="t">{stage.title}</span>
                  <span data-d="tag">
                    {stage.day === today
                      ? t('projects.dashboard.drill.today')
                      : weekdayDay(locale, stage.day)}
                  </span>
                  <span data-d="m">{names.get(stage.projectId)?.name}</span>
                </button>
              ))
            )}
            <p data-d="note17">
              <Icon name="info" />
              <span>
                {today === firstOfMonth
                  ? t('projects.dashboard.drill.monthNoteFirst', { date: shortDay(locale, today) })
                  : t('projects.dashboard.drill.monthNote', {
                      date: shortDay(locale, firstOfMonth),
                    })}
              </span>
            </p>
          </div>
        )}
        {month !== null ? null : (
          <>
            {top}
            {byProject.length > 1 ? (
              <div
                data-d="drill-chips"
                role="group"
                aria-label={t('projects.dashboard.drill.byProject')}
              >
                <button
                  type="button"
                  data-d="dchip"
                  className="chosen-forced"
                  aria-pressed={project === null}
                  onClick={() => {
                    setProject(null);
                  }}
                >
                  {t('projects.overview.filter.all')}
                  <span data-d="n">{format.number(listed)}</span>
                </button>
                {byProject.map(([projectId, count]) => {
                  const row = names.get(projectId);
                  return (
                    <button
                      key={projectId}
                      type="button"
                      data-d="dchip"
                      className="chosen-forced"
                      aria-pressed={project === projectId}
                      onClick={() => {
                        setProject(projectId);
                      }}
                    >
                      {row === undefined ? null : <Glyph health={row.health} />}
                      <span data-d="nm" title={row?.name}>
                        {shortName(row?.name)}
                      </span>
                      <span data-d="n">{format.number(count)}</span>
                    </button>
                  );
                })}
              </div>
            ) : null}
            <div
              ref={list}
              data-d="drill-list"
              role="group"
              aria-labelledby="drill-title"
              aria-busy={query.isPending && open !== null}
              onScroll={(event) => {
                setScrollTop(event.currentTarget.scrollTop);
              }}
            >
              {open === null ? null : query.isError && loaded.length === 0 ? (
                <div data-d="drill-empty">
                  {t('projects.dashboard.drill.error')}{' '}
                  <button
                    type="button"
                    data-d="link"
                    onClick={() => {
                      void query.refetch();
                    }}
                  >
                    {t('common.retry')}
                  </button>
                </div>
              ) : query.isPending || (items.length === 0 && query.hasNextPage) ? (
                // A project's rows may all be on pages not read yet: they are being read, not missing.
                <div data-d="drill-empty">{t('projects.dashboard.drill.loading')}</div>
              ) : items.length === 0 ? (
                <div data-d="drill-empty">
                  {t(
                    isFiltered(filters)
                      ? 'projects.dashboard.drill.empty'
                      : 'projects.dashboard.drill.emptyAll',
                  )}
                </div>
              ) : (
                <div data-d="spacer-v" style={{ height: items.length * ROW_HEIGHT }}>
                  {items.slice(from, to).map((item, offset) => {
                    const index = from + offset;
                    const person =
                      personOf(item.assigneeId) ??
                      query.data?.pages
                        .flatMap((page) => page.people)
                        .find((each) => each.id === item.assigneeId);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        data-d="drow"
                        style={{ top: index * ROW_HEIGHT }}
                        onClick={() => {
                          openItem(item.projectId, item.id);
                          onClose();
                        }}
                      >
                        <span data-d="k">{item.key}</span>
                        <span data-d="t">{item.title}</span>
                        <span data-d="m">{itemMeta(item)}</span>
                        <span data-d="av">
                          {person === undefined ? null : (
                            <Face
                              name={person.displayName}
                              username={person.username}
                              size="sm"
                              label={person.displayName}
                            />
                          )}
                        </span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
            <div data-d="drill-f">
              <span>
                {t('projects.dashboard.items', { count: total })}
                {total > WINDOWED_ABOVE ? `, ${t('projects.dashboard.drill.windowed')}` : ''}
              </span>
              <span data-d="spacer" />
              <WorkButton
                height="small"
                press="grown"
                glyph="list"
                onClick={() => {
                  const overdue = drill?.kind === 'overdue' || drill?.kind === 'person';
                  onClose();
                  openTable(overdue ? 'overdue' : undefined, project ?? undefined);
                }}
              >
                {t('projects.dashboard.drill.table')}
              </WorkButton>
            </div>
          </>
        )}
      </aside>
    </div>
  );
};
