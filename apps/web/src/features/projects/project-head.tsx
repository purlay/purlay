/**
 * A project's head and its views' bar, as the approved design draws them (2026-11-30): crumbs, the name, a line of its
 * health, lead, due date, current stage and progress; the people on it, Share and its menu; then the toolbar (search, filter,
 * grouping, sort, density, New item) under the views bar, which owns the views at every width (`views/view-bar.tsx`, D-379).
 *
 * Data honesty: progress is counted by items done (the design's "by estimate" needs the rollup, M4); the conversation link is
 * M7 and is not drawn; Share copies the project's address, the only sharing there is.
 */
import * as Popover from '@radix-ui/react-popover';
import { memo, useMemo, useRef, useState } from 'react';
import type { ProjectDetail, SnapshotItem, WorkspaceMember } from '@purlay/types';
import type { ShippedViewKind } from './views/shipped-views';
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
import { useProjectOverview, useReadOverviewRow } from './overview-query';
import { CardOptionsMenu } from './parts/card-options-menu';
import { BoardFieldGroupChoices, boardLaneField } from './views/board-field-group';
import { ListDensitySwitch } from './parts/density-switch';
import { Face } from './parts/face';
import { HealthPill } from './parts/health-pill';
import { SplitActionButton, type SplitOption } from './parts/split-action-button';
import { WorkButton, WorkIconButton } from './parts/work-button';
import { toolbarSearchClasses } from './parts/work-field';
import { WorkGlyph, type WorkGlyphName } from './parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuGroup,
  WorkMenuItem,
  WorkMenuNote,
  WorkMenuSeparator,
} from './parts/work-menu';
import { crumbLinkClasses, pageTitleClasses } from './parts/work-page';
import { SkeletonBar } from './parts/work-states';
import { rowChangesBetween } from './project-store';
import { containerLabel } from './project-work';
import {
  fieldOfRef,
  groupsByKind,
  isFieldRef,
  type ItemFilter,
  type ItemGrouping,
  type ProjectField,
  type SavedViewDensity,
  type TreeGrouping,
  type TreeSort,
} from '@purlay/types';
import { glyphOf } from './fields/field-kinds';
import { fieldColumnOf } from './fields/field-text';
import { GROUPINGS } from './views/project-views';
import { SortChainSection, SortChoices, SortMenu } from './views/sort-menu';
import { sortValue } from './views/sort-words';
import type { ListDrag } from './views/manual-order';
import { MoreFiltersPanel, type FilterChoices } from './views/more-filters-panel';
import { FieldsPopover } from './views/fields-popover';
import type { ListColumnsState } from './views/list-columns';
import { BOARD_FIELDS } from './parts/view-fields';
import type { ColumnWidths } from './views/list-columns';

const metaLabel = 'text-ink-tertiary';
/** The Board's sorts, which are the List's own keys alone. */
const NO_FIELDS: readonly ProjectField[] = [];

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
      className="mb-2 flex items-center gap-1 text-control font-normal text-ink-tertiary max-phone:-mt-2-5"
    >
      <Link
        to="projectsOverview"
        params={{ slug: workspace.slug }}
        // On a phone drawn a finger's 40 tall, its words centred in it.
        className={cn(
          crumbLinkClasses,
          'max-phone:inline-flex max-phone:h-10 max-phone:items-center',
        )}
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
          <div className="mt-3 flex flex-wrap items-center gap-5 text-control font-normal text-ink-secondary max-phone:gap-x-4 max-phone:gap-y-3">
            {/* The overview's read says the health and the stage, and may land after the project: their places wait as bars
                so the line does not grow, or wrap on a phone, when it lands (D-441). */}
            {row !== undefined ? (
              <HealthPill row={row} />
            ) : overview.isPending ? (
              <span aria-hidden="true" className="inline-flex items-center">
                <SkeletonBar className="h-pill w-28 rounded-pill" />
                {'\u00a0'}
              </span>
            ) : null}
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
            {row?.stage != null ? (
              <span className="inline-flex min-w-0 items-center gap-2 max-phone:hidden">
                <span className={metaLabel}>{containerLabel(t, project)}</span>
                <span className="truncate">{row.stage}</span>
              </span>
            ) : row === undefined && overview.isPending ? (
              <span aria-hidden="true" className="inline-flex items-center gap-2 max-phone:hidden">
                <span className={metaLabel}>{containerLabel(t, project)}</span>
                <SkeletonBar className="w-16" />
                {'\u00a0'}
              </span>
            ) : null}
            {counts.total === 0 ? null : (
              <span className="inline-flex items-center gap-2">
                <span className={metaLabel}>{t('projects.head.progress')}</span>
                <span
                  role="progressbar"
                  aria-valuenow={progress}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-label={t('projects.head.progress')}
                  className="relative h-2 w-progress overflow-hidden rounded-pill bg-progress-track"
                >
                  <span
                    className="absolute inset-y-0 left-0 rounded-pill bg-accent transition-transform duration-layout ease-standard"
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

/**
 * One place of the meta line while the project is read, drawn as the place is (`ProjectHead`): its label and its value, a bar
 * each, so the line is about as long as it will be and wraps where it will (D-441).
 */
const WaitingPlace = ({
  desk = false,
  children,
}: {
  /** Hidden on a phone, as the place itself is. */
  readonly desk?: boolean;
  readonly children: React.ReactNode;
}): React.JSX.Element => (
  <span className={cn('inline-flex items-center gap-2', desk && 'max-phone:hidden')}>
    {children}
    {'\u00a0'}
  </span>
);

/**
 * The head while the project is read (UX §9, D-441): the crumbs, the title's line, the meta line with its places (health, lead,
 * due date, stage, progress), and Share and the menu beside the title, each at the height and about the width it will have, so
 * the views' bar and the view under it stand where they will when the project lands. The places' names are the words they will
 * be, in the reader's language, so the line wraps on a phone where it will; bars stand for what the project says. Which
 * places the project has (a due day, a stage, any work to show progress of) the overview's row says when it is already read as
 * the head is first drawn, as it is when the project is opened from the Overview or the sidebar (D-447). It is not read again
 * while the head waits: a row landing then would move everything under the head, as the project landing would. Without it every
 * place is drawn, and a project with fewer, or with longer words, draws its line a little shorter or longer.
 */
export const ProjectHeadWaiting = ({
  health = true,
  projectId,
}: {
  /** A project's head: its health, lead, due day, stage and progress. Off, the items with no project: two counts and words. */
  readonly health?: boolean;
  /** The project read, when it is known: its overview row says which places its head has. */
  readonly projectId?: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const row = useReadOverviewRow(projectId);
  return (
    <div data-head-place="">
      <ProjectCrumbs />
      <div aria-hidden="true" className="flex items-start gap-4">
        <div className="min-w-0 flex-1">
          <div className={cn(pageTitleClasses, 'flex items-center')}>
            <SkeletonBar className="h-5 w-2/5" />
            {'\u00a0'}
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-5 text-control max-phone:gap-x-4 max-phone:gap-y-3">
            {health ? (
              <>
                <WaitingPlace>
                  <SkeletonBar className="h-pill w-28 rounded-pill" />
                </WaitingPlace>
                <WaitingPlace>
                  <span className={metaLabel}>{t('projects.work.lead')}</span>
                  <SkeletonBar className="h-5 w-5 rounded-pill" />
                  <SkeletonBar className="w-20" />
                </WaitingPlace>
                {row?.dueOn === null ? null : (
                  <WaitingPlace>
                    <span className={metaLabel}>{t('projects.head.due')}</span>
                    <SkeletonBar className="w-10" />
                  </WaitingPlace>
                )}
                {row?.stage === null ? null : (
                  <WaitingPlace desk>
                    <SkeletonBar className="w-12" />
                    <SkeletonBar className="w-16" />
                  </WaitingPlace>
                )}
                {row?.totalItems === 0 ? null : (
                  <WaitingPlace>
                    <span className={metaLabel}>{t('projects.head.progress')}</span>
                    {/* The progress bar's own empty track, as it is drawn before any work is done. */}
                    <span className="block h-2 w-progress rounded-pill bg-progress-track" />
                    <SkeletonBar className="w-6" />
                    <SkeletonBar className="w-20 max-phone:hidden" />
                  </WaitingPlace>
                )}
              </>
            ) : (
              // The items with no project: their two counts, and on a desk the words that say what they are.
              <>
                <WaitingPlace>
                  <SkeletonBar className="w-12" />
                </WaitingPlace>
                <WaitingPlace>
                  <SkeletonBar className="w-12" />
                </WaitingPlace>
                <WaitingPlace desk>
                  <SkeletonBar className="w-28" />
                </WaitingPlace>
              </>
            )}
          </div>
        </div>
        {health ? (
          <div className="ml-auto flex shrink-0 items-center gap-2">
            <SkeletonBar className="h-control w-24 rounded-md max-phone:hidden" />
            <SkeletonBar className="h-control w-8 rounded-md" />
          </div>
        ) : null}
      </div>
    </div>
  );
};

/** New item's kinds, when it is a split: the options, the remembered default, and what running and choosing one do. */
interface NewItemKinds {
  readonly options: readonly SplitOption[];
  readonly defaultId: string;
  readonly onRun: (id: string) => void;
  readonly onChoose: (id: string) => void;
}

export interface Toolbar {
  /** The type of the view on screen: the List's controls (group, sort, density) or the Board's. */
  readonly view: ShippedViewKind;
  readonly query: string;
  readonly onQuery: (query: string) => void;
  readonly only: 'mine' | 'overdue' | null;
  readonly overdueCount: number;
  readonly onOnly: (only: 'mine' | 'overdue' | null) => void;
  /** Whether the finished items are hidden (the address's `done=hide`), which a stand-up of hundreds of rows asks for. */
  readonly hideFinished: boolean;
  readonly onHideFinished: (hide: boolean) => void;
  /** Blocked only (`filter.blocked`, G2 design §3.3): a check under the radios, so it combines with Mine or Overdue. */
  readonly blocked: boolean;
  /** How many items are blocked: the chips' count. */
  readonly blockedCount: number;
  readonly onBlocked: (blocked: boolean) => void;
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
  /** The project's own fields in its order (D-457, F6): the List groups by and sorts by them too. */
  readonly fields: readonly ProjectField[];
  /** Folds or opens every group of the List on this device (D-445): its stages in the plan, its groups otherwise. */
  readonly onFoldAll: (fold: boolean) => void;
  readonly sort: TreeSort;
  readonly onSort: (sort: TreeSort) => void;
  /** The fields the view hides, and how the Fields menu changes them (notion-gap #1). */
  readonly hidden: ReadonlySet<string>;
  readonly onHidden: (hidden: readonly string[]) => void;
  /** The List's column order past Item and its changed widths (D-433), and how Fields changes them with the hidden fields. */
  readonly order: readonly string[];
  readonly widths: ColumnWidths;
  readonly onColumns: (next: ListColumnsState) => void;
  /** The view's row and card density (D-394), kept with it, and how the List's keys and the Board's Card options change it. */
  readonly density: SavedViewDensity;
  readonly onDensity: (density: SavedViewDensity) => void;
  /** Whether the Board leaves out its columns with no card after the filter (D-464), and how the Group menu's check sets it. */
  readonly emptyLanesHidden: boolean;
  readonly onEmptyLanes: (hide: boolean) => void;
  /**
   * How many columns the Board's view hides by key that its grouping draws (D-464), and how they all come back: said by the
   * Group button and offered by its menu and a phone's options, where no scroll of the row hides them (#2210).
   */
  readonly hiddenLanes: number;
  readonly onShowLanes: () => void;
  /** The project's fields a Board's cards show (F7), by their columns' keys, and how Card options changes them. */
  readonly card: ReadonlySet<string>;
  readonly onCard: (card: readonly string[]) => void;
  /** Whether a List row can be dragged, and if not why (`listDrag`): the Sort menu says it (addendum A4). */
  readonly drag: ListDrag;
  /** Absent where an item cannot be added (an archived project, a guest). Makes the default kind. */
  readonly onNewItem?: () => void;
  /**
   * The kinds the person may add, where there are two or more (a task, a bug, an epic): New item is then a split whose menu
   * makes any of them and remembers the last one as its default (buttons v1 §7).
   */
  readonly newItemKinds?: NewItemKinds;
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

/** Each grouping's mark in the group menu. */
const GROUP_GLYPH: Readonly<Record<Exclude<ItemGrouping, 'stage'>, WorkGlyphName>> = {
  status: 'task',
  assignee: 'user',
  priority: 'signal',
  due: 'calendar',
  label: 'tag',
};

/** The group menu's choices: the stages' tree (no grouping) first, then the product's groupings across levels. */
const GROUP_CHOICES: readonly {
  readonly value: TreeGrouping | null;
  readonly glyph: WorkGlyphName;
  readonly label: PlainKey;
}[] = [
  { value: null, glyph: 'flag', label: 'projects.toolbar.groupStage' },
  ...GROUPINGS.filter((grouping) => grouping !== 'stage').map((grouping) => ({
    value: grouping,
    glyph: GROUP_GLYPH[grouping],
    label: `projects.work.group.${grouping}` as const,
  })),
];

/** The Board's: its columns by status (its own), or by person (views gap V2). */
const BOARD_GROUP_CHOICES: readonly {
  readonly value: TreeGrouping | null;
  readonly glyph: WorkGlyphName;
  readonly label: PlainKey;
}[] = [
  { value: null, glyph: 'task', label: 'projects.work.group.status' },
  { value: 'assignee', glyph: 'user', label: 'projects.work.group.assignee' },
];

/** What the Group button says after its label: the grouping's name, a field's own (D-457, F6), or the stages'. */
const groupWord = (
  t: Translate,
  grouping: TreeGrouping | null,
  staged: boolean,
  fields: readonly ProjectField[],
): string => {
  if (grouping !== null && isFieldRef(grouping))
    return fieldOfRef(fields, grouping)?.name ?? t('projects.work.group.none');
  return t(
    grouping === null || grouping === 'stage'
      ? staged
        ? 'projects.toolbar.groupStage'
        : 'projects.work.group.none'
      : `projects.work.group.${grouping}`,
  );
};

/**
 * The views' bar (memoised): drawn again when what it shows changes, never for a change of an item that leaves its toolbar
 * as it was, as a status change does (D-369: its three menus and its tips were drawn again for every status change).
 */
/**
 * What the Filter button says beside its name: the one filter that holds, in its words, or how many hold when there are more
 * (design §6.34: counted on the Filter button).
 */
const filterWord = (
  toolbar: Pick<Toolbar, 'only' | 'hideFinished' | 'filterCount' | 'blocked'>,
  t: Translate,
  format: Formatters,
): string => {
  const onlyWord =
    toolbar.only === null
      ? null
      : t(toolbar.only === 'mine' ? 'projects.toolbar.mine' : 'projects.toolbar.overdue');
  // Blocked alone, or with Mine or Overdue: said in words ("Overdue, Blocked"), as the design's toolbar reads.
  if (toolbar.blocked && toolbar.filterCount === 1) return t('projects.chip.blocked');
  if (toolbar.blocked && toolbar.filterCount === 2 && onlyWord !== null)
    return `${onlyWord}, ${t('projects.chip.blocked')}`;
  if (toolbar.filterCount > 1) return format.number(toolbar.filterCount);
  if (onlyWord !== null) return onlyWord;
  return toolbar.hideFinished
    ? t('projects.toolbar.hideFinished')
    : format.number(toolbar.filterCount);
};

export const ViewRow = memo(function ViewRow({
  toolbar,
}: {
  readonly toolbar: Toolbar;
}): React.JSX.Element {
  const { t, format } = useI18n();
  const list = toolbar.view === 'list';
  // The Timeline has no group or sort of its own: its controls (zoom, Today, No dates) are drawn by the view (D-398).
  const board = toolbar.view === 'board';
  // A phone's Sort chain, kept open while its options are shut (`SortChainSection`).
  const [chainOpen, setChainOpen] = useState(false);
  // The single-select field the Board's columns are made of, while the view is grouped by one (F7).
  const laneField = boardLaneField(toolbar.grouping, toolbar.fields);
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
    <WorkMenuGroup label={t('projects.toolbar.filterLabel')}>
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
      <WorkMenuChoice
        toggle
        checked={toolbar.blocked}
        mark={<WorkGlyph name="lock" className="text-ink-tertiary" />}
        shortcut={format.number(toolbar.blockedCount)}
        onSelect={() => {
          toolbar.onBlocked(!toolbar.blocked);
        }}
      >
        {t('projects.filter.blockedOnly')}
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
    </WorkMenuGroup>
  );
  const groupChoices = (
    <WorkMenuGroup label={t('projects.toolbar.groupLabel')}>
      {GROUP_CHOICES.map((choice) => (
        <WorkMenuChoice
          key={choice.value ?? 'stage'}
          checked={(toolbar.grouping ?? null) === choice.value}
          mark={<WorkGlyph name={choice.glyph} className="text-ink-tertiary" />}
          // Grouped by label, an item stands once, under its first (spec §4.4): said where the choice is made.
          {...(choice.value === 'label'
            ? { description: t('projects.toolbar.groupLabelFirst') }
            : {})}
          onSelect={() => {
            toolbar.onGrouping(choice.value);
          }}
        >
          {choice.value === null && toolbar.staged
            ? toolbar.containerLabel
            : choice.value === null
              ? groupWord(t, null, toolbar.staged, toolbar.fields)
              : t(choice.label)}
        </WorkMenuChoice>
      ))}
    </WorkMenuGroup>
  );
  // The project's own fields a List groups by, after its own groupings (D-457, F6): a select, a person, a checkbox, one value
  // an item, so every item stands in one group; why the others are not here is said under them.
  const groupedFields = toolbar.fields.filter((field) => groupsByKind(field.kind));
  const fieldGroupChoices =
    toolbar.fields.length === 0 ? null : (
      <>
        <WorkMenuSeparator />
        <WorkMenuGroup label={t('projects.fieldViews.heading')}>
          {groupedFields.map((field) => {
            const ref = fieldColumnOf(field);
            return (
              <WorkMenuChoice
                key={field.id}
                checked={toolbar.grouping === ref}
                mark={<WorkGlyph name={glyphOf(field)} className="text-ink-tertiary" />}
                onSelect={() => {
                  toolbar.onGrouping(ref);
                }}
              >
                {field.name}
              </WorkMenuChoice>
            );
          })}
          {groupedFields.length === toolbar.fields.length ? null : (
            <WorkMenuNote>{t('projects.fieldViews.groupNote')}</WorkMenuNote>
          )}
        </WorkMenuGroup>
      </>
    );
  // Every group folded or opened at once (spec §4.4), on this device as each fold is; the chevrons point as a heading's do.
  // A plan without stages has no heading to fold.
  const foldChoices =
    toolbar.grouping === null && !toolbar.staged ? null : (
      <>
        <WorkMenuSeparator />
        <WorkMenuItem
          glyph="chevron-right"
          onSelect={() => {
            toolbar.onFoldAll(true);
          }}
        >
          {t('projects.toolbar.foldAll')}
        </WorkMenuItem>
        <WorkMenuItem
          glyph="chevron"
          onSelect={() => {
            toolbar.onFoldAll(false);
          }}
        >
          {t('projects.toolbar.openAll')}
        </WorkMenuItem>
      </>
    );
  const boardGroupChoices = (
    <WorkMenuGroup label={t('projects.toolbar.groupLabel')}>
      {BOARD_GROUP_CHOICES.map((choice) => (
        <WorkMenuChoice
          key={choice.value ?? 'status'}
          checked={
            laneField === null &&
            (toolbar.grouping === 'assignee' ? 'assignee' : null) === choice.value
          }
          mark={<WorkGlyph name={choice.glyph} className="text-ink-tertiary" />}
          onSelect={() => {
            toolbar.onGrouping(choice.value);
          }}
        >
          {t(choice.label)}
        </WorkMenuChoice>
      ))}
      <BoardFieldGroupChoices
        fields={toolbar.fields}
        chosen={laneField}
        onChoose={toolbar.onGrouping}
      />
    </WorkMenuGroup>
  );
  // The Board's columns: its grouping, then the check that leaves out the ones with no card (D-464). The menu stays open on
  // it, so the columns are seen to go at once. One fragment for a desk's Group menu and a phone's options.
  const boardColumnChoices = (
    <>
      {boardGroupChoices}
      <WorkMenuSeparator />
      <WorkMenuChoice
        toggle
        keepOpen
        checked={toolbar.emptyLanesHidden}
        mark={<WorkGlyph name="eye-off" className="text-ink-tertiary" />}
        onSelect={() => {
          toolbar.onEmptyLanes(!toolbar.emptyLanesHidden);
        }}
      >
        {t('projects.board.hideEmpty')}
      </WorkMenuChoice>
      {toolbar.hiddenLanes > 0 ? (
        <WorkMenuItem glyph="eye" onSelect={toolbar.onShowLanes}>
          {t('projects.board.showHidden', { count: toolbar.hiddenLanes })}
        </WorkMenuItem>
      ) : null}
    </>
  );
  // One key at a time, for the Board (which reads the first key alone) and a phone's options: the chain's other keys are kept
  // after it and named (D-432, spec §10). The List's phone sorts by the project's own fields too (D-457, F6); the Board reads its
  // own keys alone.
  const sortChoices = (
    <WorkMenuGroup label={t('projects.toolbar.sortLabel')}>
      <SortChoices
        chain={toolbar.sort}
        onSort={toolbar.onSort}
        fields={list ? toolbar.fields : NO_FIELDS}
        drag={toolbar.drag}
        desk={false}
      />
    </WorkMenuGroup>
  );
  const sortMenu = list ? (
    <SortMenu
      chain={toolbar.sort}
      onSort={toolbar.onSort}
      drag={toolbar.drag}
      fields={toolbar.fields}
      className="max-phone:hidden"
    />
  ) : (
    <WorkMenu
      align="end"
      label={t('projects.toolbar.sortLabel')}
      trigger={
        <WorkButton glyph="sort" className="max-phone:hidden">
          {t('projects.toolbar.sort')}
          <span className="font-normal text-ink-tertiary">
            {sortValue(t, toolbar.sort.slice(0, 1), toolbar.fields)}
          </span>
        </WorkButton>
      }
    >
      {sortChoices}
    </WorkMenu>
  );
  return (
    // The view's own controls, under the views bar (views spec §2): the search first, New item at the row's end.
    <div className="mt-3-25 flex flex-wrap items-center gap-2">
      {/* Narrower than a desk the search gives up its width first, down to 120 px, so New item keeps the line at 1180 (spec §3.4). */}
      <label className="relative flex items-center max-desk:min-w-30 max-desk:max-w-search max-desk:flex-1 max-phone:max-w-none max-phone:min-w-0">
        <VisuallyHidden>{t('projects.toolbar.search')}</VisuallyHidden>
        <WorkGlyph
          name="search"
          className="pointer-events-none absolute left-3 text-ink-tertiary"
        />
        <input
          type="search"
          value={toolbar.query}
          autoComplete="off"
          placeholder={t('projects.toolbar.search')}
          onChange={(event) => {
            toolbar.onQuery(event.target.value);
          }}
          className={cn(toolbarSearchClasses, 'max-desk:w-full')}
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
      {toolbar.empty || !(list || board) ? null : list ? (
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
                    : groupWord(t, toolbar.grouping, toolbar.staged, toolbar.fields)}
                </span>
              </WorkButton>
            }
          >
            {groupChoices}
            {fieldGroupChoices}
            {foldChoices}
          </WorkMenu>
          {sortMenu}
          <FieldsPopover
            hidden={[...toolbar.hidden]}
            order={toolbar.order}
            widths={toolbar.widths}
            onColumns={toolbar.onColumns}
            density={toolbar.density}
            onDensity={toolbar.onDensity}
            className="max-phone:hidden"
          />
          {/* Below a desk's width the density is in Fields, so New item keeps the toolbar's line (review visual S10). */}
          <ListDensitySwitch
            density={toolbar.density}
            onChoose={toolbar.onDensity}
            className="max-desk:hidden"
          />
        </>
      ) : (
        // The Board's own (UI-C, views gap V2): Group (its columns by status or by person) and Sort, then its Fields, the List's
        // control with the card's lines, and its card options, whose foot says how to move a card to who may move one.
        <>
          <WorkMenu
            align="end"
            label={t('projects.toolbar.groupLabel')}
            trigger={
              <WorkButton glyph="group" className="max-phone:hidden">
                {t('projects.toolbar.group')}
                <span className="font-normal text-ink-tertiary">
                  {laneField?.name ??
                    t(
                      toolbar.grouping === 'assignee'
                        ? 'projects.work.group.assignee'
                        : 'projects.work.group.status',
                    )}
                </span>
                {toolbar.hiddenLanes > 0 ? (
                  <span className="font-normal text-ink-tertiary tabular-nums">
                    {t('projects.board.hiddenCount', { count: toolbar.hiddenLanes })}
                  </span>
                ) : null}
              </WorkButton>
            }
          >
            {boardColumnChoices}
          </WorkMenu>
          {sortMenu}
          {/* The card's fields and density, the view's, are in Card options with its colour, the person's (Board design v1). */}
          <CardOptionsMenu
            fields={BOARD_FIELDS}
            hidden={toolbar.hidden}
            onHidden={toolbar.onHidden}
            card={toolbar.card}
            onCard={toolbar.onCard}
            density={toolbar.density}
            onDensity={toolbar.onDensity}
            columnsAreStatuses={laneField === null && toolbar.grouping !== 'assignee'}
            {...(toolbar.editable ? { moveHint: t('projects.toolbar.dragHint') } : {})}
          />
        </>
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
                  press="grown"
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
              {list || board ? (
                <>
                  <WorkMenuSeparator />
                  {list ? groupChoices : boardColumnChoices}
                  {list ? fieldGroupChoices : null}
                  <WorkMenuSeparator />
                  {sortChoices}
                  {/* The List's whole chain, which a phone, with no head to Shift+click, builds here alone (D-432). */}
                  {list ? (
                    <SortChainSection
                      chain={toolbar.sort}
                      onSort={toolbar.onSort}
                      fields={toolbar.fields}
                      open={chainOpen}
                      onOpenChange={setChainOpen}
                      desk={false}
                    />
                  ) : null}
                </>
              ) : null}
            </WorkMenu>,
          )}
      {toolbar.onNewItem === undefined || toolbar.empty ? null : toolbar.newItemKinds !==
          undefined && toolbar.newItemKinds.options.length > 1 ? (
        <SplitActionButton
          {...toolbar.newItemKinds}
          label={t('projects.toolbar.newItem')}
          moreLabel={t('projects.toolbar.otherKinds')}
          describeDefault={(option) => t('projects.toolbar.makesKind', { kind: option.label })}
          className="ml-auto"
        />
      ) : (
        // A toolbar's primary is the toolbar's height (32); only a page's head keeps the 36 (polish v5.2).
        <WorkButton
          tier="primary"
          glyph="plus"
          height="control"
          press="grown"
          onClick={toolbar.onNewItem}
          className="ml-auto"
        >
          {t('projects.toolbar.newItem')}
        </WorkButton>
      )}
    </div>
  );
});
