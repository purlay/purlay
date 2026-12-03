/**
 * The Overview as a dashboard (approved design v1.6): the filters, then Portfolio health — the ring, its legend as the health
 * filter and three figures — Needs attention beside This week, done against scope beside the open items by status, the next
 * fortnight, the due calendar beside its two tiles and the plan checks, stage progress, and one "Coming later" line; the Weekly
 * review in place of the grid when it is on. Every widget reads the overview's rows the screen holds and the dashboard's
 * counts, narrowed by one set of filters kept in the address, so the Table one switch away shows the same projects.
 *
 * What arrives later — blocked items (G2), workload (G3), the activity feed (G4) — is said once, in the Coming later line.
 * When the counts fail, each widget that needs them says so and shows no number; health and the reasons stay.
 *
 * The Table is drawn in its place (spec v1.7 §3, §6): under the same head, filter bar and Export, which hold still while the
 * view changes; Dates is the Dashboard's alone, and the Export follows the Table's order.
 *
 * A chunk of its own: only the Overview with projects in use asks for it.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import type { OverviewRow, User } from '@purlay/types';
import { dashboardWindow } from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { projectItemHref } from '../../../router/project-addresses';
import { href } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { knownPeople } from '../projects-api';
import { useToday } from '../today';
import { shortDay } from '../health-words';
import { useWorkCopier, useWorkToast } from '../parts/work-toast';
import { WorkButton } from '../parts/work-button';
import { WorkMenu, WorkMenuChoice, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import { Face } from '../parts/face';
import { BurnUpWidget, DueHeat, DueTimeline, HeatTiles, PlanChecks, StatusWidget } from './charts';
import { DrillSheet, type OpenDrill } from './drill-sheet';
import { ChangesSheet, useRecordedWeek } from './recorded-week';
import {
  DUE_RANGES,
  TREND_WEEKS,
  headCounts,
  joinRows,
  scoped,
  typeOf,
  type DashboardFilters,
  type DueRange,
  type HealthFilter,
  type TrendWeeks,
} from './model';
import {
  ComingLater,
  DashboardProvider,
  Icon,
  type DashboardContextValue,
  type TableScope,
  type WidgetId,
  dd,
} from './parts';
import { PortfolioHero } from './hero';
import { noMatchOf, type NoMatchFilter } from './no-match';
import { NoMatchCard } from './no-match-card';
import { healthWord, typeName as typeNameOf } from './export';
import { NeedsAttention, StageProgress } from './portfolio';
import { useProjectDashboard, type Drill } from './queries';
import { ThisWeek } from './summary';
import { WeeklyReview } from './weekly-review';
import { DashboardSkeleton } from './skeleton';
import { ChartTips } from './chart-tips';
import { ExportDialog } from './export-dialog';
import {
  HEALTH_PARAM,
  LEAD_PARAM,
  NO_LEAD,
  OVERDUE_PARAM,
  TYPE_PARAM,
  listedIn,
  nameCollator,
} from '../overview-filter';
import { readStored, writeStored } from './stored';
import { markMomentPlayed, momentPlayed } from './moment';

/** The address's words for the dashboard's state, beside the table's `health`. */
const PARAM = {
  health: HEALTH_PARAM,
  lead: LEAD_PARAM,
  type: TYPE_PARAM,
  range: 'range',
  trend: 'trend',
  review: 'review',
} as const;
const HEALTH_FILTERS: readonly HealthFilter[] = ['late', 'at_risk', 'on_track', 'empty', 'done'];
/** How long the load moment lasts before the draw-ins are switched off (spec v1.5 §5). */
const LOAD_MOMENT_MS = 1400;

/** How long a widget pointed at stays outlined. */
const SPOT_MS = 1600;
/** The dashboard's container at most this wide is a phone's (the stylesheet's `@container dash (max-width: 600px)`). */
const PHONE_MAX = 600;

type ExportFormat = 'csv' | 'md' | 'copy' | 'print';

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
  /**
   * To the Table, in the same filters; `overdue`: on its "With overdue items" filter (spec v1.5 §6); `project`: that project's
   * row marked.
   */
  readonly onTable: (focus?: 'overdue', project?: string) => void;
  /** The head's line and its Export button are the dashboard's to draw (they name its filters): drawn into these places. */
  readonly headLine: HTMLElement | null;
  readonly headActions: HTMLElement | null;
  /** When the overview was read, for the head's "as of". */
  readonly checkedAt: string | null;
  /** The Table, drawn in the dashboard's place under the same head and filters, and what it lists for its export; null on the Dashboard. */
  readonly table: { readonly node: React.ReactNode; readonly scope: TableScope } | null;
}

const OverviewDashboard = ({
  rows,
  people,
  onTable,
  headLine,
  headActions,
  checkedAt,
  table,
}: OverviewDashboardProps): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { search, navigate } = useRoute();
  const { workspace } = useWorkspace();
  const { user } = useSession();
  const today = useToday();
  const since = dashboardWindow(today).since;
  const query = useProjectDashboard();
  const members = useMembers(workspace.id).data;

  const state = filtersIn(search);
  // A project's Type is the dashboard's to say: without its answer (loading, or failed) the Type filter cannot narrow, and
  // would otherwise leave nothing (every project unknown), so the strip counts as if no Type were chosen.
  const filters: DashboardFilters = {
    health: state.health,
    lead: state.lead,
    type: query.data === undefined ? null : state.type,
  };
  const joined = useMemo(() => joinRows(rows, query.data), [rows, query.data]);
  const week = useRecordedWeek(joined, filters, since);
  const known = useMemo(
    () => knownPeople(members, [...(people ?? []), ...(query.data?.people ?? []), ...week.people]),
    [members, people, query.data, week.people],
  );
  const [changesOpen, setChangesOpen] = useState(false);
  const changesTrigger = useRef<HTMLElement | null>(null);
  const copy = useWorkCopier();
  const root = useRef<HTMLDivElement>(null);

  // The load moment (owner, 2026-12-02: the UX §9 exception stays): once a session, on the first answer; never again on a
  // return from the Table, a filter or a refetch. It is on from the first painted frame of the answer (never a frame of
  // finished charts first), and off once its draw-ins have run. A change of the trend range redraws the burn-up alone.
  const [anim, setAnim] = useState(() => !momentPlayed(workspace.id));
  const loaded = query.data !== undefined;
  // The Table has no draw-ins: the moment waits for the Dashboard.
  const tableShown = table !== null;
  useEffect(() => {
    if (!loaded || !anim || tableShown) return;
    markMomentPlayed(workspace.id);
    const timer = setTimeout(() => {
      setAnim(false);
    }, LOAD_MOMENT_MS);
    return (): void => {
      clearTimeout(timer);
    };
  }, [loaded, anim, tableShown, workspace.id]);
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
  const [exporting, setExporting] = useState<ExportFormat | null>(null);
  const [phone, setPhone] = useState(false);
  // Lists show fewer rows at the stylesheet's phone width, read from the dashboard's own box as its container queries are.
  useLayoutEffect(() => {
    const node = root.current;
    if (node === null) return;
    const measure = (): void => {
      setPhone(node.clientWidth > 0 && node.clientWidth <= PHONE_MAX);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return (): void => {
      observer.disconnect();
    };
  }, []);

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
        : userId === NO_LEAD
          ? t('projects.overview.lead.none')
          : (known?.find((each) => each.id === userId)?.displayName ??
            t('projects.overview.lead.former')),
    [known, t],
  );
  const personOf = useCallback(
    (userId: string | null): User | undefined =>
      userId === null ? undefined : known?.find((each) => each.id === userId),
    [known],
  );
  // The drill list is a step in the history (spec v1.6 §1.14): Back closes it; closing it any other way steps back over it.
  const closeDrill = useCallback((): void => {
    setDrill((open) => {
      if (open?.trigger?.isConnected === true) open.trigger.focus();
      return null;
    });
    // After this turn: a row or "Open in the table" closes the list and goes on at once, and takes the list's step itself
    // (`leaveDrill`), so there is nothing left to step back over and Back never bounces to the dashboard.
    setTimeout(() => {
      if (readDrillMark()) window.history.back();
    }, 0);
  }, []);
  useEffect(() => {
    if (drill === null) return;
    const onPop = (): void => {
      if (readDrillMark()) return;
      setDrill((open) => {
        if (open?.trigger?.isConnected === true) open.trigger.focus();
        return null;
      });
    };
    window.addEventListener('popstate', onPop);
    return (): void => {
      window.removeEventListener('popstate', onPop);
    };
  }, [drill]);

  // On paper (the menu's Print, the browser's own, PM-2): every list shows all of its rows, and the page is printed light, dark
  // ink on white, whatever the theme on screen; both are put back once the print is done.
  const [printing, setPrinting] = useState(false);
  useEffect(() => {
    const root = document.documentElement;
    // The screen's theme while the paper's is on: `undefined` when not printing, `null` when the page had none.
    let screen: string | null | undefined;
    const before = (): void => {
      // A second beforeprint before its afterprint keeps the theme the screen had, never the paper's light.
      if (screen === undefined) screen = root.dataset['theme'] ?? null;
      root.dataset['theme'] = 'light';
      flushSync(() => {
        setPrinting(true);
      });
    };
    const after = (): void => {
      if (screen === undefined) return;
      if (screen === null) delete root.dataset['theme'];
      else root.dataset['theme'] = screen;
      screen = undefined;
      setPrinting(false);
    };
    window.addEventListener('beforeprint', before);
    window.addEventListener('afterprint', after);
    return (): void => {
      window.removeEventListener('beforeprint', before);
      window.removeEventListener('afterprint', after);
      after();
    };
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
      leaveDrill();
      navigate(href('project', { slug: workspace.slug, projectId }));
    },
    openItem: (projectId, itemId) => {
      leaveDrill();
      navigate(projectItemHref(workspace.slug, projectId, itemId));
    },
    openDrill: (next: Drill, count, trigger) => {
      if (!readDrillMark()) window.history.pushState({ ...readState(), [DRILL_MARK]: true }, '');
      // One side sheet at a time: a drill list takes the place of the week's changes.
      setChangesOpen(false);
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
    openTable: (focus, project) => {
      // From the drill list, the table takes the drill's step in the history: Back from the table returns to the dashboard,
      // never to a drill list that bounces back to the table.
      leaveDrill();
      onTable(focus, project);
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
    phone,
    printing,
    failed: query.isError && query.data === undefined,
    retry: () => {
      void query.refetch();
    },
    openExport: (format) => {
      setExporting(format);
    },
    review: state.review,
    week,
    openChanges: (trigger) => {
      if (drill !== null) closeDrill();
      changesTrigger.current = trigger;
      setChangesOpen(true);
    },
    table: table?.scope ?? null,
  };

  // The printout is the dashboard's (or the review's) whole length, its own content only: the document carries the mark the
  // print stylesheet reads (`data-print`) while the dashboard is on screen, so the menu's Print and the browser's own print
  // alike. The rules it switches on are print-only: the screen is untouched.
  useEffect(() => {
    if (tableShown) return;
    document.documentElement.dataset['print'] = 'dashboard';
    return (): void => {
      delete document.documentElement.dataset['print'];
    };
  }, [tableShown]);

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
    return [...counts].toSorted((a, b) => nameCollator.compare(nameOf(a[0]), nameOf(b[0])));
  }, [rows, nameOf]);
  const unled = useMemo(() => rows.filter((row) => row.leadId === null).length, [rows]);
  // One Type a template, whatever language its projects were made in, named in the reader's language; a name no shipped
  // template has is its own Type, as it was written.
  const typeName = useCallback((type: string): string => typeNameOf(t, type), [t]);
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
    <div
      data-d="fbar"
      role="group"
      aria-label={t('projects.dashboard.filters.label')}
      // On a phone the bar scrolls sideways, and a browser leaves a control already partly in it where it is: the one the
      // keyboard reaches is brought whole into view, its ring too (at once under reduced motion).
      onFocus={(event) => {
        const bar = event.currentTarget;
        const control = event.target;
        if (!(control instanceof HTMLElement) || !control.matches(':focus-visible')) return;
        const look = getComputedStyle(control);
        const ring = Math.max(
          0,
          parseFloat(look.outlineWidth) + parseFloat(look.outlineOffset) || 0,
        );
        const edge = bar.getBoundingClientRect();
        const box = control.getBoundingClientRect();
        const past =
          box.right + ring > edge.right
            ? box.right + ring - edge.right
            : box.left - ring < edge.left
              ? box.left - ring - edge.left
              : 0;
        if (past === 0) return;
        bar.scrollBy({ left: past, behavior: reducedMotion() ? 'auto' : 'smooth' });
      }}
    >
      <WorkMenu
        label={t('projects.dashboard.filters.leadMenu')}
        trigger={
          <WorkButton glyph="user" data-filter="lead">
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
        {/* After the people, the projects nobody leads (spec v1.7 §3), while there are some or they are the filter. */}
        {unled > 0 || state.lead === NO_LEAD ? (
          <WorkMenuChoice
            checked={state.lead === NO_LEAD}
            shortcut={String(unled)}
            onSelect={() => {
              setParams({ [PARAM.lead]: NO_LEAD });
            }}
          >
            {t('projects.overview.lead.none')}
          </WorkMenuChoice>
        ) : null}
      </WorkMenu>
      <WorkMenu
        label={t('projects.dashboard.filters.typeMenu')}
        trigger={
          <WorkButton glyph="folder" data-filter="type">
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
      {/* Dates shapes the dashboard's widgets, not the list of projects: the Table has none (spec v1.7 §3). */}
      {tableShown ? null : (
        <WorkMenu
          label={t('projects.dashboard.filters.datesMenu')}
          trigger={
            <WorkButton glyph="calendar">
              {t('projects.dashboard.filters.dates')}{' '}
              <span data-d="val">
                {t('projects.dashboard.filters.next', { count: state.range })}
              </span>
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
      )}
      {/* The health filter is no chip here (spec v1.7 §6): the legend's pressed row, the Table's tab and the head say it. */}
      {state.lead === null &&
      state.type === null &&
      filters.health === null &&
      new URLSearchParams(search).get(OVERDUE_PARAM) === null ? null : (
        <WorkButton
          tier="ghost"
          height="small"
          onClick={() => {
            setParams({
              [PARAM.lead]: null,
              [PARAM.type]: null,
              [PARAM.health]: null,
              [OVERDUE_PARAM]: null,
            });
          }}
        >
          {t('projects.dashboard.filters.clear')}
        </WorkButton>
      )}
      {/* View is pinned to the bar's end, so Lead, Type and View never move between the views. */}
      <span data-d="f-end">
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
                [OVERDUE_PARAM]: null,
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
      </span>
    </div>
  );

  const failed = context.failed;
  const pair = (left: boolean, right: boolean): { left: boolean; right: boolean } => ({
    left: left && !right,
    right: right && !left,
  });
  // A widget hidden from the dashboard leaves no hole: the other of its pair takes the whole row.
  // With the counts failed, This week holds one line: a compact card under Needs attention, never a 470px hole beside it.
  const firstPair = failed ? { left: true, right: true } : pair(shown('att'), shown('week'));
  const secondPair = pair(shown('burn'), shown('status'));
  // The calendar's column holds its tiles (not drawn when the counts failed) and Plan checks: with neither, no column.
  const stackShown = !failed || shown('plan');
  // A filter that keeps nothing (spec v1.7 §4): each nearer result counts what its view would then show, the Table's own list
  // (done included, With overdue items kept) or the head's count on the Dashboard.
  const shownWith = (other: DashboardFilters): number => {
    if (table === null) return headCounts(joined, other).shown;
    const params = new URLSearchParams(search);
    if (other.health === null) params.delete(PARAM.health);
    else params.set(PARAM.health, other.health);
    const kept = scoped(joined, { ...other, health: null }).map(({ row }) => row);
    return listedIn(kept, params.toString()).length;
  };
  const noMatch = noMatchOf(joined, filters, shownWith);
  // Every control of the card takes it away: the keyboard's place goes to the filter it named, else to the first filter.
  const focusFilter = (filter: 'lead' | 'type'): void => {
    requestAnimationFrame(() => {
      root.current?.querySelector<HTMLElement>(`[data-filter="${filter}"]`)?.focus();
    });
  };
  const clearAll = (): void => {
    setParams({
      [PARAM.lead]: null,
      [PARAM.type]: null,
      [PARAM.health]: null,
      [OVERDUE_PARAM]: null,
    });
    focusFilter('lead');
  };
  const noMatchCard =
    noMatch === null ? null : (
      <NoMatchCard
        noMatch={noMatch}
        where={table === null ? 'dashboard' : 'table'}
        filters={filters}
        leadName={(lead) =>
          lead === NO_LEAD || personOf(lead) !== undefined ? nameOf(lead) : null
        }
        onRemove={(filter: NoMatchFilter) => {
          setParams({ [PARAM[filter]]: null });
          focusFilter(filter === 'type' ? 'type' : 'lead');
        }}
        onClear={clearAll}
      />
    );
  let body: React.ReactNode;
  if (table !== null) {
    // The Table lists from the overview's rows alone: it never waits on the dashboard's counts (a Type waits in the screen).
    // When the Lead and Type keep nothing, the card takes the tabs' and the table's place (spec v1.7 §3); while a Type waits
    // on the counts, the screen's skeleton stays, never a card that gains its Type chip a moment later.
    const typeWaits = state.type !== null && query.data === undefined && !query.isError;
    body = noMatch?.place === 'whole' && !typeWaits ? noMatchCard : table.node;
  } else if (query.isPending) {
    body = <DashboardSkeleton />;
  } else if (noMatch?.place === 'whole') {
    // Never a page of widgets counting zeros.
    body = noMatchCard;
  } else if (state.review) {
    body = <WeeklyReview range={state.range} />;
  } else {
    body = (
      <>
        {query.isError ? (
          <div data-d="stale" role="alert">
            <Icon name="alert" />
            <span>
              {t(failed ? 'projects.dashboard.failed.banner' : 'projects.dashboard.error')}
            </span>
            <span data-d="spacer" />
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
        <div data-d="dgrid">
          {shown('health') ? <PortfolioHero /> : null}
          {/* The health alone keeps nothing: the hero stays, its legend undoes it, and the card takes everything under it. */}
          {noMatch?.place === 'underHero' ? (
            <div data-d="nomatch-cell">{noMatchCard}</div>
          ) : (
            <>
              {shown('att') ? <NeedsAttention full={firstPair.left} /> : null}
              {shown('week') ? <ThisWeek full={firstPair.right} /> : null}
              {shown('burn') ? (
                <BurnUpWidget
                  weeks={state.trend}
                  run={trendRun}
                  full={secondPair.left}
                  onWeeks={(weeks) => {
                    changeTrend(weeks);
                  }}
                />
              ) : null}
              {shown('status') ? (
                <div data-d={dd('w-stack solo', secondPair.right && 'wide')}>
                  <StatusWidget />
                </div>
              ) : null}
              {shown('due') ? <DueTimeline range={state.range} /> : null}
              {shown('heat') ? (
                <DueHeat
                  selected={drill?.drill.kind === 'due' ? drill.drill.due : null}
                  full={!stackShown}
                />
              ) : null}
              {stackShown ? (
                <div data-d={dd('w-stack solo', !shown('heat') && 'wide')}>
                  <HeatTiles />
                  {shown('plan') ? <PlanChecks /> : null}
                </div>
              ) : null}
              {shown('stage') ? <StageProgress /> : null}
              <ComingLater />
            </>
          )}
        </div>
      </>
    );
  }

  const { shown: shownProjects, all: allProjects } = headCounts(joined, filters);
  const named = [
    ...(state.lead === null
      ? []
      : state.lead === NO_LEAD
        ? [t('projects.dashboard.head.noLead')]
        : [t('projects.dashboard.head.byLead', { name: nameOf(state.lead) })]),
    ...(filters.type === null
      ? []
      : [t('projects.dashboard.head.byType', { type: typeName(filters.type) })]),
    ...(filters.health === null
      ? []
      : [
          t('projects.dashboard.head.byHealth', {
            health: healthWord(t, filters.health).toLocaleLowerCase(locale),
          }),
        ]),
  ];
  const weekFrom = shortDay(locale, since);
  const line = (
    <>
      <b>
        {named.length === 0
          ? t('projects.dashboard.head.count', { count: allProjects })
          : t('projects.dashboard.head.countOf', { shown: shownProjects, count: allProjects })}
      </b>
      {named.length === 0 ? null : `, ${named.join(', ')}`}.{' '}
      {/* Under a filter the week is said short, so the line keeps to one line and the page never moves under the pointer. */}
      <span data-d="long">
        {checkedAt === null
          ? t('projects.dashboard.head.weekNoTime', { date: weekFrom })
          : named.length > 0
            ? t('projects.dashboard.head.weekShort', { time: checkedAt })
            : t('projects.dashboard.head.week', { date: weekFrom, time: checkedAt })}
      </span>
      <span data-d="short">
        {checkedAt === null
          ? t('projects.dashboard.head.weekNoTime', { date: weekFrom })
          : t('projects.dashboard.head.weekShort', { time: checkedAt })}
      </span>
    </>
  );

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
        <ChangesSheet
          open={changesOpen}
          week={week}
          onClose={() => {
            setChangesOpen(false);
            changesTrigger.current?.focus();
          }}
        />
        <ChartTips root={root} />
        {exporting === null ? null : (
          <ExportDialog
            format={exporting}
            onClose={() => {
              setExporting(null);
            }}
          />
        )}
      </div>
      {/* A Type is known only from the counts: until they answer, the line names nothing rather than every project. */}
      {headLine === null
        ? null
        : createPortal(state.type !== null && query.isPending ? ' ' : line, headLine)}
      {/* The export says what the counts say: without them (loading, or failed) it is disabled, never a file of zeros; it stays
          in its place, so the head never reflows when they land (U1-H4). */}
      {headActions === null || state.review
        ? null
        : createPortal(
            <span data-d="icon-phone">
              <WorkButton
                glyph="copy"
                aria-label={t('projects.dashboard.export.button')}
                disabled={query.data === undefined}
                onClick={() => {
                  setExporting('csv');
                }}
              >
                <span>{t('projects.dashboard.export.button')}</span>
              </WorkButton>
            </span>,
            headActions,
          )}
    </DashboardProvider>
  );
};

/** The history entry's mark that a drill list is open on it. */
const DRILL_MARK = 'dashboardDrill';
const readState = (): Record<string, unknown> => {
  const value: unknown = window.history.state;
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : {};
};
const readDrillMark = (): boolean => readState()[DRILL_MARK] === true;
const withoutDrillMark = (): Record<string, unknown> =>
  Object.fromEntries(Object.entries(readState()).filter(([key]) => key !== DRILL_MARK));
/** Going on from the drill list: its step in the history is the one gone on from, never one to step back over. */
const leaveDrill = (): void => {
  if (readDrillMark()) window.history.replaceState(withoutDrillMark(), '');
};

export default OverviewDashboard;
