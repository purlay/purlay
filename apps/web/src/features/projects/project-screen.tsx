/**
 * A project (design §6.10, §6.17, §6.25; D-366): its header — name, health in words with the reason, lead, dates, current stage
 * and a menu to edit, archive or delete it — and its views over the project's snapshot, List as a tree and Board, with an item
 * open in the panel beside them (`?item=`), so opening and closing an item never leaves the screen or its scroll.
 *
 * - **A change is shown at once** (`item-change.ts`): the row moves in the frame of the click, the server's answer settles
 *   it, and a refusal moves it back with the reason beside it; somebody else's write landing between is said, with their name.
 * - **Waiting has the screen's shape**: the header and a skeleton of indented rows, so nothing moves when the data lands.
 * - **Gone is not found**: a project of another workspace, or deleted, says so with the way back to the overview.
 *
 * A chunk of its own, loaded by the project's address; each view, the panel and the dialogs are chunks of theirs.
 */
import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import {
  filterClauses,
  itemKeyOf,
  type ItemFilter,
  type ProjectDetail,
  type ProjectField,
  type ProjectLabel,
  type ProjectStatus,
  type ProjectSnapshot,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type WorkItem,
  type WorkspaceMember,
} from '@purlay/types';
import { isApiError } from '../../data/errors';
import { codeOf, failureKey, useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMembers } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { commentInSearch, itemInSearch, projectItemHref } from '../../router/project-addresses';
import { href } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { useWorkToast, requestDetail } from './parts/work-toast';
import { VisuallyHidden } from '../../ui/visually-hidden';
import { useSession } from '../session/session';
import { useTabPlace } from '../shell/tab-title';
import { useWorkspace } from '../shell/workspace';
import { conflictOf, courseOf } from './conflict';
import { useOptimisticChanges, type ChangeGuard } from './optimistic-change';
import { useScreenKeys } from './screen-keys';
import { WorkGlyph } from './parts/work-glyph';
import {
  WorkMenu,
  WorkMenuChoice,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuSeparator,
} from './parts/work-menu';
import { PageTitle, pageTitleClasses } from '../../ui/page-head';
import { WorkPage, viewRoomClasses } from './parts/work-page';
import { SkeletonRows, WorkError, WorkState } from './parts/work-states';
import { hueOfTone } from './parts/pill';
import { SkeletonBoard } from './views/board-skeleton';
import { SkeletonCalendar } from './views/calendar-skeleton';
import { SkeletonTimeline } from './views/timeline-skeleton';
import { WorkButton, workButtonClasses } from './parts/work-button';
import {
  ProjectCrumbs,
  ProjectHead,
  ProjectHeadWaiting,
  ViewRow,
  useAssigneeIds,
  useProgress,
  type Toolbar,
} from './project-head';
import { projectSnapshotKey, rowChangesBetween, useProjectSnapshot } from './project-store';
import { NO_LINKED, NO_LINKS, blockingOf, type Blocking } from './blocking';
import {
  NO_PROJECT_ID,
  noProjectDetail,
  useNoProjectChanges,
  useNoProjectSnapshot,
} from './no-project';
import { NoProjectHead } from './no-project-head';
import { FieldManagementProvider } from './fields/field-management';
import { placeOfValueField } from './fields/field-values';
import {
  addContainerWords,
  containerLabel,
  currentStageOf,
  isContainer,
  isWork,
  itemsShown,
  overdueCountOf,
  type OverdueCount,
  refusalLines,
  useUnlinkRights,
  stageType,
  typesToAdd,
  useCanGovernProject,
  useProject,
  workCountOf,
  useLeadsProject,
  useWorkRights,
} from './project-work';
import {
  knownPeople,
  useCanEditProjects,
  useDescribeWorkFailure,
  useProjectsApi,
} from './projects-api';
import { useToday } from './today';
import { useNewTitle, useCreateItem } from './item-change';
import { useItemMove } from './moves-under-way';
import { fallbackOrder, kindGlyph, newItemContext, newItemKindOptions } from './new-item-kinds';
import { useRememberedChoice } from './parts/remembered-choice';
import { FieldError } from './parts/work-field';
import { cn } from '../../ui/cn';
import type { KnownValues } from './views/more-filters';
import type { FilterChoices } from './views/more-filters-panel';
import { listDrag } from './views/manual-order';
import { NEW_PARAM, asksNewItem } from './new-item';
import {
  PROJECT_VIEWS,
  plainOf,
  standardView,
  type BlockedRefusal,
  type ItemChange,
  type Note,
  type PanelAsk,
  type ProjectViewProps,
  type ProjectWork,
  type SaidByView,
  type WorkActions,
  type WorkView,
} from './views/project-views';
import { componentOf, preloadView } from './views/view-chunks';
import { ChangedCluster, ViewBar } from './views/view-bar';
import { useViewBar } from './views/use-view-bar';
import { ViewsEmptyHint } from './views/add-view-menu';
import { boardGroupingOf, boardGroupingPart, boardLanes } from './views/board-lanes';
import { densityOf, hiddenOf, lanesOf } from './views/view-state';
import { cardPart } from './views/card-fields';
import { NO_WIDTHS, columnOrder as orderOfColumns } from './views/list-columns';
import { useViewArrival, useViewMotion } from './views/view-motion';
import { preloadable, usePreloadWhenIdle } from './parts/preloadable';
import { WorkConfirmDialog } from './parts/work-dialog';
import { FinishAnywayDialog } from './finish-anyway-dialog';
import { SummaryStrip, SummaryStripWaiting } from './parts/summary-strip';
import { PanelWaiting } from './parts/panel-waiting';
import { sortSentence } from './views/sort-words';

const { Component: ItemPanel, preload: preloadItemPanel } = preloadable(
  () => import('./item-panel'),
);
/** What a person opens next from a project: its other views and an item's panel, fetched once the screen is idle (D-369). */
const NEXT_CHUNKS = [
  preloadItemPanel,
  ...PROJECT_VIEWS.map((view) => (): Promise<unknown> => preloadView(view)),
];
const EditProjectDialog = lazy(() => import('./edit-project-dialog'));
const NewItemDialog = lazy(() => import('./new-item-dialog'));

const ITEM_PARAM = 'item';
/** No members yet, one array for every render, so what is memoised over them is not drawn again for nothing. */
const NO_MEMBERS: readonly WorkspaceMember[] = [];
const NO_ITEMS: readonly SnapshotItem[] = [];
const NO_LABELS: readonly ProjectLabel[] = [];
const NO_FIELDS: readonly ProjectField[] = [];

/** The filter with Blocked only chosen, or without it: left out rather than `false`, so a plain view's state stays plain. */
const withBlocked = (filter: ItemFilter, blocked: boolean): ItemFilter =>
  Object.fromEntries(
    Object.entries({ ...filter, blocked: blocked || undefined }).filter(
      ([, value]) => value !== undefined,
    ),
  );

/** The ids of the people a project's screen knows, `null` until the members are read. */
const idsOf = (
  people: readonly { readonly id: string }[] | undefined,
): ReadonlySet<string> | null =>
  people === undefined ? null : new Set(people.map((person) => person.id));

/** How long a note stays beside a row: long enough to read twice, not so long that it is stale. */
const NOTE_MS = 10_000;

/** The words for a field another person changed meanwhile, as `changedElsewhere` names it. */
const FIELD_WORDS: Readonly<Record<string, PlainKey>> = {
  title: 'projects.work.field.title',
  state: 'projects.work.field.status',
  statusId: 'projects.work.field.status',
  assigneeId: 'projects.work.field.assignee',
  parentId: 'projects.work.field.place',
  startsOn: 'projects.work.field.start',
  dueOn: 'projects.work.field.due',
  estimateMinutes: 'projects.work.field.estimate',
  remainingMinutes: 'projects.work.field.remaining',
  priority: 'projects.work.field.priority',
  labelRefs: 'projects.work.field.labels',
};

/**
 * Whether the view that asked says a refusal itself, so the screen does not say it twice: a change that never left (`unsent`), in
 * its own toast with Try again (D-448), or what stopped a run of many, in the run's one toast.
 */
const isSaidByView = (failure: unknown, unsent: boolean, byView: SaidByView | undefined): boolean =>
  (unsent && byView?.unsent === true) || byView?.refusal?.(failure) === true;

/** The project screen's address with what changed in it: the view, grouping, sort and open item. */
const addressWith = (
  path: string,
  search: string,
  changes: Readonly<Record<string, string | null>>,
): string => {
  const params = new URLSearchParams(search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === null) params.delete(name);
    else params.set(name, value);
  }
  const query = params.toString();
  return query === '' ? path : `${path}?${query}`;
};

/** What the screen looks like while the project comes: its header's lines and indented rows, so nothing moves. */
/**
 * A project's screen while it loads: the List's rows in their shape (the approved design's skeleton), or on the Board its
 * columns in their statuses' tones once the project's statuses are known (D-392).
 */
const ProjectSkeleton = ({
  board,
  timeline = false,
  calendar = false,
}: {
  readonly board?: readonly ProjectStatus[];
  /** The Timeline's own: its outline and its scale, a few bars on the lanes (D-398). */
  readonly timeline?: boolean;
  /** The Calendar's own: its weekday row and five weeks of days (D-406). */
  readonly calendar?: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (timeline) return <SkeletonTimeline label={t('projects.timeline.loading')} />;
  if (calendar) return <SkeletonCalendar label={t('projects.calendar.loading')} />;
  return board === undefined ? (
    <SkeletonRows label={t('projects.work.loading')} rows={8} />
  ) : (
    <SkeletonBoard
      label={t('projects.work.loading')}
      hues={board.map((status) => hueOfTone(status.tone))}
      wipRow={board.some((status) => status.wipLimit !== null)}
    />
  );
};

/**
 * The head of a project that could not be read (addendum Q11): its crumb back to Projects, and the title's place left empty —
 * no skeleton bars over an error, which would say something is still coming. The error and Retry are the view's.
 */
const FailedHead = (): React.JSX.Element => (
  <div data-head-place="">
    <ProjectCrumbs />
    {/* The title's height, empty, so the view switch and the error stand where they will. */}
    <div aria-hidden="true" className={cn(pageTitleClasses, 'invisible')}>
      {'\u00a0'}
    </div>
  </div>
);

interface HeaderProps {
  readonly project: ProjectDetail;
  /** How many of its tasks are done, of how many, as its items are now. */
  readonly done: number;
  readonly total: number;
  /** The people with items in the project, the same list while nobody's items changed hands. */
  readonly assigneeIds: readonly string[];
  readonly members: readonly WorkspaceMember[];
  readonly onEdit: () => void;
  /** The project's items as they are now, read only when the delete asks what goes with the project. */
  readonly itemsNow: () => readonly SnapshotItem[];
}

/**
 * The project's head with its menu: edit, archive or bring back, and delete after asking with what goes with it. Memoised, and
 * given no items: a status change at 5 000 items leaves it as it is (D-369).
 */
const ProjectHeader = memo(function ProjectHeader({
  project,
  done,
  total,
  assigneeIds,
  members,
  onEdit,
  itemsNow,
}: HeaderProps): React.JSX.Element {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const { show } = useWorkToast();
  // A refusal here is of the person's right, said as one, never as the project being gone while it is on the screen.
  const describe = useDescribeWorkFailure();
  const [asking, setAsking] = useState(false);
  const canEdit = useCanEditProjects();
  const canGovern = useCanGovernProject(project);
  const archived = project.archivedAt !== null;
  // Counted when the delete asks, not on every change of 5 000 items for a dialog that is closed; kept while the dialog leaves,
  // so its words do not change under it.
  const counted = useRef<ReturnType<typeof workCountOf> | null>(null);
  const work = useMemo(() => {
    if (asking) counted.current = workCountOf(project, itemsNow());
    return counted.current;
  }, [asking, project, itemsNow]);

  const refresh = async (): Promise<void> => {
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };

  return (
    <>
      <ProjectHead
        project={project}
        progress={{ done, total }}
        assigneeIds={assigneeIds}
        members={members}
        menu={
          // A guest sees the project and changes nothing in it: no menu to edit, archive or delete it.
          !canEdit ? null : (
            <>
              <WorkMenuItem glyph="edit" onSelect={onEdit}>
                {t('projects.work.edit')}
              </WorkMenuItem>
              {canGovern && <WorkMenuSeparator />}
              {canGovern && (
                <WorkMenuItem
                  glyph="archive"
                  onSelect={() => {
                    void api
                      .updateProject(workspace.id, project.id, { archived: !archived })
                      .then(refresh)
                      .catch((failure: unknown) => {
                        show({
                          message: `${t('projects.work.archiveFailed')} ${describe(failure)}`,
                          ...requestDetail(t, failure),
                        });
                      });
                  }}
                >
                  {t(archived ? 'projects.work.unarchive' : 'projects.work.archive')}
                </WorkMenuItem>
              )}
              {canGovern && (
                <WorkMenuItem
                  glyph="trash"
                  danger
                  onSelect={() => {
                    setAsking(true);
                  }}
                >
                  {t('projects.work.delete')}
                </WorkMenuItem>
              )}
            </>
          )
        }
      />
      {archived && (
        <p className="mt-4 flex items-center gap-2 rounded-row bg-pill-amber-bg px-3 py-2 text-note text-pill-amber-ink">
          <WorkGlyph name="archive" size="sm" />
          {t('projects.work.archived')}
        </p>
      )}
      <WorkConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={t('projects.work.deleteTitle')}
        description={
          work === null || work.tasks + work.subTasks === 0
            ? t('projects.work.deleteBodyNoWork', { name: project.name })
            : work.subTasks === 0
              ? t('projects.work.deleteBodyTasks', {
                  name: project.name,
                  items: t('projects.work.deleteItems', { count: work.tasks }),
                })
              : t('projects.work.deleteBody', {
                  name: project.name,
                  items: t('projects.work.deleteItems', { count: work.tasks }),
                  sub: t('projects.work.deleteSub', { count: work.subTasks }),
                })
        }
        confirmLabel={t('projects.work.delete')}
        confirmGlyph="trash"
        onConfirm={() => {
          void api
            .deleteProject(workspace.id, project.id)
            .then(async () => {
              navigate(href('projectsOverview', { slug: workspace.slug }), { replace: true });
              await refresh();
            })
            .catch((failure: unknown) => {
              show({
                message: `${t('projects.work.deleteFailed')} ${describe(failure)}`,
                ...requestDetail(t, failure),
              });
            });
        }}
      />
    </>
  );
});

/** Reveal a created item after its lazy view has mounted and received the refreshed rows. */
const RevealCreatedItem = ({
  item,
  showItem,
  clear,
}: {
  readonly item: WorkItem;
  readonly showItem: { readonly current: ((id: string, parentId: string | null) => void) | null };
  readonly clear: (item: null) => void;
}): null => {
  useEffect(() => {
    showItem.current?.(item.id, item.parentId);
    clear(null);
  }, [item, showItem, clear]);
  return null;
};

/**
 * A new item at the project's top (approved design's add row, editing): a type, a title and Enter, the row appearing when the
 * server has made it; Escape closes it. The type is chosen at its start where the person may make more than one (a task, a
 * bug; a stage or an epic for the lead or an admin), and is what is sent.
 */
const NewItem = ({
  projectId,
  stage,
  types,
  typeId,
  onType,
  onClose,
  onMade,
}: {
  /** None for an item in no project, which is sent with no project and no type. */
  readonly projectId: string | null;
  /** The current stage, where a task is put (G0c UX-H4); none in a project without an open stage. */
  readonly stage: SnapshotItem | undefined;
  /** The types the person may make here, in the project's order. */
  readonly types: ProjectDetail['types'];
  readonly typeId: string;
  readonly onType: (typeId: string) => void;
  readonly onClose: () => void;
  /** What follows a made item: the items read again, the item shown where it landed and said. */
  readonly onMade: (item: WorkItem) => Promise<void>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const title = useNewTitle(t);
  const reasonId = useId();
  // How many of its items are on their way: the row stays open to the next title meanwhile.
  const { saving, create } = useCreateItem(title);
  const input = useRef<HTMLInputElement>(null);
  // Where the focus was as the row opened (New item's button, a List row C was pressed on): Escape gives it back, as the row's
  // field going takes it from the page otherwise.
  const [opener] = useState(() => document.activeElement);
  const type = types.find((each) => each.id === typeId);
  const glyph = type === undefined ? 'task' : kindGlyph(type);
  // A stage goes at the top; anything else into the current stage, said at the row's end.
  const into = type?.contains === true ? undefined : stage;
  const said = title.reason !== null;
  return (
    <div className="mt-4">
      <form
        className={cn(
          'flex h-row-comfortable items-center gap-2 rounded-md bg-table-surface pl-3',
          said ? 'shadow-title-error-inset' : 'shadow-title-focus-inset',
        )}
        onSubmit={(event) => {
          event.preventDefault();
          create(
            (asked) =>
              projectId === null
                ? { title: asked }
                : {
                    title: asked,
                    projectId,
                    typeId,
                    ...(into === undefined ? {} : { parentId: into.id }),
                  },
            {
              failed: (failure) => ({
                tone: 'error',
                message: `${t('projects.items.new.failed')} ${describe(failure)}`,
                ...requestDetail(t, failure),
              }),
              made: onMade,
            },
          );
        }}
      >
        {types.length > 1 ? (
          <WorkMenu
            align="start"
            label={t('projects.work.newItem.type')}
            trigger={
              <WorkButton
                tier="ghost"
                height="small"
                glyph={glyph}
                aria-label={`${t('projects.work.newItem.type')}: ${type?.name ?? ''}`}
              >
                {type?.name}
                <WorkGlyph name="chevron" size="xs" className="text-ink-tertiary" />
              </WorkButton>
            }
          >
            <WorkMenuLabel>{t('projects.work.newItem.type')}</WorkMenuLabel>
            {types.map((each) => (
              <WorkMenuChoice
                key={each.id}
                checked={each.id === typeId}
                mark={<WorkGlyph name={kindGlyph(each)} className="text-ink-tertiary" />}
                onSelect={() => {
                  onType(each.id);
                  input.current?.focus();
                }}
              >
                {each.name}
              </WorkMenuChoice>
            ))}
          </WorkMenu>
        ) : (
          <WorkGlyph name={glyph} className="ml-5 text-ink-tertiary" />
        )}
        <label className="min-w-0 flex-1">
          <VisuallyHidden>{t('projects.items.new.title')}</VisuallyHidden>
          <input
            ref={input}
            // The add row opens to be typed in: the person asked for it with New item or Add stage.
            autoFocus
            value={title.title}
            autoComplete="off"
            aria-busy={saving > 0}
            placeholder={t('projects.work.newItem.placeholder')}
            {...(said ? { 'aria-invalid': true, 'aria-describedby': reasonId } : {})}
            onChange={(event) => {
              title.change(event.target.value);
            }}
            onPaste={title.paste}
            onKeyDown={(event) => {
              if (event.key !== 'Escape') return;
              onClose();
              if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
            }}
            className="h-sub-row w-full bg-transparent text-row text-ink outline-none placeholder:text-ink-tertiary"
          />
        </label>
        {into === undefined ? null : (
          <span className="max-w-1/3 shrink-0 truncate pr-3 text-fine-loose text-ink-tertiary">
            {t('projects.work.newItem.inStage', { stage: into.title })}
          </span>
        )}
      </form>
      {title.reason === null ? null : <FieldError id={reasonId}>{title.reason}</FieldError>}
    </div>
  );
};

/** What a project's screen draws from: the project, as its route answers it or as the items in no project are drawn. */
interface ProjectRead extends Pick<UseQueryResult<ProjectDetail>, 'data' | 'error' | 'isError'> {
  readonly refetch: () => Promise<unknown>;
}

interface ProjectSource {
  readonly project: ProjectRead;
  readonly snapshot: UseQueryResult<ProjectSnapshot>;
}

/**
 * A project's screen over what it is given: a project of the server's, or the items in no project drawn as one (`noProject`),
 * which has no head of a project's (no lead, health or menu) and makes an item with no project.
 */
const WorkScreen = ({
  projectId,
  useSource,
  noProject = false,
}: {
  readonly projectId: string;
  /**
   * Reads the project and its snapshot: called here, in the screen itself, as the screen read them before it drew the items in
   * no project too, so the snapshot and the screen's own state (a note, a move back) are one component's and render together.
   */
  readonly useSource: (projectId: string) => ProjectSource;
  readonly noProject?: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const { project, snapshot } = useSource(projectId);
  const { workspace } = useWorkspace();
  const { navigate, search, pathname } = useRoute();
  const { show } = useWorkToast();
  const describe = useDescribeFailure();
  const client = useQueryClient();
  const today = useToday();
  usePreloadWhenIdle(NEXT_CHUNKS);
  const members = useMembers(workspace.id).data;
  const openId = new URLSearchParams(search).get(ITEM_PARAM);
  // The item the screen arrived with (`?item=`), until the person opens another or closes it: its panel stands from the start,
  // waiting in its shape, and does not slide in over itself when the item lands (D-441).
  const [arrivedWith, setArrivedWith] = useState(openId);
  if (arrivedWith !== null && openId !== arrivedWith) setArrivedWith(null);
  const panelArrived = openId !== null && openId === arrivedWith;
  const [query, setQuery] = useState('');
  // The type the add row makes, while it is open: a task from New item, a stage from Add stage.
  const [adding, setAdding] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  // The kind the New item dialog opens on, while it is open: the toolbar's New item asks for it in full; C stays the quick line.
  const [newItemDialog, setNewItemDialog] = useState<string | null>(null);
  const [notes, setNotes] = useState<ReadonlyMap<string, Note>>(new Map());
  // The item whose refused finish Finish anyway is open for (G2 design §3.4).
  const [overriding, setOverriding] = useState<{
    readonly itemId: string;
    readonly refusal: BlockedRefusal;
  } | null>(null);
  const [movingBack, setMovingBack] = useState<ReadonlySet<string>>(new Set());
  // What the panel was asked to open on with its item (the item menu's Change due date, Add sub-item; D), and when: that item's
  // alone, so Back to another after it was moved away opens nothing there.
  const [ask, setAsk] = useState<{
    readonly itemId: string;
    readonly what: PanelAsk;
    readonly at: number;
  } | null>(null);
  const asks = useRef(0);
  const [said, setSaid] = useState('');
  const focusItem = useRef<((itemId: string) => void) | null>(null);
  const revealItem = useRef<((itemId: string) => void) | null>(null);
  const foldGroups = useRef<((fold: boolean) => void) | null>(null);
  const stepItem = useRef<((itemId: string, by: 1 | -1) => string | null) | null>(null);
  const showItem = useRef<((itemId: string, parentId: string | null) => void) | null>(null);
  const [createdItem, setCreatedItem] = useState<WorkItem | null>(null);
  const timers = useRef(new Map<string, ReturnType<typeof setTimeout>>());
  // The notes that say a change was lost to the connection: when it comes back they are no longer true, and go (G0a B6).
  const offlineNotes = useRef(new Set<string>());
  // Whether the List is the view shown, and the notes it keeps until answered (D-458), which go when another view is chosen.
  const onList = useRef(false);
  const listNotes = useRef(new Set<string>());
  useEffect(() => {
    const held = timers.current;
    return (): void => {
      for (const timer of held.values()) clearTimeout(timer);
    };
  }, []);

  const go = useCallback(
    (changes: Readonly<Record<string, string | null>>, replace = false): void => {
      navigate(addressWith(pathname, search, changes), { replace });
    },
    [navigate, pathname, search],
  );

  const note = useCallback(
    (
      itemId: string,
      words: string | null,
      refused = false,
      more?: string,
      blocked?: BlockedRefusal,
      conflict?: Note['conflict'],
    ): void => {
      offlineNotes.current.delete(itemId);
      listNotes.current.delete(itemId);
      const held = timers.current.get(itemId);
      if (held !== undefined) clearTimeout(held);
      setNotes((was) => {
        // Every change clears its item's note first; with none to clear the map stays the same object, so the List's rows
        // are not drawn again from scratch for a status change (D-369).
        if (words === null && !was.has(itemId)) return was;
        const next = new Map(was);
        if (words === null) next.delete(itemId);
        else next.set(itemId, { words, more, refused, blocked, conflict });
        return next;
      });
      if (words === null) return;
      // A refusal is said by its error toast, which the List and the Board raise from this note: said here too, it was heard twice.
      if (!refused) setSaid(more === undefined ? words : `${words} ${more}`);
      // A refused finish over a blocker, and a conflict that waits on the person's Use mine, stay until dismissed or the row
      // changes again (G2 design §3.1, spec §7.4).
      if (blocked !== undefined || conflict !== undefined) return;
      // On the List, another person's change said meanwhile is a line under its row (D-458): it stays until its OK or the
      // row's next change, so the rows under it never move by themselves. Elsewhere it is a few words beside the item, which go.
      if (!refused && onList.current) {
        listNotes.current.add(itemId);
        return;
      }
      timers.current.set(
        itemId,
        setTimeout(() => {
          note(itemId, null);
        }, NOTE_MS),
      );
    },
    [],
  );

  useEffect(() => {
    const back = (): void => {
      for (const itemId of offlineNotes.current) note(itemId, null);
      offlineNotes.current.clear();
    };
    window.addEventListener('online', back);
    return (): void => {
      window.removeEventListener('online', back);
    };
  }, [note]);

  const startMoveBack = useCallback((itemId: string): void => {
    setMovingBack((was) => new Set(was).add(itemId));
  }, []);
  const projectChanges = useOptimisticChanges(projectId, startMoveBack);
  const noProjectChanges = useNoProjectChanges(startMoveBack);
  const changes = noProject ? noProjectChanges : projectChanges;

  const allItems = snapshot.data?.items;
  const shape = project.data;
  const { user } = useSession();
  const unlink = useUnlinkRights();
  const rights = useWorkRights(shape);
  const member = useCanEditProjects();
  const leads = useLeadsProject(shape);
  // The project's labels (D-439): the same list while the snapshot's are, so the rows and the groups that read them stay drawn.
  const labels = snapshot.data?.labels ?? NO_LABELS;
  const labelsRead = snapshot.data !== undefined;
  // The project's own fields (D-457), as the labels: the same list while the snapshot's are. No project has none.
  const projectFields = noProject ? NO_FIELDS : (snapshot.data?.fields ?? NO_FIELDS);
  // What the project holds now, which a view's filter is read against (design §6.34).
  const known = useMemo(
    (): KnownValues | null =>
      shape === undefined
        ? null
        : {
            statuses: new Set(shape.statuses.map((status) => status.id)),
            types: new Set(shape.types.map((type) => type.id)),
            // The members and the people the project names: a guest's members list holds only their conversations' people.
            people: idsOf(knownPeople(members, shape.people)),
            labels: labelsRead ? new Set(labels.map((label) => label.id)) : null,
            fields: labelsRead ? projectFields : null,
          },
    [shape, members, labels, labelsRead, projectFields],
  );
  const nameOfPerson = useCallback(
    (userId: string): string | null =>
      knownPeople(members, shape?.people)?.find((person) => person.id === userId)?.displayName ??
      null,
    [members, shape],
  );
  // The views bar (plan G1.V): which view the address opens and what it shows, the filter, grouping and sort among it.
  const motion = useViewMotion();
  const views = useViewBar({
    projectId,
    noProject,
    write: rights.edit,
    // Until the project is read, the line under the views' bar stands for a member, as it will for most projects, not one line
    // short until the project lands (D-441); an archived project then takes it back.
    hintFor: shape === undefined ? member : rights.edit,
    leads,
    search,
    pathname,
    navigate,
    known,
    nameOfPerson,
    onLeave: motion.leave,
  });
  useViewArrival(motion, views.currentId);
  const view = standardView(views.kind);
  const listShown = view.id === 'list';
  useEffect(() => {
    onList.current = listShown;
    if (listShown) return;
    // Another view chosen: what the List kept on its lines has been read there, and is not carried beside a card.
    for (const itemId of [...listNotes.current]) note(itemId, null);
  }, [listShown, note]);
  const { filter, only, sort } = views.state;
  // The List groups by any of its groupings; the Board by person or, for anything else a view holds, by status (views gap V2).
  // The Timeline groups by nothing: its rows are the List's tree (D-398).
  const grouping =
    view.id === 'list'
      ? views.state.grouping
      : view.id === 'board'
        ? boardGroupingPart(views.state.grouping)
        : null;
  // What blocks what, from the last answer where a patch touched no linked item (plan G2.6): one pass, never per row.
  const blockingKept = useRef<Blocking | null>(null);
  const links = snapshot.data?.links ?? NO_LINKS;
  const linkedItems = snapshot.data?.linkedItems ?? NO_LINKED;
  const blocking = useMemo(() => {
    const items = allItems ?? NO_ITEMS;
    blockingKept.current = blockingOf(
      blockingKept.current,
      items,
      links,
      linkedItems,
      shape?.key ?? '',
      rowChangesBetween(blockingKept.current?.items, items),
    );
    return blockingKept.current;
  }, [allItems, links, linkedItems, shape?.key]);
  const { blockedBy, blocks } = blocking;
  // What the search and the filter leave: the items that match, with every container above them, so the tree still reads.
  const items = useMemo(
    () =>
      allItems === undefined || shape === undefined
        ? allItems
        : itemsShown(allItems, {
            query,
            only,
            filter,
            me: user.id,
            today,
            keyOf: (item) => itemKeyOf(shape.key, item.number),
            isWork: (item) => isWork(shape, item),
            blocked: blockedBy,
            labels,
            fields: projectFields,
          }),
    // The blocked set narrows only while Blocked only is chosen, the labels only while a labels clause is, and the fields only
    // while a clause on them is: a status change, a label or a field made does not filter again for them otherwise.
    [
      allItems,
      shape,
      query,
      only,
      filter,
      user.id,
      today,
      filter.blocked === true ? blockedBy : null,
      filter.labels === undefined ? null : labels,
      filter.fields === undefined ? null : projectFields,
    ],
  );
  // Blocked only's count: the chips of the work in this project (G2 design §3.3), counted when what is blocked changes.
  const blockedCount = useMemo(
    () =>
      shape === undefined
        ? 0
        : (allItems ?? NO_ITEMS).filter((item) => blockedBy.has(item.id) && isWork(shape, item))
            .length,
    [blockedBy, shape],
  );
  const finding =
    query.trim() !== '' || only !== null || filterClauses({ ...filter, hideFinished: false }) > 0;
  // Counted from the last count on a change, where only the changed rows are weighed again (D-369).
  const overdueKept = useRef<OverdueCount | null>(null);
  const overdueCount = useMemo(() => {
    if (shape === undefined) return 0;
    const items = allItems ?? NO_ITEMS;
    overdueKept.current = overdueCountOf(
      overdueKept.current,
      shape,
      items,
      today,
      rowChangesBetween(overdueKept.current?.items, items),
    );
    return overdueKept.current.count;
  }, [shape, allItems, today]);
  const change: ItemChange = useCallback(
    (item, shown, request: UpdateWorkItemRequest, then, byView, seen) => {
      if (shape === undefined) return;
      note(item.id, null);
      // A project's own field is named by its name (D-457); one gone since is named as fields are.
      const wordOf = (field: string): string => {
        const place = placeOfValueField(field);
        if (place >= 0) return projectFields[place]?.name ?? t('projects.work.field.fields');
        return t(FIELD_WORDS[field] ?? 'projects.work.field.title');
      };
      const fieldWords = (fields: readonly string[]): string =>
        [...new Set(fields.map(wordOf))].join(', ');
      // A reorder alone is the item's place, not its content (design §6.28): no write of its words makes it stale.
      const reorder = request.after !== undefined && Object.keys(request).length === 1;
      const guard: ChangeGuard = reorder ? 'none' : seen === undefined ? 'now' : { seen };
      // Sent again after a conflict, a change is not Try again: the item was just read.
      const again = byView === undefined ? undefined : { ...byView, reread: false };
      const options = byView?.reread === true ? { reread: true } : undefined;
      void changes.change(item.id, shown, request, guard, options).then((outcome) => {
        if (outcome.kind === 'settled') then?.('accepted');
        // The server's key differs from the one shown when it renumbered the siblings to make room: they are read again.
        if (
          request.after !== undefined &&
          (outcome.kind !== 'settled' || outcome.item.rank !== shown.rank)
        )
          void client.invalidateQueries({
            queryKey: projectSnapshotKey(workspace.id, projectId),
          });
        const unsentNow =
          outcome.kind === 'refused' && failureKey(codeOf(outcome.failure)) === 'failure.network';
        if (outcome.kind === 'refused') then?.('refused', outcome.failure);
        if (outcome.kind === 'refused' && !isSaidByView(outcome.failure, unsentNow, byView)) {
          const { words, more } = refusalLines(
            t,
            describe,
            outcome.failure,
            shape,
            allItems ?? [],
            item,
            { items: allItems ?? [], links, linkedItems, unlink },
          );
          const blocked =
            isApiError(outcome.failure) && outcome.failure.blocked !== null
              ? { ...outcome.failure.blocked, shown, request }
              : undefined;
          note(item.id, words, true, more ?? undefined, blocked);
          if (unsentNow) offlineNotes.current.add(item.id);
        } else if (outcome.kind === 'conflict') {
          // Somebody else's write is never overwritten unseen: a change that touched none of their fields is sent again;
          // one that did is left as theirs, and said beside the row — or asked under its cell by the view that offers to
          // (spec §7.4). An item that already holds the change took it; the viewer's own write is nobody else's (review S4).
          const { current } = outcome;
          const { theirs, both } = conflictOf(outcome.shown, current, request, shown);
          const course = courseOf(current, shown, both, user.id);
          const by = members?.find((member) => member.user.id === current.updatedBy)?.user;
          // Use mine: sent again against the item as it was read here, their write included, and no later one: a write
          // that lands while the person decides refuses it in turn, never laid over unseen. Its first act clears the note.
          const useMine = (): void => {
            change(current, shown, request, then, again, current);
          };
          if (course === 'held') then?.('accepted');
          // Sent again, its end is the second send's; kept as theirs, it was not taken.
          else if (course === 'resend') useMine();
          else then?.('refused');
          const said =
            course === 'ask'
              ? byView?.conflict?.({ current, fields: both, by: by ?? null, useMine })
              : undefined;
          // What another person changed that is not what the person asked for, said beside the row: a field both set to
          // the same value is no news.
          const named =
            course === 'held' ? theirs.filter((field) => !both.includes(field)) : theirs;
          if (said !== undefined) {
            note(item.id, plainOf(said.words.theirs), true, plainOf(said.words.mine), undefined, {
              useMine,
              words: said.words,
            });
          } else if (named.length > 0 && current.updatedBy !== user.id) {
            note(
              item.id,
              by === undefined
                ? t('projects.work.changedElsewhere', { fields: fieldWords(named) })
                : t('projects.panel.conflict', {
                    name: by.displayName,
                    fields: fieldWords(named),
                  }),
            );
          }
        } else if (outcome.kind === 'settled' && outcome.changedElsewhere.length > 0) {
          const fields = fieldWords(outcome.changedElsewhere);
          const by = members?.find((member) => member.user.id === outcome.changedBy)?.user;
          note(
            item.id,
            by === undefined
              ? t('projects.work.changedElsewhere', { fields })
              : t('projects.work.changedBy', { name: by.displayName, fields }),
          );
        }
        // A finish or a reopen can change the project's health: the overview, which the header and sidebar read, is asked again.
        void client.invalidateQueries({
          queryKey: [...keys.workItems(workspace.id), 'overview'],
        });
      });
    },
    [
      changes,
      client,
      describe,
      allItems,
      links,
      linkedItems,
      unlink,
      members,
      note,
      shape,
      t,
      user.id,
      workspace.id,
      projectId,
      projectFields,
    ],
  );

  // The people the project names, as members: a guest's members list holds only the people of their conversations, and
  // the project's answer names the rest (its leads and assignees), so they are read by name and not as former members.
  const people = useMemo((): readonly WorkspaceMember[] | undefined => {
    const known = knownPeople(members, shape?.people);
    if (known === undefined || members === undefined) return undefined;
    const told = known.slice(members.length);
    return [
      ...members,
      ...told.map((user): WorkspaceMember => ({
        user,
        role: 'member',
        joinedAt: shape?.createdAt ?? '',
        profile: { title: null, timeZone: null, status: null },
      })),
    ];
  }, [members, shape]);
  const addTypes = useMemo(
    () => (shape === undefined ? [] : typesToAdd(shape, rights)),
    [shape, rights],
  );
  // New item makes the kind the person last chose in this project, else the first type that holds nothing (a task) (buttons v1
  // §7); Add stage, the project's stage or other container.
  const kindOrder = useMemo(() => fallbackOrder(addTypes), [addTypes]);
  const [newItemId, chooseNewItem] = useRememberedChoice(
    user.id,
    newItemContext(projectId),
    kindOrder,
  );
  const newItemType = addTypes.find((type) => type.id === newItemId);
  const kindOptions = useMemo(() => newItemKindOptions(addTypes), [addTypes]);
  const containerType =
    shape === undefined ? undefined : addTypes.find((type) => type.id === stageType(shape)?.id);

  const work: ProjectWork | null = useMemo(
    () =>
      shape === undefined || items === undefined
        ? null
        : {
            project: shape,
            items,
            allItems: allItems ?? items,
            finding,
            members: people ?? [],
            today,
            rights,
            notes,
            movingBack,
            changes,
            ...(noProject ? { noProject: { changes } } : {}),
            blockedBy,
            blocks,
            links,
            linkedItems,
            labels,
            fields: projectFields,
          },
    [
      shape,
      items,
      allItems,
      finding,
      people,
      today,
      rights,
      notes,
      movingBack,
      noProject,
      changes,
      blockedBy,
      blocks,
      links,
      linkedItems,
      labels,
      projectFields,
    ],
  );
  // The Board's columns its view hides by key that its grouping draws (D-464), as its row's end counts them: the toolbar says
  // how many and brings them back, wherever the row is scrolled (#2210).
  // The columns are the Board's own (`boardLanes`, over the cards it draws: the filter's, no stage), read for their keys alone.
  const hiddenLaneKeys = views.state.lanes?.hidden;
  const boardShape = work?.project;
  const boardItems = work?.items;
  const boardMembers = work?.members;
  const hiddenLanes = useMemo(() => {
    if (view.id !== 'board' || hiddenLaneKeys === undefined) return 0;
    if (boardShape === undefined || boardItems === undefined || boardMembers === undefined)
      return 0;
    const drawn = boardLanes({
      grouping: boardGroupingOf(grouping, projectFields),
      statuses: boardShape.statuses,
      cards: boardItems.filter((item) => !isContainer(boardShape, item)),
      members: boardMembers,
      me: '',
      compare: () => 0,
      // Read for the columns' keys alone, so no column needs its words.
      words: {
        nobody: '',
        former: '',
        empty: '',
        priority: { urgent: '', high: '', medium: '', low: '', none: '' },
      },
    });
    const keys = new Set(hiddenLaneKeys);
    return drawn.filter((lane) => keys.has(lane.id)).length;
  }, [view.id, hiddenLaneKeys, boardShape, boardItems, boardMembers, grouping, projectFields]);
  // The fields the view hides, by their canonical list, so the set is the same object while the choice is the same.
  const hiddenKey = hiddenOf(views.state).join(',');
  const hidden = useMemo(
    (): ReadonlySet<string> => new Set(hiddenKey === '' ? [] : hiddenKey.split(',')),
    [hiddenKey],
  );
  const density = densityOf(views.state);
  // The List's columns (D-433): the view's state is the same object while it says the same (`useViewBar`), so are these.
  const savedOrder = views.state.order;
  const columnOrder = useMemo(() => orderOfColumns(savedOrder), [savedOrder]);
  const widths = views.state.widths ?? NO_WIDTHS;
  // The Board's columns it leaves out (D-464): the same object while the view says the same (`sharingParts`).
  const lanes = views.state.lanes;
  // The List's calculations under its fields (F8): the same object while the view says the same, as the lanes.
  const calcs = views.state.calcs;
  // The fields a Board's cards show (F7), by their canonical list, so the set is the same object while the choice is the same.
  const cardKey = views.state.card?.join(',') ?? '';
  const card = useMemo(
    (): ReadonlySet<string> => new Set(cardKey === '' ? [] : cardKey.split(',')),
    [cardKey],
  );
  const shown: WorkView = useMemo(
    () => ({
      grouping,
      sort,
      openId,
      hidden,
      order: columnOrder,
      widths,
      density,
      ...(lanes === undefined ? {} : { lanes }),
      ...(calcs === undefined ? {} : { calcs }),
      ...(card.size === 0 ? {} : { card }),
      id: views.currentId,
    }),
    [
      grouping,
      sort,
      openId,
      hidden,
      columnOrder,
      widths,
      density,
      lanes,
      calcs,
      card,
      views.currentId,
    ],
  );
  // What the views and the panel do, one object while the screen shows the project: each reads the screen's latest state.
  const latestActions = useRef({
    go,
    change,
    containerType,
    navigate,
    slug: workspace.slug,
    views,
    t,
    fields: projectFields,
  });
  latestActions.current = {
    go,
    change,
    containerType,
    navigate,
    slug: workspace.slug,
    views,
    t,
    fields: projectFields,
  };
  const addsContainer = containerType !== undefined;
  const actions: WorkActions = useMemo(
    () => ({
      open: (itemId, what): void => {
        asks.current += 1;
        setAsk(what === undefined ? null : { itemId, what, at: asks.current });
        latestActions.current.go({ [ITEM_PARAM]: itemId });
      },
      change: (item, shownFields, request, then, unsent, seen): void => {
        latestActions.current.change(item, shownFields, request, then, unsent, seen);
      },
      openLinked: (itemId, linkedProjectId): void => {
        if (linkedProjectId === projectId) {
          latestActions.current.go({ [ITEM_PARAM]: itemId });
          return;
        }
        latestActions.current.navigate(
          projectItemHref(latestActions.current.slug, linkedProjectId ?? NO_PROJECT_ID, itemId),
        );
      },
      finishAnyway: (itemId, refusal): void => {
        setOverriding({ itemId, refusal });
      },
      dismissNote: (itemId): void => {
        note(itemId, null);
      },
      movedBack: (itemId): void => {
        setMovingBack((was) => {
          const next = new Set(was);
          next.delete(itemId);
          return next;
        });
      },
      ...(addsContainer
        ? {
            addContainer: (): void => {
              const type = latestActions.current.containerType;
              if (type !== undefined) setAdding(type.id);
            },
          }
        : {}),
      focusItem,
      say: (words): void => {
        // The same words again are said again: a line that does not change is not read anew.
        setSaid((was) => (was === words ? `${words}\u00a0` : words));
      },
      sortBy: (next): void => {
        const latest = latestActions.current;
        latest.views.change({ ...latest.views.state, sort: next });
        // The new order is said politely (spec §11), from the heads and from Sort alike.
        const words = sortSentence(latest.t, next, latest.fields);
        setSaid((was) => (was === words ? `${words}\u00a0` : words));
      },
      columnsBy: (next, words): void => {
        const latest = latestActions.current;
        latest.views.change({ ...latest.views.state, ...next });
        // A column moved, hidden or resized from its head is said politely, as Fields says its own (D-440).
        setSaid((was) => (was === words ? `${words}\u00a0` : words));
      },
      groupBy: (next): void => {
        const latest = latestActions.current;
        latest.views.change({ ...latest.views.state, grouping: next });
      },
      lanesBy: (next, words): void => {
        const latest = latestActions.current;
        latest.views.change({ ...latest.views.state, lanes: next });
        // A column hidden or shown again is said politely, as a column of the List is (D-440).
        setSaid((was) => (was === words ? `${words}\u00a0` : words));
      },
      calcsBy: (next, words): void => {
        const latest = latestActions.current;
        latest.views.change({ ...latest.views.state, calcs: next });
        // A calculation chosen under a field is said politely, as a column changed from its head is (D-440).
        setSaid((was) => (was === words ? `${words}\u00a0` : words));
      },
      revealItem,
      foldGroups,
      stepItem,
      showItem,
    }),
    [addsContainer, note, projectId],
  );

  useScreenKeys({
    work,
    actions,
    openId,
    me: user.id,
    onNewItem:
      rights.edit && newItemType !== undefined
        ? (): void => {
            setAdding(newItemType.id);
          }
        : undefined,
  });

  // The tab names the project (QC m3e minor 11), not only the workspace.
  useTabPlace(shape?.name ?? null);
  // The palette's New item lands here with `?new=item`: the add row opens, and the address forgets it (Back does not reopen it).
  const asked = asksNewItem(search);
  useEffect(() => {
    if (!asked || shape === undefined) return;
    go({ [NEW_PARAM]: null }, true);
    if (newItemType !== undefined) setAdding(newItemType.id);
  }, [asked, shape, newItemType, go]);

  // An item on its way to another project is not absent, though the items were read again without it: its panel holds it.
  const move = useItemMove(projectId, openId);
  // An address naming an item this project does not hold, or a view it does not have, says so and is put right (G0 minor 16),
  // rather than opening nothing and showing the List as if it had been asked for.
  const absent =
    openId !== null &&
    allItems !== undefined &&
    move?.state !== 'moving' &&
    !allItems.some((each) => each.id === openId);
  // A notice's link to an item lands on the items in no project whatever the item (`itemPath`): one that is in a project
  // opens there, as one moved from here does; only one nowhere to be found is missing.
  const askable = noProject ? itemInSearch(search) !== null : move?.state === 'moved';
  const elsewhere = useElsewhere(absent && askable ? openId : null);
  const missing = absent && (!askable || elsewhere === 'gone');
  useEffect(() => {
    if (!missing) return;
    show({ tone: 'error', message: t('projects.work.itemMissing') });
    go({ [ITEM_PARAM]: null }, true);
  }, [missing, show, t, go]);

  /**
   * An item New item made (G1.4): the items read again, then the item shown where it landed — its stage opened, its row scrolled
   * to, the focus left in the add line for the next title — and said, with Open, as a row far down a long stage is out of sight.
   */
  const madeHere = useCallback(
    async (item: WorkItem): Promise<void> => {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      setCreatedItem(item);
      show({
        glyph: 'check',
        message:
          item.number === null || shape === undefined || noProject
            ? t('projects.work.addedTitled', { title: item.title })
            : t('projects.work.added', { key: itemKeyOf(shape.key, item.number) }),
        actionLabel: t('projects.newProject.open'),
        onAction: (): void => {
          actions.open(item.id);
        },
      });
    },
    [client, workspace.id, show, t, shape, noProject, actions],
  );

  const closePanel = useCallback((): void => {
    const was = openId;
    // What the panel was asked to open on goes with it: Back to the item does not open its date field again.
    setAsk(null);
    go({ [ITEM_PARAM]: null });
    if (was !== null) focusItem.current?.(was);
  }, [go, openId]);

  // What the header and the views' bar are given is kept the same while it is, so a status change at 5 000 items, which changes
  // the items and nothing they show, does not draw them again (D-369).
  const assigneeIds = useAssigneeIds(allItems ?? NO_ITEMS);
  // Found again only where a change can move it: a stage at the top among the rows a patch replaced, or the items read anew.
  const stageKept = useRef<{
    readonly shape: ProjectDetail;
    readonly items: readonly SnapshotItem[];
    readonly stage: SnapshotItem | undefined;
  } | null>(null);
  const currentStage = useMemo(() => {
    if (shape === undefined) return undefined;
    const items = allItems ?? NO_ITEMS;
    const was = stageKept.current;
    const told = was?.shape === shape ? rowChangesBetween(was.items, items) : undefined;
    const topStage = (item: SnapshotItem): boolean =>
      item.parentId === null && isContainer(shape, item);
    const stage =
      was !== null &&
      told?.every((change) => !topStage(change.was) && !topStage(change.now)) === true
        ? was.stage
        : currentStageOf(shape, items);
    stageKept.current = { shape, items, stage };
    return stage;
  }, [shape, allItems]);
  const progress = useProgress(shape, allItems ?? NO_ITEMS);
  const editProject = useCallback((): void => {
    setEditing(true);
  }, []);
  const latestItems = useRef(allItems ?? NO_ITEMS);
  latestItems.current = allItems ?? NO_ITEMS;
  const itemsNow = useCallback((): readonly SnapshotItem[] => latestItems.current, []);
  const staged = shape !== undefined && stageType(shape) !== undefined;
  const containerWord = shape === undefined ? '' : containerLabel(t, shape);
  const empty = allItems?.length === 0;
  // What More filters offers (addendum A2): the statuses, the types of work (a container is never what a filter finds) and the
  // people an item can be given to, and the project's labels (D-439).
  const filterChoices = useMemo(
    (): FilterChoices => ({
      statuses: shape?.statuses ?? [],
      types: shape?.types.filter((type) => !type.contains) ?? [],
      people: knownPeople(members, shape?.people) ?? [],
      labels,
      fields: projectFields,
    }),
    [shape, members, labels, projectFields],
  );
  // How many items the filters leave: counted only while something narrows the List.
  const shownCount = useMemo(
    () =>
      items === undefined || items === allItems || shape === undefined
        ? progress.total
        : items.filter((each) => isWork(shape, each)).length,
    [items, allItems, shape, progress.total],
  );
  const { change: changeView, state: viewState } = views;
  const onFilter = useCallback(
    (next: ItemFilter): void => {
      changeView({ ...viewState, filter: next });
    },
    [changeView, viewState],
  );
  const showFinished = useCallback((): void => {
    changeView({ ...viewState, filter: { ...viewState.filter, hideFinished: false } });
    // Show leaves with what it said: the focus goes to the Filter button drawn here (a phone's options), never to the page.
    window.requestAnimationFrame(() => {
      [...document.querySelectorAll<HTMLElement>('[data-filter-button]')]
        .find((button) => button.offsetParent !== null)
        ?.focus();
    });
  }, [changeView, viewState]);
  // A search or a filter keeps rows out: a dragged row would have hidden siblings (addendum A4).
  const narrowed = items !== allItems;
  // Whether the view shows its manual order: what a drag, the Sort menu's word and Move up/down all ask (G9.6 W2).
  const order = listDrag({ sort, grouping, narrowed, edit: rights.edit && !noProject });
  const toolbar = useMemo(
    (): Toolbar => ({
      view: view.id,
      editable: rights.edit,
      staged,
      containerLabel: containerWord,
      empty,
      query,
      onQuery: setQuery,
      only,
      overdueCount,
      onOnly: (next): void => {
        changeView({ ...viewState, only: next });
      },
      hideFinished: filter.hideFinished === true,
      onHideFinished: (hide): void => {
        changeView({ ...viewState, filter: { ...filter, hideFinished: hide } });
      },
      blocked: filter.blocked === true,
      blockedCount,
      onBlocked: (next): void => {
        changeView({ ...viewState, filter: withBlocked(filter, next) });
      },
      filterCount: (only === null ? 0 : 1) + filterClauses(filter),
      onClearFilters: (): void => {
        changeView({ ...viewState, only: null, filter: {} });
      },
      filter,
      onFilter,
      filterChoices,
      shownCount,
      totalCount: progress.total,
      grouping,
      onGrouping: (next): void => {
        changeView({ ...viewState, grouping: next });
      },
      fields: projectFields,
      onFoldAll: (fold): void => {
        foldGroups.current?.(fold);
      },
      sort,
      drag: order,
      onSort: (next): void => {
        actions.sortBy?.(next);
      },
      hidden,
      onHidden: (next): void => {
        changeView({ ...viewState, hidden: next });
      },
      order: columnOrder,
      widths,
      onColumns: (next): void => {
        changeView({ ...viewState, ...next });
      },
      density,
      onDensity: (next): void => {
        changeView({ ...viewState, density: next });
      },
      emptyLanesHidden: viewState.lanes?.empty === 'hidden',
      onEmptyLanes: (hide): void => {
        changeView({ ...viewState, lanes: lanesOf(viewState.lanes?.hidden ?? [], hide).lanes });
      },
      hiddenLanes,
      onShowLanes: (): void => {
        // Said as the row's end says it, the empty ones staying as the view says.
        actions.lanesBy?.(
          lanesOf([], viewState.lanes?.empty === 'hidden').lanes,
          t('projects.board.allShownSaid'),
        );
      },
      card,
      onCard: (next): void => {
        changeView({ ...viewState, card: cardPart(next).card });
      },
      ...(newItemType === undefined
        ? {}
        : {
            onNewItem: (): void => {
              setNewItemDialog(newItemType.id);
            },
            newItemKinds: {
              options: kindOptions,
              defaultId: newItemType.id,
              onRun: setNewItemDialog,
              onChoose: chooseNewItem,
            },
          }),
    }),
    [
      view.id,
      noProject,
      rights.edit,
      staged,
      containerWord,
      empty,
      query,
      only,
      filter,
      onFilter,
      filterChoices,
      shownCount,
      progress.total,
      overdueCount,
      blockedCount,
      grouping,
      sort,
      hidden,
      columnOrder,
      widths,
      density,
      card,
      changeView,
      viewState,
      actions,
      newItemType,
      kindOptions,
      chooseNewItem,
      narrowed,
      hiddenLanes,
      t,
    ],
  );

  const failure = project.error ?? snapshot.error;
  if (failure !== null && failureKey(codeOf(failure)) === 'failure.gone') {
    return (
      <WorkPage title={t('projects.work.gone.title')}>
        <div data-screen="project" className="flex flex-col items-start gap-3">
          <PageTitle barred>{t('projects.work.gone.title')}</PageTitle>
          <p className="text-row text-ink-secondary">{t('projects.work.gone.body')}</p>
          <Link
            to="projectsOverview"
            params={{ slug: workspace.slug }}
            className={workButtonClasses('secondary')}
          >
            {t('projects.work.backToOverview')}
          </Link>
        </div>
      </WorkPage>
    );
  }
  const retry = (): void => {
    void project.refetch();
    void snapshot.refetch();
  };
  // Without the project there is no head to draw, but its place is kept, and so is the views' bar: the failure takes the
  // view's place, as the design's error keeps the view's frame (design §6.34), and Retry is where the items would be.
  if (project.isError) {
    return (
      <WorkPage title={t('projects.title')}>
        <div data-screen="project" className="flex min-h-0 flex-1 flex-col">
          <FailedHead />
          <ViewBar {...views.bar} />
          <ViewRow toolbar={toolbar} />
          <WorkError
            className="mt-6"
            title={t('projects.work.error.title')}
            body={describe(project.error)}
            failure={project.error}
            retryLabel={t('common.retry')}
            onRetry={retry}
          />
        </div>
      </WorkPage>
    );
  }

  // The Board's skeleton is its columns, in the statuses' tones, as soon as the project says what they are.
  const boardSkeleton =
    shape !== undefined && view.id === 'board'
      ? { board: shape.statuses }
      : view.id === 'timeline'
        ? { timeline: true }
        : view.id === 'calendar'
          ? { calendar: true }
          : {};
  // The views' bar, the toolbar and a view's unsaved changes: drawn while the project loads as once it has, in the same places.
  const viewsTop = (
    <>
      <ViewBar {...views.bar} />
      {views.emptyHint ? <ViewsEmptyHint /> : null}
      <ViewRow toolbar={toolbar} />
      {views.changes === null ? null : (
        // On a phone Modified · Reset · Save view have a line of their own under the controls (views spec §2).
        <ChangedCluster
          changes={views.changes}
          tight={false}
          className="mt-2 mb-0 ml-0 self-start phone:hidden"
        />
      )}
    </>
  );
  // While it loads the screen is drawn in its own shape (UX §9): the head's lines, the views' bar and the toolbar as they will
  // be, the summary's frame and the view's skeleton under them, so nothing moves when the project lands (D-369).
  if (shape === undefined || (work === null && !snapshot.isError)) {
    return (
      <WorkPage
        title={shape?.name ?? t('projects.title')}
        fill="floored"
        overlays={panelArrived ? <PanelWaiting onClose={closePanel} /> : null}
      >
        <div data-screen="project" className="flex min-h-0 flex-1 flex-col">
          <ProjectHeadWaiting health={!noProject} projectId={projectId} />
          {viewsTop}
          {noProject ? null : <SummaryStripWaiting board={view.id === 'board'} />}
          <div className={viewRoomClasses}>
            <ProjectSkeleton {...boardSkeleton} />
          </div>
        </div>
      </WorkPage>
    );
  }

  const View = componentOf<ProjectViewProps>(view);
  const overriddenItem =
    overriding === null ? undefined : allItems?.find((each) => each.id === overriding.itemId);
  // The empty project's words name the container its button adds: a stage, or the epic or milestone it has instead (G0a O16).
  const emptyBody = !rights.edit
    ? t('projects.list.emptyBodyRead')
    : containerType === undefined
      ? t('projects.list.emptyBodyItems')
      : containerType.glyph === 'stage'
        ? t('projects.list.emptyBody')
        : t('projects.list.emptyBodyContainer', {
            // Lower-cased mid-sentence where the language writes it so, as the button's words are (`addContainerWords`).
            type: locale.startsWith('en')
              ? containerType.name.toLocaleLowerCase('en')
              : containerType.name,
          });
  const addContainerLabel =
    containerType === undefined ? null : addContainerWords(t, locale, containerType);

  return (
    <FieldManagementProvider
      projectId={projectId}
      fields={projectFields}
      items={allItems ?? NO_ITEMS}
      canManage={!noProject && rights.containers}
    >
      <WorkPage
        // The phone's bar names the section; the project's name is the title right under it and the strip shows the view, so
        // nothing is said twice (views spec §2).
        title={t('projects.title')}
        fill="floored"
        overlays={
          <>
            {openId !== null && work !== null && !absent && (
              <Suspense fallback={panelArrived ? <PanelWaiting onClose={closePanel} /> : null}>
                <ItemPanel
                  key={openId}
                  itemId={openId}
                  slideIn={!panelArrived}
                  work={work}
                  actions={actions}
                  onClose={closePanel}
                  order={order}
                  ask={ask?.itemId === openId ? ask : null}
                />
              </Suspense>
            )}
            {overriding !== null && overriddenItem !== undefined ? (
              <FinishAnywayDialog
                item={overriddenItem}
                itemKey={itemKeyOf(shape.key, overriddenItem.number)}
                refusal={overriding.refusal}
                changes={changes}
                onDone={() => {
                  note(overriddenItem.id, null);
                }}
                onClose={() => {
                  setOverriding(null);
                }}
                returnFocus={() => {
                  focusItem.current?.(overriddenItem.id);
                }}
              />
            ) : null}
            {newItemDialog !== null && (
              <Suspense fallback={null}>
                <NewItemDialog
                  projectId={noProject ? '' : shape.id}
                  typeId={newItemDialog}
                  onClose={() => {
                    setNewItemDialog(null);
                  }}
                />
              </Suspense>
            )}
            {editing && (
              <Suspense fallback={null}>
                <EditProjectDialog
                  project={shape}
                  onClose={() => {
                    setEditing(false);
                  }}
                />
              </Suspense>
            )}
          </>
        }
      >
        <div data-screen="project" className="flex min-h-0 flex-1 flex-col">
          {noProject ? (
            <NoProjectHead items={allItems ?? []} />
          ) : (
            <ProjectHeader
              project={shape}
              done={progress.done}
              total={progress.total}
              assigneeIds={assigneeIds}
              members={people ?? NO_MEMBERS}
              onEdit={editProject}
              itemsNow={itemsNow}
            />
          )}
          {viewsTop}
          {noProject || work === null || allItems === undefined || allItems.length === 0 ? null : (
            <SummaryStrip
              project={shape}
              items={allItems}
              today={today}
              done={progress.done}
              total={progress.total}
              overdue={overdueCount}
              currentStageId={currentStage?.id}
              board={view.id === 'board'}
              hiddenFinished={filter.hideFinished === true ? progress.done : 0}
              onShowFinished={showFinished}
            />
          )}
          {adding !== null && rights.edit && (
            <NewItem
              projectId={noProject ? null : projectId}
              stage={noProject ? undefined : currentStage}
              types={addTypes}
              typeId={adding}
              onType={setAdding}
              onClose={() => {
                setAdding(null);
              }}
              onMade={madeHere}
            />
          )}
          <div className={viewRoomClasses}>
            {/* The leaving view's still copy, while the new one moves in (`view-motion.ts`); React never fills it. */}
            <div
              ref={motion.layer}
              data-view-layer=""
              aria-hidden="true"
              inert
              className="pointer-events-none absolute inset-x-0 top-0 z-raised"
            />
            <div ref={motion.content} data-view-content="" className="flex min-h-0 flex-1 flex-col">
              {views.pending ? (
                <ProjectSkeleton {...boardSkeleton} />
              ) : snapshot.isError || work === null || allItems === undefined ? (
                <WorkError
                  className="mt-6"
                  title={t('projects.work.error.title')}
                  body={describe(snapshot.error)}
                  failure={snapshot.error}
                  retryLabel={t('common.retry')}
                  onRetry={retry}
                />
              ) : allItems.length === 0 && adding === null ? (
                <WorkState
                  className="mt-6"
                  glyph="projects"
                  title={
                    noProject
                      ? t('projects.items.empty.all')
                      : t('projects.list.emptyTitle', { name: shape.name })
                  }
                  body={noProject && rights.edit ? t('projects.none.emptyBody') : emptyBody}
                  {...(newItemType === undefined
                    ? {}
                    : {
                        actions: (
                          <>
                            <WorkButton
                              tier="primary"
                              glyph="plus"
                              press="grown"
                              onClick={() => {
                                setNewItemDialog(newItemType.id);
                              }}
                            >
                              {t('projects.toolbar.newItem')}
                            </WorkButton>
                            {containerType === undefined || addContainerLabel === null ? null : (
                              <WorkButton
                                glyph="flag"
                                press="grown"
                                onClick={() => {
                                  setAdding(containerType.id);
                                }}
                              >
                                {addContainerLabel}
                              </WorkButton>
                            )}
                          </>
                        ),
                      })}
                />
              ) : query.trim() !== '' && work.items.length === 0 ? (
                <p className="px-2 py-12 text-center text-row text-ink-tertiary">
                  {t('projects.toolbar.noMatch', { query: query.trim() })}{' '}
                  <button
                    type="button"
                    onClick={() => {
                      setQuery('');
                    }}
                    className="font-medium text-accent-text hover:underline"
                  >
                    {t('projects.toolbar.clearSearch')}
                  </button>
                </p>
              ) : toolbar.blocked && toolbar.filterCount === 1 && work.items.length === 0 ? (
                // Blocked only, and nothing waits on open work (G2 design §3.3).
                <p className="px-2 py-12 text-center text-row text-ink-tertiary">
                  {t('projects.filter.blockedEmpty')}{' '}
                  <button
                    type="button"
                    onClick={toolbar.onClearFilters}
                    className="font-medium text-accent-text hover:underline"
                  >
                    {t('projects.filter.showAll')}
                  </button>
                </p>
              ) : toolbar.filterCount > 0 && work.items.length === 0 ? (
                // A filter that keeps nothing is said as a search that finds nothing, with the one-step clear (r5 Coord 8).
                <p className="px-2 py-12 text-center text-row text-ink-tertiary">
                  {t('projects.toolbar.noFilterMatch')}{' '}
                  <button
                    type="button"
                    onClick={toolbar.onClearFilters}
                    className="font-medium text-accent-text hover:underline"
                  >
                    {t('projects.toolbar.clearFilter')}
                  </button>
                </p>
              ) : (
                <Suspense fallback={<ProjectSkeleton {...boardSkeleton} />}>
                  <View
                    work={work}
                    view={shown}
                    actions={actions}
                    items={work.items}
                    label={shape.name}
                  />
                  {createdItem !== null &&
                    work.items.some((item) => item.id === createdItem.id) && (
                      <RevealCreatedItem
                        item={createdItem}
                        showItem={showItem}
                        clear={setCreatedItem}
                      />
                    )}
                </Suspense>
              )}
            </div>
          </div>
          <VisuallyHidden>
            <span role="status">{said}</span>
          </VisuallyHidden>
        </div>
      </WorkPage>
    </FieldManagementProvider>
  );
};

/**
 * Whether an item the address names, and the list here does not hold, is elsewhere: in a project, where it is opened instead
 * of here (`replace`, so Back does not come back to a list without it), or gone. `null` asks nothing.
 */
const useElsewhere = (itemId: string | null): 'looking' | 'gone' => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const { navigate, search } = useRoute();
  // A comment the address points at is kept through the move: the item's project is where it is shown (D-395).
  const comment = commentInSearch(search) ?? undefined;
  const [gone, setGone] = useState<string | null>(null);
  useEffect(() => {
    if (itemId === null) return;
    let live = true;
    api
      .workItem(workspace.id, itemId)
      .then((item) => {
        if (!live) return;
        if (item.projectId === null) setGone(itemId);
        else
          navigate(projectItemHref(workspace.slug, item.projectId, itemId, comment), {
            replace: true,
          });
      })
      .catch(() => {
        if (live) setGone(itemId);
      });
    return (): void => {
      live = false;
    };
  }, [api, itemId, comment, navigate, workspace.id, workspace.slug]);
  return itemId !== null && gone === itemId ? 'gone' : 'looking';
};

/** A project of the server's, and its snapshot. */
const useServerProject = (projectId: string): ProjectSource => ({
  project: useProject(projectId),
  snapshot: useProjectSnapshot(projectId),
});

/** The items in no project, and the project they are drawn as. */
const useNoProject = (): ProjectSource => {
  const { t } = useI18n();
  const snapshot = useNoProjectSnapshot();
  const items = snapshot.data?.items;
  const data = useMemo(() => noProjectDetail(t, items), [t, items]);
  const project = useMemo(
    (): ProjectRead => ({ data, error: null, isError: false, refetch: snapshot.refetch }),
    [data, snapshot.refetch],
  );
  return { project, snapshot };
};

/** A project of the server's, by the address's id. */
const ProjectScreen = ({
  params,
}: {
  readonly params: { readonly slug: string; readonly projectId: string };
}): React.JSX.Element => <WorkScreen projectId={params.projectId} useSource={useServerProject} />;

/** The items in no project, drawn as a project: the same List, Board and panel (G0 M7). */
export const NoProjectWork = (): React.JSX.Element => (
  <WorkScreen projectId={NO_PROJECT_ID} useSource={useNoProject} noProject />
);

export default ProjectScreen;
