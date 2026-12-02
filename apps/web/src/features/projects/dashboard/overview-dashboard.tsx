/**
 * The Overview as a dashboard (G0b, approved design v1.5): the filters, the KPI strip, This week, Needs attention beside the
 * portfolio's health and what changed, done against scope beside the open items by status, the next fortnight, the due
 * calendar beside the plan checks, workload and activity, stage progress; and the Weekly review in place of the grid when it is
 * on. Every widget reads the overview's rows the screen holds and the dashboard's counts, narrowed by one set of filters kept
 * in the address, so the Table one switch away shows the same projects.
 *
 * Widgets whose data arrives later say "Not tracked yet" with the milestone that brings it: Blocked (G2), Workload (G3), the
 * activity feed (G4). Nothing is drawn from data that does not exist.
 *
 * A chunk of its own: only the Overview's Dashboard view asks for it.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { OverviewRow, User } from '@purlay/types';
import { addDays } from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { projectItemHref } from '../../../router/project-addresses';
import { href } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { knownPeople } from '../projects-api';
import { useToday } from '../today';
import { HEALTH_WORD } from '../health';
import { useWorkCopier, useWorkToast } from '../parts/work-toast';
import { WorkButton } from '../parts/work-button';
import { WorkMenu, WorkMenuChoice, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import { Face } from '../parts/face';
import { BurnUpWidget, DueHeat, DueTimeline, PlanChecks, StatusWidget } from './charts';
import { DrillSheet, type OpenDrill } from './drill-sheet';
import {
  DUE_RANGES,
  TREND_WEEKS,
  joinRows,
  typeOf,
  type DashboardFilters,
  type DueRange,
  type HealthFilter,
  type TrendWeeks,
} from './model';
import {
  DashboardProvider,
  Glyph,
  Icon,
  NotTracked,
  type DashboardContextValue,
  type WidgetId,
  dd,
} from './parts';
import { Activity, Changes, NeedsAttention, PortfolioHealth, StageProgress } from './portfolio';
import { useProjectDashboard, type Drill } from './queries';
import { KpiStrip, ThisWeek } from './summary';
import { WeeklyReview } from './weekly-review';
import { DashboardSkeleton } from './skeleton';
import { ChartTips } from './chart-tips';
import { WorkError } from '../parts/work-states';
import { readStored, writeStored } from './stored';
import { markMomentPlayed, momentPlayed } from './moment';

/** The address's words for the dashboard's state, beside the table's `health`. */
const PARAM = {
  health: 'health',
  lead: 'lead',
  type: 'type',
  range: 'range',
  trend: 'trend',
  review: 'review',
} as const;
const HEALTH_FILTERS: readonly HealthFilter[] = ['late', 'at_risk', 'on_track', 'empty', 'done'];
/** The shipped templates' names, by the key the Type filter keeps (`typeOf`). */
const TEMPLATE_WORD = {
  'simple-list': 'projects.template.simple-list',
  'software-team': 'projects.template.software-team',
  'staged-delivery': 'projects.template.staged-delivery',
} as const;
/** How long the load moment lasts before the draw-ins are switched off (spec v1.5 §5). */
const LOAD_MOMENT_MS = 1400;

/** How long a widget pointed at stays outlined. */
const SPOT_MS = 1600;

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

/**
 * The page's title takes the focus once the screen it names is drawn: entering or leaving the Weekly review swaps the whole
 * page, and the keyboard's place would otherwise fall to the document (G0b fix).
 */
const focusTitle = (): void => {
  requestAnimationFrame(() => {
    document.querySelector<HTMLElement>('main h1[tabindex="-1"]')?.focus();
  });
};

const filtersIn = (
  search: string,
): DashboardFilters & { range: DueRange; trend: TrendWeeks; review: boolean } => {
  const params = new URLSearchParams(search);
  const health = params.get(PARAM.health);
  const range = Number(params.get(PARAM.range));
  const trend = Number(params.get(PARAM.trend));
  return {
    health: HEALTH_FILTERS.find((each) => each === health) ?? null,
    lead: params.get(PARAM.lead),
    type: params.get(PARAM.type),
    range: DUE_RANGES.find((each) => each === range) ?? 14,
    trend: TREND_WEEKS.find((each) => each === trend) ?? 8,
    review: params.get(PARAM.review) === '1',
  };
};

interface OverviewDashboardProps {
  readonly rows: readonly OverviewRow[];
  /** The leads the overview names, beside the members. */
  readonly people: readonly User[] | undefined;
  /** To the Table, in the same filters; `overdue`: on its "With overdue items" filter (spec v1.5 §6). */
  readonly onTable: (focus?: 'overdue') => void;
}

const OverviewDashboard = ({
  rows,
  people,
  onTable,
}: OverviewDashboardProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { search, navigate } = useRoute();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const today = useToday();
  const since = addDays(today, -7);
  const query = useProjectDashboard();
  const members = useMembers(workspace.id).data;
  const known = useMemo(
    () => knownPeople(members, [...(people ?? []), ...(query.data?.people ?? [])]),
    [members, people, query.data],
  );
  const state = filtersIn(search);
  // A project's Type is the dashboard's to say: without its answer (loading, or failed) the Type filter cannot narrow, and
  // would otherwise leave nothing (every project unknown), so the strip counts as if no Type were chosen.
  const filters: DashboardFilters = {
    health: state.health,
    lead: state.lead,
    type: query.data === undefined ? null : state.type,
  };
  const joined = useMemo(() => joinRows(rows, query.data), [rows, query.data]);
  const copy = useWorkCopier();
  const root = useRef<HTMLDivElement>(null);
  const openOverdueTable = useCallback((): void => {
    onTable('overdue');
  }, [onTable]);

  // The load moment (owner, 2026-12-02: the UX §9 exception stays): once a session, on the first answer; never again on a
  // return from the Table, a filter or a refetch. It is on from the first painted frame of the answer (never a frame of
  // finished charts first), and off once its draw-ins have run. A change of the trend range redraws the burn-up alone.
  const [anim, setAnim] = useState(() => !momentPlayed(workspace.id));
  const loaded = query.data !== undefined;
  useEffect(() => {
    if (!loaded || !anim) return;
    markMomentPlayed(workspace.id);
    const timer = setTimeout(() => {
      setAnim(false);
    }, LOAD_MOMENT_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [loaded, anim, workspace.id]);
  const [trendRun, setTrendRun] = useState(0);
  const changeTrend = (weeks: TrendWeeks): void => {
    setTrendRun((run) => run + 1);
    setParams({ [PARAM.trend]: String(weeks) });
  };

  const storeKey = `purlay.projects.review.${workspace.id}.${since}`;
  const [notes, setNotes] = useState<Record<string, string>>(() =>
    readStored(`${storeKey}.notes`, {}),
  );
  const [discussed, setDiscussed] = useState<ReadonlySet<string>>(
    () => new Set(readStored<string[]>(`${storeKey}.discussed`, [])),
  );
  const hiddenKey = `purlay.projects.dashboard.hidden.${user.id}`;
  const [hidden, setHidden] = useState<ReadonlySet<string>>(
    () => new Set(readStored<string[]>(hiddenKey, [])),
  );
  const toast = useWorkToast();
  const [drill, setDrill] = useState<OpenDrill | null>(null);
  const [spot, setSpot] = useState<string | null>(null);

  const setParams = useCallback(
    (change: Readonly<Record<string, string | null>>): void => {
      const params = new URLSearchParams(search);
      for (const [name, value] of Object.entries(change)) {
        if (value === null) params.delete(name);
        else params.set(name, value);
      }
      const path = href('projectsOverview', { slug: workspace.slug });
      const text = params.toString();
      navigate(text === '' ? path : `${path}?${text}`);
    },
    [search, navigate, workspace.slug],
  );

  const nameOf = useCallback(
    (userId: string | null): string =>
      userId === null
        ? t('projects.dashboard.nobody')
        : (known?.find((each) => each.id === userId)?.displayName ??
          t('projects.overview.lead.former')),
    [known, t],
  );
  const personOf = useCallback(
    (userId: string | null): User | undefined =>
      userId === null ? undefined : known?.find((each) => each.id === userId),
    [known],
  );
  const closeDrill = useCallback((): void => {
    setDrill((open) => {
      if (open?.trigger?.isConnected === true) open.trigger.focus();
      return null;
    });
  }, []);

  const context: DashboardContextValue = {
    today,
    since,
    filters,
    setHealth: (health) => {
      setParams({ [PARAM.health]: health });
    },
    // Only an answer has a moment: drawn after an error without one, every number is its final value at once.
    anim: anim && loaded,
    rows: joined,
    nameOf,
    personOf,
    openProject: (projectId) => {
      navigate(href('project', { slug: workspace.slug, projectId }));
    },
    openItem: (projectId, itemId) => {
      navigate(projectItemHref(workspace.slug, projectId, itemId));
    },
    openDrill: (next: Drill, count, trigger) => {
      setDrill({ drill: next, count, trigger });
    },
    spotlight: (widget) => {
      setSpot(widget);
      const target = document.getElementById(`w-${widget}`);
      // At once under reduced motion; and the keyboard's place moves with the eye, to the widget pointed at.
      target?.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' });
      target?.focus({ preventScroll: true });
      setTimeout(() => {
        setSpot(null);
      }, SPOT_MS);
    },
    openTable: (focus) => {
      onTable(focus);
    },
    startReview: () => {
      setParams({ [PARAM.review]: '1' });
      focusTitle();
    },
    hide: (widget, title) => {
      const was = hidden;
      const next = new Set(hidden).add(widget);
      setHidden(next);
      writeStored(hiddenKey, [...next]);
      // A widget hidden by a slip comes back with one press (spec v1.5: the design's Undo toast).
      toast.show({
        message: t('projects.dashboard.widget.hidden', { title }),
        detail: t('projects.dashboard.widget.hiddenDetail'),
        glyph: 'eye-off',
        actionLabel: t('common.undo'),
        onAction: () => {
          setHidden(was);
          writeStored(hiddenKey, [...was]);
        },
        tag: 'dashboard-hide',
      });
    },
    copyLink: (widget) => {
      copy(
        `${window.location.href.split('#')[0] ?? ''}#w-${widget}`,
        t('projects.dashboard.widget.copied'),
      );
    },
    notes,
    discussed,
    setNote: (projectId, note) => {
      const next = { ...notes, [projectId]: note };
      setNotes(next);
      writeStored(`${storeKey}.notes`, next);
    },
    toggleDiscussed: (projectId) => {
      const next = new Set(discussed);
      if (next.has(projectId)) next.delete(projectId);
      else next.add(projectId);
      setDiscussed(next);
      writeStored(`${storeKey}.discussed`, [...next]);
    },
    range: state.range,
    spot,
  };

  // The printout is the dashboard's (or the review's) whole length, its own content only: the document carries the mark the
  // print stylesheet reads (`data-print`) while the dashboard is on screen, so the menu's Print and the browser's own print
  // alike. The rules it switches on are print-only: the screen is untouched.
  useEffect(() => {
    document.documentElement.dataset['print'] = 'dashboard';
    return (): void => {
      delete document.documentElement.dataset['print'];
    };
  }, []);

  // Esc leaves the Weekly review, unless a field, a menu or the drill list has it.
  const reviewing = state.review;
  const drillOpen = drill !== null;
  useEffect(() => {
    if (!reviewing || drillOpen) return;
    const onKey = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || event.defaultPrevented) return;
      const target = event.target;
      if (
        target instanceof HTMLElement &&
        target.closest('input, textarea, [role="menu"]') !== null
      )
        return;
      if (document.querySelector('[role="menu"]') !== null) return;
      event.preventDefault();
      setParams({ [PARAM.review]: null });
      focusTitle();
    };
    document.addEventListener('keydown', onKey);
    return (): void => {
      document.removeEventListener('keydown', onKey);
    };
  }, [reviewing, drillOpen, setParams]);

  const leads = useMemo(() => {
    const counts = new Map<string, number>();
    for (const row of rows)
      if (row.leadId !== null) counts.set(row.leadId, (counts.get(row.leadId) ?? 0) + 1);
    const collator = new Intl.Collator(locale);
    return [...counts].toSorted((a, b) => collator.compare(nameOf(a[0]), nameOf(b[0])));
  }, [rows, nameOf, locale]);
  // One Type a template, whatever language its projects were made in, named in the reader's language; a name no shipped
  // template has is its own Type, as it was written.
  const typeName = useCallback(
    (type: string): string => {
      return Object.hasOwn(TEMPLATE_WORD, type)
        ? t(TEMPLATE_WORD[type as keyof typeof TEMPLATE_WORD])
        : type;
    },
    [t],
  );
  const types = useMemo(
    () =>
      [
        ...new Set(
          (query.data?.projects ?? []).flatMap((each) => {
            const type = typeOf(each);
            return type === null ? [] : [type];
          }),
        ),
      ].toSorted((a, b) => new Intl.Collator(locale).compare(typeName(a), typeName(b))),
    [query.data, locale, typeName],
  );
  const saved =
    state.lead === user.id && state.type === null
      ? 'mine'
      : state.lead === null && state.type === null
        ? 'weekly'
        : 'custom';
  const shown = (id: WidgetId): boolean => !hidden.has(id);

  const filterBar = (
    <div data-d="fbar" role="group" aria-label={t('projects.dashboard.filters.label')}>
      <WorkMenu
        label={t('projects.dashboard.filters.leadMenu')}
        trigger={
          <WorkButton glyph="user">
            {t('projects.dashboard.filters.lead')}{' '}
            <span data-d="val">
              {state.lead === null ? t('projects.dashboard.filters.anyone') : nameOf(state.lead)}
            </span>
            <Icon name="chevron" />
          </WorkButton>
        }
      >
        <WorkMenuLabel>{t('projects.dashboard.filters.leadMenu')}</WorkMenuLabel>
        <WorkMenuChoice
          checked={state.lead === null}
          onSelect={() => {
            setParams({ [PARAM.lead]: null });
          }}
        >
          {t('projects.dashboard.filters.anyone')}
        </WorkMenuChoice>
        {leads.map(([leadId, count]) => {
          const person = personOf(leadId);
          return (
            <WorkMenuChoice
              key={leadId}
              checked={state.lead === leadId}
              shortcut={String(count)}
              mark={
                person === undefined ? undefined : (
                  <Face name={person.displayName} username={person.username} size="xs" />
                )
              }
              onSelect={() => {
                setParams({ [PARAM.lead]: leadId });
              }}
            >
              {nameOf(leadId)}
            </WorkMenuChoice>
          );
        })}
      </WorkMenu>
      <WorkMenu
        label={t('projects.dashboard.filters.typeMenu')}
        trigger={
          <WorkButton glyph="folder">
            {t('projects.dashboard.filters.type')}{' '}
            <span data-d="val">
              {state.type === null
                ? t('projects.dashboard.filters.allTypes')
                : typeName(state.type)}
            </span>
            <Icon name="chevron" />
          </WorkButton>
        }
      >
        <WorkMenuLabel>{t('projects.dashboard.filters.typeMenu')}</WorkMenuLabel>
        <WorkMenuChoice
          checked={state.type === null}
          onSelect={() => {
            setParams({ [PARAM.type]: null });
          }}
        >
          {t('projects.dashboard.filters.allTypes')}
        </WorkMenuChoice>
        {types.map((type) => (
          <WorkMenuChoice
            key={type}
            checked={state.type === type}
            onSelect={() => {
              setParams({ [PARAM.type]: type });
            }}
          >
            {typeName(type)}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      <WorkMenu
        label={t('projects.dashboard.filters.datesMenu')}
        trigger={
          <WorkButton glyph="calendar">
            {t('projects.dashboard.filters.dates')}{' '}
            <span data-d="val">{t('projects.dashboard.filters.next', { count: state.range })}</span>
            <Icon name="chevron" />
          </WorkButton>
        }
      >
        <WorkMenuLabel>{t('projects.dashboard.filters.datesMenu')}</WorkMenuLabel>
        {DUE_RANGES.map((range) => (
          <WorkMenuChoice
            key={range}
            checked={state.range === range}
            onSelect={() => {
              setParams({ [PARAM.range]: String(range) });
            }}
          >
            {t('projects.dashboard.filters.next', { count: range })}
          </WorkMenuChoice>
        ))}
      </WorkMenu>
      {state.review ? null : (
        <WorkMenu
          label={t('projects.dashboard.trend.menu')}
          trigger={
            <WorkButton glyph="timeline">
              {t('projects.dashboard.trend.short')}{' '}
              <span data-d="val">{t('projects.dashboard.trend.last', { count: state.trend })}</span>
              <Icon name="chevron" />
            </WorkButton>
          }
        >
          <WorkMenuLabel>{t('projects.dashboard.trend.menu')}</WorkMenuLabel>
          {TREND_WEEKS.map((weeks) => (
            <WorkMenuChoice
              key={weeks}
              checked={state.trend === weeks}
              onSelect={() => {
                changeTrend(weeks);
              }}
            >
              {t('projects.dashboard.trend.last', { count: weeks })}
            </WorkMenuChoice>
          ))}
          <WorkMenuSeparator />
          <p data-d="m-note">{t('projects.dashboard.trend.note')}</p>
        </WorkMenu>
      )}
      <span data-d="tb-sep" aria-hidden="true" />
      <WorkMenu
        label={t('projects.dashboard.saved.menu')}
        trigger={
          <WorkButton tier="ghost" glyph="bookmark">
            {t('projects.dashboard.saved.view')}{' '}
            <span data-d="val">{t(`projects.dashboard.saved.${saved}`)}</span>
            <Icon name="chevron" />
          </WorkButton>
        }
      >
        <WorkMenuLabel>{t('projects.dashboard.saved.menu')}</WorkMenuLabel>
        <WorkMenuChoice
          checked={saved === 'weekly'}
          onSelect={() => {
            setParams({
              [PARAM.lead]: null,
              [PARAM.type]: null,
              [PARAM.health]: null,
              [PARAM.range]: null,
            });
          }}
        >
          {t('projects.dashboard.saved.weekly')}
        </WorkMenuChoice>
        <WorkMenuChoice
          checked={saved === 'mine'}
          onSelect={() => {
            setParams({ [PARAM.lead]: user.id, [PARAM.type]: null, [PARAM.health]: null });
          }}
        >
          {t('projects.dashboard.saved.mine')}
        </WorkMenuChoice>
        {hidden.size > 0 ? (
          <>
            <WorkMenuSeparator />
            <WorkMenuChoice
              checked={false}
              shortcut={String(hidden.size)}
              onSelect={() => {
                setHidden(new Set());
                writeStored(hiddenKey, []);
              }}
            >
              {t('projects.dashboard.saved.showHidden')}
            </WorkMenuChoice>
          </>
        ) : null}
      </WorkMenu>
      {filters.health === null ? null : (
        <span data-d="fchip">
          <Glyph health={filters.health} />
          {t('projects.dashboard.filters.only', {
            health:
              filters.health === 'empty'
                ? t('projects.health.empty')
                : t(HEALTH_WORD[filters.health]),
          })}
          <button
            type="button"
            aria-label={t('projects.dashboard.filters.everyHealth')}
            onClick={() => {
              setParams({ [PARAM.health]: null });
            }}
          >
            <Icon name="close" />
          </button>
        </span>
      )}
      {state.lead === null && state.type === null ? null : (
        <WorkButton
          tier="ghost"
          height="small"
          onClick={() => {
            setParams({ [PARAM.lead]: null, [PARAM.type]: null });
          }}
        >
          {t('projects.dashboard.filters.clear')}
        </WorkButton>
      )}
    </div>
  );

  let body: React.ReactNode;
  if (query.isPending) {
    body = <DashboardSkeleton />;
  } else if (state.lead !== null && !rows.some((row) => row.leadId === state.lead)) {
    body = (
      <div data-d="w top">
        <div data-d="calm">
          <span data-d="art">
            <Icon name="user" />
          </span>
          <div>
            <h2>{t('projects.dashboard.leadsNone', { name: nameOf(state.lead) })}</h2>
            <p>{t('projects.dashboard.leadsNoneBody')}</p>
            <WorkButton
              tier="primary"
              height="control"
              onClick={() => {
                setParams({ [PARAM.lead]: null, [PARAM.type]: null });
              }}
            >
              {t('projects.dashboard.filters.clear')}
            </WorkButton>
          </div>
        </div>
      </div>
    );
  } else if (query.isError && query.data === undefined) {
    // Without the dashboard's counts, a widget would draw zeros as if they were facts: only the strip, which reads the
    // overview's rows, is drawn, and the rest says what failed and offers Retry (G0b fix: never zeros on an error).
    body = (
      <>
        <KpiStrip onOverdue={openOverdueTable} />
        <div data-d="w top">
          <WorkError
            title={t('projects.dashboard.failed.title')}
            body={t('projects.dashboard.failed.body')}
            retryLabel={t('common.retry')}
            onRetry={() => {
              void query.refetch();
            }}
          />
        </div>
      </>
    );
  } else if (state.review) {
    body = <WeeklyReview range={state.range} />;
  } else {
    body = (
      <>
        {query.isError ? (
          <div data-d="stale" role="status">
            <Icon name="alert" />
            {t('projects.dashboard.error')}
            <WorkButton
              height="small"
              glyph="refresh"
              onClick={() => {
                void query.refetch();
              }}
            >
              {t('common.retry')}
            </WorkButton>
          </div>
        ) : null}
        <KpiStrip onOverdue={openOverdueTable} />
        <div data-d="dgrid">
          {shown('week') ? <ThisWeek /> : null}
          {shown('att') ? <NeedsAttention /> : null}
          <div data-d="w-stack">
            {shown('health') ? <PortfolioHealth /> : null}
            {shown('chg') ? <Changes /> : null}
            {shown('blk') ? (
              <NotTracked
                id="blk"
                title={t('projects.dashboard.blk.title')}
                milestone="G2"
                body={t('projects.dashboard.blk.body')}
              />
            ) : null}
          </div>
          {shown('burn') ? (
            <BurnUpWidget
              weeks={state.trend}
              run={trendRun}
              onWeeks={(weeks) => {
                changeTrend(weeks);
              }}
            />
          ) : null}
          <div data-d="w-stack solo">{shown('status') ? <StatusWidget /> : null}</div>
          {shown('due') ? <DueTimeline range={state.range} /> : null}
          {shown('heat') ? (
            <DueHeat selected={drill?.drill.kind === 'due' ? drill.drill.due : null} />
          ) : null}
          <div data-d="w-stack solo">{shown('plan') ? <PlanChecks /> : null}</div>
          {shown('load') ? (
            <NotTracked
              id="load"
              span="s7"
              title={t('projects.dashboard.load.title')}
              milestone="G3"
              body={t('projects.dashboard.load.body')}
            />
          ) : null}
          {shown('act') ? <Activity /> : null}
          {shown('stage') ? <StageProgress /> : null}
        </div>
      </>
    );
  }

  return (
    <DashboardProvider value={context}>
      <div
        ref={root}
        className="work-dash"
        data-d={dd('dash', anim && loaded && 'anim', state.review && 'weekly')}
      >
        {filterBar}
        {body}
        <DrillSheet open={drill} onClose={closeDrill} />
        <ChartTips root={root} />
      </div>
    </DashboardProvider>
  );
};

export default OverviewDashboard;
