/** What the pointer and keys of the assigned work's headings and item rows do. */
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import type { useItemContextMenu } from '../parts/item-context-menu';
import { useRowHold } from '../views/row-hold';
import { mineSubject, type MineSubject } from './my-work-context-menu';
import type { useMyWorkDrag } from './my-work-drag';
import type { HeadRuns } from './my-work-head-row';
import type { ItemRowRuns } from './my-work-item-row';
import type { Adding, Folds } from './my-work-lines';
import type { RowActions } from './my-work-row';
import type { AssignedChoice } from './use-assigned-choice';
import type { AssignedMoves } from './use-assigned-moves';

export const useAssignedRuns = ({
  phone,
  choice,
  folds,
  adding,
  moving,
  actions,
  menu,
  drag,
  openSheet,
  askMove,
}: {
  readonly phone: boolean;
  readonly choice: AssignedChoice;
  readonly folds: Folds;
  readonly adding: Adding;
  readonly moving: AssignedMoves;
  readonly actions: RowActions;
  readonly menu: ReturnType<typeof useItemContextMenu<MineSubject>>;
  readonly drag: ReturnType<typeof useMyWorkDrag>;
  readonly openSheet: (itemId: string) => void;
  /** Opens a row's Move to menu. */
  readonly askMove: (itemId: string) => void;
}): { readonly headRuns: HeadRuns; readonly itemRuns: ItemRowRuns } => {
  // M on a row is a single key (D-453): it asks the gate, and its hint is not drawn while they are off.
  const keys = useSingleKeys();
  const { chosen, chooseSection } = choice;
  const letAllGo = (): boolean => {
    if (chosen.size === 0) return false;
    choice.clear();
    return true;
  };
  // Every person here chooses, a guest too (D-386). A row no longer drawn when the half second ends is not chosen.
  const hold = useRowHold(phone, (itemId) => {
    if (choice.order.includes(itemId)) choice.choose(itemId);
  });
  return {
    headRuns: { toggle: folds.toggle, chooseSection, letAllGo, add: adding.setSection },
    itemRuns: {
      hold,
      chooseSection,
      letAllGo,
      extendFrom: choice.extendFrom,
      stepFrom: moving.stepFrom,
      open: actions.open,
      choose: choice.choose,
      allowed: (key) => keys.allowed(key),
      moveMenu: (item): void => {
        if (phone) openSheet(item.id);
        else askMove(item.id);
      },
      // The row's menu: on a phone its sheet, at a desk its context menu, under the row (D-417).
      rowMenu: (element, item): void => {
        if (phone) openSheet(item.id);
        else menu.openUnder(element, mineSubject(item.id, chosen));
      },
      focused: choice.focusedOn,
      contextMenu: (event, itemId): void => {
        menu.contextMenu(event, mineSubject(itemId, chosen));
      },
      pointerDown: (event, { item, section, index }): void => {
        menu.pointerDown(event);
        drag.pointerDown(event, { id: item.id, section, index });
      },
      press: ({ item }): void => {
        if (drag.consumeClick() || hold.consumeClick()) return;
        // With rows chosen, a tap on a phone chooses one more (or lets it go), as the bar's sheet is up.
        if (phone && chosen.size > 0) choice.choose(item.id);
        else if (phone) openSheet(item.id);
        else actions.open(item);
      },
    },
  };
};
