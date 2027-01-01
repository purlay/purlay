/**
 * What a card does when it is pressed, clicked, walked from or typed on, as the board is now. A card is drawn again only when
 * its own state changes (`board-card-slot.tsx`), so its handlers call through here: one not drawn again since still acts on the
 * board as it is, not as it was when last drawn.
 */
import { useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { isMenuKey } from '../../../ui/menu';
import { useSingleKeys } from '../../shortcuts/single-keys-context';
import { itemKeyFrom, pressOf } from '../keys';
import type { ItemContextMenu } from '../parts/item-context-menu';
import { revealFocused } from '../reveal';
import type { BoardElements } from './board-elements';
import { useRename } from './card-changes';
import { chosenSubject, type ChosenSubject } from './chosen-menu';
import type { ProjectWork, WorkActions } from './project-views';
import type { Across } from './use-across';
import type { BoardChosen } from './use-board-chosen';
import type { BoardColumns } from './use-board-columns';
import type { BoardDragging } from './use-board-drag';
import type { BoardFocus } from './use-board-focus';
import type { BoardMoves } from './use-board-moves';
import type { CardSettle } from './use-card-settle';

export interface CardEvents {
  readonly pointerDown: (card: SnapshotItem, event: React.PointerEvent<HTMLElement>) => void;
  readonly pointerMove: (event: React.PointerEvent<HTMLElement>) => void;
  /** The pointer left it: let go, or taken by the system. */
  readonly letGo: () => void;
  readonly click: (card: SnapshotItem, event: React.MouseEvent<HTMLElement>) => void;
  readonly doubleClick: (card: SnapshotItem, event: React.MouseEvent<HTMLElement>) => void;
  readonly contextMenu: (card: SnapshotItem, event: React.MouseEvent<HTMLElement>) => void;
  readonly keyDown: (card: SnapshotItem, event: React.KeyboardEvent<HTMLElement>) => void;
  readonly focus: (card: SnapshotItem, event: React.FocusEvent<HTMLElement>) => void;
  readonly animationEnd: (card: SnapshotItem) => void;
  /** The title's field ended: with a title to give it, or none; by the keys, or left. */
  readonly renamed: (card: SnapshotItem, title: string | null, byKeys: boolean) => void;
  readonly choose: (card: SnapshotItem, range: boolean) => void;
}

/** Whether the event is on one of these inside the card, whose own it is then. */
const onControl = (event: React.SyntheticEvent, controls: string): boolean =>
  event.target instanceof Element && event.target.closest(controls) !== null;

/** Whether it happened on the card itself: what a menu or a picker drawn elsewhere in the page hears bubbles here too. */
const within = (event: React.SyntheticEvent): boolean =>
  event.currentTarget.contains(event.target as Node);

export const useCardEvents = ({
  work,
  actions,
  phone,
  columns: { targets, targetOf },
  elements,
  menu,
  chosen: { choice, keys: chosenKeys },
  focus,
  settle,
  moves,
  dragging,
  across: { beginCarry, keyCarriedId },
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly phone: boolean;
  readonly columns: BoardColumns;
  readonly elements: BoardElements;
  readonly menu: ItemContextMenu<ChosenSubject>;
  readonly chosen: BoardChosen;
  readonly focus: BoardFocus;
  readonly settle: CardSettle;
  readonly moves: BoardMoves;
  readonly dragging: BoardDragging;
  /** The carrying by the keys, on a Board cut across (D-542). */
  readonly across: Pick<Across, 'beginCarry' | 'keyCarriedId'>;
}): {
  /** The card whose title is being changed in place, null for none. */
  readonly renamingId: string | null;
  readonly events: CardEvents;
} => {
  const { allowed } = useSingleKeys();
  const rename = useRename(work, actions);
  // The card whose title is being changed in place (F2, a double click), as it was when the field opened: one at a time. The
  // rename is guarded against that card, so a write that landed while the person typed is not overwritten.
  const [renaming, setRenaming] = useState<SnapshotItem | null>(null);
  const { edit } = work.rights;

  const onKey = (event: React.KeyboardEvent<HTMLElement>, item: SnapshotItem): void => {
    if (event.key === 'Enter') {
      event.preventDefault();
      actions.open(item.id);
      return;
    }
    // F2 changes its title in place, for whoever may (D-394).
    if (event.key === 'F2' && edit) {
      event.preventDefault();
      setRenaming(item);
      return;
    }
    if (isMenuKey(event)) {
      event.preventDefault();
      menu.openUnder(event.currentTarget, chosenSubject(item.id, choice.selected));
      return;
    }
    if (chosenKeys.press(event, event.currentTarget, item.id, 'card')) return;
    const step = focus.stepOf(event.key, item);
    if (step !== undefined) {
      event.preventDefault();
      step();
      return;
    }
    // A number moves the card to that column, as its menu's keys say: the module's one layer of keys reads it (`keys.ts`).
    const asked = itemKeyFrom(pressOf(event), 'card', allowed);
    if (asked?.kind === 'carry') {
      if (beginCarry(item)) event.preventDefault();
      return;
    }
    const to = edit && asked?.kind === 'status' ? targets[asked.index] : undefined;
    if (to === undefined || to.id === targetOf(item)) return;
    event.preventDefault();
    moves.moveByKeys(item, to);
  };

  const events: CardEvents = {
    pointerDown: (card, event): void => {
      choice.hold.pointerDown(event, card.id);
      menu.pointerDown(event);
      // Touch scrolls the board; on touch the card's menu moves it. A press on a control inside is the control's.
      if (event.button !== 0 || event.pointerType === 'touch' || !edit) return;
      if (!within(event) || onControl(event, 'button, textarea, [data-card-toolbar]')) return;
      dragging.press(card.id, event);
    },
    click: (card, event): void => {
      if (!within(event) || dragging.endedInDrag()) return;
      // A control on the card (its due day, its face, its quick actions) or its title's field is its own: not the card.
      if (onControl(event, 'button, textarea, [data-card-toolbar]')) return;
      if (renaming?.id === card.id) return;
      // ⌘ or Ctrl, Shift, a phone's tap while cards are chosen, and the click that ends a hold choose: they do not open it.
      if (choice.click(event, card.id)) return;
      actions.open(card.id);
    },
    doubleClick: (card, event): void => {
      // A double click changes the title in place, for whoever may: not one on a control inside, nor in the card's menu, nor
      // two quick clicks that choose cards.
      if (!edit || !within(event)) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || (phone && choice.choosing)) return;
      if (onControl(event, 'button, textarea')) return;
      setRenaming(card);
    },
    keyDown: (card, event): void => {
      // Carried by the keys, it has none of its own: a chord that reaches it is the browser’s or the app’s (`use-band-carry.ts`).
      if (event.target !== event.currentTarget || card.id === keyCarriedId) return;
      if (choice.key(event, card.id, focus.focusCard)) return;
      onKey(event, card);
    },
    focus: (card, event): void => {
      focus.setFocused(card.id);
      if (elements.board.current !== null)
        revealFocused(elements.board.current, event.currentTarget);
    },
    contextMenu: (card, event): void => {
      choice.hold.contextMenu(event);
      menu.contextMenu(event, chosenSubject(card.id, choice.selected));
    },
    pointerMove: choice.hold.pointerMove,
    letGo: choice.hold.letGo,
    animationEnd: (card): void => {
      if (work.movingBack.has(card.id)) actions.movedBack(card.id);
      settle.settled(card.id);
    },
    renamed: (card, title, byKeys): void => {
      setRenaming(null);
      if (title !== null) rename(card, title, renaming?.id === card.id ? renaming : undefined);
      // Ended by the keys, the focus goes back to the card, so they carry on from it; a blur leaves it where it went.
      if (byKeys)
        requestAnimationFrame(() => {
          elements.cards.current.get(card.id)?.focus({ preventScroll: true });
        });
    },
    choose: (card, range): void => {
      choice.choose(card.id, range);
    },
  };
  return { renamingId: renaming?.id ?? null, events };
};
