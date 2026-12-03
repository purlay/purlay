/**
 * The drill list (spec v1.5 §3): a click on a heat cell, the overdue or no-date tile, a status, or a person opens a sheet from
 * the right edge listing exactly the tasks the number counts, with chips by project. A parallel panel, not a dialog: no scrim,
 * the dashboard stays usable beside it. Windowed — only the rows in view and four either side are drawn — and it reads the next
 * page as the end comes near. Esc or × closes it and focus goes back to what opened it.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import type { DashboardItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { shortDay, daysFrom } from '../health-words';
import { Face } from '../parts/face';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { Glyph, useDashboard, dd } from './parts';
import { drillByProject, isFiltered, narrowed } from './model';
import { drillKey, useDashboardItems, type Drill } from './queries';
import { weekdayDay } from './days';

const ROW_HEIGHT = 56;
const OVERSCAN = 4;
const WINDOWED_ABOVE = 40;

export interface OpenDrill {
  readonly drill: Drill;
  readonly count: number;
  readonly trigger: HTMLElement | null;
}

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
  const { rows, filters, today, nameOf, personOf, openItem, openTable } = useDashboard();
  const query = useDashboardItems(open?.drill ?? null);
  const [project, setProject] = useState<string | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewport, setViewport] = useState(0);
  const list = useRef<HTMLDivElement>(null);
  const close = useRef<HTMLButtonElement>(null);
  const key = open === null ? '' : drillKey(open.drill);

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

  const allowed = useMemo(
    () => new Set(narrowed(rows, filters).map(({ row }) => row.projectId)),
    [rows, filters],
  );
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
    () => (open === null ? [] : drillByProject(narrowed(rows, filters), open.drill)),
    [open, rows, filters],
  );
  const listed = byProject.reduce((total, [, count]) => total + count, 0);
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
    if (open === null) return '';
    const { drill } = open;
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
    }
  })();
  const sub = ((): string => {
    if (open === null) return '';
    switch (open.drill.kind) {
      case 'overdue':
        return t('projects.dashboard.drill.overdueSub');
      case 'person':
        return t('projects.dashboard.drill.personSub');
      case 'no_due':
        return t('projects.dashboard.drill.noDueSub');
      case 'status':
      case 'due':
        return byProject.length === 1
          ? t('projects.dashboard.drill.countSubOne', { count: open.count })
          : t('projects.dashboard.drill.countSub', {
              count: open.count,
              projects: byProject.length,
            });
    }
  })();

  const total =
    project === null
      ? (open?.count ?? 0)
      : (byProject.find(([projectId]) => projectId === project)?.[1] ?? items.length);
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
        {byProject.length > 1 ? (
          <div
            data-d="drill-chips"
            role="group"
            aria-label={t('projects.dashboard.drill.byProject')}
          >
            <button
              type="button"
              data-d="dchip"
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
                  aria-pressed={project === projectId}
                  onClick={() => {
                    setProject(projectId);
                  }}
                >
                  {row === undefined ? null : <Glyph health={row.health} />}
                  <span data-d="nm" title={row?.name}>
                    {row?.name.split(' — ')[0]}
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
                const late = item.dueOn !== null && item.dueOn < today;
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
                    <span data-d="m">
                      {item.dueOn === null ? (
                        <span data-d="nd">{t('projects.dashboard.heat.noDate')}</span>
                      ) : late ? (
                        <span data-d="od">
                          {t('projects.dashboard.att.daysLate', {
                            count: daysFrom(item.dueOn, today),
                          })}
                        </span>
                      ) : (
                        <span>
                          {t('projects.dashboard.att.due', { date: shortDay(locale, item.dueOn) })}
                        </span>
                      )}
                      <span>{item.status}</span>
                      <span>{names.get(item.projectId)?.name.split(' — ')[0]}</span>
                    </span>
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
            glyph="list"
            onClick={() => {
              const overdue = open?.drill.kind === 'overdue' || open?.drill.kind === 'person';
              onClose();
              openTable(overdue ? 'overdue' : undefined, project ?? undefined);
            }}
          >
            {t('projects.dashboard.drill.table')}
          </WorkButton>
        </div>
      </aside>
    </div>
  );
};
