/**
 * The Overview's table (design §6.5): which projects need the meeting, and why, at a glance. One row a project in the server's
 * order (late by most days over first, then at risk and on track by the soonest date, then done), grouped by health, each
 * saying in words how it is going, the date that set it, its stage, its lead, its open items and the reason the health
 * function gave. The four health counts above it are its filters, kept in the address; Done is folded until asked for.
 *
 * - **Selectable, not a link**: a project has no screen of its own yet, so a row opens nothing. The arrows, Home and End walk
 *   the rows, a click puts focus on one, and the reason is always in view, so there is nothing to open to read it.
 * - **One table at every width**: on a phone the date, stage, lead, open items and reason drop into the row's second line, so
 *   nothing is on a second screen and a screen reader reads the same cells.
 * - **Colour never carries the meaning alone**: the health is a glyph with its word, and the days are words.
 *
 * A chunk of its own: only the Overview with projects in use asks for it.
 */
import { useEffect, useRef, useState } from 'react';
import type { OverviewRow, WorkspaceMember } from '@purlay/types';
import { Icon } from '../../components/icon';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { Locale, Translate } from '../../i18n/types';
import { PROJECT_PARAM } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { Avatar } from '../../ui/avatar';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { HEALTHS, HEALTH_TONE, HEALTH_WORD, HealthMark, type Health } from './health';

const HEALTH_PARAM = 'health';

/** The health an address filters by, or null for all of them; anything else is all of them. */
export const healthIn = (search: string): Health | null => {
  const named = new URLSearchParams(search).get(HEALTH_PARAM);
  return HEALTHS.find((health) => health === named) ?? null;
};

/** A due date as the calendar day it names, short ("Nov 21", "21 Kas"): read as UTC both ways, so no zone moves it. */
export const shortDay = (locale: Locale, day: string): string => {
  const [year = 1970, month = 1, date = 1] = day.split('-').map(Number);
  return new Intl.DateTimeFormat(locale, {
    month: 'short',
    day: 'numeric',
    timeZone: 'UTC',
  }).format(Date.UTC(year, month - 1, date));
};

/** Whose date the days count from: the current stage's or the project's own, which the Due column shows. */
const countsFrom = (row: OverviewRow): 'stage' | 'project' => {
  const code = row.reason?.code;
  if (code === 'project_overdue' || code === 'project_due_soon') return 'project';
  if (code === 'stage_overdue' || code === 'stage_due_soon') return 'stage';
  return row.stageDueOn !== null && row.date === row.stageDueOn ? 'stage' : 'project';
};

const DAYS = {
  stage: {
    late: 'projects.overview.days.stageLate',
    left: 'projects.overview.days.stageLeft',
    today: 'projects.overview.days.stageToday',
  },
  project: {
    late: 'projects.overview.days.projectLate',
    left: 'projects.overview.days.projectLeft',
    today: 'projects.overview.days.projectToday',
  },
} as const;

/** The days beside the health, naming whose date they count from, so they never read against the project's Due. */
const daysWords = (t: Translate, row: OverviewRow): string => {
  if (row.health === 'done') return t(HEALTH_WORD.done);
  if (row.daysOver === null) return t('projects.overview.days.none');
  const words = DAYS[countsFrom(row)];
  if (row.daysOver > 0) return t(words.late, { count: row.daysOver });
  if (row.daysOver === 0) return t(words.today);
  return t(words.left, { count: -row.daysOver });
};

/** The reason the health function gave, in words (design §6.4); an empty project says so, any other none is a dash. */
const reasonWords = (t: Translate, locale: Locale, row: OverviewRow): string => {
  const reason = row.reason;
  if (reason === null) return row.openItems === 0 ? t('projects.overview.reason.noItems') : '—';
  switch (reason.code) {
    case 'stage_overdue':
      return t('projects.overview.reason.stageOverdue', {
        stage: reason.stage,
        date: shortDay(locale, reason.date),
      });
    case 'project_overdue':
      return t('projects.overview.reason.projectOverdue', { date: shortDay(locale, reason.date) });
    case 'items_overdue':
      return t('projects.overview.reason.itemsOverdue', { count: reason.count });
    case 'stage_due_soon':
      return reason.days === 0
        ? t('projects.overview.reason.stageDueToday', { stage: reason.stage, open: reason.open })
        : t('projects.overview.reason.stageDueSoon', {
            stage: reason.stage,
            count: reason.days,
            open: reason.open,
          });
    case 'project_due_soon':
      return reason.days === 0
        ? t('projects.overview.reason.projectDueToday', { open: reason.open })
        : t('projects.overview.reason.projectDueSoon', { count: reason.days, open: reason.open });
    case 'all_done':
      return t('projects.overview.reason.allDone');
  }
};

/** The lead's face and name; nobody, or somebody no longer in the workspace, said as that. */
const Lead = ({
  leadId,
  members,
}: {
  readonly leadId: string | null;
  readonly members: readonly WorkspaceMember[] | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (leadId === null) {
    return <span className="text-ink-subtle">{t('projects.overview.lead.none')}</span>;
  }
  // While the members load, a former member is not yet known to be one.
  if (members === undefined) return <span className="text-ink-subtle">…</span>;
  const lead = members.find((member) => member.user.id === leadId)?.user;
  if (lead === undefined) {
    return <span className="text-ink-subtle">{t('projects.overview.lead.former')}</span>;
  }
  return (
    <span className="flex min-w-0 items-center gap-2">
      <Avatar size="sm" name={lead.displayName} username={lead.username} />
      <span className="break-words">{lead.displayName}</span>
    </span>
  );
};

/** The lead's name for the phone's second line: nobody, or a former member, said as that; nothing while the members load. */
const leadName = (
  t: Translate,
  leadId: string | null,
  members: readonly WorkspaceMember[] | undefined,
): string => {
  if (leadId === null) return t('projects.overview.lead.none');
  const lead = members?.find((member) => member.user.id === leadId)?.user;
  return lead?.displayName ?? (members === undefined ? '' : t('projects.overview.lead.former'));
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

/** A muted dash for a cell with nothing to say. */
const NONE = <span className="text-ink-subtle">—</span>;

const ProjectRow = ({
  row,
  members,
  tabStop,
  opened,
  onFocusRow,
}: {
  readonly row: OverviewRow;
  readonly members: readonly WorkspaceMember[] | undefined;
  readonly tabStop: boolean;
  readonly opened: boolean;
  readonly onFocusRow: () => void;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const reason = reasonWords(t, locale, row);
  // The project's own due date, never the date that set the health: a stage's date is said beside its stage.
  const due = row.dueOn === null ? null : shortDay(locale, row.dueOn);
  const stageDue = row.stageDueOn === null ? null : shortDay(locale, row.stageDueOn);
  const lead = leadName(t, row.leadId, members);
  // On a phone the date follows the reason, unless the reason already names the project's date.
  const phoneDue =
    due === null || row.reason?.code.startsWith('project_') === true
      ? null
      : t('projects.overview.phoneDue', { date: due });
  return (
    <tr
      data-project-row=""
      tabIndex={tabStop ? 0 : -1}
      aria-current={opened ? 'true' : undefined}
      onFocus={onFocusRow}
      className={cn(
        'group border-t-hairline border-border-subtle align-middle outline-none transition-colors duration-hover ease-standard',
        // Chosen by a click as by the keyboard: the focused row is the selected one, so it shows either way.
        'hover:bg-table-hover focus:bg-table-selected',
        opened && 'bg-table-selected',
      )}
    >
      {/* The edge says late before a word is read, and only late: the word and glyph still say it. */}
      <td
        className={cn(
          'border-l-marker py-3 pr-3 pl-4 group-focus:border-accent',
          opened ? 'border-accent' : row.health === 'late' ? 'border-danger' : 'border-transparent',
        )}
      >
        <span
          data-project-name=""
          className={cn(
            'block text-body break-words text-ink',
            row.health === 'late' && 'font-semibold',
            row.health !== 'late' && 'font-medium',
          )}
        >
          {row.name}
        </span>
        {/* On a phone the columns that do not fit are this line; there their cells are not drawn, so it is what is read. */}
        <span
          data-phone-line=""
          className="hidden text-caption text-ink-muted wrap-anywhere max-narrow:block"
        >
          {[reason, lead, phoneDue]
            .filter((part) => part !== null && part !== '' && part !== '—')
            .join(' · ')}
        </span>
      </td>
      <td className="py-3 pr-3">
        <span
          className={cn(
            'inline-flex items-start gap-2 text-label tabular-nums',
            HEALTH_TONE[row.health],
            row.health === 'late' && 'font-semibold',
          )}
        >
          <HealthMark health={row.health} />
          {daysWords(t, row)}
        </span>
      </td>
      <td className="py-3 pr-3 text-label whitespace-nowrap text-ink-muted tabular-nums max-narrow:hidden">
        {due ?? NONE}
      </td>
      <td className="py-3 pr-3 text-label text-ink-muted max-narrow:hidden">
        {row.stage === null ? (
          NONE
        ) : (
          <span className="block break-words">
            {stageDue === null
              ? row.stage
              : t('projects.overview.stageDue', { stage: row.stage, date: stageDue })}
          </span>
        )}
      </td>
      <td className="py-3 pr-3 text-label text-ink max-narrow:hidden">
        <Lead leadId={row.leadId} members={members} />
      </td>
      <td className="py-3 pr-3 text-right text-label whitespace-nowrap text-ink tabular-nums max-narrow:hidden">
        {format.number(row.openItems)}
        {/* Beneath the count, not beside it: one task past its date is a warning, said with its noun. */}
        {row.overdueItems > 0 && (
          <span className="block text-caption font-medium whitespace-normal text-danger-text">
            {t('projects.overview.overdue', { count: row.overdueItems })}
          </span>
        )}
      </td>
      <td className="py-3 pr-4 pl-3 text-label text-ink-muted max-narrow:hidden">
        {/* Whole, on as many lines as it takes: the reason is what the screen is for. */}
        <span className="block break-words">{reason === '—' ? NONE : reason}</span>
      </td>
    </tr>
  );
};

const COLUMNS = [
  { key: 'project', label: 'projects.overview.column.project', className: '' },
  { key: 'health', label: 'projects.overview.column.health', className: 'w-1/8 max-narrow:w-1/3' },
  { key: 'due', label: 'projects.overview.column.due', className: 'w-1/12 max-narrow:hidden' },
  {
    key: 'stage',
    label: 'projects.overview.column.stage',
    className: 'w-1/8 max-narrow:hidden',
  },
  { key: 'lead', label: 'projects.overview.column.lead', className: 'w-1/8 max-narrow:hidden' },
  {
    key: 'open',
    label: 'projects.overview.column.open',
    className: 'w-1/12 text-right max-narrow:hidden',
  },
  {
    key: 'why',
    label: 'projects.overview.column.why',
    className: 'w-1/4 pr-4 pl-3 max-narrow:hidden',
  },
] as const;

/** The four health counts as the table's filters, with All before them: what a click shows is said by its count. */
const HealthFilter = ({
  rows,
  chosen,
  onChoose,
}: {
  readonly rows: readonly OverviewRow[];
  readonly chosen: Health | null;
  readonly onChoose: (health: Health | null) => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const choice = (
    value: Health | null,
    label: string,
    count: number,
    mark: React.ReactNode,
  ): React.JSX.Element => (
    <button
      key={value ?? 'all'}
      type="button"
      aria-pressed={chosen === value}
      onClick={() => {
        onChoose(value);
      }}
      className={cn(
        'inline-flex h-control items-center gap-2 rounded-lg border-hairline px-3 text-label transition-colors duration-hover ease-standard max-narrow:h-touch',
        chosen === value
          ? 'border-border-default bg-surface-100 text-ink shadow-card'
          : 'border-transparent text-ink-muted hover:bg-surface-200 hover:text-ink',
        count === 0 && chosen !== value && 'text-ink-subtle',
      )}
    >
      {mark}
      <span>{label}</span>
      <span className="text-label text-ink tabular-nums">{format.number(count)}</span>
    </button>
  );
  return (
    <div
      role="group"
      aria-label={t('projects.overview.filter.label')}
      className="flex flex-wrap items-center gap-1"
    >
      {choice(null, t('projects.overview.filter.all'), rows.length, null)}
      {HEALTHS.map((health) =>
        choice(
          health,
          t(HEALTH_WORD[health]),
          rows.filter((row) => row.health === health).length,
          <span aria-hidden="true" className={cn('inline-flex', HEALTH_TONE[health])}>
            <HealthMark health={health} />
          </span>,
        ),
      )}
    </div>
  );
};

const FILTER_EMPTY = {
  late: 'projects.overview.filter.empty.late',
  at_risk: 'projects.overview.filter.empty.atRisk',
  on_track: 'projects.overview.filter.empty.onTrack',
  done: 'projects.overview.filter.empty.done',
} as const satisfies Readonly<Record<Health, string>>;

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
  const members = useMembers(workspace.id).data;
  const table = useRef<HTMLTableElement>(null);
  const opened = rows.find((row) => row.projectId === openedId);
  // The filter wins: a project the find opened is marked when it is among the rows the health shows, never shown in spite of it.
  const chosen = healthIn(search);
  // Done is the meeting's least concern: folded until asked for, or until it holds the project the find opened.
  // Unasked, it follows the marked row, which may be known only once an opened item is read; asked, it is the person's.
  const [doneAsked, setDoneAsked] = useState<boolean | null>(null);
  const doneOpen = doneAsked ?? opened?.health === 'done';
  const [focusedId, setFocusedId] = useState<string | null>(opened?.projectId ?? null);

  const groups = HEALTHS.filter((health) => chosen === null || chosen === health)
    .map((health) => ({ health, rows: rows.filter((row) => row.health === health) }))
    .filter((group) => group.rows.length > 0);
  const folded = (health: Health): boolean => health === 'done' && chosen === null && !doneOpen;
  const shown = groups.flatMap((group) => (folded(group.health) ? [] : group.rows));
  const tabStopId = shown.some((row) => row.projectId === focusedId)
    ? focusedId
    : (shown[0]?.projectId ?? null);

  useEffect(() => {
    if (openedId === null || !focusOpened) return;
    const row = table.current?.querySelector<HTMLElement>('[aria-current="true"]');
    row?.scrollIntoView({ block: 'nearest' });
    row?.focus();
  }, [openedId, focusOpened]);

  const choose = (health: Health | null): void => {
    const params = new URLSearchParams(search);
    if (health === null) params.delete(HEALTH_PARAM);
    else params.set(HEALTH_PARAM, health);
    // A project the find opened that the chosen health leaves out is let go with its mark, not kept out of sight.
    if (health !== null && opened !== undefined && opened.health !== health) {
      params.delete(PROJECT_PARAM);
    }
    const query = params.toString();
    const path = href('projectsOverview', { slug: workspace.slug });
    navigate(query === '' ? path : `${path}?${query}`);
  };

  return (
    <section aria-labelledby="projects-overview-table" className="flex flex-col gap-3">
      <VisuallyHidden asChild>
        <h2 id="projects-overview-table">{t('projects.overview.table.label')}</h2>
      </VisuallyHidden>
      <HealthFilter rows={rows} chosen={chosen} onChoose={choose} />
      {groups.length === 0 && chosen !== null ? (
        <p className="rounded-xl border-hairline border-border-subtle bg-table-surface px-4 py-6 text-center text-body text-ink-muted shadow-card">
          {t(FILTER_EMPTY[chosen])}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border-hairline border-border-subtle bg-table-surface shadow-card">
          <table
            ref={table}
            // Fixed columns on a wide window; on a phone, where four columns are hidden, the two left share the width.
            aria-labelledby="projects-overview-table"
            className="w-full table-fixed border-collapse text-left max-narrow:table-auto"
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
            <thead className="bg-table-head">
              <tr>
                {COLUMNS.map((column) => (
                  <th
                    key={column.key}
                    scope="col"
                    className={cn(
                      'py-2 pr-3 text-caption font-semibold text-ink',
                      column.key === 'project' && 'pl-4',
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
                <tr className="border-t-hairline border-border-subtle bg-table-group">
                  <th scope="rowgroup" colSpan={COLUMNS.length} className="py-2 pr-3 pl-4">
                    {group.health === 'done' && chosen === null ? (
                      <button
                        type="button"
                        aria-expanded={doneOpen}
                        onClick={() => {
                          setDoneAsked(!doneOpen);
                        }}
                        className="inline-flex items-center gap-2 rounded-sm text-label text-ink hover:text-accent-text max-narrow:min-h-touch"
                      >
                        <Icon name={doneOpen ? 'collapse' : 'expand'} size="sm" />
                        <GroupName health={group.health} count={group.rows.length} />
                      </button>
                    ) : (
                      <span className="inline-flex items-center gap-2 text-label">
                        <GroupName health={group.health} count={group.rows.length} />
                      </span>
                    )}
                  </th>
                </tr>
                {!folded(group.health) &&
                  group.rows.map((row) => (
                    <ProjectRow
                      key={row.projectId}
                      row={row}
                      members={members}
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
        </div>
      )}
    </section>
  );
};

/** A group's health in its tone, then how many it holds. */
const GroupName = ({
  health,
  count,
}: {
  readonly health: Health;
  readonly count: number;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  return (
    <>
      <span aria-hidden="true" className={cn('inline-flex', HEALTH_TONE[health])}>
        <HealthMark health={health} />
      </span>
      <span className={cn('font-semibold', HEALTH_TONE[health])}>{t(HEALTH_WORD[health])}</span>
      <span className="text-ink-muted tabular-nums">{format.number(count)}</span>
    </>
  );
};

export default OverviewTable;
