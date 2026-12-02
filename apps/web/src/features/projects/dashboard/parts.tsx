/**
 * What the dashboard's widgets share (approved design v1.5): their frame and head with its menu, the "Not tracked yet" state, a
 * count that counts up once with the load moment, the reader's day and names, and the context every widget reads its filters,
 * its people and its one load moment from.
 */
import { Fragment, createContext, useContext, useEffect, useRef, useState } from 'react';
import type { OverviewRow, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Translate } from '../../../i18n/types';
import { HealthGlyph, type HealthShape } from '../parts/pill';
import { WorkGlyph, type WorkGlyphName } from '../parts/work-glyph';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { WorkMenu, WorkMenuItem, WorkMenuSeparator } from '../parts/work-menu';
import type { DashboardFilters, DashRow, HealthFilter } from './model';
import type { Drill } from './queries';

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
  readonly openTable: (focus?: 'overdue') => void;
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

/**
 * A number that counts up from zero once, with the load moment, ease-out over 600ms; at once under reduced motion, and never
 * again on a filter, since a count that moves on every click reads as a change (spec v1.5 §5).
 */
const useCountUp = (target: number, run: boolean): number => {
  // Under the load moment the first frame is already zero, so the count never shows its end before it starts.
  const [shown, setShown] = useState(() => (run && !reducedMotion() ? 0 : target));
  const ran = useRef(false);
  useEffect(() => {
    if (!run || ran.current || reducedMotion() || typeof requestAnimationFrame !== 'function') {
      setShown(target);
      return;
    }
    ran.current = true;
    const start = performance.now();
    let frame = 0;
    const step = (now: number): void => {
      // A frame's time can be a moment before the effect ran: never count below zero.
      const k = Math.min(1, Math.max(0, (now - start) / COUNT_MS));
      setShown(Math.round(target * (1 - (1 - k) ** 3)));
      if (k < 1) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return (): void => {
      cancelAnimationFrame(frame);
    };
  }, [target, run]);
  return shown;
};

export const CountUp = ({ value }: { readonly value: number }): React.JSX.Element => {
  const { anim } = useDashboard();
  const { format } = useI18n();
  return <>{format.number(useCountUp(value, anim))}</>;
};

/** What each widget's menu says its numbers come from, in one sentence. */
export type WidgetId =
  | 'week'
  | 'att'
  | 'health'
  | 'chg'
  | 'blk'
  | 'burn'
  | 'status'
  | 'due'
  | 'heat'
  | 'plan'
  | 'load'
  | 'act'
  | 'stage';

const SOURCE: Readonly<Record<WidgetId, (t: Translate) => string>> = {
  week: (t) => t('projects.dashboard.source.week'),
  att: (t) => t('projects.dashboard.source.att'),
  health: (t) => t('projects.dashboard.source.health'),
  chg: (t) => t('projects.dashboard.source.chg'),
  blk: (t) => t('projects.dashboard.source.blk'),
  burn: (t) => t('projects.dashboard.source.burn'),
  status: (t) => t('projects.dashboard.source.status'),
  due: (t) => t('projects.dashboard.source.due'),
  heat: (t) => t('projects.dashboard.source.heat'),
  plan: (t) => t('projects.dashboard.source.plan'),
  load: (t) => t('projects.dashboard.source.load'),
  act: (t) => t('projects.dashboard.source.act'),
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
  return (
    <>
      <div data-d="w-h">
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

/** A widget's frame: its id for the spotlight and a link, its width in the grid. */
export const Widget = ({
  id,
  span,
  className,
  children,
}: {
  readonly id: WidgetId;
  readonly span?: 's8' | 's7' | 's5';
  readonly className?: string;
  readonly children: React.ReactNode;
}): React.JSX.Element => {
  const { spot } = useDashboard();
  return (
    <section
      id={`w-${id}`}
      data-d={dd('w', span, `wid-${id}`, spot === id && 'spot')}
      aria-labelledby={`h-${id}`}
      // Focusable by script only, so a click that points at it moves the keyboard's place there too.
      tabIndex={-1}
      className={className}
    >
      {children}
    </section>
  );
};

/** The ghost lines' lengths under a widget not tracked yet: they carry no numbers. */
const GHOST_LINES = ['72%', '54%', '63%'] as const;

/**
 * "Not tracked yet" (spec v1.5 §3, 11): a widget whose data arrives in a later milestone says what brings it, in one sentence,
 * over ghost lines that carry no numbers. Never empty, never guessed.
 */
export const NotTracked = ({
  id,
  title,
  milestone,
  body,
  span,
}: {
  readonly id: WidgetId;
  readonly title: string;
  readonly milestone: 'G2' | 'G3' | 'G4';
  readonly body: string;
  readonly span?: 's7';
}): React.JSX.Element => {
  const { t } = useI18n();
  const [about, setAbout] = useState(false);
  return (
    <Widget id={id} {...(span === undefined ? {} : { span })}>
      <WidgetHead id={id} title={title} />
      <div data-d="nt">
        <span data-d="art">
          <WorkGlyph name="clock" />
        </span>
        <div>
          <h3>
            {t('projects.dashboard.notTracked')}
            <span data-d="ms">{milestone}</span>
          </h3>
          <p>{body}</p>
          <WorkButton
            height="small"
            glyph="signal"
            aria-expanded={about}
            onClick={() => {
              setAbout((open) => !open);
            }}
          >
            {t('projects.dashboard.whatItNeeds')}
          </WorkButton>
          {about ? <p data-d="nt-needs">{t('projects.dashboard.needs', { milestone })}</p> : null}
        </div>
      </div>
      <div data-d="nt-ghost" aria-hidden="true">
        {GHOST_LINES.map((width) => (
          <span key={width} style={{ width }} />
        ))}
      </div>
    </Widget>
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

/** Stand-ins for the parts of a sentence drawn as elements: the words around them are the language's own order. */
export const MARK = {
  project: '\u0001project\u0001',
  stage: '\u0001stage\u0001',
  person: '\u0001person\u0001',
} as const;

/** A translated sentence with some of its parts drawn as elements (`MARK`), in the order the language puts them. */
export const rich = (
  text: string,
  parts: Readonly<Record<string, React.ReactNode>>,
): React.ReactNode[] =>
  text
    .split(/(\u0001\w+\u0001)/)
    .filter((piece) => piece !== '')
    .map((piece, index) => <Fragment key={index}>{parts[piece] ?? piece}</Fragment>);
