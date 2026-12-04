/**
 * A project's head and its views' bar, as the approved design draws them (2026-11-30): crumbs, the name, a line of its
 * health, lead, due date, current stage and progress; the people on it, Share and its menu; then the toolbar (search, filter,
 * grouping, sort, density, New item), with the views' compact switch (List, Board) before it below the narrow line and while
 * the sidebar is hidden: otherwise the sidebar's pages switch the views (left menu v1, decision 3).
 *
 * Data honesty: progress is counted by items done (the design's "by estimate" needs the rollup, M4); the conversation link is
 * M7 and is not drawn; Share copies the project's address, the only sharing there is.
 */
import * as Popover from '@radix-ui/react-popover';
import { memo, useMemo, useRef, useState } from 'react';
import type { ProjectDetail, SnapshotItem, WorkspaceMember } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import type { Formatters } from '../../i18n/format';
import type { PlainKey, Translate } from '../../i18n/types';
import { href } from '../../router/routes';
import { Link } from '../../router/router-provider';
import { cn } from '../../ui/cn';
import { Tooltip } from '../../ui/tooltip';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useWorkspace } from '../shell/workspace';
import { useWorkCopier } from './parts/work-toast';
import { shortDay } from './health-words';
import { useProjectOverview } from './overview-query';
import { DensitySwitch, segmentLook } from './parts/density-switch';
import { Face } from './parts/face';
import { HealthPill } from './parts/health-pill';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSeparator,
} from './parts/work-menu';
import { pageTitleClasses } from './parts/work-page';
import { rowChangesBetween } from './project-store';
import { containerLabel } from './project-work';
import type { ItemFilter, TreeGrouping, TreeSort } from '@purlay/types';
import { GROUPINGS, SORTS } from './views/project-views';
import type { ListDrag } from './views/manual-order';
import { MoreFiltersPanel, type FilterChoices } from './views/more-filters-panel';

const metaLabel = 'text-ink-tertiary';

/**
 * A name as a title draws it: a dash never starts a line, held to the word before it (G0a audit B6). Held by a span that does
 * not wrap, not by a no-break space, so the name read aloud and copied is the one written.
 */
const titleWords = (name: string): React.ReactNode =>
  name.split(/(\S+ [—–])/u).map((part, at) =>
    at % 2 === 1 ? (
      <span key={at} className="whitespace-nowrap">
        {part}
      </span>
    ) : (
      part
    ),
  );

/** The people items are assigned to, in the order their first item comes. */
const assigneesOf = (items: readonly SnapshotItem[]): string[] => {
  const seen = new Set<string>();
  for (const item of items) if (item.assigneeId !== null) seen.add(item.assigneeId);
  return [...seen];
};

/**
 * The ids of the people with items in the project, in the order their first item comes. Read on every change of an item at
 * 5 000 items: one pass, and the same list kept while nobody's items changed hands, so the head that draws the faces is not
 * drawn again for a status change (D-369).
 */
export const useAssigneeIds = (items: readonly SnapshotItem[]): readonly string[] => {
  const kept = useRef<readonly string[]>([]);
  const keptFrom = useRef<readonly SnapshotItem[]>([]);
  return useMemo(() => {
    const was = keptFrom.current;
    keptFrom.current = items;
    // The rows a patch replaced, as the snapshot tells them: the list as it was while none of them changed hands.
    const told = was.length > 0 ? rowChangesBetween(was, items) : undefined;
    if (told !== undefined) {
      if (told.every((change) => change.was.assigneeId === change.now.assigneeId))
        return kept.current;
    } else if (was.length === items.length && was.length > 0) {
      // Rows in the same places whose assignees all stayed: the list as it was, without a pass over every item.
      let moved = false;
      for (let at = 0; at < items.length && !moved; at++) {
        const before = was[at];
        const now = items[at];
        moved =
          before !== now && (before?.id !== now?.id || before?.assigneeId !== now?.assigneeId);
      }
      if (!moved) return kept.current;
    }
    const next = assigneesOf(items);
    const same =
      next.length === kept.current.length && next.every((id, at) => id === kept.current[at]);
    if (!same) kept.current = next;
    return kept.current;
  }, [items]);
};

/** How many of the project's tasks and sub-tasks are done, of how many: its stages and other containers are not counted. */
export interface Progress {
  readonly done: number;
  readonly total: number;
}

/**
 * The project's progress read from its items as the screen holds them, so a status changed in a view moves the header at once
 * (G0c PM-9): the project's own counts are read once and were not read again after a change. The same rule as the server's
 * `itemCounts`; the header is given the two numbers, so it is drawn again only when one of them changes.
 */
const progressOf = (
  project: Pick<ProjectDetail, 'types'>,
  items: readonly SnapshotItem[],
): Progress => {
  const containers = new Set(project.types.filter((type) => type.contains).map((type) => type.id));
  let total = 0;
  let done = 0;
  for (const item of items) {
    if (containers.has(item.typeId)) continue;
    total += 1;
    if (item.state === 'done') done += 1;
  }
  return { done, total };
};

/**
 * The project's progress after a change (D-369): from the last count, the rows a patch replaced weighed again, as the snapshot
 * tells them; counted whole (`progressOf`) for anything else.
 */
export const useProgress = (
  project: Pick<ProjectDetail, 'types'> | undefined,
  items: readonly SnapshotItem[],
): Progress => {
  const kept = useRef<{
    readonly project: Pick<ProjectDetail, 'types'>;
    readonly items: readonly SnapshotItem[];
    readonly progress: Progress;
  } | null>(null);
  return useMemo(() => {
    if (project === undefined) return { done: 0, total: 0 };
    const was = kept.current;
    const told = was?.project === project ? rowChangesBetween(was.items, items) : undefined;
    let progress = told === undefined || was === null ? progressOf(project, items) : was.progress;
    if (told !== undefined && told.length > 0) {
      const containers = new Set(
        project.types.filter((type) => type.contains).map((type) => type.id),
      );
      const weight = (item: SnapshotItem): Progress =>
        containers.has(item.typeId)
          ? { done: 0, total: 0 }
          : { done: item.state === 'done' ? 1 : 0, total: 1 };
      let { done, total } = progress;
      for (const change of told) {
        const before = weight(change.was);
        const after = weight(change.now);
        done += after.done - before.done;
        total += after.total - before.total;
      }
      // The same numbers keep the same object, so the header is not drawn again for a change between two open statuses.
      if (done !== progress.done || total !== progress.total) progress = { done, total };
    }
    kept.current = { project, items, progress };
    return progress;
  }, [project, items]);
};

/** The head's crumbs: back to Projects, and where the project stands (Active or Archived) once it is read. */
export const ProjectCrumbs = ({ trail }: { readonly trail?: string }): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <nav
      aria-label={t('projects.title')}
      // On a phone the crumb is a finger's 40 tall, drawn up into the page's empty top padding so the title moves 10, not 20
      // (G0a audit B4).
      className="mb-1-5 flex items-center gap-1-5 text-control font-normal text-ink-tertiary max-phone:-mt-2-5"
    >
      <Link
        to="projectsOverview"
        params={{ slug: workspace.slug }}
        // 20 tall as words; the press it takes is 28 (polish v5.2: no target under 24), 40 on a phone.
        className="relative rounded-sm transition-colors duration-hover ease-standard after:absolute after:-inset-x-0-5 after:-inset-y-1 hover:text-ink max-phone:inline-flex max-phone:h-10 max-phone:items-center max-phone:after:inset-y-0"
      >
        {t('projects.title')}
      </Link>
      {trail === undefined ? null : (
        <>
          <WorkGlyph name="chevron-right" size="xs" />
          <span>{trail}</span>
        </>
      )}
    </nav>
  );
};

/** Up to four faces of the people with items in the project, then how many more. */
const People = ({
  ids,
  members,
}: {
  readonly ids: readonly string[];
  readonly members: readonly WorkspaceMember[];
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  const people = useMemo(
    () =>
      ids.flatMap((id) => {
        const user = members.find((member) => member.user.id === id)?.user;
        return user === undefined ? [] : [user];
      }),
    [ids, members],
  );
  if (people.length === 0) return null;
  const more = people.length - 4;
  return (
    <span
      role="img"
      aria-label={t('projects.head.people', { count: people.length })}
      className="inline-flex max-phone:hidden"
    >
      {people.slice(0, 4).map((person, at) => (
        <Face
          key={person.id}
          name={person.displayName}
          username={person.username}
          size="lg"
          ringed
          className={at === 0 ? '' : '-ml-0-5'}
        />
      ))}
      {more > 0 && (
        <span
          aria-hidden="true"
          className="-ml-0-5 inline-grid size-face-md place-items-center rounded-pill bg-surface-well text-initials-md text-ink-secondary shadow-face-ring"
        >
          {`+${format.number(more)}`}
        </span>
      )}
    </span>
  );
};

export const ProjectHead = ({
  project,
  progress: counts,
  assigneeIds,
  members,
  menu,
}: {
  readonly project: ProjectDetail;
  /** Its progress as its items are now (`progressOf`). */
  readonly progress: Progress;
  /** The people with items in the project (`useAssigneeIds`), whose faces it draws. */
  readonly assigneeIds: readonly string[];
  readonly members: readonly WorkspaceMember[];
  /** The project's own menu items (edit, archive, delete); none for a person who may change nothing. */
  readonly menu: React.ReactNode | null;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { workspace } = useWorkspace();
  const copy = useWorkCopier();
  const overview = useProjectOverview();
  const row = overview.data?.rows.find((each) => each.projectId === project.id);
  const lead = members.find((member) => member.user.id === project.leadId)?.user;
  const progress = counts.total === 0 ? 0 : Math.round((counts.done / counts.total) * 100);
  return (
    <>
      <ProjectCrumbs
        trail={t(
          project.archivedAt === null ? 'projects.head.crumbActive' : 'projects.head.crumbArchived',
        )}
      />
      <div className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <h1 tabIndex={-1} className={pageTitleClasses}>
            {titleWords(project.name)}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-5 text-control font-normal text-ink-secondary max-phone:gap-x-4 max-phone:gap-y-2-5">
            {row === undefined ? null : <HealthPill row={row} />}
            <span className="inline-flex items-center gap-2">
              <span className={metaLabel}>{t('projects.work.lead')}</span>
              {lead === undefined ? (
                <span>{t('projects.overview.lead.none')}</span>
              ) : (
                <>
                  <Face name={lead.displayName} username={lead.username} size="sm" />
                  {lead.displayName}
                </>
              )}
            </span>
            {project.dueOn === null ? null : (
              <span className="inline-flex items-center gap-2">
                <span className={metaLabel}>{t('projects.head.due')}</span>
                <span className="tabular-nums">{shortDay(locale, project.dueOn)}</span>
              </span>
            )}
            {row?.stage == null ? null : (
              <span className="inline-flex min-w-0 items-center gap-2 max-phone:hidden">
                <span className={metaLabel}>{containerLabel(t, project)}</span>
                <span className="truncate">{row.stage}</span>
              </span>
            )}
            {counts.total === 0 ? null : (
              <span className="inline-flex items-center gap-2">
                <span className={metaLabel}>{t('projects.head.progress')}</span>
                <span
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={t('projects.head.progress')}
                  className="relative h-1-5 w-progress overflow-hidden rounded-bar bg-progress-track"
                >
                  <span
                    className="absolute inset-y-0 left-0 rounded-bar bg-accent transition-transform duration-layout ease-standard"
                    style={{ width: `${String(progress)}%` }}
                  />
                </span>
                <span className="tabular-nums">{format.percent(progress)}</span>
                <span className={cn(metaLabel, 'max-phone:hidden')}>
                  {t('projects.head.byCount')}
                </span>
              </span>
            )}
          </div>
        </div>
        <div className="ml-auto flex shrink-0 items-center gap-2">
          <People ids={assigneeIds} members={members} />
          <Tooltip look="slip" side="bottom" content={t('projects.head.shareTip')}>
            <WorkButton
              glyph="link"
              className="max-phone:hidden"
              onClick={() => {
                copy(
                  new URL(
                    href('project', { slug: workspace.slug, projectId: project.id }),
                    window.location.origin,
                  ).href,
                  t('projects.head.linkCopied'),
                );
              }}
            >
              {t('projects.head.share')}
            </WorkButton>
          </Tooltip>
          {menu === null ? null : (
            <WorkMenu
              align="end"
              label={t('projects.work.menu')}
              trigger={<WorkIconButton glyph="more" label={t('projects.work.menu')} />}
            >
              {menu}
            </WorkMenu>
          )}
        </div>
      </div>
    </>
  );
};

export interface Toolbar {
  readonly view: 'list' | 'board';
  /**
   * The sidebar's pages switch the views on a wide window (a project's level, left menu v1 decision 3): the head's switch is
   * then drawn below the narrow line only. With the sidebar hidden, and for the items in no project, which have no level of
   * their own, it is drawn everywhere.
   */
  readonly viewsInSidebar: boolean;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly only: 'mine' | 'overdue' | null;
  readonly overdueCount: number;
  readonly onOnly: (only: 'mine' | 'overdue' | null) => void;
  /** Whether the finished items are hidden (the address's `done=hide`), which a stand-up of hundreds of rows asks for. */
  readonly hideFinished: boolean;
  readonly onHideFinished: (hide: boolean) => void;
  /** How many filters hold, `only` and the finished hidden among them: what the Filter button counts (design §6.34). */
  readonly filterCount: number;
  /** Takes every filter away: `only`, the finished hidden and More filters' clauses. */
  readonly onClearFilters: () => void;
  /** More filters' clauses and the finished hidden, as the address holds them (addendum A2). */
  readonly filter: ItemFilter;
  readonly onFilter: (filter: ItemFilter) => void;
  readonly filterChoices: FilterChoices;
  /** How many items the filters leave, of all of them: More filters' live count. */
  readonly shownCount: number;
  readonly totalCount: number;
  readonly grouping: TreeGrouping | null;
  readonly onGrouping: (grouping: TreeGrouping | null) => void;
  readonly sort: TreeSort;
  readonly onSort: (sort: TreeSort) => void;
  /** Whether a List row can be dragged, and if not why (`listDrag`): the Sort menu says it (addendum A4). */
  readonly drag: ListDrag;
  /** Absent where an item cannot be added (an archived project, a guest). */
  readonly onNewItem?: () => void;
  /** Whether the person may move items (the Board's drag hint is for them). */
  readonly editable: boolean;
  /** Whether the project has stages (a container type): without, the List ungrouped is no grouping, not "Stage". */
  readonly staged: boolean;
  /** What its container is called, as a label: Stage, or an epic project's Epic (`containerLabel`). */
  readonly containerLabel: string;
  /**
   * Whether the project has no items at all: then there is nothing to filter, group, sort or space out, and its empty state
   * holds the one New item, so the bar offers the search alone (polish v5.2: one primary per region).
   */
  readonly empty: boolean;
}

/** Which button's menu asked for More filters: the Filter button, or a phone's one options button. */
type MoreAt = 'filter' | 'options';

const VIEWS = [
  { id: 'list', glyph: 'list', label: 'projects.view.list' },
  { id: 'board', glyph: 'board', label: 'projects.view.board' },
] as const satisfies readonly { id: string; glyph: WorkGlyphName; label: PlainKey }[];
/** The group menu's choices: the stages' tree (no grouping) first, then the product's groupings across levels. */
const GROUP_CHOICES: readonly {
  readonly value: TreeGrouping | null;
  readonly glyph: WorkGlyphName;
  readonly label: PlainKey;
}[] = [
  { value: null, glyph: 'flag', label: 'projects.toolbar.groupStage' },
  ...GROUPINGS.filter((grouping) => grouping !== 'stage').map((grouping) => ({
    value: grouping,
    glyph: grouping === 'status' ? ('task' as const) : ('user' as const),
    label: `projects.work.group.${grouping}` as const,
  })),
];

const groupWord = (grouping: TreeGrouping | null, staged: boolean): PlainKey =>
  grouping === null || grouping === 'stage'
    ? staged
      ? 'projects.toolbar.groupStage'
      : 'projects.work.group.none'
    : `projects.work.group.${grouping}`;

/**
 * The views' bar (memoised): drawn again when what it shows changes, never for a change of an item that leaves its toolbar
 * as it was, as a status change does (D-369: its three menus and its tips were drawn again for every status change).
 */
/**
 * What the Filter button says beside its name: the one filter that holds, in its words, or how many hold when there are more
 * (design §6.34: counted on the Filter button).
 */
const filterWord = (
  toolbar: Pick<Toolbar, 'only' | 'hideFinished' | 'filterCount'>,
  t: Translate,
  format: Formatters,
): string => {
  if (toolbar.filterCount > 1) return format.number(toolbar.filterCount);
  if (toolbar.only !== null)
    return t(toolbar.only === 'mine' ? 'projects.toolbar.mine' : 'projects.toolbar.overdue');
  return toolbar.hideFinished
    ? t('projects.toolbar.hideFinished')
    : format.number(toolbar.filterCount);
};

export const ViewRow = memo(function ViewRow({
  toolbar,
  onView,
}: {
  readonly toolbar: Toolbar;
  readonly onView: (view: 'list' | 'board') => void;
}): React.JSX.Element {
  const { t, format } = useI18n();
  const list = toolbar.view === 'list';
  // More filters… opens once the menu has gone, anchored on the button whose menu asked for it: Filter, or a phone's options.
  const [moreAt, setMoreAt] = useState<MoreAt | null>(null);
  const moreNext = useRef<MoreAt | null>(null);
  const anchors = useRef(new Map<MoreAt, HTMLElement>());
  const openMoreLater = (event: Event): void => {
    const at = moreNext.current;
    if (at === null) return;
    moreNext.current = null;
    event.preventDefault();
    setMoreAt(at);
  };
  const moreFilters = (at: MoreAt, trigger: React.ReactElement): React.JSX.Element => (
    <Popover.Root
      open={moreAt === at}
      onOpenChange={(open) => {
        if (!open) setMoreAt(null);
      }}
    >
      <Popover.Anchor asChild>
        <span
          ref={(element) => {
            if (element === null) anchors.current.delete(at);
            else anchors.current.set(at, element);
          }}
          className={cn('inline-flex', at === 'filter' ? 'max-phone:hidden' : 'phone:hidden')}
        >
          {trigger}
        </span>
      </Popover.Anchor>
      {moreAt === at ? (
        <MoreFiltersPanel
          choices={toolbar.filterChoices}
          filter={toolbar.filter}
          onFilter={toolbar.onFilter}
          shown={toolbar.shownCount}
          total={toolbar.totalCount}
          onCloseAutoFocus={(event) => {
            // Back to the button it was opened from: it has no trigger of its own to go back to.
            event.preventDefault();
            anchors.current.get(at)?.querySelector('button')?.focus();
          }}
        />
      ) : null}
    </Popover.Root>
  );
  const filterChoices = (at: MoreAt): React.JSX.Element => (
    <>
      <WorkMenuLabel>{t('projects.toolbar.filterLabel')}</WorkMenuLabel>
      <WorkMenuChoice
        checked={toolbar.only === 'mine'}
        mark={<WorkGlyph name="user" className="text-ink-tertiary" />}
        onSelect={() => {
          toolbar.onOnly(toolbar.only === 'mine' ? null : 'mine');
        }}
      >
        {t('projects.toolbar.mine')}
      </WorkMenuChoice>
      <WorkMenuChoice
        checked={toolbar.only === 'overdue'}
        mark={<WorkGlyph name="calendar" className="text-ink-tertiary" />}
        shortcut={format.number(toolbar.overdueCount)}
        onSelect={() => {
          toolbar.onOnly(toolbar.only === 'overdue' ? null : 'overdue');
        }}
      >
        {t('projects.toolbar.overdue')}
      </WorkMenuChoice>
      <WorkMenuSeparator />
      <WorkMenuChoice
        toggle
        checked={toolbar.hideFinished}
        mark={<WorkGlyph name="eye-off" className="text-ink-tertiary" />}
        onSelect={() => {
          toolbar.onHideFinished(!toolbar.hideFinished);
        }}
      >
        {t('projects.toolbar.hideFinished')}
      </WorkMenuChoice>
      <WorkMenuSeparator />
      <WorkMenuItem
        glyph="filter"
        onSelect={() => {
          moreNext.current = at;
        }}
      >
        {t('projects.filter.moreEntry')}
      </WorkMenuItem>
      {toolbar.filterCount === 0 ? null : (
        <>
          <WorkMenuSeparator />
          <WorkMenuItem
            glyph="close"
            onSelect={() => {
              toolbar.onClearFilters();
            }}
          >
            {t('projects.toolbar.clearFilter')}
          </WorkMenuItem>
        </>
      )}
    </>
  );
  const groupChoices = (
    <>
      <WorkMenuLabel>{t('projects.toolbar.groupLabel')}</WorkMenuLabel>
      {GROUP_CHOICES.map((choice) => (
        <WorkMenuChoice
          key={choice.value ?? 'stage'}
          checked={(toolbar.grouping ?? null) === choice.value}
          mark={<WorkGlyph name={choice.glyph} className="text-ink-tertiary" />}
          onSelect={() => {
            toolbar.onGrouping(choice.value);
          }}
        >
          {choice.value === null && toolbar.staged
            ? toolbar.containerLabel
            : t(choice.value === null ? groupWord(null, toolbar.staged) : choice.label)}
        </WorkMenuChoice>
      ))}
    </>
  );
  const sortChoices = (
    <>
      <WorkMenuLabel>{t('projects.toolbar.sortLabel')}</WorkMenuLabel>
      {SORTS.map((sort) => (
        <WorkMenuChoice
          key={sort}
          checked={toolbar.sort === sort}
          onSelect={() => {
            toolbar.onSort(sort);
          }}
        >
          {t(`projects.work.sort.${sort}`)}
        </WorkMenuChoice>
      ))}
      {toolbar.drag === 'sort' || toolbar.drag === 'narrowed' ? (
        <>
          <WorkMenuSeparator />
          <WorkMenuLabel>
            {t(
              toolbar.drag === 'sort'
                ? 'projects.toolbar.dragSort'
                : 'projects.toolbar.dragNarrowed',
            )}
          </WorkMenuLabel>
        </>
      ) : null}
    </>
  );
  return (
    <div className="mt-6 flex flex-wrap items-center gap-3">
      {/* One owner for the views (left menu v1, decision 3): on a wide window a project's sidebar pages switch them; below the
          narrow line, where the sidebar is a drawer, and while it is hidden, this compact switch does, on the same addresses.
          Never both at once. */}
      <div
        role="tablist"
        aria-label={t('projects.views.label')}
        className={cn(
          'inline-flex max-w-full shrink-0 gap-0-5 overflow-x-auto rounded-lg bg-surface-well p-0-75',
          toolbar.viewsInSidebar && 'narrow:hidden',
        )}
      >
        {VIEWS.map((each) => (
          <button
            key={each.id}
            type="button"
            role="tab"
            aria-selected={toolbar.view === each.id}
            onClick={() => {
              onView(each.id);
            }}
            className={cn(segmentLook(toolbar.view === each.id, 'control'), 'max-phone:h-9')}
          >
            <WorkGlyph
              name={each.glyph}
              className={toolbar.view === each.id ? 'text-accent-text' : 'text-ink-tertiary'}
            />
            {t(each.label)}
          </button>
        ))}
      </div>
      <div className="ml-auto flex flex-wrap items-center gap-2 max-phone:ml-0 max-phone:w-full">
        <label className="relative flex items-center max-phone:flex-1">
          <VisuallyHidden>{t('projects.toolbar.search')}</VisuallyHidden>
          <WorkGlyph
            name="search"
            className="pointer-events-none absolute left-2-5 text-ink-tertiary"
          />
          <input
            type="search"
            value={toolbar.query}
            autoComplete="off"
            placeholder={t('projects.toolbar.search')}
            onChange={(event) => {
              toolbar.onQuery(event.target.value);
            }}
            className="h-control w-search rounded-md border-hairline border-table-border bg-field pr-2-5 pl-8 text-control font-normal text-ink transition duration-hover ease-standard placeholder:text-ink-tertiary hover:border-edge-strong focus:border-accent focus:bg-table-surface focus:shadow-field-focus focus:outline-none max-phone:h-10 max-phone:w-full"
          />
        </label>
        {toolbar.empty
          ? null
          : moreFilters(
              'filter',
              <WorkMenu
                align="end"
                label={t('projects.toolbar.filterLabel')}
                onCloseAutoFocus={openMoreLater}
                trigger={
                  <WorkButton
                    glyph="filter"
                    data-filter-button=""
                    aria-pressed={toolbar.filterCount > 0}
                  >
                    {t('projects.toolbar.filter')}
                    {toolbar.filterCount === 0 ? null : (
                      <span className="font-normal text-ink-tertiary">
                        {filterWord(toolbar, t, format)}
                      </span>
                    )}
                  </WorkButton>
                }
              >
                {filterChoices('filter')}
              </WorkMenu>,
            )}
        {toolbar.empty ? null : list ? (
          <>
            <WorkMenu
              align="end"
              label={t('projects.toolbar.groupLabel')}
              trigger={
                <WorkButton glyph="group" className="max-phone:hidden">
                  {t('projects.toolbar.group')}
                  <span className="font-normal text-ink-tertiary">
                    {(toolbar.grouping === null || toolbar.grouping === 'stage') && toolbar.staged
                      ? toolbar.containerLabel
                      : t(groupWord(toolbar.grouping, toolbar.staged))}
                  </span>
                </WorkButton>
              }
            >
              {groupChoices}
            </WorkMenu>
            <WorkMenu
              align="end"
              label={t('projects.toolbar.sortLabel')}
              trigger={
                <WorkButton glyph="sort" className="max-phone:hidden">
                  {t('projects.toolbar.sort')}
                  <span className="font-normal text-ink-tertiary">
                    {t(`projects.work.sort.${toolbar.sort}`)}
                  </span>
                </WorkButton>
              }
            >
              {sortChoices}
            </WorkMenu>
            <DensitySwitch className="max-phone:hidden" />
          </>
        ) : !toolbar.editable ? null : (
          <span className="inline-flex items-center gap-1-5 text-meta-loose text-ink-tertiary max-phone:hidden">
            <WorkGlyph name="grip" size="sm" />
            {t('projects.toolbar.dragHint')}
          </span>
        )}
        {toolbar.empty
          ? null
          : // A phone has no room for three labelled buttons beside the search: one 40px button opens the three as one menu,
            // pressed while a filter keeps items out (G0a, the approved design hides them at 720 and below).
            moreFilters(
              'options',
              <WorkMenu
                align="end"
                label={t('projects.toolbar.viewOptions')}
                onCloseAutoFocus={openMoreLater}
                trigger={
                  <WorkButton
                    glyph="filter"
                    aria-label={t('projects.toolbar.viewOptions')}
                    data-filter-button=""
                    aria-pressed={toolbar.filterCount > 0}
                    className="w-10 px-0 aria-pressed:border-accent aria-pressed:text-accent-text"
                  >
                    {null}
                  </WorkButton>
                }
              >
                {filterChoices('options')}
                {list ? (
                  <>
                    <WorkMenuSeparator />
                    {groupChoices}
                    <WorkMenuSeparator />
                    {sortChoices}
                  </>
                ) : null}
              </WorkMenu>,
            )}
        {toolbar.onNewItem === undefined || toolbar.empty ? null : (
          // A toolbar's primary is the toolbar's height (32); only a page's head keeps the 36 (polish v5.2).
          <WorkButton tier="primary" glyph="plus" height="control" onClick={toolbar.onNewItem}>
            {t('projects.toolbar.newItem')}
          </WorkButton>
        )}
      </div>
    </div>
  );
});
