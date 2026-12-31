/** The rows of the items made or followed (D-532), once read: their table, the bar for the chosen, a row's menu and its sheet. */
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { itemKeyOf, type MyWorkList, type WorkItem, type WorkItemState } from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { useRoute } from '../../../router/router-provider';
import { NO_PROJECT_ID, projectItemHref } from '../../../router/project-addresses';
import { useAnnounce } from '../../../ui/announcer';
import { cn } from '../../../ui/cn';
import { isNowhere } from '../../../ui/focus-home';
import { useReducedMotion } from '../../../ui/reduced-motion';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { usePhone } from '../../shell/narrow';
import { useWorkspace } from '../../shell/workspace';
import { blockerWords, type BlockedEntry } from '../blocking';
import { BlockedTip } from '../parts/blocked-chip';
import { useItemContextMenu } from '../parts/item-context-menu';
import { useKeptPlace } from '../parts/kept-place';
import { useLeftWords } from '../parts/left-words';
import { chosenShown, useRowChoice, useRowReturn } from '../parts/row-choice';
import { SHEET_HEIGHT, barRoomPixels } from '../parts/selection-bar';
import { TABLE_FRAME } from '../parts/table-frame';
import { viewRoomClasses } from '../parts/work-page';
import { knownPeople, useCanEditProjects } from '../projects-api';
import { useToday } from '../today';
import { useRowHold } from '../views/row-hold';
import { tokenPixels } from '../views/row-parts';
import { useProjectHealth } from './done-lately';
import { useKeyColumn } from './key-probe';
import { NO_SECTIONS, blockedEntryOf } from './model';
import { MyWorkBar, settledOf } from './my-work-bar';
import { useMyWorkBulk } from './my-work-bulk';
import { MyWorkColumns, chooseAllOf } from './my-work-columns';
import { MyWorkContextMenu, mineSubject, type MineSubject } from './my-work-context-menu';
import { useMyWorkItemChanges, type ItemChanges } from './item-changes';
import { type MyWorkMoves, type MyWorkProjects, type RowProject } from './my-work-data';
import { MoreItems } from './my-work-list-more';
import { ListSheet } from './my-work-list-sheet';
import { ListRow, type ListRowRuns } from './my-work-list-row';
import { useHeldMineList, type MineListRead, type useMineList } from './my-work-lists-data';
import { useMineViewActions } from './my-work-palette';
import { useMyReminders } from './my-work-reminders';
import { MyWorkRow, itemName, rowKeyOf, type RowActions } from './my-work-row';
import type { RowAssignee } from './my-work-row-parts';
import { useFollowFocus } from './use-follow-focus';

/** These items are in none of the person's sections: no row, menu, key or bar here offers a move to one. */
const NO_MOVES: Pick<MyWorkMoves, 'moveMany'> = {
  moveMany: () => Promise.resolve({ moved: [], failed: [] }),
};
const noSection = (): string => '';

/** Why a row is blocked, as the row draws it. */
const blockedWords = (
  blocked: BlockedEntry | undefined,
): { readonly blockedCount: number; readonly firstBlocker: string } => ({
  blockedCount: blocked?.count ?? 0,
  firstBlocker: blocked === undefined ? '' : blockerWords(blocked.first),
});

interface Names {
  readonly projectOf: (item: WorkItem) => RowProject | undefined;
  readonly nameOf: (item: WorkItem) => string;
  readonly keyOf: (item: WorkItem) => string | null;
  readonly whoHas: (item: WorkItem) => RowAssignee;
}

/** What the rows say of an item beside its own words: its project, its name in a sentence, and who has it. */
const useNames = (projects: MyWorkProjects): Names => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data;
  // A guest's members are those of their conversations: the projects tell the rest (`knownPeople`).
  const people = useMemo(() => {
    const told = [...projects.byId.values()].flatMap(({ detail }) => detail.people ?? []);
    const known = knownPeople(members, told);
    return known === undefined ? undefined : new Map(known.map((person) => [person.id, person]));
  }, [members, projects.byId]);
  return useMemo(() => {
    const projectOf = (item: WorkItem): RowProject | undefined =>
      item.projectId === null ? undefined : projects.byId.get(item.projectId);
    return {
      projectOf,
      nameOf: (item): string =>
        itemName(item, projectOf(item), (title) => t('projects.mine.quoted', { title })),
      keyOf: (item): string | null => {
        const project = projectOf(item);
        return project === undefined || item.number === null
          ? null
          : itemKeyOf(project.detail.key, item.number);
      },
      whoHas: ({ assigneeId }): RowAssignee =>
        assigneeId === null
          ? 'nobody'
          : people === undefined
            ? 'unread'
            : (people.get(assigneeId) ?? 'left'),
    };
  }, [projects.byId, people, t]);
};

const useListActions = (
  { projectOf }: Names,
  changes: ItemChanges,
  held: Pick<RowActions, 'remind' | 'choose' | 'sheet' | 'focusRow'>,
): RowActions => {
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const { remind, choose, sheet, focusRow } = held;
  return useMemo(
    () => ({
      open: (item): void => {
        navigate(projectItemHref(workspace.slug, item.projectId ?? NO_PROJECT_ID, item.id));
      },
      remind,
      choose,
      markDone: (item): void => {
        changes.markDone(item, projectOf(item));
      },
      setDue: changes.setDue,
      move: null,
      sheet,
      focusRow,
    }),
    [navigate, workspace.slug, remind, choose, changes, projectOf, sheet, focusRow],
  );
};

type Pages = ReturnType<typeof useMineList>['read'];

interface ListFocus {
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  /** The items drawn, by id, in their order. */
  readonly order: readonly string[];
  readonly choice: ReturnType<typeof useRowChoice>;
  readonly chosen: ReadonlySet<string>;
  readonly focusRow: (itemId: string) => void;
  readonly extendFrom: (itemId: string, step: 1 | -1) => void;
  readonly focused: (itemId: string) => void;
  readonly settled: (sent: readonly string[], failed: readonly string[], hadFocus: boolean) => void;
  readonly clear: () => void;
  readonly said: string;
  readonly say: (words: string) => void;
}

/** The rows chosen, and the focus as they change: a range grown, the bar gone from under it, an item gone with its menu. */
const useListFocus = (
  items: readonly WorkItem[],
  nameOf: Names['nameOf'],
  dismissMenu: () => void,
  heldNow: () => readonly WorkItem[],
): ListFocus => {
  const { t } = useI18n();
  const handle = useRef<WindowedRowsHandle>(null);
  const [said, setSaid] = useState('');
  // The place the focus goes to when a change lets every chosen row go from the bar it was on.
  const [refocusAt, setRefocusAt] = useState<number | null>(null);
  const order = useMemo(() => items.map((item) => item.id), [items]);
  const choice = useRowChoice(() => order);
  const chosen = useMemo(() => chosenShown(choice.chosen, order), [choice.chosen, order]);
  const returns = useRowReturn(chosen, () => order[0]);
  const { focusItem } = useFollowFocus(
    handle,
    useCallback((itemId: string) => order.indexOf(itemId), [order]),
  );
  useLayoutEffect(() => {
    if (refocusAt === null) return;
    setRefocusAt(null);
    if (order.length > 0) handle.current?.focusRow(Math.min(refocusAt, order.length - 1));
  }, [refocusAt, order]);
  // The same words again are said again: a line that does not change is not read anew.
  const say = useCallback((words: string): void => {
    setSaid((was) => (was === words ? `${words}\u00a0` : words));
  }, []);
  const drawn = useMemo(() => [order], [order]);
  // Whether an item was deleted, changed state or left the person's sight, the pages read do not say.
  const left = useLeftWords(
    items,
    (item) => t('projects.mine.leftList', { key: nameOf(item) }),
    heldNow,
  );
  const announce = useAnnounce();
  useKeptPlace({
    drawn,
    chosen,
    focusItem,
    say,
    sayLast: (words) => {
      announce('polite', words);
    },
    onGone: dismissMenu,
    ...left,
  });
  return {
    handle,
    order,
    choice,
    chosen,
    focusRow: focusItem,
    extendFrom: (itemId, step): void => {
      const to = order[order.indexOf(itemId) + step];
      if (to === undefined) return;
      choice.extend(itemId, to);
      focusItem(to);
    },
    focused: returns.focusedOn,
    settled: (sent, failed, hadFocus): void => {
      const { changed, refocus } = settledOf(chosen, sent, failed, hadFocus);
      if (refocus)
        setRefocusAt(
          Math.max(
            0,
            order.findIndex((itemId) => sent.includes(itemId)),
          ),
        );
      choice.letGo(changed);
    },
    clear: (): void => {
      const back = returns.backTo();
      choice.clear();
      if (back !== undefined) focusItem(back);
    },
    said,
    say,
  };
};

/** Reads the next page, says how many items are shown then, and gives a focus the button would take with it to what came. */
const useLoadMore = (
  read: Pages,
  items: readonly WorkItem[],
  { say, focusRow }: ListFocus,
): (() => void) => {
  const { t } = useI18n();
  // How many rows there were as the page was asked for: the first past them is the page's own, once it is drawn.
  const [from, setFrom] = useState<number | null>(null);
  const { hasNextPage } = read;
  useLayoutEffect(() => {
    const first = from === null ? undefined : items[from];
    if (first === undefined) return;
    setFrom(null);
    say(t('projects.mine.lists.loaded', { count: items.length }));
    if (!hasNextPage && isNowhere()) focusRow(first.id);
  }, [from, items, hasNextPage, say, focusRow, t]);
  return () => {
    setFrom(items.length);
    void read.fetchNextPage().then((answer) => {
      if (answer.isError) setFrom(null);
    });
  };
};

/** What a row's pointer and keys do. On a phone a press opens its sheet, or with rows chosen takes one more of them. */
const useListRuns = ({
  actions,
  focus,
  menu,
  canEdit,
  ids,
  openSheet,
}: {
  readonly actions: RowActions;
  readonly focus: ListFocus;
  readonly menu: ReturnType<typeof useItemContextMenu<MineSubject>>;
  readonly canEdit: boolean;
  readonly ids: ReadonlyMap<string, unknown>;
  readonly openSheet: (itemId: string) => void;
}): ListRowRuns => {
  const phone = usePhone();
  const { choice, chosen } = focus;
  // An item that left while the finger was down is not chosen when the half second ends.
  const hold = useRowHold(phone && canEdit, (itemId) => {
    if (ids.has(itemId)) choice.choose(itemId);
  });
  return {
    hold,
    open: actions.open,
    press: (item): void => {
      if (hold.consumeClick()) return;
      if (!phone) actions.open(item);
      else if (chosen.size > 0) choice.choose(item.id);
      else openSheet(item.id);
    },
    choose: canEdit ? choice.choose : null,
    chooseAll: (): void => {
      choice.chooseOnly(ids.keys());
    },
    extend: focus.extendFrom,
    letAllGo: (): boolean => {
      choice.clear();
      return chosen.size > 0;
    },
    menuUnder: (element, item): void => {
      if (phone) openSheet(item.id);
      else menu.openUnder(element, mineSubject(item.id, chosen));
    },
    contextMenu: (event, item): void => {
      menu.contextMenu(event, mineSubject(item.id, chosen));
    },
    pointerDown: menu.pointerDown,
    focused: focus.focused,
  };
};

export const MineListRows = ({
  list,
  state,
  read,
  data,
  projects,
}: {
  readonly list: MyWorkList;
  readonly state: WorkItemState;
  readonly read: Pages;
  readonly data: MineListRead;
  readonly projects: MyWorkProjects;
}): React.JSX.Element => {
  const { t } = useI18n();
  const today = useToday();
  const phone = usePhone();
  const reduced = useReducedMotion();
  const health = useProjectHealth();
  // What is done is read here; what is open, a member changes.
  const canEdit = useCanEditProjects() && state === 'open';
  const { items } = data;
  const names = useNames(projects);
  const { projectOf, nameOf, keyOf } = names;
  const reminders = useMyReminders(data);
  const menu = useItemContextMenu<MineSubject>();
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  const listBox = useRef<HTMLDivElement>(null);
  const keyColumn = useKeyColumn(items.map((item) => rowKeyOf(item, projectOf(item))));
  const byId = useMemo(() => new Map(items.map((item) => [item.id, item])), [items]);
  const itemOf = (itemId: string): WorkItem | undefined => byId.get(itemId);

  const heldNow = useHeldMineList(list, state);
  const focus = useListFocus(items, nameOf, menu.dismiss, heldNow);
  const { chosen, choice } = focus;
  const actions = useListActions(names, useMyWorkItemChanges(nameOf), {
    remind: reminders.remind,
    choose: choice.choose,
    sheet: useCallback((item: WorkItem): void => {
      setSheetFor(item.id);
    }, []),
    focusRow: focus.focusRow,
  });
  const bulk = useMyWorkBulk(
    useMemo(() => ({ name: nameOf, projectOf, section: noSection }), [nameOf, projectOf]),
    NO_MOVES,
  );
  const offered = { canEdit, projectOf, keyOf, nameOf, actions, bulk, letGo: choice.letGo };
  useMineViewActions({ ...offered, itemOf, items: (): readonly WorkItem[] => items, chosen });

  const more = useLoadMore(read, items, focus);
  const runs = useListRuns({ actions, focus, menu, canEdit, ids: byId, openSheet: setSheetFor });
  const blockedOf = (itemId: string): BlockedEntry | undefined => {
    const why = data.blocked[itemId];
    return why === undefined ? undefined : blockedEntryOf(why);
  };
  const sheetItem = sheetFor === null ? undefined : byId.get(sheetFor);

  return (
    <>
      <div className={viewRoomClasses}>
        <div
          className={cn(
            TABLE_FRAME,
            'relative flex min-h-0 flex-col max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
          )}
          // On a phone the bar is a sheet over the page's foot: the list ends above it while it is up.
          style={phone && chosen.size > 0 ? { marginBottom: SHEET_HEIGHT } : undefined}
        >
          <MyWorkColumns
            assignee
            choose={canEdit ? chooseAllOf(chosen, focus.order, choice) : null}
          />
          <div ref={listBox} className="relative flex min-h-0 flex-col">
            {keyColumn.probe}
            <WindowedRows
              label={t(`projects.mine.lists.${list}`)}
              rows={items}
              rowHeight={tokenPixels(phone ? '--size-row-phone' : '--size-row-comfortable')}
              flowWhenShort={phone}
              fit
              insetBottom={chosen.size > 0 && !phone ? barRoomPixels() : 0}
              handle={focus.handle}
              rowKey={(item) => item.id}
              renderRow={(item, attributes) => (
                <ListRow
                  item={item}
                  attributes={attributes}
                  chosen={chosen.has(item.id)}
                  menuOpen={menu.target?.open === true && menu.target.subject.itemId === item.id}
                  runs={runs}
                >
                  <MyWorkRow
                    item={item}
                    project={projectOf(item)}
                    health={item.projectId === null ? undefined : health.get(item.projectId)}
                    section={null}
                    assignee={names.whoHas(item)}
                    choosable={canEdit}
                    counts={NO_SECTIONS}
                    today={today}
                    {...blockedWords(blockedOf(item.id))}
                    canEdit={canEdit}
                    chosen={chosen.has(item.id)}
                    reduced={reduced}
                    moveAsked={0}
                    keyWidth={keyColumn.width}
                    actions={actions}
                  />
                </ListRow>
              )}
            />
            {chosen.size > 0 ? (
              <MyWorkBar
                items={items.filter((item) => chosen.has(item.id))}
                canEdit={canEdit}
                sections={false}
                bulk={bulk}
                onSettled={focus.settled}
                onClear={focus.clear}
              />
            ) : null}
            {menu.target === null ? null : (
              <MyWorkContextMenu menu={menu} target={menu.target} itemOf={itemOf} {...offered} />
            )}
            <BlockedTip root={listBox} entryOf={blockedOf} />
          </div>
          <MoreItems read={read} onMore={more} />
        </div>
      </div>
      <VisuallyHidden>
        <span aria-live="polite">{focus.said}</span>
      </VisuallyHidden>
      {sheetItem === undefined ? null : (
        <ListSheet
          item={sheetItem}
          name={nameOf(sheetItem)}
          project={projectOf(sheetItem)}
          today={today}
          canEdit={canEdit}
          actions={actions}
          onClose={() => {
            setSheetFor(null);
          }}
        />
      )}
      {reminders.windows}
    </>
  );
};
