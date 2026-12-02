/**
 * The Overview's table (design §6.5): which projects need the meeting, and why, at a glance. One row a project in the server's
 * order (late by most days over first, then at risk and on track by the soonest date, then done), grouped by health, each
 * saying in words how it is going, the date that set it, its stage, its lead, its open items and the reason the health
 * function gave. The four health counts above it are its filters, kept in the address; each group opens and closes from its heading, and
 * Done is folded until asked for.
 *
 * - **A row opens its project** (D-366): its name is the link, and Enter or a click on the row follows it. The arrows, Home and
 *   End walk the rows, and the reason is always in view, so nothing needs opening to read it.
 * - **One table at every width**: on a phone the date, stage, lead, open items and reason drop into the row's second line, so
 *   nothing is on a second screen and a screen reader reads the same cells.
 * - **Colour never carries the meaning alone**: the health is a glyph with its word, and the days are words.
 *
 * A chunk of its own: only the Overview with projects in use asks for it.
 */
import { useEffect, useId, useRef, useState } from 'react';
import type { OverviewRow, User } from '@purlay/types';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { PROJECT_PARAM } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { HEALTH_WORD, type Health } from './health';
import {
  dueWords,
  healthWords,
  noWorkWord,
  reasonIsQuiet,
  reasonWords,
  shortDay,
} from './health-words';
import { useDensity } from './parts/density';
import { DensitySwitch } from './parts/density-switch';
import { WorkIconButton } from './parts/work-button';
import { WorkMenu, WorkMenuCheck, WorkMenuLabel } from './parts/work-menu';
import { readStored, writeStored } from './dashboard/stored';
import { percentOf } from './dashboard/days';
import { useSession } from '../session/session';
import { Face } from './parts/face';
import { HEALTH_HUE, HealthPill } from './parts/health-pill';
import { HealthGlyph, Pill } from './parts/pill';
import { useProjectOverview } from './overview-query';
import { knownPeople } from './projects-api';
import { WorkGlyph } from './parts/work-glyph';
import { useToday } from './today';

const HEALTH_PARAM = 'health';
/** The "With overdue items" filter (spec v1.5 §6), where the dashboard's Overdue tile lands. */
const OVERDUE_PARAM = 'overdue';

/** Whether the address asks for the projects with overdue items only. */
const overdueIn = (search: string): boolean =>
  new URLSearchParams(search).get(OVERDUE_PARAM) === '1';

/**
 * The table's groups: the four healths, and the projects with no work yet apart from them, after On track. A project with
 * nothing to do is not on track, though the health function calls it so: it is neither counted under On track nor filtered
 * by it (G0 minor 13), and its own pill already says "No items yet".
 */
type Group = Health | 'empty';
const GROUPS: readonly Group[] = ['late', 'at_risk', 'on_track', 'empty', 'done'];
const groupOf = (row: OverviewRow): Group => (noWorkWord(row) === null ? row.health : 'empty');

/** The group an address filters by (a health, or `empty` for no work yet), or null for all of them; anything else is all. */
export const healthIn = (search: string): Group | null => {
  const named = new URLSearchParams(search).get(HEALTH_PARAM);
  return GROUPS.find((group) => group === named) ?? null;
};

/** The lead's face and name (the name dropped below 1360px, as the design does); nobody, or a former member, said as that. */
const Lead = ({
  leadId,
  people,
}: {
  readonly leadId: string | null;
  readonly people: readonly User[] | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (leadId === null) {
    return <span className="text-ink-tertiary">{t('projects.overview.lead.none')}</span>;
  }
  // While the members load, a former member is not yet known to be one.
  if (people === undefined) return <span className="text-ink-tertiary">…</span>;
  const lead = people.find((user) => user.id === leadId);
  if (lead === undefined) {
    return <span className="text-ink-tertiary">{t('projects.overview.lead.former')}</span>;
  }
  // The face says who to a screen reader at every width; the name beside it is what is seen, dropped below 1360px.
  return (
    <span className="inline-flex min-w-0 items-center gap-2 text-ink">
      <Face name={lead.displayName} username={lead.username} label={lead.displayName} />
      <span aria-hidden="true" className="min-w-0 truncate max-desk:hidden">
        {lead.displayName}
      </span>
    </span>
  );
};

/** The rows of the table in the Tab order's reach: the project rows, in the order they are drawn. */
const rowsIn = (table: HTMLTableElement | null): HTMLElement[] =>
  Array.from(table?.querySelectorAll<HTMLElement>('[data-project-row]') ?? []);

const KEY_STEP: Readonly<Record<string, (at: number, last: number) => number>> = {
  ArrowDown: (at, last) => Math.min(at + 1, last),
  ArrowUp: (at) => Math.max(at - 1, 0),
  Home: () => 0,
  End: (_at, last) => last,
};

/** The line under a project's name: its current stage, or that its stages are closed, or that it has none yet. */
const stageLine = (t: ReturnType<typeof useI18n>['t'], row: OverviewRow): string => {
  if (row.stage !== null) return t('projects.overview.stageLine', { stage: row.stage });
  return t(row.health === 'done' ? 'projects.overview.stagesClosed' : 'projects.overview.noStages');
};

/** The share of a project's work done, whole percent; nothing to do is nothing done. */
const shareOf = (row: OverviewRow): number =>
  row.totalItems === 0 ? 0 : Math.round((row.doneItems / row.totalItems) * 100);

const ProjectRow = ({
  row,
  people,
  columns,
  tabStop,
  opened,
  onFocusRow,
}: {
  readonly row: OverviewRow;
  readonly people: readonly User[] | undefined;
  readonly columns: readonly ColumnKey[];
  readonly tabStop: boolean;
  readonly opened: boolean;
  readonly onFocusRow: () => void;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const today = useToday();
  const density = useDensity();
  const compact = density === 'compact';
  const reason = reasonWords(t, locale, row);
  const reasonId = useId();
  const due = row.dueOn === null ? null : shortDay(locale, row.dueOn);
  const dueLine = dueWords(t, row, today);
  const overdue = row.health !== 'done' && row.dueOn !== null && row.dueOn < today;
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const to = href('project', { slug: workspace.slug, projectId: row.projectId });
  const cell = cn(
    'border-b-hairline border-table-divider px-3 align-middle',
    compact ? 'h-row-overview-compact py-1-5' : 'h-row-overview py-3',
  );
  const share = shareOf(row);
  const words = healthWords(t, locale, row);
  const plainHealth = words === t(HEALTH_WORD[row.health]);
  const cells: Readonly<Record<ColumnKey, React.ReactNode>> = {
    progress: (
      <div className="tabular-nums">
        <span
          className="block h-1 w-full overflow-hidden rounded-bar bg-progress-track"
          aria-hidden="true"
        >
          <span
            className="block h-full rounded-bar bg-ink-tertiary"
            style={{ width: `${String(share)}%` }}
          />
        </span>
        <span className="mt-1-5 flex items-baseline justify-between gap-2 text-fine-loose text-ink-tertiary">
          <span className="truncate">
            {row.totalItems === 0
              ? t('projects.overview.noItems')
              : t('projects.overview.progress', {
                  done: format.number(row.doneItems),
                  count: row.totalItems,
                })}
          </span>
          {row.totalItems === 0 ? null : (
            <span className="font-medium text-ink-secondary">{percentOf(format, share / 100)}</span>
          )}
        </span>
      </div>
    ),
    why: (
      // Compact rows are one line: the health's words, then the reason running on beside them to an ellipsis.
      <div className={cn('min-w-0', compact && 'flex items-baseline gap-2')}>
        {/* Its health in words to a screen reader, as the group's heading says it to the eye: never the colour alone. */}
        <VisuallyHidden>{`${t(groupOf(row) === 'empty' ? 'projects.overview.group.noWork' : HEALTH_WORD[row.health])}: `}</VisuallyHidden>
        {/* The health's own word is the group's heading: a row says only what its heading does not (its days, its items). */}
        {plainHealth ? null : (
          <span
            className={cn(
              'flex min-w-0 items-center gap-1-5 text-note font-medium text-ink',
              compact && 'shrink-0 self-center',
            )}
          >
            <HealthGlyph health={noWorkWord(row) === null ? row.health : 'empty'} size="sm" />
            <span className="truncate">{words}</span>
          </span>
        )}
        {/*
          The reason is what the screen is for: under the health's words, the whole of it while the row has the keyboard's
          focus, as the row's description to a screen reader, and as its tooltip to a pointer.
        */}
        <span
          id={reasonId}
          title={reason}
          className={cn(
            'text-note group-focus-visible:line-clamp-none',
            !plainHealth && !compact && 'mt-0-5',
            compact ? 'min-w-0 truncate group-focus-visible:whitespace-normal' : 'line-clamp-2',
            reasonIsQuiet(row) ? 'text-ink-tertiary' : 'text-ink-secondary',
          )}
        >
          {reason}
        </span>
      </div>
    ),
    lead: <Lead leadId={row.leadId} people={people} />,
    due: (
      <div
        className={cn('whitespace-nowrap tabular-nums', overdue ? 'text-pill-red-ink' : 'text-ink')}
      >
        {due ?? <span className="text-ink-tertiary">—</span>}
        {dueLine === null || compact ? null : (
          <small
            className={cn(
              'block text-fine-loose',
              overdue ? 'text-pill-red-ink' : 'text-ink-tertiary',
            )}
          >
            {dueLine}
          </small>
        )}
      </div>
    ),
    open: (
      <div className="tabular-nums text-ink">
        {format.number(row.openItems)}
        {compact ? null : row.overdueItems > 0 ? (
          <small className="block text-fine-loose font-medium text-pill-red-ink">
            {t('projects.overview.overdue', { count: row.overdueItems })}
          </small>
        ) : row.openItems === 0 ? (
          <small className="block text-fine-loose text-ink-tertiary">
            {t('projects.overview.noItems')}
          </small>
        ) : null}
      </div>
    ),
  };
  return (
    <tr
      data-project-row=""
      tabIndex={tabStop ? 0 : -1}
      aria-current={opened ? 'true' : undefined}
      aria-describedby={columns.includes('why') ? reasonId : undefined}
      onFocus={onFocusRow}
      onClick={(event) => {
        if (event.target instanceof Element && event.target.closest('a') !== null) return;
        navigate(to);
      }}
      onKeyDown={(event) => {
        if (event.key !== 'Enter' || event.target !== event.currentTarget) return;
        event.preventDefault();
        navigate(to);
      }}
      className={cn(
        'group cursor-pointer transition-colors duration-hover ease-standard hover:bg-table-hover focus-visible:-outline-offset-focus',
        opened && 'bg-table-selected hover:bg-table-selected-hover',
      )}
    >
      <td className={cell}>
        <Link
          to="project"
          params={{ slug: workspace.slug, projectId: row.projectId }}
          tabIndex={-1}
          data-project-name=""
          // The name flies to its place in the dashboard and back (the Overview's switch, View Transitions).
          style={{ viewTransitionName: `vt-${row.projectId}` }}
          className={cn('text-row font-medium text-ink', compact ? 'line-clamp-1' : 'line-clamp-2')}
        >
          {row.name}
        </Link>
        {compact ? null : (
          <div className="mt-0-5 truncate text-meta-loose text-ink-tertiary">
            {stageLine(t, row)}
          </div>
        )}
      </td>
      {columns.map((key) => (
        <td key={key} className={cell}>
          {cells[key]}
        </td>
      ))}
    </tr>
  );
};

/** A project on a phone (approved design ≤720): its name and health, the reason, then its due date, lead and open items. */
const ProjectCard = ({
  row,
  people,
}: {
  readonly row: OverviewRow;
  readonly people: readonly User[] | undefined;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const lead = row.leadId === null ? undefined : people?.find((user) => user.id === row.leadId);
  const reason = reasonWords(t, locale, row);
  return (
    <Link
      to="project"
      params={{ slug: workspace.slug, projectId: row.projectId }}
      data-project-card=""
      className="group block w-full border-b-hairline border-table-divider py-3-5 text-left first:border-t-hairline"
    >
      <span className="flex items-start gap-3">
        <span className="line-clamp-2 min-w-0 flex-1 text-row font-medium text-ink">
          {row.name}
        </span>
        <HealthPill row={row} small />
      </span>
      <span
        className={cn(
          'mt-2 line-clamp-2 text-note group-focus-visible:line-clamp-none',
          reasonIsQuiet(row) ? 'text-ink-tertiary' : 'text-ink-secondary',
        )}
      >
        {reason}
      </span>
      <span className="mt-2-5 flex flex-wrap items-center gap-4 text-meta-loose text-ink-tertiary tabular-nums">
        {row.dueOn === null ? null : (
          <span>{t('projects.overview.cardDue', { date: shortDay(locale, row.dueOn) })}</span>
        )}
        {lead === undefined ? null : (
          <span className="inline-flex min-w-0 items-center gap-2 text-ink">
            <Face name={lead.displayName} username={lead.username} size="sm" />
            <span className="truncate">{lead.displayName}</span>
          </span>
        )}
        <span>
          {t('projects.overview.cardOpen', { count: row.openItems })}
          {row.overdueItems > 0 ? (
            <span className="font-medium text-pill-red-ink">
              {` · ${t('projects.overview.overdue', { count: row.overdueItems })}`}
            </span>
          ) : null}
        </span>
      </span>
    </Link>
  );
};

/** The table's columns after the project's, in their order: those a person may show or hide (owner, 2026-12-02). */
type ColumnKey = 'progress' | 'why' | 'lead' | 'due' | 'open';
const COLUMNS: readonly {
  readonly key: ColumnKey;
  readonly label:
    | 'projects.overview.column.progress'
    | 'projects.overview.column.healthWhy'
    | 'projects.overview.column.lead'
    | 'projects.overview.column.due'
    | 'projects.overview.column.open';
  readonly className: string;
}[] = [
  { key: 'progress', label: 'projects.overview.column.progress', className: 'w-col-progress' },
  { key: 'why', label: 'projects.overview.column.healthWhy', className: '' },
  {
    key: 'lead',
    label: 'projects.overview.column.lead',
    // Its header may take two lines where the column draws only the face.
    className: 'w-col-lead max-desk:w-col-lead-narrow max-desk:whitespace-normal',
  },
  { key: 'due', label: 'projects.overview.column.due', className: 'w-col-due' },
  { key: 'open', label: 'projects.overview.column.open', className: 'w-col-open' },
];
/** What the table shows before a person chooses: the overview's four questions, open items one click away. */
const DEFAULT_COLUMNS: readonly ColumnKey[] = ['progress', 'why', 'lead', 'due'];
const columnsKey = (userId: string): string => `purlay.projects.overview.columns.${userId}`;

/** The columns a person chose, kept for them on this device; anything stored that is not a column is let go. */
const useColumns = (): readonly [
  readonly ColumnKey[],
  (key: ColumnKey, shown: boolean) => void,
] => {
  const { user } = useSession();
  const [shown, setShown] = useState<readonly ColumnKey[]>(() => {
    const stored = readStored<unknown>(columnsKey(user.id), null);
    if (!Array.isArray(stored)) return DEFAULT_COLUMNS;
    return COLUMNS.map((column) => column.key).filter((key) => stored.includes(key));
  });
  const set = (key: ColumnKey, on: boolean): void => {
    const next = COLUMNS.map((column) => column.key).filter((each) =>
      each === key ? on : shown.includes(each),
    );
    setShown(next);
    writeStored(columnsKey(user.id), next);
  };
  return [shown, set];
};

/** The column menu: each column a box to show or hide it; the project's name is always there. */
const ColumnMenu = ({
  shown,
  onChange,
}: {
  readonly shown: readonly ColumnKey[];
  readonly onChange: (key: ColumnKey, on: boolean) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <WorkMenu
      align="end"
      label={t('projects.overview.columns.menu')}
      trigger={<WorkIconButton glyph="board" label={t('projects.overview.columns.button')} />}
    >
      <WorkMenuLabel>{t('projects.overview.columns.menu')}</WorkMenuLabel>
      {COLUMNS.map((column) => (
        <WorkMenuCheck
          key={column.key}
          checked={shown.includes(column.key)}
          onCheckedChange={(on) => {
            onChange(column.key, on);
          }}
        >
          {t(column.label)}
        </WorkMenuCheck>
      ))}
    </WorkMenu>
  );
};

/**
 * The health counts as the table's filters, All before them, as tabs over the table: the chosen one underlined. No work yet has
 * its tab while a project has none (or the address asks for it), so the tabs always add up to All (G0a).
 */
const HealthFilter = ({
  rows,
  chosen,
  onChoose,
  overdue,
  overdueCount,
  onOverdue,
  tools,
}: {
  readonly rows: readonly OverviewRow[];
  readonly chosen: Group | null;
  readonly onChoose: (group: Group | null) => void;
  /** Whether only the projects with overdue items are shown, how many have some, and its toggle. */
  readonly overdue: boolean;
  readonly overdueCount: number;
  readonly onOverdue: (on: boolean) => void;
  /** The table's own controls at the row's end: its columns and its rows' density. */
  readonly tools: React.ReactNode;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const scroller = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState(false);
  useEffect(() => {
    const node = scroller.current;
    if (node === null) return;
    const measure = (): void => {
      setMore(node.scrollLeft + node.clientWidth < node.scrollWidth - 1);
    };
    measure();
    node.addEventListener('scroll', measure, { passive: true });
    if (typeof ResizeObserver !== 'function')
      return (): void => {
        node.removeEventListener('scroll', measure);
      };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return (): void => {
      node.removeEventListener('scroll', measure);
      observer.disconnect();
    };
  }, []);
  const choice = (value: Group | null, label: string, count: number): React.JSX.Element => {
    const pressed = chosen === value;
    return (
      <button
        key={value ?? 'all'}
        type="button"
        aria-pressed={pressed}
        onClick={() => {
          onChoose(value);
        }}
        className={cn(
          'group relative inline-flex h-10 shrink-0 items-center gap-2 px-3 text-counter whitespace-nowrap transition-colors duration-hover ease-standard',
          pressed ? 'text-ink' : 'text-ink-secondary hover:text-ink',
        )}
      >
        {value === null ? null : <HealthGlyph health={value} size="sm" />}
        {label}
        <span
          className={cn(
            'font-medium tabular-nums',
            // One colour each, never two for the stylesheet's order to settle: the chosen tab's count in the ink, as the design's.
            pressed
              ? 'text-ink'
              : value === 'late'
                ? 'text-pill-red-ink'
                : value === 'at_risk'
                  ? 'text-pill-amber-ink'
                  : 'text-ink-tertiary',
          )}
        >
          {format.number(count)}
        </span>
        <span
          aria-hidden="true"
          className={cn(
            'absolute inset-x-2 -bottom-hair h-0-5 origin-center rounded-sm bg-accent transition-transform duration-opening ease-standard',
            pressed ? 'scale-x-100' : 'scale-x-0',
          )}
        />
      </button>
    );
  };
  return (
    // On a phone the healths take the row and With overdue items the line under it, so neither is squeezed.
    <div className="mt-6 flex items-center gap-3 border-b-hairline border-table-divider max-phone:flex-wrap max-phone:gap-y-2 max-phone:border-b-transparent">
      <div
        ref={scroller}
        role="group"
        aria-label={t('projects.overview.filter.label')}
        data-more={more ? '' : undefined}
        // Where the healths do not all fit (a narrow window, Turkish words), they scroll, and their end fades to say so.
        className="flex min-w-0 flex-1 gap-1 overflow-x-auto data-more:mask-r-from-85% max-phone:basis-full max-phone:border-b-hairline max-phone:border-table-divider"
      >
        {choice(null, t('projects.overview.filter.all'), rows.length)}
        {GROUPS.map((group) => {
          const count = rows.filter((row) => groupOf(row) === group).length;
          if (group === 'empty' && count === 0 && chosen !== 'empty') return null;
          return choice(
            group,
            t(group === 'empty' ? 'projects.overview.group.noWork' : HEALTH_WORD[group]),
            count,
          );
        })}
      </div>
      {/* A filter of another kind than the healths, kept in view however far the healths scroll. */}
      <span
        aria-hidden="true"
        className="my-2-5 w-hair shrink-0 self-stretch bg-table-divider max-phone:hidden"
      />
      <div className="flex shrink-0 items-center">
        <button
          type="button"
          aria-pressed={overdue}
          onClick={() => {
            onOverdue(!overdue);
          }}
          className={cn(
            'group relative inline-flex h-10 shrink-0 items-center gap-2 px-3 text-counter whitespace-nowrap transition-colors duration-hover ease-standard',
            overdue ? 'text-ink' : 'text-ink-secondary hover:text-ink',
          )}
        >
          <WorkGlyph
            name="alert"
            size="sm"
            className={overdue ? 'text-ink' : 'text-pill-red-ink'}
          />
          {t('projects.overview.filter.overdue')}
          <span
            className={cn('font-medium tabular-nums', overdue ? 'text-ink' : 'text-pill-red-ink')}
          >
            {format.number(overdueCount)}
          </span>
          <span
            aria-hidden="true"
            className={cn(
              'absolute inset-x-2 -bottom-hair h-0-5 origin-center rounded-sm bg-accent transition-transform duration-opening ease-standard',
              overdue ? 'scale-x-100' : 'scale-x-0',
            )}
          />
        </button>
      </div>
      <div className="flex shrink-0 items-center gap-2 max-phone:hidden">{tools}</div>
    </div>
  );
};

const FILTER_EMPTY = {
  late: 'projects.overview.filter.empty.late',
  at_risk: 'projects.overview.filter.empty.atRisk',
  on_track: 'projects.overview.filter.empty.onTrack',
  empty: 'projects.overview.filter.empty.noWork',
  done: 'projects.overview.filter.empty.done',
} as const satisfies Readonly<Record<Group, string>>;

/** A group's heading: a chevron that turns, and the health's pill with its count. */
const GroupToggle = ({
  health,
  count,
  open,
  onToggle,
}: {
  readonly health: Group;
  readonly count: number;
  readonly open: boolean;
  readonly onToggle: () => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="inline-flex items-center gap-2 rounded-pill max-phone:relative max-phone:after:absolute max-phone:after:-inset-y-1-5"
    >
      <WorkGlyph
        name="chevron"
        size="sm"
        turned={!open}
        className="text-ink-tertiary transition-transform duration-opening ease-standard"
      />
      <Pill hue={health === 'empty' ? 'neutral' : HEALTH_HUE[health]} size="group">
        <HealthGlyph health={health} size="sm" />
        {t(health === 'empty' ? 'projects.overview.group.noWork' : HEALTH_WORD[health])}
        <span className="font-medium tabular-nums">{format.number(count)}</span>
      </Pill>
    </button>
  );
};

const GROUP_LINE: Readonly<Record<Group, (t: Translate) => string>> = {
  late: (t) => t('projects.overview.group.lineLate'),
  at_risk: (t) => t('projects.overview.group.lineAtRisk'),
  on_track: (t) => t('projects.overview.group.lineOnTrack'),
  empty: (t) => t('projects.overview.group.lineNoWork'),
  done: (t) => t('projects.overview.group.lineDone'),
};

/** Each project's progress bar in a group's head is drawn in its health's hue, no work yet in the quiet grey. */
const GROUP_FILL: Readonly<Record<Group, string>> = {
  late: 'bg-dash-viz-late',
  at_risk: 'bg-dash-viz-risk',
  on_track: 'bg-dash-viz-on',
  empty: 'bg-dash-viz-empty',
  done: 'bg-dash-viz-done',
};

/**
 * What a group asks of the reader, before its rows (owner, 2026-12-02: the table gives the picture at a glance, not a list
 * glued together): one plain sentence, and how far each of its projects has come, one slice a project in its health's hue,
 * so one large project never stands for the rest; then the group's average share done.
 */
const GroupSummary = ({
  health,
  rows,
}: {
  readonly health: Group;
  readonly rows: readonly OverviewRow[];
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const withWork = rows.filter((row) => row.totalItems > 0);
  const average =
    withWork.length === 0
      ? 0
      : Math.round(withWork.reduce((sum, row) => sum + shareOf(row), 0) / withWork.length);
  return (
    <span className="ml-3 inline-flex min-w-0 items-center gap-4 align-middle text-control font-normal text-ink-tertiary max-phone:mt-1-5 max-phone:ml-0 max-phone:flex max-phone:flex-wrap max-phone:gap-y-1-5">
      <span className="min-w-0 text-pretty">{GROUP_LINE[health](t)}</span>
      {withWork.length === 0 ? null : (
        <span className="inline-flex shrink-0 items-center gap-2-5">
          <span
            role="img"
            aria-label={t('projects.overview.group.bars', {
              list: withWork.map((row) => `${row.name} ${String(shareOf(row))}%`).join(', '),
            })}
            className="flex h-1-5 w-group-bar gap-0-5"
          >
            {withWork.map((row) => (
              <span
                key={row.projectId}
                className="block h-full min-w-1 flex-1 overflow-hidden rounded-bar bg-progress-track"
              >
                <span
                  className={cn('block h-full rounded-bar', GROUP_FILL[health])}
                  style={{ width: `${String(shareOf(row))}%` }}
                />
              </span>
            ))}
          </span>
          <span className="tabular-nums">
            {t('projects.overview.group.average', { share: format.number(average) })}
          </span>
        </span>
      )}
    </span>
  );
};

const OverviewTable = ({
  rows,
  openedId,
  focusOpened,
}: {
  readonly rows: readonly OverviewRow[];
  /** The project the find opened, or the opened item's: its row is marked. */
  readonly openedId: string | null;
  /** Whether the marked row takes focus: not when an opened item above the table has it. */
  readonly focusOpened: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { search, navigate } = useRoute();
  const overview = useProjectOverview();
  const people = knownPeople(useMembers(workspace.id).data, overview.data?.people);
  const table = useRef<HTMLTableElement>(null);
  const opened = rows.find((row) => row.projectId === openedId);
  // The filter wins: a project the find opened is marked when it is among the rows the health shows, never shown in spite of it.
  const chosen = healthIn(search);
  const overdue = overdueIn(search);
  const withOverdue = rows.filter((row) => row.health !== 'done' && row.overdueItems > 0);
  // With overdue items narrows every group and every count above them, so the tabs still add up to All.
  const listed = overdue ? withOverdue : rows;
  // Done is the meeting's least concern: folded until asked for, or until it holds the project the find opened.
  // Unasked, it follows the marked row, which may be known only once an opened item is read; asked, it is the person's.
  const [doneAsked, setDoneAsked] = useState<boolean | null>(null);
  const doneOpen = doneAsked ?? opened?.health === 'done';
  // Every other group opens and closes from its heading too; each starts open.
  const [closed, setClosed] = useState<ReadonlySet<Group>>(new Set());
  const isOpen = (health: Group): boolean =>
    health === 'done' ? doneOpen || chosen !== null : !closed.has(health);
  const [focusedId, setFocusedId] = useState<string | null>(opened?.projectId ?? null);
  const [columns, setColumn] = useColumns();
  const shownColumns = COLUMNS.filter((column) => columns.includes(column.key));

  const groups = GROUPS.filter((health) => chosen === null || chosen === health)
    .map((health) => ({ health, rows: listed.filter((row) => groupOf(row) === health) }))
    .filter((group) => group.rows.length > 0);
  const folded = (health: Group): boolean => !isOpen(health);
  const shown = groups.flatMap((group) => (folded(group.health) ? [] : group.rows));
  const tabStopId = shown.some((row) => row.projectId === focusedId)
    ? focusedId
    : (shown[0]?.projectId ?? null);
  const toggle = (health: Group): void => {
    if (health === 'done') {
      setDoneAsked(!doneOpen);
      return;
    }
    setClosed((was) => {
      const next = new Set(was);
      if (next.has(health)) next.delete(health);
      else next.add(health);
      return next;
    });
  };

  useEffect(() => {
    if (openedId === null || !focusOpened) return;
    const row = table.current?.querySelector<HTMLElement>('[aria-current="true"]');
    row?.scrollIntoView({ block: 'nearest' });
    row?.focus();
  }, [openedId, focusOpened]);

  const go = (params: URLSearchParams): void => {
    const query = params.toString();
    const path = href('projectsOverview', { slug: workspace.slug });
    navigate(query === '' ? path : `${path}?${query}`);
  };
  const setOverdue = (on: boolean): void => {
    const params = new URLSearchParams(search);
    if (on) params.set(OVERDUE_PARAM, '1');
    else params.delete(OVERDUE_PARAM);
    go(params);
  };
  const choose = (health: Group | null): void => {
    const params = new URLSearchParams(search);
    if (health === null) params.delete(HEALTH_PARAM);
    else params.set(HEALTH_PARAM, health);
    // A project the find opened that the chosen health leaves out is let go with its mark, not kept out of sight.
    if (health !== null && opened !== undefined && groupOf(opened) !== health) {
      params.delete(PROJECT_PARAM);
    }
    const query = params.toString();
    const path = href('projectsOverview', { slug: workspace.slug });
    navigate(query === '' ? path : `${path}?${query}`);
  };

  return (
    <section aria-labelledby="projects-overview-table">
      <VisuallyHidden asChild>
        <h2 id="projects-overview-table">{t('projects.overview.table.label')}</h2>
      </VisuallyHidden>
      <HealthFilter
        rows={listed}
        chosen={chosen}
        onChoose={choose}
        overdue={overdue}
        overdueCount={withOverdue.length}
        onOverdue={setOverdue}
        tools={
          <>
            <ColumnMenu shown={columns} onChange={setColumn} />
            <DensitySwitch />
          </>
        }
      />
      {groups.length === 0 && (chosen !== null || overdue) ? (
        <p className="py-12 text-center text-row text-ink-tertiary">
          {chosen === null ? t('projects.overview.filter.empty.overdue') : t(FILTER_EMPTY[chosen])}
        </p>
      ) : (
        <>
          <table
            ref={table}
            aria-labelledby="projects-overview-table"
            className="w-full table-fixed border-collapse text-left text-row max-phone:hidden"
            onKeyDown={(event) => {
              const step = KEY_STEP[event.key];
              if (step === undefined) return;
              const all = rowsIn(table.current);
              const at = all.findIndex((row) => row === event.target);
              if (at === -1) return;
              event.preventDefault();
              all[step(at, all.length - 1)]?.focus();
            }}
          >
            <thead>
              <tr>
                {[
                  {
                    key: 'project',
                    label: 'projects.overview.column.project' as const,
                    className: 'w-27/100',
                  },
                  ...shownColumns,
                ].map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      'sticky top-0 z-sticky h-10 border-b-hairline border-table-border bg-table-page px-3 text-fine-loose font-medium whitespace-nowrap text-ink-secondary',
                      column.className,
                    )}
                  >
                    {t(column.label)}
                  </th>
                ))}
              </tr>
            </thead>
            {groups.map((group) => (
              <tbody key={group.health}>
                <tr>
                  <th
                    scope="rowgroup"
                    colSpan={shownColumns.length + 1}
                    className="h-16 px-0 pt-8 pb-2 text-left align-bottom font-normal"
                  >
                    <GroupToggle
                      health={group.health}
                      count={group.rows.length}
                      open={isOpen(group.health)}
                      onToggle={() => {
                        toggle(group.health);
                      }}
                    />
                    <GroupSummary health={group.health} rows={group.rows} />
                  </th>
                </tr>
                {!folded(group.health) &&
                  group.rows.map((row) => (
                    <ProjectRow
                      key={row.projectId}
                      row={row}
                      people={people}
                      columns={columns}
                      tabStop={row.projectId === tabStopId}
                      opened={row.projectId === openedId}
                      onFocusRow={() => {
                        setFocusedId(row.projectId);
                      }}
                    />
                  ))}
              </tbody>
            ))}
          </table>
          <div className="hidden max-phone:block">
            {groups.map((group) => (
              <div key={group.health} className="mt-5">
                <div className="mb-2">
                  <GroupToggle
                    health={group.health}
                    count={group.rows.length}
                    open={isOpen(group.health)}
                    onToggle={() => {
                      toggle(group.health);
                    }}
                  />
                  <GroupSummary health={group.health} rows={group.rows} />
                </div>
                {!folded(group.health) &&
                  group.rows.map((row) => (
                    <ProjectCard key={row.projectId} row={row} people={people} />
                  ))}
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
};

export default OverviewTable;
