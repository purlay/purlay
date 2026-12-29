/**
 * The Overview's table (design §6.5): which projects need the meeting, and why, at a glance. One row a project in the server's
 * order (late by most days over first, then at risk and on track by the soonest date, then done), grouped by health, or flat
 * in the order a header sorts it by (spec v1.7 §3: the line under the tabs says which, and how many are shown), each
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
import { focusOnArrival } from '../../ui/ask-for-focus';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { HEALTH_WORD } from './health';
import {
  causeWords,
  dueWords,
  healthWords,
  noWorkWord,
  reasonIsQuiet,
  reasonWords,
  shortDay,
} from './health-words';
import { useDensity } from './parts/density';
import { DensitySwitch } from './parts/density-switch';
import { BAND_PRESS, WorkIconButton } from './parts/work-button';
import { WorkMenu, WorkMenuCheck, WorkMenuGroup } from './parts/work-menu';
import { readStored, writeStored } from './dashboard/stored';
import { percentOf } from './dashboard/days';
import { useSession } from '../session/session';
import { Face } from './parts/face';
import { HEALTH_HUE, HealthPill } from './parts/health-pill';
import { HealthGlyph, Pill } from './parts/pill';
import { useProjectOverview } from './overview-query';
import { knownPeople } from './projects-api';
import { WorkGlyph } from './parts/work-glyph';
import { revealFocused } from './reveal';
import { useToday } from './today';
import { typeName } from './dashboard/export';
import { FilterChip } from './dashboard/no-match-card';
import {
  GROUPS,
  HEALTH_PARAM,
  LEAD_PARAM,
  NO_LEAD,
  OVERDUE_PARAM,
  SORT_KEYS,
  TYPE_PARAM,
  groupOf,
  healthIn,
  isGrouped,
  nextSort,
  overdueIn,
  sortIn,
  withOverdueItems,
  withSort,
  type Group,
  type SortKey,
  type TableSort,
} from './overview-filter';
import { useWorkspaceDays } from './workspace-days';
import { TABLE_FRAME, TABLE_HEAD } from './parts/table-frame';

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
  flat,
  onFocusRow,
}: {
  readonly row: OverviewRow;
  readonly people: readonly User[] | undefined;
  readonly columns: readonly ColumnKey[];
  readonly tabStop: boolean;
  readonly opened: boolean;
  /** Listed flat, under no health heading: the row says its health whatever it is. */
  readonly flat: boolean;
  readonly onFocusRow: () => void;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { dayOf } = useWorkspaceDays();
  const today = useToday();
  const density = useDensity();
  const compact = density === 'compact';
  const reason = reasonWords(t, locale, row, dayOf);
  const cause = causeWords(t, locale, row);
  const reasonId = useId();
  const causeId = useId();
  const due = row.dueOn === null ? null : shortDay(locale, row.dueOn);
  const dueLine = dueWords(t, row, today, dayOf);
  const overdue = row.health !== 'done' && row.dueOn !== null && row.dueOn < today;
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const to = href('project', { slug: workspace.slug, projectId: row.projectId });
  const cell = cn(
    'border-b-hairline border-table-divider px-3 align-middle',
    compact ? 'h-row-overview-compact py-2' : 'h-row-overview py-3',
  );
  const share = shareOf(row);
  const words = healthWords(t, locale, row, dayOf);
  const plainHealth = words === t(HEALTH_WORD[row.health]);
  const cells: Readonly<Record<ColumnKey, React.ReactNode>> = {
    progress: (
      <div className="tabular-nums">
        <span
          className="block h-1 w-full overflow-hidden rounded-pill bg-progress-track"
          aria-hidden="true"
        >
          <span
            className="block h-full rounded-pill bg-ink-tertiary"
            style={{ width: `${String(share)}%` }}
          />
        </span>
        <span className="mt-1 flex items-baseline justify-between gap-2 text-fine-loose text-ink-tertiary">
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
        {/* The health's own word is the group's heading: a row says only what its heading does not (its days, its items).
            Listed flat, there is no heading, so every row says its health. */}
        {plainHealth && !flat ? null : (
          <span
            className={cn(
              'flex min-w-0 items-center gap-1 text-note font-medium text-ink',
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
        {/* What one blocked item waits on: in the quiet ink, never a warning's (design §6.15), read with the reason. */}
        {cause === null || compact ? null : (
          <span
            id={causeId}
            data-cause=""
            title={cause}
            className="mt-0-5 line-clamp-1 text-note text-ink-tertiary group-focus-visible:line-clamp-none"
          >
            {cause}
          </span>
        )}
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
      aria-describedby={
        columns.includes('why')
          ? cause === null || compact
            ? reasonId
            : `${reasonId} ${causeId}`
          : undefined
      }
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
  const { dayOf } = useWorkspaceDays();
  const { workspace } = useWorkspace();
  const lead = row.leadId === null ? undefined : people?.find((user) => user.id === row.leadId);
  const reason = reasonWords(t, locale, row, dayOf);
  const cause = causeWords(t, locale, row);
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
      {cause === null ? null : (
        <span data-cause="" className="mt-1 line-clamp-2 block text-note text-ink-tertiary">
          {cause}
        </span>
      )}
      <span className="mt-3 flex flex-wrap items-center gap-4 text-meta-loose text-ink-tertiary tabular-nums">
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
      <WorkMenuGroup label={t('projects.overview.columns.menu')}>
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
      </WorkMenuGroup>
    </WorkMenu>
  );
};

/** How much of the last tab counts as all of it: at the scroller's end a fraction of a pixel is still lost to rounding. */
const WHOLE_TAB = 0.99;
/** The share of the tab scroller its end's fade covers (`mask-r-from-85%`): a tab under it reads as out of view. */
const TAB_FADE_SHARE = 0.15;
/** A phone's tab is drawn 40 and pressed over a finger's 44: 2px above and below it, the scroller's own room for its ring. */
const TAB_TOUCH = 'max-phone:after:absolute max-phone:after:inset-x-0 max-phone:after:-inset-y-0-5';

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
  // More to the right while the last tab (Done, always drawn) is not all inside the scroller. The browser works that out from
  // what it draws, each frame: a lost scroll, or words that change width inside a scroller that keeps its own, leave nothing
  // stale (#2683). Without the observer, no fade.
  useEffect(() => {
    const node = scroller.current;
    const last = node?.lastElementChild;
    if (last == null || typeof IntersectionObserver !== 'function') return;
    const observer = new IntersectionObserver(
      (entries) => {
        const latest = entries.at(-1);
        if (latest !== undefined) setMore(latest.intersectionRatio < WHOLE_TAB);
      },
      { root: node, threshold: WHOLE_TAB },
    );
    observer.observe(last);
    return (): void => {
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
          TAB_TOUCH,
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
            // On a phone the line is the scroller's own edge, 2px below the chips (the ring's room): the mark reaches it there.
            'absolute inset-x-2 -bottom-hair h-0-5 origin-center rounded-sm bg-accent transition-transform duration-opening ease-standard max-phone:-bottom-0-75',
            pressed ? 'scale-x-100' : 'scale-x-0',
          )}
        />
      </button>
    );
  };
  return (
    // On a phone the healths take the row and With overdue items the line under it, so neither is squeezed.
    // 2px over the tabs and 1px under them, as the design's (spec v1.7): the line under them then meets the filter line's top.
    <div className="mt-6 flex items-center gap-3 border-b-hairline border-edge-container pt-0-5 pb-hair max-phone:flex-wrap max-phone:gap-y-2 max-phone:border-b-transparent max-phone:pt-0 max-phone:pb-0">
      <div
        ref={scroller}
        role="group"
        aria-label={t('projects.overview.filter.label')}
        data-more={more ? '' : undefined}
        // The tab the keyboard reaches is brought whole into view, its ring too, clear of the fade at the end (WCAG 2.4.11).
        onFocus={(event) => {
          const node = event.currentTarget;
          revealFocused(node, event.target, {
            fadeRight: node.dataset['more'] === undefined ? 0 : node.clientWidth * TAB_FADE_SHARE,
          });
        }}
        // Where the healths do not all fit (a narrow window, Turkish words), they scroll, and their end fades to say so. A scroller
        // clips on every side, so it keeps 2px round the chips for the keyboard's ring, its margin taking them back: nothing moves.
        className="-m-0-5 flex min-w-0 flex-1 gap-1 overflow-x-auto p-0-5 data-more:mask-r-from-85% max-phone:mb-0 max-phone:basis-full max-phone:border-b-hairline max-phone:border-edge-container"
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
        className="my-3 w-hair shrink-0 self-stretch bg-table-divider max-phone:hidden"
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
            TAB_TOUCH,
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
      // Its pill 28 drawn, pressed over a control's 32 (a finger's 44 on a phone) round it, in its group's head row.
      className={cn(BAND_PRESS, 'inline-flex items-center gap-2 rounded-pill after:inset-x-0')}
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
    <span className="ml-3 inline-flex min-w-0 items-center gap-4 align-middle text-control font-normal text-ink-tertiary max-phone:mt-2 max-phone:ml-0 max-phone:flex max-phone:flex-wrap max-phone:gap-y-2">
      <span className="min-w-0 text-pretty">{GROUP_LINE[health](t)}</span>
      {withWork.length === 0 ? null : (
        <span className="inline-flex shrink-0 items-center gap-2">
          <span
            role="img"
            aria-label={t('projects.overview.group.bars', {
              list: withWork.map((row) => `${row.name} ${String(shareOf(row))}%`).join(', '),
            })}
            className="flex h-2 w-group-bar gap-0-5"
          >
            {withWork.map((row) => (
              <span
                key={row.projectId}
                className="block h-full min-w-1 flex-1 overflow-hidden rounded-pill bg-progress-track"
              >
                <span
                  className={cn('block h-full rounded-pill', GROUP_FILL[health])}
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

/** The names of a part (`data-d`), the truthy ones: the dashboard's stylesheet, which the Table is drawn inside, matches each. */
const dd = (...names: readonly (string | false)[]): string =>
  names.filter((name): name is string => name !== false).join(' ');

/** The words of each order: a column's first, then its reverse (spec v1.7 §3). */
const SORT_WORD = {
  health: { asc: 'projects.overview.sort.health.asc', desc: 'projects.overview.sort.health.desc' },
  project: {
    asc: 'projects.overview.sort.project.asc',
    desc: 'projects.overview.sort.project.desc',
  },
  due: { asc: 'projects.overview.sort.due.asc', desc: 'projects.overview.sort.due.desc' },
  lead: { asc: 'projects.overview.sort.lead.asc', desc: 'projects.overview.sort.lead.desc' },
  open: { asc: 'projects.overview.sort.open.asc', desc: 'projects.overview.sort.open.desc' },
} as const satisfies Readonly<Record<SortKey, Readonly<Record<TableSort['dir'], string>>>>;

/** The column each sort is pressed on: the health is in "Health and why". Progress does not sort. */
const SORTED_BY: Readonly<Partial<Record<ColumnKey | 'project', SortKey>>> = {
  project: 'project',
  why: 'health',
  lead: 'lead',
  due: 'due',
  open: 'open',
};

/** A sentence with one part of it bold, wherever the language puts it ("Showing **2 of 20**", "**20 projeden 2** gösteriliyor"). */
const WithBold = ({
  sentence,
  bold,
}: {
  readonly sentence: string;
  readonly bold: string;
}): React.JSX.Element => {
  const at = sentence.indexOf(bold);
  if (at === -1) return <>{sentence}</>;
  return (
    <>
      {sentence.slice(0, at)}
      <b>{bold}</b>
      {sentence.slice(at + bold.length)}
    </>
  );
};

/** A column's header as the button that sorts by it: its arrow faint until it sorts, then the accent's (spec v1.7 §3). */
const SortHeader = ({
  label,
  sortKey,
  sort,
  onSort,
}: {
  readonly label: string;
  readonly sortKey: SortKey;
  readonly sort: TableSort;
  readonly onSort: (next: TableSort) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const next = nextSort(sort, sortKey);
  const on = sort.key === sortKey;
  return (
    <button
      type="button"
      data-sort-key={sortKey}
      data-d={dd('sb', on && !isGrouped(sort) && 'on')}
      aria-label={t('projects.overview.sort.button', {
        column: label,
        order: t(SORT_WORD[sortKey][next.dir]),
      })}
      onClick={() => {
        onSort(next);
      }}
    >
      {label}
      <WorkGlyph name={on && sort.dir === 'desc' ? 'arrow-up' : 'arrow-down'} size="xs" />
    </button>
  );
};

/**
 * The line under the tabs (spec v1.7 §3): how many projects are shown of all, each filter as a chip to remove and Clear
 * filters; at its end the order, and Group by health while the order is another. On a phone the order is a native menu.
 */
const FilterLine = ({
  shown,
  total,
  narrowed,
  chips,
  onClear,
  sort,
  onSort,
}: {
  readonly shown: number;
  readonly total: number;
  /** Whether any filter narrows the list: a chip, a health tab or With overdue items. */
  readonly narrowed: boolean;
  readonly chips: readonly {
    readonly key: string;
    readonly name: string;
    readonly value: string;
    readonly remove: string;
    readonly onRemove: () => void;
  }[];
  readonly onClear: () => void;
  readonly sort: TableSort;
  readonly onSort: (next: TableSort, focus?: SortKey) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const grouped = isGrouped(sort);
  const order = t(SORT_WORD[sort.key][sort.dir]);
  const part = t('projects.overview.tline.shownOf', { shown, count: total });
  const count = t('projects.overview.tline.count', { count: total });
  const sorted = t(
    grouped ? 'projects.overview.tline.sortedGrouped' : 'projects.overview.tline.sorted',
    {
      order,
    },
  );
  return (
    <div data-d="tline">
      {/* Only the words are said when they change, never the controls beside them. */}
      {narrowed ? (
        <span role="status">
          <WithBold sentence={t('projects.overview.tline.showing', { part })} bold={part} />
        </span>
      ) : (
        <b role="status">{count}</b>
      )}
      {chips.map((chip) => (
        <FilterChip
          key={chip.key}
          name={chip.name}
          value={chip.value}
          remove={chip.remove}
          onRemove={chip.onRemove}
        />
      ))}
      {chips.length > 0 ? (
        <button type="button" data-d="lk" onClick={onClear}>
          {t('projects.dashboard.filters.clear')}
        </button>
      ) : null}
      <span data-d="spacer" />
      <label data-d="sortsel">
        <VisuallyHidden>{t('projects.overview.sort.label')}</VisuallyHidden>
        <WorkGlyph name="sort" size="sm" />
        <select
          value={`${sort.key}:${sort.dir}`}
          onChange={(event) => {
            const [key, dir] = event.currentTarget.value.split(':');
            const found = SORT_KEYS.find((each) => each === key);
            if (found === undefined) return;
            onSort({ key: found, dir: dir === 'desc' ? 'desc' : 'asc' });
          }}
        >
          {SORT_KEYS.flatMap((key) =>
            (['asc', 'desc'] as const).map((dir) => (
              <option key={`${key}:${dir}`} value={`${key}:${dir}`}>
                {t(SORT_WORD[key][dir])}
              </option>
            )),
          )}
        </select>
        <WorkGlyph name="chevron" size="xs" />
      </label>
      <span data-d="sortdesc" role="status">
        <WithBold sentence={sorted} bold={order} />
      </span>
      {grouped ? null : (
        <button
          type="button"
          data-d="lk sortdesc"
          onClick={() => {
            // The link goes with the press: the keyboard's place moves to the Health header, which now sorts.
            onSort({ key: 'health', dir: 'asc' }, 'health');
          }}
        >
          {t('projects.overview.tline.group')}
        </button>
      )}
    </div>
  );
};

const OverviewTable = ({
  rows,
  listed,
  total,
  lead,
  type,
  leadName,
  openedId,
  focusOpened,
}: {
  /** The projects the Lead and Type filters keep: what the tabs count. */
  readonly rows: readonly OverviewRow[];
  /** What the table lists, its health tab and With overdue items applied, in its order (`overview-filter.ts`). */
  readonly listed: readonly OverviewRow[];
  /** Every project in use, for "Showing 2 of 20 projects". */
  readonly total: number;
  /** The Lead and Type that narrow the rows (a Type only once the dashboard's counts know it), each a chip in the line. */
  readonly lead: string | null;
  readonly type: string | null;
  readonly leadName: (leadId: string) => string;
  /** The project the find opened, or the opened item's: its row is marked. */
  readonly openedId: string | null;
  /** Whether the marked row takes focus: not when an opened item above the table has it. */
  readonly focusOpened: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { search, navigate } = useRoute();
  const overview = useProjectOverview('cause');
  const people = knownPeople(useMembers(workspace.id).data, overview.data?.people);
  const table = useRef<HTMLTableElement>(null);
  const opened = rows.find((row) => row.projectId === openedId);
  // The filter wins: a project the find opened is marked when it is among the rows the health shows, never shown in spite of it.
  const chosen = healthIn(search);
  const overdue = overdueIn(search);
  const sort = sortIn(search);
  const grouped = isGrouped(sort);
  const withOverdue = withOverdueItems(rows);
  // With overdue items narrows every group and every count above them, so the tabs still add up to All.
  const counted = overdue ? withOverdue : rows;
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

  // Grouped by health in the default order; any other lists the projects flat, each row saying its health.
  const groups = grouped
    ? GROUPS.map((health) => ({
        health,
        rows: listed.filter((row) => groupOf(row) === health),
      })).filter((group) => group.rows.length > 0)
    : [];
  const folded = (health: Group): boolean => !isOpen(health);
  const shown = grouped
    ? groups.flatMap((group) => (folded(group.health) ? [] : group.rows))
    : listed;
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
    focusOnArrival(row);
  }, [openedId, focusOpened]);

  const go = (params: URLSearchParams): void => {
    const query = params.toString();
    const path = href('projectsOverview', { slug: workspace.slug });
    navigate(query === '' ? path : `${path}?${query}`);
  };
  const setSort = (next: TableSort, focus?: SortKey): void => {
    const params = new URLSearchParams(search);
    withSort(params, next);
    go(params);
    if (focus === undefined) return;
    requestAnimationFrame(() => {
      // The Health header, or with its column hidden the first header that sorts: never the page's body.
      const headers = [...(table.current?.querySelectorAll<HTMLElement>('[data-sort-key]') ?? [])];
      (headers.find((each) => each.dataset['sortKey'] === focus) ?? headers[0])?.focus();
    });
  };
  const clearFilters = (): void => {
    const params = new URLSearchParams(search);
    for (const name of [LEAD_PARAM, TYPE_PARAM, HEALTH_PARAM, OVERDUE_PARAM]) params.delete(name);
    go(params);
  };
  const without = (name: string): void => {
    const params = new URLSearchParams(search);
    params.delete(name);
    go(params);
  };
  const chips = [
    ...(lead === null
      ? []
      : [
          {
            key: 'lead',
            name: t('projects.dashboard.filters.lead'),
            value: lead === NO_LEAD ? t('projects.overview.lead.none') : leadName(lead),
            remove: t('projects.overview.tline.removeLead'),
            onRemove: (): void => {
              without(LEAD_PARAM);
            },
          },
        ]),
    ...(type === null
      ? []
      : [
          {
            key: 'type',
            name: t('projects.dashboard.filters.type'),
            value: typeName(t, type),
            remove: t('projects.overview.tline.removeType'),
            onRemove: (): void => {
              without(TYPE_PARAM);
            },
          },
        ]),
  ];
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
        rows={counted}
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
      <FilterLine
        shown={listed.length}
        total={total}
        narrowed={chips.length > 0 || chosen !== null || overdue}
        chips={chips}
        onClear={clearFilters}
        sort={sort}
        onSort={setSort}
      />
      {listed.length === 0 ? (
        <p className="py-12 text-center text-row text-ink-tertiary">
          {/* A tab or With overdue items keeps none; the Lead and Type keeping none is the no-match card, drawn in the
              Table's place (spec v1.7 §4). */}
          {chosen === null ? t('projects.overview.filter.empty.overdue') : t(FILTER_EMPTY[chosen])}
        </p>
      ) : (
        <>
          <div className={cn(TABLE_FRAME, 'max-phone:hidden')}>
            <table
              ref={table}
              aria-labelledby="projects-overview-table"
              // In its frame, the last row's line is the frame's own edge. Its cells named, not `*`: a universal subject after
              // `:last-child` has the browser restyle the whole page whenever any element's last child changes (a menu or a
              // toast put into the body), where named cells restyle the table's cells alone.
              className="w-full table-fixed border-collapse text-left text-row [&>tbody:last-child>tr:last-child>:is(td,th)]:border-b-transparent"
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
                      key: 'project' as const,
                      label: 'projects.overview.column.project' as const,
                      className: 'w-27/100',
                    },
                    ...shownColumns,
                  ].map((column) => {
                    const sortKey = SORTED_BY[column.key];
                    const on = sortKey !== undefined && sort.key === sortKey;
                    return (
                      <th
                        key={column.key}
                        scope="col"
                        // The default order is the health's, grouped: an order of its own kind, not up or down (spec v1.7 §3).
                        aria-sort={
                          sortKey === undefined
                            ? undefined
                            : !on
                              ? 'none'
                              : grouped
                                ? 'other'
                                : sort.dir === 'asc'
                                  ? 'ascending'
                                  : 'descending'
                        }
                        className={cn(
                          'sticky top-0 z-sticky h-10 px-3 text-fine-loose font-medium whitespace-nowrap text-ink-secondary',
                          TABLE_HEAD,
                          column.className,
                        )}
                      >
                        {sortKey === undefined ? (
                          t(column.label)
                        ) : (
                          <SortHeader
                            label={t(column.label)}
                            sortKey={sortKey}
                            sort={sort}
                            onSort={setSort}
                          />
                        )}
                      </th>
                    );
                  })}
                </tr>
              </thead>
              {groups.map((group, at) => (
                <tbody key={group.health}>
                  <tr>
                    <th
                      scope="rowgroup"
                      colSpan={shownColumns.length + 1}
                      // The first group sits 12 under the head row: the 32 above the others parts groups, not the head from them.
                      className={cn(
                        'px-3 pb-2 text-left align-bottom font-normal',
                        at === 0 ? 'h-11 pt-3' : 'h-16 pt-8',
                      )}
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
                        flat={false}
                        onFocusRow={() => {
                          setFocusedId(row.projectId);
                        }}
                      />
                    ))}
                </tbody>
              ))}
              {grouped ? null : (
                <tbody>
                  {listed.map((row) => (
                    <ProjectRow
                      key={row.projectId}
                      row={row}
                      people={people}
                      columns={columns}
                      tabStop={row.projectId === tabStopId}
                      opened={row.projectId === openedId}
                      flat
                      onFocusRow={() => {
                        setFocusedId(row.projectId);
                      }}
                    />
                  ))}
                </tbody>
              )}
            </table>
          </div>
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
            {grouped ? null : (
              // Its first card's top line lies on the filter line's: one line, never two.
              <div className="-mt-hair">
                {listed.map((row) => (
                  <ProjectCard key={row.projectId} row={row} people={people} />
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
};

export default OverviewTable;
