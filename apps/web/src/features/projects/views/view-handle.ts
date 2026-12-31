/**
 * What the screen and the panel ask of the view they stand around (#2333): one handle, given whole by the view that is drawn,
 * in place of a slot for each thing asked. A view says of each how it does it, or `null` where it does not, so one that forgets
 * to answer does not compile, and nothing of a view that has gone is asked.
 *
 * What a view keeps to itself is not here: its chosen rows (`parts/row-choice.ts`), its keys, the cell it edits.
 */
import { useLayoutEffect, useRef } from 'react';

/** Any list of items whose rows or cards take the focus: a project's views, and My work, which has no panel beside it. */
export interface ItemView {
  /**
   * The focus to an item's row or card, where it is drawn: as the panel, a menu or a dialog closes, the choice is cleared, an
   * item leaves and its place is taken, or a delete is undone.
   */
  readonly focusItem: (itemId: string) => void;
}

/** What a project's view gives the screen. */
export interface ViewHandle extends ItemView {
  /**
   * The item after (`1`) or before (`-1`) this one in the view's order, as it is drawn: what J and K open in the panel; `null`
   * at an end.
   */
  readonly stepItem: (itemId: string, by: 1 | -1) => string | null;
  /**
   * Brings an item into sight where the view draws it, opening what holds it (from `parentId`, as the item may be newer than
   * the view's last drawing), without taking the focus: an item just made elsewhere (New item) is shown where it landed. The
   * List and the Board.
   */
  readonly showItem: ((itemId: string, parentId: string | null) => void) | null;
  /** Opens the view down to an item that moved, or was put back by Undo, without taking the focus. The List, and a Board of bands. */
  readonly revealItem: ((itemId: string) => void) | null;
  /** Folds (`true`) or opens every group, on this device: the Group menu's Fold every group. The List, and a Board of bands. */
  readonly foldGroups: ((fold: boolean) => void) | null;
}

/** Where whoever asks finds the view that is drawn; `null` while none is (its code or the items are on their way). */
export interface DrawnView<View extends ItemView = ItemView> {
  readonly current: View | null;
}

/** The screen's one place for its view's handle, the same object for as long as the screen shows the project. */
export interface ViewSlot extends DrawnView<ViewHandle> {
  /** Puts the view's handle here; what it returns takes it back, unless another view gave its own since. */
  readonly give: (handle: ViewHandle) => () => void;
}

export const viewSlot = (): ViewSlot => {
  let drawn: ViewHandle | null = null;
  return {
    get current(): ViewHandle | null {
      return drawn;
    },
    give: (handle) => {
      drawn = handle;
      return (): void => {
        if (drawn === handle) drawn = null;
      };
    },
  };
};

/**
 * Gives the screen this drawing's handle, and takes it back as the view goes. In a layout effect, so what runs after the drawing
 * asks the rows as they are now; and never taken back between two drawings, as effects of the view's own rows run there.
 */
export const useViewHandle = (slot: ViewSlot, handle: ViewHandle): void => {
  const takeBack = useRef<(() => void) | null>(null);
  useLayoutEffect(() => {
    takeBack.current = slot.give(handle);
  });
  useLayoutEffect(
    () => (): void => {
      takeBack.current?.();
    },
    [slot],
  );
};
