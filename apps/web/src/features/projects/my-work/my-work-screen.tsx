/**
 * My work (plan G4, D-386, the approved design spec v1 of 2026-12-09): the work assigned to the person, in sections they place it
 * in — To plan (where every new assignment lands, in due order), Do today, Do next week, Do later (each in their own order) —
 * beside the shared due date, read with Overdue and Today by the workspace's day (MW3). Its own chunk, loaded with the
 * module's screens; nothing the shell loads first imports it.
 *
 * - **Moving** an item: a drag (straight, never tilted), M's Move to menu, the row's Move to, Alt+↑/↓ one place and across a
 *   section's edge, and on a phone the row's sheet. To plan has no manual order: a step there is refused with "Move to a
 *   section first", and a drag inside it moves nothing.
 * - **Each move is drawn at once**, said to a screen reader where it landed, and a move to another section is said in a toast
 *   with Undo (`my-work-data.ts`).
 * - **A guest** reads their items and places them (a placement changes no item): no boxes, add lines, Mark done, due change or
 *   New item, and a line saying why.
 * - **Done lately** (G4.4, D-413) under the sections, and under "No open items" when nothing is open (`done-lately.tsx`); a
 *   blocked row carries the List's Blocked chip, and the list one tooltip naming the first blocker.
 * - **States**: loading (the frame's skeleton), the list's read failed (Try again), nothing ever assigned (first use), all done,
 *   a section empty, the projects' shape not read.
 * - **One view**, List, so no tab row: no saved views and no Board (MW5); Calendar's tab comes with it, never before (D-389).
 */
import { lazy, Suspense, useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { itemKeyOf, type WorkItem } from '@purlay/types';
import { cssVar } from '@purlay/tokens';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link, useRoute } from '../../../router/router-provider';
import { NO_PROJECT_ID, projectItemHref } from '../../../router/project-addresses';
import { cn } from '../../../ui/cn';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import { Kbd } from '../../../ui/kbd';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { Tooltip } from '../../../ui/tooltip';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { useSession } from '../../session/session';
import { usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { weekdayDay } from '../dashboard/days';
import { BlockedTip } from '../parts/blocked-chip';
import { blockerWords, type BlockedEntry } from '../blocking';
import { asksNewItem, useNewItem, useNewItemKey, withoutNewItem } from '../new-item';
import { useProjectOverview } from '../overview-query';
import { useCanEditProjects } from '../projects-api';
import { chosenShown, useRowChoice } from '../parts/row-choice';
import { SHEET_HEIGHT, barRoomPixels } from '../parts/selection-bar';
import { useToday } from '../today';
import { useWorkspaceDays } from '../workspace-days';
import { pillLook } from '../parts/pill';
import { TABLE_FRAME, TABLE_HEAD } from '../parts/table-frame';
import { WorkButton, WorkIconButton } from '../parts/work-button';
import { toolbarSearchClasses } from '../parts/work-field';
import { WorkGlyph } from '../parts/work-glyph';
import { PageHead } from '../../../ui/page-head';
import { WorkPage, viewRoomClasses } from '../parts/work-page';
import { SkeletonBar, SkeletonRows, WorkError, WorkState } from '../parts/work-states';
import { useWorkToast } from '../parts/work-toast';
import { tokenPixels } from '../views/row-parts';
import { chooseBoxClasses } from '../views/row-look';
import { AddItem } from '../views/tree-add-item';
import {
  DoneHeadCells,
  DoneLatelyBlock,
  DoneNoteCells,
  DoneRowCells,
  doneItemHref,
  doneLinesOf,
  useProjectHealth,
  type DoneLine,
} from './done-lately';
import {
  useCreateInSection,
  useDoneLately,
  useMyWork,
  useMyWorkItemChanges,
  useMyWorkMoves,
  useMyWorkProjects,
  type MyWorkRead,
  type RowProject,
} from './my-work-data';
import { useMyWorkDrag, type DropTarget } from './my-work-drag';
import { useKeyColumn } from './key-probe';
import { MINE_COL, MyWorkRow, RowKey, itemName, rowKeyOf, type RowActions } from './my-work-row';
import {
  SECTION_KEYS,
  blockedEntryOf,
  dropMove,
  dueMarkOf,
  matchesSearch,
  menuMove,
  sectionOf,
  sectionsOf,
  stepMove,
  zoneCity,
  type SectionKey,
} from './model';
import { RowSheet, SectionMark, StepKeys } from './move-menu';
import { MyWorkBar } from './my-work-bar';
import { useMyWorkBulk } from './my-work-bulk';
import { MyWorkContextMenu, mineSubject, type MineSubject } from './my-work-context-menu';
import { useMineViewActions } from './my-work-palette';
import { isMenuKey } from '../../../ui/menu';
import { useItemContextMenu } from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { useSingleKeys } from '../../shortcuts/single-keys-context';

const NewItemDialog = lazy(() => import('../new-item-dialog'));

type Line =
  | {
      readonly kind: 'head';
      readonly section: SectionKey;
      readonly count: number;
      readonly first: boolean;
      readonly collapsed: boolean;
    }
  | {
      readonly kind: 'item';
      readonly section: SectionKey;
      readonly item: WorkItem;
      readonly index: number;
      readonly of: number;
    }
  | { readonly kind: 'empty'; readonly section: SectionKey }
  | { readonly kind: 'add'; readonly section: SectionKey }
  | DoneLine;

/** How much of the carried row stays where it was taken from: its place, faint, as the List's (spec §3's 40 % on the token, D-387). */
const CARRIED_DIM = cssVar('opacity-carried');

const keyOfLine = (line: Line): string => {
  switch (line.kind) {
    case 'item':
      return `item:${line.item.id}`;
    case 'done':
      return `done:${line.item.id}`;
    case 'doneHead':
    case 'doneNote':
      return line.kind;
    case 'head':
    case 'empty':
    case 'add':
      return `${line.kind}:${line.section}`;
  }
};

/**
 * The lede's three figures while the list is read, each about as wide as its number and its words: between the Turkish and the
 * English lengths, so the workspace's day beside them moves a little either way rather than far one way.
 */
const WAITING_FIGURES = ['w-16', 'w-24', 'w-24'] as const;

/** The lede's figures: open, overdue and due today by the workspace's day, each a word after its number. */
const Lede = ({
  items,
  waiting,
  today,
}: {
  readonly items: readonly WorkItem[] | undefined;
  /** While the list is read, the figures' places stand; once it failed, the line is the workspace's day alone. */
  readonly waiting: boolean;
  readonly today: string;
}): React.JSX.Element => {
  const { t, locale, format } = useI18n();
  const { zone } = useWorkspaceDays();
  const overdue = items?.filter((each) => dueMarkOf(each, today) === 'overdue').length ?? 0;
  const dueToday = items?.filter((each) => dueMarkOf(each, today) === 'today').length ?? 0;
  const figure = (count: number, words: string, className?: string): React.JSX.Element => (
    <span className={cn('tabular-nums', className)}>
      <b className={cn('font-semibold', className ?? 'text-ink')}>{format.number(count)}</b> {words}
    </span>
  );
  return (
    <p className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-1 text-control font-normal text-ink-secondary">
      {waiting ? (
        // The figures' places while the list is read, so the workspace's day beside them does not move when they land.
        WAITING_FIGURES.map((bar, at) => (
          <span key={String(at)} aria-hidden="true" className="flex items-center">
            <SkeletonBar className={bar} />
            {'\u00a0'}
          </span>
        ))
      ) : items === undefined || items.length === 0 ? null : (
        <>
          {figure(items.length, t('projects.mine.lede.open'))}
          {overdue === 0
            ? null
            : figure(overdue, t('projects.mine.lede.overdue'), 'text-pill-red-ink')}
          {dueToday === 0 ? null : figure(dueToday, t('projects.mine.lede.dueToday'))}
        </>
      )}
      <Tooltip look="slip" side="bottom" content={t('projects.mine.workspaceDayTip', { zone })}>
        <span tabIndex={0} className="inline-flex items-center gap-1 rounded-sm text-ink-tertiary">
          <WorkGlyph name="sun" size="sm" />
          {t('projects.mine.workspaceDay', {
            day: weekdayDay(locale, today),
            place: zoneCity(zone),
          })}
        </span>
      </Tooltip>
    </p>
  );
};

/**
 * The list while it is read: the toolbar's place, a search box's bar, and in the list's frame its column names' band, the first
 * group's heading and the rows, where they will stand, so the list does not drop when it lands (UX §9, D-441).
 */
const MineWaiting = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <div aria-hidden="true" className="mt-6 flex items-center">
        <SkeletonBar className="h-control w-search rounded-md max-phone:h-touch max-phone:w-full" />
      </div>
      <div
        className={cn(
          TABLE_FRAME,
          'mt-4 max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
        )}
      >
        {/* The column names' band (none on a phone) and the first group's heading, at their heights, empty. */}
        <div aria-hidden="true" className={cn('h-9 max-phone:hidden', TABLE_HEAD)} />
        <div
          aria-hidden="true"
          className="flex h-row-comfortable items-center px-3 max-phone:h-touch"
        >
          <SkeletonBar className="w-24" />
        </div>
        <SkeletonRows label={t('projects.mine.loading')} />
      </div>
    </>
  );
};

const MyWorkScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { pathname, search: address, navigate } = useRoute();
  const me = useSession().user.id;
  const canEdit = useCanEditProjects();
  const describe = useDescribeFailure();
  const today = useToday();
  const read = useMyWork();
  const data = read.data;
  const asked = asksNewItem(address);
  useNewItemKey();
  const newItem = useNewItem();

  const head = (
    <PageHead
      title={t('projects.mine.title')}
      actions={
        canEdit && data !== undefined && data.items.length > 0 ? (
          <WorkButton tier="primary" height="primary" glyph="plus" press="grown" onClick={newItem}>
            {t('projects.toolbar.newItem')}
          </WorkButton>
        ) : null
      }
    >
      <Lede items={data?.items} waiting={read.isPending} today={today} />
    </PageHead>
  );

  let body: React.ReactNode;
  if (read.isPending) body = <MineWaiting />;
  else if (data === undefined)
    body = (
      <WorkError
        className="mt-4"
        title={t('projects.mine.error.title')}
        // Said for whose failure it was: ours, or the connection's (D-441).
        body={describe(read.error)}
        retryLabel={t('common.retry')}
        failure={read.error}
        onRetry={() => void read.refetch()}
      />
    );
  else if (data.items.length === 0)
    body = (
      <>
        <WorkState
          className="mt-4"
          glyph={data.hadWork ? 'check' : 'user'}
          title={t(data.hadWork ? 'projects.mine.allDone.title' : 'projects.mine.firstUse.title')}
          body={t(data.hadWork ? 'projects.mine.allDone.body' : 'projects.mine.firstUse.body')}
          actions={
            <>
              {canEdit ? (
                <WorkButton tier="primary" glyph="plus" press="grown" onClick={newItem}>
                  {t('projects.toolbar.newItem')}
                </WorkButton>
              ) : null}
              {data.hadWork ? null : (
                <Link
                  to="projectsOverview"
                  params={{ slug: workspace.slug }}
                  className="inline-flex h-control items-center rounded-md border-hairline border-button-edge bg-table-surface px-3 text-control text-ink shadow-control hover:border-button-edge-hover hover:bg-button-secondary-hover"
                >
                  {t('projects.mine.firstUse.projects')}
                </Link>
              )}
            </>
          }
        />
        {data.hadWork ? <DoneLatelyBlock today={today} /> : null}
      </>
    );
  else body = <MyWorkList data={data} />;

  return (
    <WorkPage title={t('projects.mine.title')} fill="floored">
      {head}
      {body}
      {canEdit && asked ? (
        <Suspense fallback={null}>
          <NewItemDialog
            assigneeId={me}
            onClose={() => {
              navigate(withoutNewItem(pathname, address), { replace: true });
            }}
          />
        </Suspense>
      ) : null}
    </WorkPage>
  );
};

/** What is said over the list: that a guest only reads here, and that the list stops at its ceiling. */
const ListNotices = ({
  canEdit,
  capped,
  count,
}: {
  readonly canEdit: boolean;
  readonly capped: boolean;
  readonly count: number;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {canEdit ? null : (
        <p className="m-0 mt-4 flex items-center gap-3 rounded-xl border-hairline border-edge-container bg-table-surface px-4 py-3 text-control font-normal text-ink-secondary">
          <WorkGlyph name="eye" className="shrink-0 text-ink-tertiary" />
          {t('projects.mine.guestBanner')}
        </p>
      )}
      {capped ? (
        <p className="m-0 mt-3 text-control font-normal text-ink-tertiary">
          {t('projects.mine.ceiling', { count })}
        </p>
      ) : null}
    </>
  );
};

/** The list itself, once there is something to draw: its tools, the sections and their rows. */
const MyWorkList = ({ data }: { readonly data: MyWorkRead }): React.JSX.Element => {
  const { t, format } = useI18n();
  // M on a row is a single key (D-453): it asks the gate, and its hint is not drawn while they are off.
  const keys = useSingleKeys();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const canEdit = useCanEditProjects();
  const describe = useDescribeFailure();
  const today = useToday();
  const phone = usePhone();
  const reduced = useReducedMotion();
  const { show } = useWorkToast();
  const done = useDoneLately(today);
  const doneItems = done.data;
  const doneFailed = done.isError;
  const [doneCollapsed, setDoneCollapsed] = useState(false);
  const rowItems = useMemo(
    () => (doneItems === undefined ? data.items : [...data.items, ...doneItems]),
    [data.items, doneItems],
  );
  const projects = useMyWorkProjects(rowItems);
  const overview = useProjectOverview();
  const [search, setSearch] = useState('');
  const [collapsed, setCollapsed] = useState<ReadonlySet<SectionKey>>(new Set());
  const [adding, setAdding] = useState<SectionKey | null>(null);
  const [addProject, setAddProject] = useState<string | null>(null);
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  // One context menu for the whole list, opened for the row asked (D-417).
  const menu = useItemContextMenu<MineSubject>();
  const [moveAsked, setMoveAsked] = useState<{ readonly id: string; readonly n: number }>({
    id: '',
    n: 0,
  });
  const [said, setSaid] = useState('');
  const handle = useRef<WindowedRowsHandle>(null);
  const listBox = useRef<HTMLDivElement>(null);
  const inner = useRef(new Map<string, HTMLElement>());
  // Whether the rows were drawn once: only the first draw waits for the projects they name.
  const drawnOnce = useRef(false);

  const health = useProjectHealth();
  const quoted = useCallback((title: string): string => t('projects.mine.quoted', { title }), [t]);
  const projectOf = useCallback(
    (item: WorkItem): RowProject | undefined =>
      item.projectId === null ? undefined : projects.byId.get(item.projectId),
    [projects.byId],
  );
  const nameOf = useCallback(
    (item: WorkItem): string => itemName(item, projectOf(item), quoted),
    [projectOf, quoted],
  );
  const sectionWords = useCallback(
    (section: SectionKey): string => t(`projects.mine.section.${section}`),
    [t],
  );
  // One key column for the open rows and Done lately, as wide as the widest key of every item the list holds, so a search or
  // a folded section never moves the titles.
  const keyColumn = useKeyColumn(rowItems.map((item) => rowKeyOf(item, projectOf(item))));

  const sections = useMemo(() => sectionsOf(data), [data]);
  const counts = useMemo(
    () =>
      Object.fromEntries(
        SECTION_KEYS.map((section) => [section, sections[section].length]),
      ) as Record<SectionKey, number>,
    [sections],
  );

  // The rows move by FLIP when the data changes under them: their boxes are read before the change is drawn.
  const flip = useRef<Boxes | null>(null);
  const arriving = useRef<{ readonly itemId: string; readonly box: DOMRect } | null>(null);
  const drawnData = useRef(data);
  if (drawnData.current !== data) {
    drawnData.current = data;
    const boxes = new Map(captureBoxes(inner.current.values()));
    const from = arriving.current;
    const element = from === null ? undefined : inner.current.get(from.itemId);
    if (from !== null && element !== undefined) boxes.set(element, from.box);
    arriving.current = null;
    flip.current = boxes;
  }
  useLayoutEffect(() => {
    const boxes = flip.current;
    flip.current = null;
    if (boxes !== null) playFlip(boxes, layoutMotion(reduced));
  });

  const byId = useMemo(() => new Map(data.items.map((each) => [each.id, each])), [data.items]);
  const announce = useCallback(
    (itemId: string): void => {
      // Read once the move is drawn, from the data as it is then.
      queueMicrotask(() => {
        const item = byId.get(itemId);
        const now = drawnData.current;
        if (item === undefined) return;
        const section = sectionOf(now, itemId);
        const rows = sectionsOf(now)[section];
        setSaid(
          t('projects.mine.movedAt', {
            key: nameOf(item),
            section: sectionWords(section),
            place: format.number(rows.findIndex((each) => each.id === itemId) + 1),
            count: rows.length,
          }),
        );
      });
    },
    [byId, t, nameOf, sectionWords, format],
  );
  const moves = useMyWorkMoves(
    useMemo(
      () => ({
        name: (itemId: string): string => {
          const item = byId.get(itemId);
          return item === undefined ? '' : nameOf(item);
        },
        section: sectionWords,
        announce,
      }),
      [byId, nameOf, sectionWords, announce],
    ),
  );
  const { move } = moves;
  const changes = useMyWorkItemChanges(nameOf);
  const bulk = useMyWorkBulk(
    useMemo(
      () => ({ name: nameOf, projectOf, section: sectionWords }),
      [nameOf, projectOf, sectionWords],
    ),
    moves,
  );
  const createIn = useCreateInSection();

  // Focus follows an item a key moved: its row, wherever it is drawn now.
  const [follow, setFollow] = useState<string | null>(null);
  // Where the focus goes when a change of the chosen rows lets them all go from the bar it was on: the line the first of them
  // was drawn at, or the last line, never the page.
  const [refocusAt, setRefocusAt] = useState<number | null>(null);

  const lines = useMemo((): readonly Line[] => {
    const out: Line[] = [];
    SECTION_KEYS.forEach((section, at) => {
      const rows = sections[section].filter((item) =>
        matchesSearch(
          item,
          itemName(item, projectOf(item), () => ''),
          search,
        ),
      );
      const shut = collapsed.has(section);
      out.push({
        kind: 'head',
        section,
        count: sections[section].length,
        first: at === 0,
        collapsed: shut,
      });
      if (shut) return;
      rows.forEach((item, index) => {
        out.push({ kind: 'item', section, item, index, of: rows.length });
      });
      if (rows.length === 0) out.push({ kind: 'empty', section });
      if (canEdit) out.push({ kind: 'add', section });
    });
    out.push(
      ...doneLinesOf({ items: doneItems, failed: doneFailed }, doneCollapsed, search, (item) =>
        matchesSearch(
          item,
          itemName(item, projectOf(item), () => ''),
          search,
        ),
      ),
    );
    return out;
  }, [sections, collapsed, search, canEdit, projectOf, doneItems, doneFailed, doneCollapsed]);

  // The rows a person chooses for the bar (`row-choice.ts`): only those drawn are acted on, a row searched or folded away
  // never is, and the count says what a change will reach.
  const order = useMemo(
    () => lines.flatMap((line) => (line.kind === 'item' ? [line.item.id] : [])),
    [lines],
  );
  const choice = useRowChoice(() => order);
  const { choose: chooseRow, extend, chooseOnly, clear: clearChosen, letGo } = choice;
  // The chosen row the focus was last on: where Clear or Escape on the bar gives it back, as the bar goes.
  const lastFocused = useRef<string | null>(null);
  const chosen = useMemo(() => chosenShown(choice.chosen, order), [choice.chosen, order]);
  const chosenItems = useMemo(
    () => [...chosen].flatMap((itemId) => byId.get(itemId) ?? []),
    [chosen, byId],
  );
  /** Ctrl or ⌘ A: every row of a section drawn. */
  const chooseSection = (section: SectionKey): void => {
    chooseOnly(
      lines.flatMap((line) =>
        line.kind === 'item' && line.section === section ? [line.item.id] : [],
      ),
    );
  };
  /** Shift+↑/↓ on a row: the focus to the next item's row that way, past headings and add lines, the range grown to it. */
  const extendFrom = (itemId: string, step: 'up' | 'down'): void => {
    const at = order.indexOf(itemId);
    const to = order[step === 'up' ? at - 1 : at + 1];
    if (to === undefined) return;
    extend(itemId, to);
    setFollow(to);
  };

  useLayoutEffect(() => {
    if (refocusAt === null) return;
    setRefocusAt(null);
    // The nearest row of an item from there, down then up; a list with none left takes the line itself.
    const from = Math.min(refocusAt, lines.length - 1);
    const below = lines.findIndex((line, at) => at >= from && line.kind === 'item');
    const above = lines.findLastIndex((line, at) => at < from && line.kind === 'item');
    handle.current?.focusRow(below !== -1 ? below : above !== -1 ? above : from);
  }, [refocusAt, lines]);

  useLayoutEffect(() => {
    if (follow === null) return;
    const at = lines.findIndex((line) => line.kind === 'item' && line.item.id === follow);
    setFollow(null);
    if (at !== -1) handle.current?.focusRow(at);
  }, [follow, lines]);

  const focusRow = useCallback((itemId: string): void => {
    setFollow(itemId);
  }, []);
  // An item gone from under its open menu, its sheet or the bar's: the focus to the row beside it, never to the page (#1812).
  const drawnIds = useMemo(() => [order], [order]);
  useKeptPlace({
    drawn: drawnIds,
    chosen,
    focusItem: focusRow,
    say: (words) => {
      // The same words again are said again: a line that does not change is not read anew.
      setSaid((was) => (was === words ? `${words}\u00a0` : words));
    },
    onGone: menu.dismiss,
  });

  const drag = useMyWorkDrag({
    enabled: !phone,
    box: listBox,
    onDrop: (itemId: string, target: DropTarget, copy: DOMRect | null) => {
      // The slot is among the rows drawn, which a search narrows: it is the place right after the row drawn above it.
      const drawn = lines.flatMap((line) =>
        line.kind === 'item' && line.section === target.section && line.item.id !== itemId
          ? [line.item.id]
          : [],
      );
      const above = target.index === 0 ? undefined : drawn[target.index - 1];
      const all = sectionsOf(drawnData.current)
        [target.section].filter((each) => each.id !== itemId)
        .map((each) => each.id);
      const index = above === undefined ? 0 : all.indexOf(above) + 1;
      const placed = dropMove(drawnData.current, itemId, target.section, index);
      if (placed === null) return;
      if (copy !== null) arriving.current = { itemId, box: copy };
      move(placed);
    },
  });

  const actions = useMemo(
    (): RowActions => ({
      open: (item): void => {
        navigate(projectItemHref(workspace.slug, item.projectId ?? NO_PROJECT_ID, item.id));
      },
      choose: (itemId, range): void => {
        chooseRow(itemId, range);
      },
      markDone: (item): void => {
        changes.markDone(item, projectOf(item));
      },
      setDue: (item, day): void => {
        changes.setDue(item, day);
      },
      move: (item, to): void => {
        const placed = menuMove(drawnData.current, item.id, to);
        if (placed !== null) move(placed);
      },
      sheet: (item): void => {
        setSheetFor(item.id);
      },
      focusRow,
    }),
    [navigate, workspace.slug, chooseRow, changes, projectOf, move, focusRow],
  );
  // The palette offers what a row's menu does: for the row in focus, the rows chosen, or a row named by its key (D-420).
  useMineViewActions({
    itemOf: (itemId) => byId.get(itemId),
    items: () => drawnData.current.items,
    chosen,
    canEdit,
    projectOf,
    keyOf: (item) => {
      const project = projectOf(item);
      return project === undefined || item.number === null
        ? null
        : itemKeyOf(project.detail.key, item.number);
    },
    nameOf,
    actions,
    bulk,
    letGo,
    sectionOf: (itemId) => sectionOf(drawnData.current, itemId),
    counts,
  });

  const sizes = useMemo(
    () => ({
      row: tokenPixels(phone ? '--size-row-phone' : '--size-row-comfortable'),
      head: tokenPixels(phone ? '--size-touch' : '--size-row-comfortable'),
      gap: tokenPixels('--space-8'),
      line: tokenPixels('--size-touch'),
      bar: barRoomPixels(),
    }),
    [phone],
  );
  const heightOf = useCallback(
    (line: Line): number =>
      line.kind === 'item' || line.kind === 'done'
        ? sizes.row
        : line.kind === 'head'
          ? sizes.head + (line.first ? 0 : sizes.gap)
          : line.kind === 'doneHead'
            ? sizes.head + sizes.gap
            : sizes.line,
    [sizes],
  );

  const stepFrom = (item: WorkItem, step: 'up' | 'down'): void => {
    const placed = stepMove(drawnData.current, item.id, step);
    if (placed === null) return;
    if (placed.kind === 'refused') {
      setSaid(t('projects.mine.planNoOrder'));
      show({ glyph: 'info', message: t('projects.mine.planNoOrder'), tag: 'mine:step' });
      return;
    }
    // A step into a collapsed section opens it, so the item stays in sight with the focus.
    if (placed.kind === 'place' && collapsed.has(placed.request.section)) {
      const opened = placed.request.section;
      setCollapsed((was) => {
        const next = new Set(was);
        next.delete(opened);
        return next;
      });
    }
    move(placed);
    setFollow(item.id);
  };

  const blockedOf = useCallback(
    (itemId: string): BlockedEntry | undefined => {
      const why = data.blocked[itemId];
      return why === undefined ? undefined : blockedEntryOf(why);
    },
    [data.blocked],
  );
  const allChosen = chosen.size > 0 && chosen.size === order.length;
  const target = drag.state?.target ?? null;
  const carried = drag.state === null ? undefined : byId.get(drag.state.itemId);
  const sheetItem = sheetFor === null ? undefined : byId.get(sheetFor);

  // A row draws its project's key, statuses and done status: the list waits until every project it names is read the first time
  // it draws, and a project that could not be read is said with Retry, never drawn as an item in no project. Later, a row of a
  // project not read yet (an item just made in it) is drawn without them for the moment it takes.
  const unread = data.items.filter(
    (each) => each.projectId !== null && !projects.byId.has(each.projectId),
  ).length;
  if (unread > 0 && projects.pending && !drawnOnce.current) return <MineWaiting />;
  drawnOnce.current = true;
  if (unread > 0 && !projects.pending)
    return (
      <WorkError
        className="mt-4"
        title={t('projects.mine.error.title')}
        body={describe(projects.failure)}
        retryLabel={t('common.retry')}
        failure={projects.failure}
        // New item stands in the head beside it for whoever may add one: Retry is then the secondary (D-441).
        retryTier={canEdit ? 'secondary' : 'primary'}
        onRetry={projects.retry}
      />
    );

  return (
    <>
      {/* Under the head with no tab row between (D-389): a group's step (24) away from the lede, not a line's. */}
      <div className="mt-6 flex flex-wrap items-center gap-2">
        <label className="relative flex items-center max-phone:flex-1">
          <VisuallyHidden>{t('projects.mine.search')}</VisuallyHidden>
          <WorkGlyph
            name="search"
            className="pointer-events-none absolute left-3 text-ink-tertiary"
          />
          <input
            type="search"
            value={search}
            autoComplete="off"
            placeholder={t('projects.mine.search')}
            onChange={(event) => {
              setSearch(event.target.value);
            }}
            className={toolbarSearchClasses}
          />
        </label>
        <p
          aria-label={t('projects.mine.hints')}
          className="m-0 ml-auto flex items-center gap-4 text-control font-normal text-ink-tertiary max-phone:hidden"
        >
          {keys.on && (
            <span className="inline-flex items-center gap-1">
              <Kbd>M</Kbd>
              {t('projects.mine.hint.move')}
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <StepKeys />
            {t('projects.mine.hint.step')}
          </span>
        </p>
      </div>
      <ListNotices canEdit={canEdit} capped={data.capped} count={data.items.length} />
      <div className={viewRoomClasses}>
        <div
          className={cn(
            TABLE_FRAME,
            // As tall as its rows, never taller than the room left: a long list scrolls inside it, as the List's (D-449).
            'relative flex min-h-0 flex-col max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
          )}
          // On a phone the bar is a sheet over the page's foot: the list ends above it while it is up.
          style={phone && chosen.size > 0 ? { marginBottom: SHEET_HEIGHT } : undefined}
        >
          <div
            className={cn(
              'flex h-9 shrink-0 items-center text-fine-loose font-medium whitespace-nowrap text-ink-secondary max-phone:hidden',
              TABLE_HEAD,
            )}
          >
            <div className={cn(MINE_COL.check, 'flex h-full items-center pl-3')}>
              {/* Every row drawn, a guest's too: a guest chooses rows to place them (D-386). */}
              <button
                type="button"
                role="checkbox"
                aria-checked={allChosen ? true : chosen.size > 0 ? 'mixed' : false}
                aria-label={t('projects.list.selectAll')}
                onClick={() => {
                  if (allChosen) clearChosen();
                  else chooseOnly(order);
                }}
                className={chooseBoxClasses(chosen.size > 0)}
              >
                {allChosen ? (
                  <WorkGlyph name="check" size="xs" />
                ) : chosen.size > 0 ? (
                  <span aria-hidden="true" className="block h-0-5 w-2 rounded-pill bg-current" />
                ) : null}
              </button>
            </div>
            <div aria-hidden="true" className="min-w-0 flex-1 pl-1">
              {t('projects.list.column.item')}
            </div>
            <div aria-hidden="true" className={cn(MINE_COL.project, 'px-2')}>
              {t('projects.mine.column.project')}
            </div>
            <div aria-hidden="true" className={cn(MINE_COL.status, 'px-2')}>
              {t('projects.list.column.status')}
            </div>
            <div aria-hidden="true" className={cn(MINE_COL.due, 'px-2')}>
              {t('projects.list.column.due')}
            </div>
            <div aria-hidden="true" className={cn(MINE_COL.prio, 'px-2')}>
              {t('projects.list.column.priority')}
            </div>
          </div>
          <div
            ref={listBox}
            className={cn(
              'relative flex min-h-0 flex-col',
              drag.state !== null &&
                'cursor-grabbing select-none [&_[data-line]]:pointer-events-none',
            )}
          >
            {keyColumn.probe}
            <WindowedRows
              label={t('projects.mine.list')}
              rows={lines}
              rowHeight={sizes.row}
              heightOf={heightOf}
              flowWhenShort={phone}
              fit
              // The chosen rows' bar floats at the list's foot at a desk: the list keeps it a room under its rows.
              insetBottom={chosen.size > 0 && !phone ? sizes.bar : 0}
              handle={handle}
              rowKey={keyOfLine}
              moveFrom={(key, at) => {
                const line = lines[at];
                if (line?.kind !== 'head' && line?.kind !== 'doneHead') return null;
                if (key !== 'ArrowLeft' && key !== 'ArrowRight') return null;
                const shut = key === 'ArrowLeft';
                if (line.kind === 'doneHead') {
                  setDoneCollapsed(shut);
                  return at;
                }
                if (line.collapsed !== shut)
                  setCollapsed((was) => {
                    const next = new Set(was);
                    if (shut) next.add(line.section);
                    else next.delete(line.section);
                    return next;
                  });
                return at;
              }}
              renderRow={(line, attributes) => {
                if (line.kind === 'doneHead') {
                  const toggle = (): void => {
                    setDoneCollapsed((was) => !was);
                  };
                  return (
                    <div
                      {...attributes}
                      role="row"
                      data-line="done-head"
                      data-collapsed={String(line.collapsed)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        toggle();
                      }}
                      className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                    >
                      <DoneHeadCells
                        place="list"
                        count={line.count}
                        collapsed={line.collapsed}
                        onToggle={toggle}
                      />
                    </div>
                  );
                }
                if (line.kind === 'doneNote') {
                  const retry = (): void => {
                    void done.refetch();
                  };
                  return (
                    <div
                      {...attributes}
                      role="row"
                      data-line="done-note"
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                        if (line.note.kind !== 'failed') return;
                        event.preventDefault();
                        retry();
                      }}
                      className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                    >
                      <DoneNoteCells place="list" note={line.note} onRetry={retry} />
                    </div>
                  );
                }
                if (line.kind === 'done') {
                  const item = line.item;
                  const open = (): void => {
                    navigate(doneItemHref(workspace.slug, item));
                  };
                  return (
                    <div
                      {...attributes}
                      role="row"
                      data-line="done"
                      data-item={item.id}
                      onClick={open}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (
                          event.altKey &&
                          (event.key === 'ArrowUp' || event.key === 'ArrowDown')
                        ) {
                          // A record has no place to move to; the keys stay the list's, never chat's next unread.
                          event.preventDefault();
                          return;
                        }
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        open();
                      }}
                      className={cn(
                        attributes.className,
                        'cursor-default hover:bg-table-hover focus-visible:-outline-offset-focus',
                      )}
                    >
                      <DoneRowCells
                        place="list"
                        item={item}
                        project={projectOf(item)}
                        health={item.projectId === null ? undefined : health.get(item.projectId)}
                        today={today}
                        keyWidth={keyColumn.width}
                      />
                    </div>
                  );
                }
                if (line.kind === 'head') {
                  const dropping =
                    target !== null &&
                    target.section === line.section &&
                    drag.state?.from !== line.section;
                  const whole = dropping && target.whole;
                  const toggle = (): void => {
                    setCollapsed((was) => {
                      const next = new Set(was);
                      if (next.has(line.section)) next.delete(line.section);
                      else next.add(line.section);
                      return next;
                    });
                  };
                  return (
                    <div
                      {...attributes}
                      role="row"
                      data-line="head"
                      data-section={line.section}
                      data-collapsed={String(line.collapsed)}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget) return;
                        if (isChooseAll(event)) {
                          event.preventDefault();
                          chooseSection(line.section);
                          return;
                        }
                        if (event.key === 'Escape' && chosen.size > 0) {
                          event.preventDefault();
                          clearChosen();
                          return;
                        }
                        if (event.key !== 'Enter' && event.key !== ' ') return;
                        event.preventDefault();
                        toggle();
                      }}
                      className={cn(
                        attributes.className,
                        'group focus-visible:-outline-offset-focus',
                      )}
                    >
                      <div
                        role="gridcell"
                        className={cn(
                          'flex h-full items-end gap-3 border-b-hairline border-table-divider pr-3 pb-2 pl-3 transition-colors duration-hover ease-standard max-phone:min-h-touch max-phone:items-center max-phone:pb-0 max-phone:pl-1',
                          !line.first && 'max-phone:pt-8',
                          whole && 'bg-table-selected',
                        )}
                      >
                        <button
                          type="button"
                          tabIndex={-1}
                          aria-expanded={!line.collapsed}
                          aria-label={t(
                            line.collapsed ? 'projects.mine.expand' : 'projects.mine.collapse',
                            {
                              section: sectionWords(line.section),
                            },
                          )}
                          onClick={toggle}
                          className="relative inline-grid size-control shrink-0 place-items-center rounded-md text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-tint-hover hover:text-ink max-phone:size-touch"
                        >
                          <WorkGlyph
                            name="chevron"
                            size="sm"
                            turned={line.collapsed}
                            className="transition-transform duration-step ease-standard"
                          />
                        </button>
                        <span
                          data-group-pill=""
                          {...(dropping ? { 'data-drop-target': '' } : {})}
                          className={cn(
                            pillLook('neutral', 'group'),
                            'gap-1-75',
                            dropping && 'outline-focus outline-focus-ring',
                          )}
                        >
                          <SectionMark
                            section={line.section}
                            className={cn(
                              'transition-transform duration-step ease-standard',
                              dropping && !reduced && '-translate-y-0-5',
                            )}
                          />
                          <span className="truncate">{sectionWords(line.section)}</span>
                          <span className="tabular-nums">{format.number(line.count)}</span>
                          <VisuallyHidden>{`, ${t('projects.mine.sectionCount', { count: line.count })}`}</VisuallyHidden>
                        </span>
                        {line.section === 'plan' ? (
                          <span className="mb-1 min-w-0 truncate text-control font-normal text-ink-tertiary max-phone:hidden">
                            {t('projects.mine.planNote')}
                          </span>
                        ) : null}
                        {canEdit ? (
                          <WorkIconButton
                            glyph="plus"
                            tabIndex={-1}
                            label={t('projects.mine.addTo', {
                              section: sectionWords(line.section),
                            })}
                            onClick={() => {
                              if (line.collapsed) toggle();
                              setAdding(line.section);
                            }}
                            className="ml-auto self-center opacity-0 transition-opacity duration-hover ease-standard group-hover:opacity-100 group-focus-within:opacity-100 max-phone:opacity-100"
                          />
                        ) : null}
                      </div>
                    </div>
                  );
                }
                if (line.kind === 'empty') {
                  const whole = target !== null && target.section === line.section && target.whole;
                  return (
                    <div
                      {...attributes}
                      role="row"
                      data-line="empty"
                      data-section={line.section}
                      className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                    >
                      <div
                        role="gridcell"
                        className={cn(
                          'flex h-full items-center border-b-hairline border-table-divider pl-11 text-control font-normal text-ink-tertiary max-phone:pl-4',
                          whole && 'bg-table-selected',
                        )}
                      >
                        {search.trim() !== '' && sections[line.section].length > 0
                          ? t('projects.mine.noMatch', { search: search.trim() })
                          : line.section === 'plan'
                            ? t('projects.mine.emptyPlan')
                            : t(
                                phone
                                  ? 'projects.mine.emptySectionPhone'
                                  : 'projects.mine.emptySection',
                              )}
                      </div>
                    </div>
                  );
                }
                if (line.kind === 'add') {
                  const open = adding === line.section;
                  const made = createIn(line.section, addProject);
                  return (
                    <div
                      {...attributes}
                      role="row"
                      data-line="add"
                      data-section={line.section}
                      onKeyDown={(event) => {
                        if (event.target !== event.currentTarget || event.key !== 'Enter') return;
                        event.preventDefault();
                        setAdding(line.section);
                      }}
                      className={cn(attributes.className, 'focus-visible:-outline-offset-focus')}
                    >
                      <div
                        role="gridcell"
                        className="h-full border-b-hairline border-table-divider"
                      >
                        {open ? (
                          <AddItem
                            target={made}
                            depth={1}
                            insetStart="var(--space-10)"
                            placeholder={t('projects.mine.addTo', {
                              section: sectionWords(line.section),
                            })}
                            onSaid={noReason}
                            onClose={(how) => {
                              setAdding(null);
                              if (how === 'cancel') handle.current?.focusRow(lines.indexOf(line));
                            }}
                            extra={
                              <ProjectChip
                                value={addProject}
                                onChange={setAddProject}
                                projects={overview.data?.rows ?? []}
                              />
                            }
                          />
                        ) : (
                          <button
                            type="button"
                            tabIndex={-1}
                            onClick={() => {
                              setAdding(line.section);
                            }}
                            className="flex h-full w-full items-center gap-2 pl-11 text-left max-phone:min-h-touch text-control font-normal text-ink-tertiary transition-colors duration-hover ease-standard hover:bg-table-hover hover:text-accent-text max-phone:pl-4"
                          >
                            <WorkGlyph name="plus" />
                            {t('projects.mine.addTo', { section: sectionWords(line.section) })}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                }
                const item = line.item;
                const isCarried = drag.state?.itemId === item.id;
                const blocked = blockedOf(item.id);
                return (
                  <div
                    {...attributes}
                    role="row"
                    data-line="item"
                    data-item-row=""
                    data-item={item.id}
                    data-section={line.section}
                    data-index={line.index}
                    aria-selected={chosen.has(item.id)}
                    onFocus={(event) => {
                      // The list's own: the row with the tab stop.
                      attributes.onFocus(event);
                      if (event.target === event.currentTarget) lastFocused.current = item.id;
                    }}
                    onContextMenu={(event) => {
                      menu.contextMenu(event, mineSubject(item.id, chosen));
                    }}
                    onPointerDown={(event) => {
                      menu.pointerDown(event);
                      drag.pointerDown(event, {
                        id: item.id,
                        section: line.section,
                        index: line.index,
                      });
                    }}
                    onClick={(event) => {
                      // A click in what the row opened (its menus, its picker: portaled, yet its React children) is theirs.
                      if (
                        !(event.target instanceof Node) ||
                        !event.currentTarget.contains(event.target)
                      )
                        return;
                      if (drag.consumeClick()) return;
                      // With rows chosen, a tap on a phone chooses one more (or lets it go), as the bar's sheet is up.
                      if (phone && chosen.size > 0) {
                        chooseRow(item.id);
                        return;
                      }
                      if (phone) {
                        setSheetFor(item.id);
                        return;
                      }
                      actions.open(item);
                    }}
                    onKeyDown={(event) => {
                      if (event.nativeEvent.isComposing) return;
                      const own = event.target === event.currentTarget;
                      // A key on one of the row's own buttons (focus left on Due date by its picker) is still the row's move.
                      const inRow =
                        own ||
                        (event.target instanceof HTMLButtonElement &&
                          event.currentTarget.contains(event.target));
                      if (!inRow) return;
                      if (own && isChooseAll(event)) {
                        event.preventDefault();
                        chooseSection(line.section);
                        return;
                      }
                      if (
                        own &&
                        event.shiftKey &&
                        !event.altKey &&
                        !event.metaKey &&
                        !event.ctrlKey &&
                        (event.key === 'ArrowUp' || event.key === 'ArrowDown')
                      ) {
                        // Taken from the list, whose arrows would stop on headings and add lines.
                        event.preventDefault();
                        event.stopPropagation();
                        extendFrom(item.id, event.key === 'ArrowUp' ? 'up' : 'down');
                        return;
                      }
                      const command = event.metaKey || event.ctrlKey;
                      if (
                        event.altKey &&
                        !command &&
                        !event.shiftKey &&
                        (event.key === 'ArrowUp' || event.key === 'ArrowDown')
                      ) {
                        // Always taken here: elsewhere Alt+arrow is chat's next unread (manifest, addendum A5).
                        event.preventDefault();
                        // One press, one place: a held key repeats faster than the person's write budget (10 a second).
                        if (event.repeat) return;
                        stepFrom(item, event.key === 'ArrowUp' ? 'up' : 'down');
                        return;
                      }
                      if (!own || command || event.altKey) return;
                      if (event.key === 'Enter') {
                        event.preventDefault();
                        actions.open(item);
                      } else if (event.key === ' ') {
                        event.preventDefault();
                        chooseRow(item.id, event.shiftKey);
                      } else if (event.key === 'Escape' && chosen.size > 0) {
                        // The chosen rows go first; a second Escape is the page's again.
                        event.preventDefault();
                        clearChosen();
                      } else if (
                        (event.key === 'm' || event.key === 'M') &&
                        keys.allowed(event.key)
                      ) {
                        event.preventDefault();
                        if (phone) setSheetFor(item.id);
                        else setMoveAsked((was) => ({ id: item.id, n: was.n + 1 }));
                      } else if (isMenuKey(event)) {
                        // The row's menu: on a phone its sheet, at a desk its context menu, under the row (D-417).
                        event.preventDefault();
                        if (phone) setSheetFor(item.id);
                        else menu.openUnder(event.currentTarget, mineSubject(item.id, chosen));
                      }
                    }}
                    className={cn(
                      attributes.className,
                      'group focus-visible:-outline-offset-focus',
                      !phone && 'cursor-default',
                      chosen.has(item.id)
                        ? 'bg-table-selected hover:bg-table-selected-hover'
                        : 'hover:bg-table-hover',
                      // The row whose context menu is open stays marked while the pointer is in the menu.
                      menu.target?.open === true &&
                        menu.target.subject.itemId === item.id &&
                        !chosen.has(item.id) &&
                        'bg-table-hover',
                    )}
                    // The carried row's place, dimmed while its copy is under the pointer (spec §3).
                    style={
                      isCarried ? { ...attributes.style, opacity: CARRIED_DIM } : attributes.style
                    }
                  >
                    <div
                      ref={(element) => {
                        if (element === null) inner.current.delete(item.id);
                        else inner.current.set(item.id, element);
                      }}
                      className="h-full"
                    >
                      <MyWorkRow
                        item={item}
                        project={projectOf(item)}
                        health={item.projectId === null ? undefined : health.get(item.projectId)}
                        section={line.section}
                        counts={counts}
                        today={today}
                        blockedCount={blocked?.count ?? 0}
                        firstBlocker={blocked === undefined ? '' : blockerWords(blocked.first)}
                        canEdit={canEdit}
                        chosen={chosen.has(item.id)}
                        reduced={reduced}
                        moveAsked={moveAsked.id === item.id ? moveAsked.n : 0}
                        keyWidth={keyColumn.width}
                        actions={actions}
                      />
                    </div>
                  </div>
                );
              }}
            />
            {chosen.size > 0 ? (
              <MyWorkBar
                items={chosenItems}
                canEdit={canEdit}
                bulk={bulk}
                onSettled={(sent, failed, hadFocus) => {
                  const changed = sent.filter((itemId) => !failed.includes(itemId));
                  const left = [...chosen].filter((itemId) => !changed.includes(itemId));
                  // The focus is on the bar, about to go with it, or the bar is gone already (its rows left the list as each was
                  // done): it is put on a row. A focus the person moved elsewhere meanwhile is left where it is.
                  const focused = document.activeElement;
                  const lost =
                    focused === null ||
                    focused === document.body ||
                    focused.closest('[data-selection-bar]') !== null;
                  if (hadFocus && left.length === 0 && lost) {
                    const first = lines.findIndex(
                      (line) => line.kind === 'item' && sent.includes(line.item.id),
                    );
                    setRefocusAt(Math.max(first, 0));
                  }
                  letGo(changed);
                }}
                onClear={() => {
                  const first = lines.find((line) => line.kind === 'item');
                  const back =
                    lastFocused.current !== null && chosen.has(lastFocused.current)
                      ? lastFocused.current
                      : first?.kind === 'item'
                        ? first.item.id
                        : null;
                  clearChosen();
                  if (back !== null) setFollow(back);
                }}
              />
            ) : null}
            {menu.target === null ? null : (
              <MyWorkContextMenu
                menu={menu}
                target={menu.target}
                itemOf={(itemId) => byId.get(itemId)}
                nameOf={nameOf}
                keyOf={(item) => {
                  const project = projectOf(item);
                  return project === undefined || item.number === null
                    ? null
                    : itemKeyOf(project.detail.key, item.number);
                }}
                canEdit={canEdit}
                projectOf={projectOf}
                actions={actions}
                bulk={bulk}
                askMove={(item) => {
                  setMoveAsked((was) => ({ id: item.id, n: was.n + 1 }));
                }}
                letGo={letGo}
              />
            )}
            <BlockedTip root={listBox} entryOf={blockedOf} />
            {target !== null && target.lineTop !== null ? (
              // Where the carried row lands: a 2px line in the focus colour with an end dot, across the title column on.
              <div
                aria-hidden="true"
                data-drop-line=""
                className="pointer-events-none absolute right-3 left-3 z-sticky h-0-5 -translate-y-1/2 rounded-pill bg-focus-ring before:absolute before:top-1/2 before:right-full before:size-2 before:-translate-y-1/2 before:rounded-pill before:border-marker before:border-focus-ring before:bg-table-surface"
                style={{ top: target.lineTop }}
              />
            ) : null}
          </div>
        </div>
      </div>
      {drag.state !== null && carried !== undefined ? (
        <div
          ref={drag.lifted}
          aria-hidden="true"
          data-lifted=""
          className="pointer-events-none fixed top-0 left-0 z-popover flex h-row-comfortable items-center gap-2 rounded-row bg-table-surface pr-3 pl-3 text-row shadow-lift"
          style={{ width: drag.state.width }}
        >
          <WorkGlyph name="grip" size="sm" className="text-ink-tertiary" />
          <WorkGlyph name="task" className="text-ink-tertiary" />
          {itemName(carried, projectOf(carried), () => '') === '' ? null : (
            <RowKey
              value={itemName(carried, projectOf(carried), () => '')}
              width={keyColumn.width}
            />
          )}
          <span className="min-w-0 flex-1 truncate text-ink">{carried.title}</span>
          {target !== null && target.section !== drag.state.from ? (
            <span className={cn(pillLook('blue', 'md'), 'animate-fade-in')}>
              <SectionMark section={target.section} />
              {sectionWords(target.section)}
            </span>
          ) : null}
        </div>
      ) : null}
      <VisuallyHidden>
        <span aria-live="polite">{said}</span>
      </VisuallyHidden>
      {sheetItem === undefined ? null : (
        <RowSheet
          item={sheetItem}
          name={nameOf(sheetItem)}
          current={sectionOf(data, sheetItem.id)}
          counts={counts}
          today={today}
          canEdit={canEdit}
          dueNote={
            projectOf(sheetItem) === undefined
              ? t('projects.mine.dueNoteNoProject')
              : t('projects.mine.dueNote', { project: projectOf(sheetItem)?.detail.name ?? '' })
          }
          onClose={() => {
            setSheetFor(null);
          }}
          onMove={(to) => {
            actions.move(sheetItem, to);
          }}
          onDone={() => {
            actions.markDone(sheetItem);
          }}
          onDue={(day) => {
            actions.setDue(sheetItem, day);
          }}
          onOpen={() => {
            actions.open(sheetItem);
          }}
          onSelect={() => {
            chooseRow(sheetItem.id);
          }}
        />
      )}
    </>
  );
};

/** Ctrl or ⌘ A, and nothing else held: every row of the focused section chosen. */
const isChooseAll = (event: React.KeyboardEvent): boolean =>
  (event.key === 'a' || event.key === 'A') &&
  (event.metaKey || event.ctrlKey) &&
  !event.altKey &&
  !event.shiftKey;

/** The reason under an add line changes no height here: the window's lines are the tokens' own. */
const noReason = (): void => undefined;

/** The add line's project (spec §2): No project at first, then the last one used, kept for the session. */
const ProjectChip = ({
  value,
  onChange,
  projects,
}: {
  readonly value: string | null;
  readonly onChange: (projectId: string | null) => void;
  readonly projects: readonly { readonly projectId: string; readonly name: string }[];
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <label className="relative mr-2 inline-flex shrink-0 items-center">
      <VisuallyHidden>{t('projects.mine.project')}</VisuallyHidden>
      <select
        value={value ?? ''}
        onChange={(event) => {
          onChange(event.target.value === '' ? null : event.target.value);
          event.currentTarget.form?.querySelector('input')?.focus();
        }}
        className="h-7 max-w-col-health appearance-none truncate rounded-pill border-hairline border-table-border bg-table-surface pr-7 pl-2 text-fine-loose text-ink-secondary hover:border-edge-strong"
      >
        <option value="">{t('projects.none.title')}</option>
        {projects.map((project) => (
          <option key={project.projectId} value={project.projectId}>
            {project.name}
          </option>
        ))}
      </select>
      <WorkGlyph
        name="chevron"
        size="xs"
        className="pointer-events-none absolute right-2 text-ink-tertiary"
      />
    </label>
  );
};

export default MyWorkScreen;
