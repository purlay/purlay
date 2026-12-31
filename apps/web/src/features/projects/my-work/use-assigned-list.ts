/**
 * The assigned work's list as it stands: what it was asked to show (the search, the folds, the add line, the sheet, the menu),
 * the lines that makes, and what its rows, keys, drag and bar do.
 */
import { useMemo, useRef, useState } from 'react';
import type { WorkItem } from '@purlay/types';
import { useReducedMotion } from '../../../ui/reduced-motion';
import type { WindowedRowsHandle } from '../../../ui/windowed-rows';
import { usePhone } from '../../shell/narrow';
import { useItemContextMenu, type ItemContextMenu } from '../parts/item-context-menu';
import { useCanEditProjects } from '../projects-api';
import type { LineView } from './my-work-assigned-line';
import { useAssignedRuns } from './my-work-assigned-runs';
import { useMyWorkBulk, type MyWorkBulk } from './my-work-bulk';
import type { MineSubject } from './my-work-context-menu';
import { useMyWorkDrag } from './my-work-drag';
import {
  linesOf,
  useAdding,
  useFolds,
  useLineHeights,
  type Adding,
  type Folds,
  type Line,
  type LineHeights,
} from './my-work-lines';
import { useMineViewActions } from './my-work-palette';
import type { MyWorkRead } from './my-work-read';
import type { MyReminders } from './my-work-reminders';
import { itemsLineView, useAddLines, useLineSurroundings } from './my-work-assigned-view';
import { sectionOf } from './model';
import { useAssignedActions } from './use-assigned-actions';
import { useAssignedChoice, type AssignedChoice } from './use-assigned-choice';
import { useAssignedItems, type AssignedItems } from './use-assigned-items';
import { useAssignedMoves, type AssignedMoves } from './use-assigned-moves';
import { useRowFlip } from './use-row-flip';

export interface AssignedList {
  readonly items: AssignedItems;
  readonly lines: readonly Line[];
  readonly heights: LineHeights;
  readonly view: LineView;
  readonly folds: Folds;
  readonly choice: AssignedChoice;
  readonly bulk: MyWorkBulk;
  readonly menu: ItemContextMenu<MineSubject>;
  readonly drag: ReturnType<typeof useMyWorkDrag>;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  readonly listBox: React.RefObject<HTMLDivElement | null>;
  readonly search: string;
  readonly setSearch: (search: string) => void;
  /** Opens a row's Move to menu. */
  readonly askMove: (itemId: string) => void;
  /** The item whose sheet is open on a phone. */
  readonly sheetItem: WorkItem | undefined;
  readonly closeSheet: () => void;
  /** What the live region says. */
  readonly said: string;
}

const useLines = (
  items: AssignedItems,
  folds: Folds,
  search: string,
  canEdit: boolean,
): readonly Line[] => {
  const { sections, projectOf } = items;
  const doneItems = items.done.data;
  const doneFailed = items.done.isError;
  const { collapsed, doneCollapsed } = folds;
  return useMemo(
    () =>
      linesOf({
        sections,
        collapsed,
        search,
        canEdit,
        projectOf,
        done: { items: doneItems, failed: doneFailed },
        doneCollapsed,
      }),
    [sections, collapsed, search, canEdit, projectOf, doneItems, doneFailed, doneCollapsed],
  );
};

const useMoveAsked = (): {
  readonly moveAsked: { readonly id: string; readonly n: number };
  readonly askMove: (itemId: string) => void;
} => {
  const [moveAsked, setMoveAsked] = useState({ id: '', n: 0 });
  return {
    moveAsked,
    askMove: (itemId): void => {
      setMoveAsked((was) => ({ id: itemId, n: was.n + 1 }));
    },
  };
};

export const useAssignedList = (data: MyWorkRead, reminders: MyReminders): AssignedList => {
  const canEdit = useCanEditProjects();
  const phone = usePhone();
  const reduced = useReducedMotion();
  const items = useAssignedItems(data);
  const { projectOf, nameOf, keyOf, counts, byId } = items;
  const [search, setSearch] = useState('');
  const folds = useFolds();
  const adding: Adding = useAdding();
  const [sheetFor, setSheetFor] = useState<string | null>(null);
  // One context menu for the whole list, opened for the row asked (D-417).
  const menu = useItemContextMenu<MineSubject>();
  const { moveAsked, askMove } = useMoveAsked();
  const [said, setSaid] = useState('');
  const handle = useRef<WindowedRowsHandle>(null);
  const listBox = useRef<HTMLDivElement>(null);
  const flip = useRowFlip(data, reduced);
  const lines = useLines(items, folds, search, canEdit);
  const choice = useAssignedChoice({
    items: data.items,
    byId,
    lines,
    handle,
    nameOf,
    say: setSaid,
    dismissMenu: menu.dismiss,
  });
  const { chosen, letGo } = choice;
  const moving: AssignedMoves = useAssignedMoves({
    items,
    flip,
    lines,
    folds,
    focus: choice.focus,
    say: setSaid,
  });
  const bulk = useMyWorkBulk(
    useMemo(
      () => ({ name: nameOf, projectOf, section: items.sectionWords }),
      [nameOf, projectOf, items.sectionWords],
    ),
    moving.moves,
  );
  const drag = useMyWorkDrag({ enabled: !phone, box: listBox, onDrop: moving.dropped });
  const actions = useAssignedActions({
    items,
    flip,
    move: moving.moves.move,
    choose: choice.choose,
    focusRow: choice.focus.focusItem,
    remind: reminders.remind,
    sheet: setSheetFor,
  });
  // The palette offers what a row's menu does: for the row in focus, the rows chosen, or a row named by its key (D-420).
  useMineViewActions({
    canEdit,
    projectOf,
    keyOf,
    nameOf,
    actions,
    bulk,
    letGo,
    itemOf: (itemId) => byId.get(itemId),
    items: () => flip.drawnData.current.items,
    chosen,
    sections: { of: (itemId) => sectionOf(flip.drawnData.current, itemId), counts },
  });
  const heights = useLineHeights(phone, adding);
  const surroundings = useLineSurroundings(data);
  const add = useAddLines(adding, handle);
  const runs = useAssignedRuns({
    phone,
    choice,
    folds,
    adding,
    moving,
    actions,
    menu,
    drag,
    openSheet: setSheetFor,
    askMove,
  });
  const view: LineView = {
    ...surroundings,
    ...itemsLineView(items, folds, lines),
    canEdit,
    phone,
    reduced,
    search,
    chosen,
    moveAsked,
    menuFor: menu.target?.open === true ? menu.target.subject.itemId : null,
    drag: drag.state,
    actions,
    ...runs,
    add,
    inner: flip.inner,
  };
  return {
    items,
    lines,
    heights,
    view,
    folds,
    choice,
    bulk,
    menu,
    drag,
    handle,
    listBox,
    search,
    setSearch,
    askMove,
    sheetItem: sheetFor === null ? undefined : byId.get(sheetFor),
    closeSheet: (): void => {
      setSheetFor(null);
    },
    said,
  };
};
