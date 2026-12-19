/**
 * Done lately (plan G4.4, D-413): under the sections, what the person finished in the last seven days by the workspace's day,
 * newest first, the first `DONE_LATELY_SHOWN` drawn and the rest said as a count. It is a record, not a section: no placement,
 * no box, no drag, no Move to; a row opens its item, where it is reopened. It folds as a section does, and says its own
 * loading, failure and emptiness on a line of its own, so the open work above never waits on it or fails with it.
 *
 * - **In the list** (`doneLinesOf`): its heading, rows and line join the window's lines after Do later.
 * - **With nothing open** (`DoneLatelyBlock`): the same heading and rows under "No open items", in a frame of their own.
 */
import { useMemo } from 'react';
import type { WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useRoute } from '../../../router/router-provider';
import { NO_PROJECT_ID, projectItemHref } from '../../../router/project-addresses';
import { cn } from '../../../ui/cn';
import { StatusGlyph } from '../../../ui/status-glyph';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { useWorkspace } from '../../shell/workspace';
import { shortDay } from '../health-words';
import { useProjectOverview } from '../overview-query';
import { HealthGlyph, PriorityMark, hueOfTone, pillLook, type HealthShape } from '../parts/pill';
import { TABLE_FRAME } from '../parts/table-frame';
import { WorkGlyph } from '../parts/work-glyph';
import { healthShapeOf } from '../projects-sidebar';
import { useWorkspaceDays } from '../workspace-days';
import { useDoneLately, useMyWorkProjects, type RowProject } from './my-work-data';
import { useKeyColumn } from './key-probe';
import { MINE_COL, RowKey, rowKeyOf } from './my-work-row';
import { DONE_LATELY_SHOWN } from './model';

/** What Done lately says on a line of its own instead of rows. */
export type DoneNote =
  | { readonly kind: 'loading' }
  | { readonly kind: 'failed' }
  | { readonly kind: 'empty' }
  | { readonly kind: 'noMatch'; readonly search: string }
  | { readonly kind: 'more'; readonly shown: number; readonly count: number };

export type DoneLine =
  | { readonly kind: 'doneHead'; readonly count: number | null; readonly collapsed: boolean }
  | { readonly kind: 'done'; readonly item: WorkItem }
  | { readonly kind: 'doneNote'; readonly note: DoneNote };

/** The read as the lines take it: the items newest first once read, and whether the read failed with none. */
export interface DoneRead {
  readonly items: readonly WorkItem[] | undefined;
  readonly failed: boolean;
}

/** Done lately's lines: its heading, then (open) its rows up to the bound and a line for what is not drawn or not there. */
export const doneLinesOf = (
  read: DoneRead,
  collapsed: boolean,
  search: string,
  matches: (item: WorkItem) => boolean,
): readonly DoneLine[] => {
  const head: DoneLine = { kind: 'doneHead', count: read.items?.length ?? null, collapsed };
  if (collapsed) return [head];
  const note = (each: DoneNote): DoneLine => ({ kind: 'doneNote', note: each });
  if (read.items === undefined) return [head, note({ kind: read.failed ? 'failed' : 'loading' })];
  if (read.items.length === 0) return [head, note({ kind: 'empty' })];
  const shown = read.items.filter(matches);
  if (shown.length === 0) return [head, note({ kind: 'noMatch', search: search.trim() })];
  const drawn = shown.slice(0, DONE_LATELY_SHOWN);
  const rows = drawn.map((item): DoneLine => ({ kind: 'done', item }));
  return shown.length > drawn.length
    ? [head, ...rows, note({ kind: 'more', shown: drawn.length, count: shown.length })]
    : [head, ...rows];
};

/**
 * Where Done lately is drawn: `list`, lines of the My work grid (gridcells, the sections' gap above the heading, every
 * column under the list's header); `block`, its own frame under `No open items`, with no header, so no due or priority.
 */
export type DonePlace = 'list' | 'block';

const cellRole = (place: DonePlace): { readonly role?: 'gridcell' } =>
  place === 'list' ? { role: 'gridcell' } : {};

/** The heading's inside: the fold, the pill with the done mark, its name and count, and what it holds. */
export const DoneHeadCells = ({
  count,
  collapsed,
  onToggle,
  place,
}: {
  readonly count: number | null;
  readonly collapsed: boolean;
  /** Its fold; none where it does not fold (the block with nothing open). */
  readonly onToggle?: () => void;
  readonly place: DonePlace;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const title = t('projects.mine.done.title');
  return (
    <div
      {...cellRole(place)}
      className={cn(
        'flex h-full items-end gap-3 border-b-hairline border-table-divider pr-3 pb-2 pl-3 max-phone:min-h-touch max-phone:items-center max-phone:pb-0',
        // On a phone the fold's 44 is the inset; with no fold the pill keeps the rows' edge.
        onToggle === undefined ? 'max-phone:pl-4' : 'max-phone:pl-1',
        // In the list it follows Do later: the sections' gap, which the list counts in the heading's height.
        place === 'list' && 'max-phone:pt-8',
      )}
    >
      {onToggle === undefined ? null : (
        <button
          type="button"
          tabIndex={-1}
          aria-expanded={!collapsed}
          aria-label={t(collapsed ? 'projects.mine.expand' : 'projects.mine.collapse', {
            section: title,
          })}
          onClick={onToggle}
          className="relative inline-grid size-control shrink-0 place-items-center rounded-md text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-tint-hover hover:text-ink max-phone:size-touch"
        >
          <WorkGlyph
            name="chevron"
            size="sm"
            turned={collapsed}
            className="transition-transform duration-step ease-standard"
          />
        </button>
      )}
      <span data-group-pill="" className={cn(pillLook('neutral', 'group'), 'gap-1-75')}>
        <StatusGlyph shape="check" />
        <span className="truncate">{title}</span>
        {count === null ? null : (
          <>
            <span className="tabular-nums">{format.number(count)}</span>
            <VisuallyHidden>{`, ${t('projects.mine.done.count', { count })}`}</VisuallyHidden>
          </>
        )}
      </span>
      <span className="mb-1 min-w-0 truncate text-control font-normal text-ink-tertiary max-phone:hidden">
        {t('projects.mine.done.note')}
      </span>
    </div>
  );
};

/** A line's inside where there are no rows: loading, failed (with Try again), nothing finished, no match, how many more. */
export const DoneNoteCells = ({
  note,
  onRetry,
  place,
}: {
  readonly note: DoneNote;
  readonly onRetry: () => void;
  readonly place: DonePlace;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const words =
    note.kind === 'loading'
      ? t('projects.mine.done.loading')
      : note.kind === 'failed'
        ? t('projects.mine.done.failed')
        : note.kind === 'empty'
          ? t('projects.mine.done.empty')
          : note.kind === 'noMatch'
            ? t('projects.mine.noMatch', { search: note.search })
            : t('projects.mine.done.more', {
                shown: format.number(note.shown),
                count: note.count,
              });
  return (
    <div
      {...cellRole(place)}
      {...(note.kind === 'loading' ? { 'aria-busy': true } : {})}
      className="flex h-full items-center gap-3 border-b-hairline border-table-divider pl-11 text-control font-normal text-ink-tertiary max-phone:min-h-touch max-phone:pl-4"
    >
      {note.kind === 'failed' ? (
        <WorkGlyph name="alert" size="sm" className="shrink-0 text-pill-red-ink" />
      ) : null}
      <span className="min-w-0 truncate">{words}</span>
      {note.kind === 'failed' ? (
        <button
          type="button"
          // In the list the row takes the focus and Enter; in the block nothing else does.
          {...(place === 'list' ? { tabIndex: -1 } : {})}
          onClick={(event) => {
            event.stopPropagation();
            onRetry();
          }}
          className="shrink-0 rounded-sm font-medium text-accent-text hover:underline"
        >
          {t('common.retry')}
        </button>
      ) : null}
    </div>
  );
};

/** The day an item was finished, in words: "Done today", else "Done" and its short day, by the workspace's day. */
const useDoneOn = (today: string): ((item: WorkItem) => string | null) => {
  const { t, locale } = useI18n();
  const { dayOf } = useWorkspaceDays();
  return (item) => {
    if (item.completedAt === null) return null;
    const day = dayOf(item.completedAt);
    return day === today
      ? t('projects.mine.done.today')
      : t('projects.mine.done.on', { date: shortDay(locale, day) });
  };
};

/**
 * A finished row's inside, in the open rows' columns (`MINE_COL`): nothing where the box is, the key and title with the
 * day it was finished, the project with its health, its status, its due day, its priority. On a phone the title, then the
 * project and the day it was finished.
 */
export const DoneRowCells = ({
  item,
  project,
  health,
  today,
  place,
  keyWidth,
}: {
  readonly item: WorkItem;
  readonly project: RowProject | undefined;
  readonly health: HealthShape | undefined;
  readonly today: string;
  readonly place: DonePlace;
  /** The list's key column (`key-probe.tsx`), the open rows' own; `null` until measured. */
  readonly keyWidth: number | null;
}): React.JSX.Element => {
  const { t } = useI18n();
  const doneOn = useDoneOn(today)(item);
  const cell = cellRole(place);
  const unread = item.projectId !== null && project === undefined;
  const key = rowKeyOf(item, project);
  const status = project?.detail.statuses.find((each) => each.id === item.statusId);
  const projectName = project?.detail.name ?? (unread ? '' : t('projects.none.title'));
  const cellClasses = 'flex h-full min-w-0 items-center px-2 max-phone:hidden';
  return (
    <span className="relative flex h-full items-center border-b-hairline border-table-divider text-row max-phone:items-start max-phone:py-2">
      {/* The box's column, empty: a record is not chosen, and a mark there would read as chosen. */}
      <span {...cell} className={cn(MINE_COL.check, 'max-phone:hidden')} />
      <span
        {...cell}
        className="flex h-full min-w-0 flex-1 items-center gap-2 pr-2 pl-1 max-phone:pl-4"
      >
        <span className="flex min-w-0 flex-1 flex-col gap-0-5">
          <span className="flex min-w-0 items-center gap-2">
            <WorkGlyph name="task" className="text-ink-tertiary max-phone:hidden" />
            <RowKey value={key} width={keyWidth} />
            <span
              className="min-w-0 truncate text-ink-secondary max-phone:line-clamp-2 max-phone:whitespace-normal"
              title={item.title}
            >
              {item.title}
            </span>
            {doneOn === null ? null : (
              <span className="shrink-0 text-fine-loose text-ink-tertiary max-phone:hidden">
                {doneOn}
              </span>
            )}
          </span>
          <span className="hidden min-w-0 items-center gap-2 text-fine text-ink-tertiary tabular-nums max-phone:flex">
            <span className="min-w-0 truncate">{projectName}</span>
            {doneOn === null ? null : <span className="shrink-0">{doneOn}</span>}
          </span>
        </span>
      </span>
      <span
        {...cell}
        className={cn(MINE_COL.project, cellClasses, 'gap-2 text-control font-normal')}
      >
        {health === undefined ? (
          <span aria-hidden="true" className="size-glyph shrink-0" />
        ) : (
          <HealthGlyph health={health} />
        )}
        <span className="min-w-0 truncate text-ink-secondary" title={projectName}>
          {projectName}
        </span>
      </span>
      <span {...cell} className={cn(MINE_COL.status, cellClasses)}>
        {unread ? null : status === undefined ? (
          <span className={pillLook('green', 'md')}>
            <StatusGlyph shape="check" />
            {t('projects.none.status.done')}
          </span>
        ) : (
          <span className={pillLook(hueOfTone(status.tone), 'md')}>
            <StatusGlyph shape={status.glyph} />
            {status.name}
          </span>
        )}
      </span>
      {place === 'block' ? null : (
        <DonePlanCells item={item} cell={cell} cellClasses={cellClasses} />
      )}
    </span>
  );
};

/** Its due day and priority, under the list's Due and Priority. */
const DonePlanCells = ({
  item,
  cell,
  cellClasses,
}: {
  readonly item: WorkItem;
  readonly cell: { readonly role?: 'gridcell' };
  readonly cellClasses: string;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  return (
    <>
      <span
        {...cell}
        className={cn(
          MINE_COL.due,
          cellClasses,
          'text-control font-normal tabular-nums whitespace-nowrap',
        )}
      >
        {item.dueOn === null ? (
          <span className="text-ink-tertiary">—</span>
        ) : (
          <span className="text-ink-secondary">{shortDay(locale, item.dueOn)}</span>
        )}
      </span>
      <span {...cell} className={cn(MINE_COL.prio, cellClasses)}>
        <PriorityMark
          priority={item.priority}
          label={t(`projects.priority.${item.priority}`)}
          compact
        />
      </span>
    </>
  );
};

/** Where a finished item opens: its project's panel, or No project's. */
export const doneItemHref = (slug: string, item: WorkItem): string =>
  projectItemHref(slug, item.projectId ?? NO_PROJECT_ID, item.id);

/** The health of every project in use, as the rows draw it beside the project's name. */
export const useProjectHealth = (): ReadonlyMap<string, HealthShape> => {
  const overview = useProjectOverview();
  return useMemo(() => {
    const map = new Map<string, HealthShape>();
    for (const row of overview.data?.rows ?? []) map.set(row.projectId, healthShapeOf(row));
    return map;
  }, [overview.data]);
};

/**
 * Done lately with nothing open (`No open items`): the same heading and rows in a frame of their own, under the state. Each row
 * is a button that opens its item; it does not fold, being the only list on the page. Nothing finished lately draws nothing.
 */
export const DoneLatelyBlock = ({
  today,
}: {
  readonly today: string;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const read = useDoneLately(today);
  const items = read.data;
  const projects = useMyWorkProjects(items ?? NO_ITEMS);
  const health = useProjectHealth();
  const projectOf = (item: WorkItem): RowProject | undefined =>
    item.projectId === null ? undefined : projects.byId.get(item.projectId);
  const keyColumn = useKeyColumn(
    (items ?? NO_ITEMS).map((item) => rowKeyOf(item, projectOf(item))),
  );
  if (items === undefined && !read.isError) return null;
  if (items?.length === 0) return null;
  const lines = doneLinesOf({ items, failed: read.isError }, false, '', () => true);
  return (
    <section
      aria-label={t('projects.mine.done.title')}
      className={cn(
        TABLE_FRAME,
        'relative mt-8 max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
      )}
    >
      {keyColumn.probe}
      <ul className="m-0 list-none p-0">
        {lines.map((line) => {
          if (line.kind === 'doneHead')
            return (
              <li key="head" className="h-row-comfortable">
                <DoneHeadCells place="block" count={line.count} collapsed={false} />
              </li>
            );
          if (line.kind === 'doneNote')
            return (
              <li key="note" className="h-touch">
                <DoneNoteCells place="block" note={line.note} onRetry={() => void read.refetch()} />
              </li>
            );
          const item = line.item;
          const project = projectOf(item);
          return (
            <li key={item.id} className="h-row-comfortable max-phone:h-row-phone">
              <button
                type="button"
                onClick={() => {
                  navigate(doneItemHref(workspace.slug, item));
                }}
                className="block h-full w-full text-left hover:bg-table-hover focus-visible:-outline-offset-focus"
              >
                <DoneRowCells
                  place="block"
                  item={item}
                  project={project}
                  health={item.projectId === null ? undefined : health.get(item.projectId)}
                  today={today}
                  keyWidth={keyColumn.width}
                />
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
};

const NO_ITEMS: readonly WorkItem[] = [];
