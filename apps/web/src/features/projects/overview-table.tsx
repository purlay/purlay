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
import { useEffect, useRef, useState } from 'react';
import type { OverviewRow, WorkspaceMember } from '@purlay/types';
import { Icon } from '../../components/icon';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { Translate } from '../../i18n/types';
import { PROJECT_PARAM } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { Avatar } from '../../ui/avatar';
import { cn } from '../../ui/cn';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import {
  HEALTHS,
  HEALTH_TABLE_TONE,
  HEALTH_TONE,
  HEALTH_WORD,
  HealthMark,
  type Health,
} from './health';
import { daysWords, reasonWords, shortDay } from './health-words';

const HEALTH_PARAM = 'health';

/** The health an address filters by, or null for all of them; anything else is all of them. */
export const healthIn = (search: string): Health | null => {
  const named = new URLSearchParams(search).get(HEALTH_PARAM);
  return HEALTHS.find((health) => health === named) ?? null;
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
    return <span className="text-ink-muted">{t('projects.overview.lead.none')}</span>;
  }
  // While the members load, a former member is not yet known to be one.
  if (members === undefined) return <span className="text-ink-muted">…</span>;
  const lead = members.find((member) => member.user.id === leadId)?.user;
  if (lead === undefined) {
    return <span className="text-ink-muted">{t('projects.overview.lead.former')}</span>;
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
const NONE = <span className="text-ink-muted">—</span>;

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
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const to = href('project', { slug: workspace.slug, projectId: row.projectId });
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
        'group cursor-pointer border-t-hairline border-table-divider align-middle outline-none transition-colors duration-hover ease-standard',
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
          <Link
            to="project"
            params={{ slug: workspace.slug, projectId: row.projectId }}
            tabIndex={-1}
            className="hover:underline"
          >
            {row.name}
          </Link>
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
            HEALTH_TABLE_TONE[row.health],
            row.health === 'late' && 'font-semibold',
          )}
        >
          <HealthMark health={row.health} onTable />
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
          <span className="block text-caption font-medium whitespace-normal text-table-danger-text">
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
  // Every other group opens and closes from its heading too; each starts open.
  const [closed, setClosed] = useState<ReadonlySet<Health>>(new Set());
  const isOpen = (health: Health): boolean =>
    health === 'done' ? doneOpen || chosen !== null : !closed.has(health);
  const [focusedId, setFocusedId] = useState<string | null>(opened?.projectId ?? null);

  const groups = HEALTHS.filter((health) => chosen === null || chosen === health)
    .map((health) => ({ health, rows: rows.filter((row) => row.health === health) }))
    .filter((group) => group.rows.length > 0);
  const folded = (health: Health): boolean => !isOpen(health);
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
        <p className="rounded-xl border-hairline border-table-border bg-table-surface px-4 py-6 text-center text-body text-ink-muted shadow-card">
          {t(FILTER_EMPTY[chosen])}
        </p>
      ) : (
        <div className="overflow-hidden rounded-xl border-hairline border-table-border bg-table-surface shadow-card">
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
                      'py-2 pr-3 text-caption font-medium text-ink-muted',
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
                <tr className="border-t-hairline border-table-divider bg-table-group">
                  <th scope="rowgroup" colSpan={COLUMNS.length} className="py-2 pr-3 pl-4">
                    <button
                      type="button"
                      aria-expanded={isOpen(group.health)}
                      onClick={() => {
                        if (group.health === 'done') {
                          setDoneAsked(!doneOpen);
                          return;
                        }
                        setClosed((was) => {
                          const next = new Set(was);
                          if (next.has(group.health)) next.delete(group.health);
                          else next.add(group.health);
                          return next;
                        });
                      }}
                      className="inline-flex items-center gap-2 rounded-sm text-label text-ink hover:text-accent-text max-narrow:min-h-touch"
                    >
                      <Icon name={isOpen(group.health) ? 'collapse' : 'expand'} size="sm" />
                      <GroupName health={group.health} count={group.rows.length} />
                    </button>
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
  // A pill of the group's tone with its count: the group is told apart by its word and glyph, the colour only follows them.
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-pill border-hairline border-current px-2 py-0',
        HEALTH_TABLE_TONE[health],
      )}
    >
      <HealthMark health={health} onTable />
      <span className="font-semibold">{t(HEALTH_WORD[health])}</span>
      <span className="text-ink-muted tabular-nums">{format.number(count)}</span>
    </span>
  );
};

export default OverviewTable;
