/**
 * A press held on a List row on a phone chooses it (D-415): the app's one long press (`ui/long-press.ts`), as the chat
 * sidebar's row menu holds. A finger, a pen or a mouse's main button alike, so a narrow window with a mouse has the same way
 * in. A press that starts on one of the row's own controls is that control's, and so is one on a menu the row opened: a
 * portalled menu is outside the row on the page, though React still hands its presses to the row.
 */
import { useLongPress } from '../../../ui/long-press';

/** What a press on it belongs to, not the row's hold. */
const OWN_CONTROL = 'button, a, input, textarea, select, [role="checkbox"]';

export interface RowHold {
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>, itemId: string) => void;
  readonly pointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  /** The finger lifted, or the browser took the press for a scroll. */
  readonly letGo: () => void;
  /** Whether the click now arriving ends a hold, which it then takes: asked once per click. */
  readonly consumeClick: () => boolean;
  /** A phone's own menu on a long press (Android's) is not drawn over a hold. */
  readonly contextMenu: (event: React.MouseEvent<HTMLElement>) => void;
}

/** Whether a press on the row is the row's own, and no control's or menu's of it. */
const isRowsOwn = (event: React.PointerEvent<HTMLElement>): boolean => {
  // A press on a portalled menu the row opened reaches the row through React, though it is not inside it.
  if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return false;
  return !(
    event.target instanceof Element &&
    event.target !== event.currentTarget &&
    event.target.closest(OWN_CONTROL) !== null
  );
};

export const useRowHold = (enabled: boolean, onHold: (itemId: string) => void): RowHold => {
  const press = useLongPress<string>('main-button', onHold);
  return {
    pointerDown: (event, itemId): void => {
      press.pointerDown(event, enabled && isRowsOwn(event) ? itemId : null);
    },
    pointerMove: press.pointerMove,
    letGo: press.letGo,
    consumeClick: press.consumeClick,
    contextMenu: (event): void => {
      if (press.holding()) event.preventDefault();
    },
  };
};
