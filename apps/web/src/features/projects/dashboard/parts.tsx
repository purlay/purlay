/**
 * What the dashboard's widgets share (approved design v1.6): their frame and head with its menu, the one "Coming later" line, a
 * widget's own error, a count that counts up once with the load moment and rolls from its old value on a filter, the reader's
 * day and names, and the context every widget reads its filters, its people and its one load moment from.
 */
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { OverviewRow, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { HealthGlyph, type HealthShape } from '../parts/pill';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkMenu, WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import type { DashboardFilters, DashRow, HealthFilter } from './model';
import type { Drill } from './queries';
import type { RecordedWeek } from './recorded-week';

export interface DashboardContextValue {
  readonly today: string;
  readonly since: string;
  readonly filters: DashboardFilters;
  readonly setHealth: (health: HealthFilter | null) => void;
  /** The load moment: draw-ins run while it is on (first loaded render, a range change). */
  readonly anim: boolean;
  readonly rows: readonly DashRow[];
  readonly nameOf: (userId: string | null) => string;
  readonly personOf: (userId: string | null) => User | undefined;
  readonly openProject: (projectId: string) => void;
  readonly openItem: (projectId: string, itemId: string) => void;
  readonly openDrill: (drill: Drill, count: number, trigger: HTMLElement) => void;
  readonly spotlight: (widget: string) => void;
  /** To the table; `overdue`: on its "With overdue items" filter. */
  /** To the Table, in the same filters; `overdue` on With overdue items; `project` its row marked. */
  readonly openTable: (focus?: 'overdue', project?: string) => void;
  readonly startReview: () => void;
  /** Hides a widget, with an Undo: `title` is said in the toast. */
  readonly hide: (widget: string, title: string) => void;
  readonly copyLink: (widget: string) => void;
  /** The weekly review's notes and what was discussed, kept on this device for the week. */
  readonly notes: Readonly<Record<string, string>>;
  readonly discussed: ReadonlySet<string>;
  readonly setNote: (projectId: string, note: string) => void;
  readonly toggleDiscussed: (projectId: string) => void;
  readonly range: number;
  /** The widget a click points at, outlined for a moment. */
  readonly spot: string | null;
  /** The dashboard is phone width (its container at most 600px): lists show fewer rows (spec v1.6 §1.11). */
  readonly phone: boolean;
  /** The page is being printed: every list shows all of its rows (spec v1.6 §3, Print: "every widget expanded"). */
  readonly printing: boolean;
  /**
   * The dashboard's counts could not be read: every widget that needs them says so and shows no number; what the overview's
   * rows alone answer (health, the reasons) stays.
   */
  readonly failed: boolean;
  readonly retry: () => void;
  /** The week's recorded changes under the Lead and Type filters (D-375), and the sheet that lists them all. */
  readonly week: RecordedWeek;
  readonly openChanges: (trigger: HTMLElement) => void;
  /** The Weekly review is on: what is exported is the review's, titled so, with the meeting's columns. */
  readonly review: boolean;
  /** Opens the Export dialog on a format (the head's Export, the Weekly review's buttons). */
  readonly openExport: (format: 'csv' | 'md' | 'copy' | 'print') => void;
  /** The Table is shown: what it lists, in its order, and whether With overdue items narrows it; null on the Dashboard. */
  readonly table: TableScope | null;
}

/** What the Table lists, for its export (spec v1.7 §3): the projects' ids in the table's order, folded groups included. */
export interface TableScope {
  readonly order: readonly string[];
  readonly overdue: boolean;
}

const DashboardContext = createContext<DashboardContextValue | null>(null);
export const DashboardProvider = DashboardContext.Provider;

export const useDashboard = (): DashboardContextValue => {
  const value = useContext(DashboardContext);
  if (value === null) throw new Error('a dashboard widget outside the dashboard');
  return value;
};

/** The names of a part (`data-d`), the truthy ones, space separated: the stylesheet matches each with `~=`. */
export const dd = (...names: readonly (string | false | null | undefined)[]): string =>
  names.filter((name): name is string => typeof name === 'string' && name !== '').join(' ');

/** A row's health as its glyph draws it: a project with no work yet is a faint ring. */
export const shapeOf = (row: OverviewRow): HealthShape =>
  row.totalItems === 0 && row.health !== 'done' && row.reason === null ? 'empty' : row.health;

export const Glyph = ({ health }: { readonly health: HealthShape }): React.JSX.Element => (
  <HealthGlyph health={health} size="sm" />
);

const reducedMotion = (): boolean =>
  typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

const COUNT_MS = 600;
/** How long a number rolls from its old value to its new one when a filter changes it (spec v1.6 §1.7). */
const ROLL_MS = 420;

/**
 * A number that counts up from zero once, with the load moment, ease-out over 600ms; at once under reduced motion. With `roll`,
 * a later change (a filter) rolls it from the value on screen to the new one in 420ms; without, it is drawn at once, since a
 * count that moves on every click reads as a change (spec v1.5 §5).
 */
const useCountUp = (target: number, run: boolean, roll: boolean): number => {
  // Under the load moment the first frame is already zero, so the count never shows its end before it starts.
  const [shown, setShown] = useState(() => (run && !reducedMotion() ? 0 : target));
  const ran = useRef(false);
  const onScreen = useRef(shown);
  onScreen.current = shown;
  useEffect(() => {
    const first = run && !ran.current;
    const from = first ? 0 : onScreen.current;
    if (
      (!first && (!roll || from === target)) ||
      reducedMotion() ||
      typeof requestAnimationFrame !== 'function'
    ) {
      ran.current ||= run;
      setShown(target);
      return;
    }
    ran.current = true;
    const length = first ? COUNT_MS : ROLL_MS;
    const start = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      // A frame's time can be a moment before the effect ran: never count below zero.
      const k = Math.min(1, Math.max(0, (now - start) / length));
      setShown(Math.max(0, Math.round(from + (target - from) * (1 - (1 - k) ** 3))));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [target, run, roll]);
  return shown;
};

export const CountUp = ({
  value,
  roll = false,
}: {
  readonly value: number;
  readonly roll?: boolean;
}): React.JSX.Element => {
  const { anim } = useDashboard();
  const { format } = useI18n();
  return <>{format.number(useCountUp(value, anim, roll))}</>;
};

/** What each widget's menu says its numbers come from, in one sentence. */
export type WidgetId =
  | 'week'
  | 'att'
  | 'health'
  | 'chg'
  | 'burn'
  | 'status'
  | 'due'
  | 'heat'
  | 'plan'
  | 'blocked'
  | 'stage';

const SOURCE: Readonly<Record<WidgetId, (t: Translate) => string>> = {
  week: (t) => t('projects.dashboard.source.week'),
  att: (t) => t('projects.dashboard.source.att'),
  health: (t) => t('projects.dashboard.source.health'),
  chg: (t) => t('projects.dashboard.source.chg'),
  burn: (t) => t('projects.dashboard.source.burn'),
  status: (t) => t('projects.dashboard.source.status'),
  due: (t) => t('projects.dashboard.source.due'),
  heat: (t) => t('projects.dashboard.source.heat'),
  plan: (t) => t('projects.dashboard.source.plan'),
  blocked: (t) => t('projects.dashboard.source.blocked'),
  stage: (t) => t('projects.dashboard.source.stage'),
};

/** A widget's head: its title and line, its own actions, and its menu (open in the table, copy a link, where from, hide). */
export const WidgetHead = ({
  id,
  title,
  sub,
  actions,
}: {
  readonly id: WidgetId;
  readonly title: string;
  readonly sub?: string;
  readonly actions?: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { openTable, copyLink, hide } = useDashboard();
  const [about, setAbout] = useState(false);
  const head = useRef<HTMLDivElement>(null);
  const wrap = useSubWrap(head, sub);
  return (
    <>
      <div ref={head} data-d={dd('w-h', wrap && 'sub-wrap')}>
        <h2 id={`h-${id}`}>{title}</h2>
        {sub === undefined ? null : <span data-d="w-sub">{sub}</span>}
        <div data-d="w-act">
          {actions}
          <WorkMenu
            align="end"
            label={t('projects.dashboard.widget.menu', { title })}
            trigger={
              <WorkIconButton
                glyph="more"
                size="sm"
                // Last in the widget's actions: its press area reaches out to the card's edge, not onto the action before it.
                press="trail"
                label={t('projects.dashboard.widget.menu', { title })}
              />
            }
          >
            <WorkMenuItem
              glyph="list"
              onSelect={() => {
                openTable();
              }}
            >
              {t('projects.dashboard.widget.table')}
            </WorkMenuItem>
            <WorkMenuItem
              glyph="link"
              onSelect={() => {
                copyLink(id);
              }}
            >
              {t('projects.dashboard.widget.link')}
            </WorkMenuItem>
            <WorkMenuItem
              glyph="info"
              onSelect={() => {
                setAbout((open) => !open);
              }}
            >
              {t('projects.dashboard.widget.about')}
            </WorkMenuItem>
            <WorkMenuSeparator />
            <WorkMenuItem
              glyph="eye-off"
              onSelect={() => {
                hide(id, title);
              }}
            >
              {t('projects.dashboard.widget.hide')}
            </WorkMenuItem>
          </WorkMenu>
        </div>
      </div>
      {about ? (
        <p data-d="feed-nt" role="note">
          <WorkGlyph name="info" size="xs" />
          <span>{SOURCE[id](t)}</span>
        </p>
      ) : null}
    </>
  );
};

/**
 * Whether a head's line goes under its title (U1-M2): beside the title it is ellipsized where the card is narrow, which once cut
 * "210 open" to "2…"; a count is never cut, so a line that does not fit beside the title and the actions takes its own line.
 * Read before paint and again whenever the head's width changes.
 */
const useSubWrap = (
  head: React.RefObject<HTMLDivElement | null>,
  sub: string | undefined,
): boolean => {
  const [wrap, setWrap] = useState(false);
  useLayoutEffect(() => {
    const node = head.current;
    if (node === null || sub === undefined) return;
    const measure = (): void => {
      const line = node.querySelector<HTMLElement>('[data-d~="w-sub"]');
      const title = node.querySelector<HTMLElement>('h2');
      const actions = node.querySelector<HTMLElement>('[data-d~="w-act"]');
      if (line === null || title === null) return;
      if (!node.dataset['d']?.split(' ').includes('sub-wrap')) {
        if (line.scrollWidth > line.clientWidth + 1) setWrap(true);
        return;
      }
      // On its own line: back beside the title once the line, unbroken, fits between the title and the actions.
      const text = document.createRange();
      text.selectNodeContents(line);
      const gap = Number.parseFloat(getComputedStyle(node).columnGap) || 0;
      const need =
        title.offsetWidth +
        text.getBoundingClientRect().width +
        (actions?.offsetWidth ?? 0) +
        2 * gap;
      if (text.getClientRects().length <= 1 && need <= node.clientWidth) setWrap(false);
    };
    measure();
    if (typeof ResizeObserver !== 'function') return;
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return (): void => {
      observer.disconnect();
    };
  }, [head, sub]);
  return sub !== undefined && wrap;
};

/** A widget's frame: its id for the spotlight and a link, its width in the grid. */
export const Widget = ({
  id,
  span,
  className,
  part,
  mini = false,
  children,
}: {
  readonly id: WidgetId;
  readonly span?: 's8' | 's4' | undefined;
  readonly className?: string;
  /** Its own part name for the stylesheet (`hero`, `att-w`, `wk-w`). */
  readonly part?: string;
  /** A widget that only says its numbers failed: a compact card (spec v1.6 "w-mini"). */
  readonly mini?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { spot } = useDashboard();
  return (
    <section
      id={`w-${id}`}
      data-d={dd('w', span, part, `wid-${id}`, mini && 'w-mini', spot === id && 'spot')}
      aria-labelledby={`h-${id}`}
      // Focusable by script only, so a click that points at it moves the keyboard's place there too.
      tabIndex={-1}
      className={className}
    >
      {children}
    </section>
  );
};

/**
 * What is not tracked yet, said once in one slim line instead of a card each (spec v1.6 §1.3): blocked items (G2), workload
 * (G3) and the activity feed (G4). "What each needs" says it in one more sentence.
 */
export const ComingLater = (): React.JSX.Element => {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  return (
    <div id="w-later" data-d="later" role="note">
      <WorkGlyph name="clock" size="sm" />
      <span>
        <b>{t('projects.dashboard.later.title')}</b> {t('projects.dashboard.later.body')}
        {open ? <span data-d="later-needs">{t('projects.dashboard.later.needs')}</span> : null}
      </span>
      <button
        type="button"
        data-d="link"
        aria-expanded={open}
        onClick={() => {
          setOpen((was) => !was);
        }}
      >
        {t('projects.dashboard.later.what')}
      </button>
    </div>
  );
};

/** A widget's own error (spec v1.6 §1.13): what failed in one sentence and Retry, never a zero standing in for a number. */
export const LocalError = ({ text }: { readonly text: string }): React.JSX.Element => {
  const { t } = useI18n();
  const { retry } = useDashboard();
  return (
    <div data-d="lerr" role="status">
      <WorkGlyph name="alert" size="sm" />
      <span>{text}</span>
      <span data-d="spacer" />
      <WorkButton height="small" press="grown" glyph="refresh" onClick={retry}>
        {t('common.retry')}
      </WorkButton>
    </div>
  );
};

/** A small glyph, the dashboard's 12px. */
export const Icon = ({
  name,
  className,
}: {
  readonly name: WorkGlyphName;
  readonly className?: string;
}): React.JSX.Element => (
  <WorkGlyph name={name} size="xs" {...(className === undefined ? {} : { className })} />
);
