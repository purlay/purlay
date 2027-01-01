/**
 * A card carried over the Board by the pointer: from the press, through every move and the board's own scrolling, to where it is
 * let go. It draws nothing and changes nothing: the view draws `drag`, and is told of a drop (`onDrop`), whose meaning is its own.
 *
 * It knows the places a card can stand in by their keys alone (`board-place.ts`), and only ever compares them: a column, and on a
 * Board cut across (D-542) the band too.
 */
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useHeldDrag } from '../use-held-drag';
import { placeUnder, type BoardPlaces, type PlaceUnder } from './board-place';
import { useEdgeScroll } from './use-edge-scroll';

/** How far the pointer must travel before a press becomes a drag: a click that wobbles stays a click. */
const DRAG_SLOP = 6;
/**
 * How often the place is asked again after one move or scroll, as a landing drawn in one band may bring another under the pointer.
 * Going down it only ever goes on, and ends; the bound is for two bands that would push each other away for ever.
 */
const ASKED_AGAIN_MAX = 8;

/** What is carried, and where: `over` the place under the pointer, `at` the place among its cards it would take. */
export interface BoardDrag extends PlaceUnder {
  readonly itemId: string;
  /** The key of the place it was picked up from. */
  readonly from: string;
  /** Where in the card it was pressed, and the card's size. */
  readonly dx: number;
  readonly dy: number;
  readonly width: number;
  readonly height: number;
  readonly x: number;
  readonly y: number;
  /** Where the pointer was pressed. */
  readonly fromX: number;
  readonly fromY: number;
  /** The chosen cards carried with it (D-416), it among them; none when it goes alone. */
  readonly carried: readonly SnapshotItem[] | null;
}

/** A card let go. */
export interface BoardDrop {
  /** The item as the project holds it now. */
  readonly item: SnapshotItem;
  /** The key of the place it was let go over, null over none. */
  readonly to: string | null;
  /** The key of the band it was let go over, where the Board is cut across (D-542). */
  readonly band: string | null;
  /** Where the card was as it was let go. */
  readonly box: DOMRect;
  /** The cards that went with it, it among them; none when it went alone. */
  readonly together: readonly SnapshotItem[] | null;
}

export interface BoardDragging {
  readonly drag: BoardDrag | null;
  /** Whether this card is being carried: the one under the pointer, or a chosen one that goes with it. */
  readonly carries: (itemId: string) => boolean;
  /** The pointer went down on a card: it may become a drag. */
  readonly press: (itemId: string, event: React.PointerEvent<HTMLElement>) => void;
  /** Whether the click now heard is the end of a drag, asked once: it is not the card's then. */
  readonly endedInDrag: () => boolean;
}

export const useBoardDrag = ({
  items,
  places,
  placeOf,
  onPickUp,
  onDrop,
}: {
  readonly items: readonly SnapshotItem[];
  readonly places: BoardPlaces;
  /** The key of the place an item stands in. */
  readonly placeOf: (item: SnapshotItem) => string;
  /** A press became a drag; answers the cards that go with it, it among them, or none. */
  readonly onPickUp: (itemId: string) => readonly SnapshotItem[] | null;
  readonly onDrop: (drop: BoardDrop) => void;
}): BoardDragging => {
  const { drawn: drag, held: heldDrag, hold: setDrag } = useHeldDrag<BoardDrag>();
  const press = useRef<{ itemId: string; x: number; y: number; box: DOMRect } | null>(null);
  const dragged = useRef(false);
  const carriedList = drag?.carried ?? null;
  // Asked of every card on every move of the pointer: a set, not a search of the carried cards.
  const carriedIds = useMemo(
    () => (carriedList === null ? null : new Set(carriedList.map((each) => each.id))),
    [carriedList],
  );

  const askedAgain = useRef(0);
  // A card held by the board's edge brings the columns past it, and is then over the one now under the pointer.
  const { bands } = places;
  useEdgeScroll(
    places.board,
    drag,
    () => {
      const held = heldDrag.current;
      if (held === null) return;
      askedAgain.current = 0;
      setDrag({ ...held, ...placeUnder(held, places, held.itemId) });
    },
    // One that nothing cuts goes on with the page: only a Board of bands scrolls down by itself.
    bands === null ? {} : { down: (): number => bands.held()?.offsetHeight ?? 0 },
  );

  // A band is as tall as the landing in it makes it: shown in another, it may have moved what stands under a pointer held still.
  const cutAcross = bands !== null;
  useLayoutEffect(() => {
    const held = heldDrag.current;
    if (!cutAcross || held === null || askedAgain.current === ASKED_AGAIN_MAX) return;
    const under = placeUnder(held, places, held.itemId);
    if (under.over === held.over && under.band === held.band && under.at === held.at) return;
    askedAgain.current += 1;
    setDrag({ ...held, ...under });
    // Asked as the landing is shown elsewhere, not as the places are made anew for each drawing.
  }, [cutAcross, drag?.over, drag?.band, drag?.at]);

  // While a press may become a drag, the window's pointer is followed: a drag goes where the pointer goes, off the card too.
  useEffect(() => {
    const onMove = (event: PointerEvent): void => {
      const pressed = press.current;
      if (pressed === null) return;
      const pointer = { x: event.clientX, y: event.clientY };
      askedAgain.current = 0;
      const held = heldDrag.current;
      if (held !== null) {
        setDrag({ ...held, ...pointer, ...placeUnder(pointer, places, held.itemId) });
        return;
      }
      if (Math.hypot(pointer.x - pressed.x, pointer.y - pressed.y) < DRAG_SLOP) return;
      const item = items.find((each) => each.id === pressed.itemId);
      if (item === undefined) return;
      dragged.current = true;
      setDrag({
        itemId: item.id,
        from: placeOf(item),
        dx: pressed.x - pressed.box.left,
        dy: pressed.y - pressed.box.top,
        width: pressed.box.width,
        height: pressed.box.height,
        ...pointer,
        fromX: pressed.x,
        fromY: pressed.y,
        ...placeUnder(pointer, places, item.id),
        carried: onPickUp(item.id),
      });
    };
    // The release is the pointer's last move: no other may have been told of it. Where it was asked of already, the card goes
    // where its landing shows.
    const onUp = (event: PointerEvent): void => {
      const shown = heldDrag.current;
      if (shown?.x !== event.clientX || shown.y !== event.clientY) onMove(event);
      press.current = null;
      const held = heldDrag.current;
      if (held === null) return;
      const item = items.find((each) => each.id === held.itemId);
      setDrag(null);
      if (item === undefined) return;
      const box = new DOMRect(held.x - held.dx, held.y - held.dy, held.width, held.height);
      onDrop({ item, to: held.over, band: held.band, box, together: held.carried });
    };
    // Taken by the system, or Escape: it goes back.
    const putBack = (): void => {
      press.current = null;
      setDrag(null);
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key === 'Escape' && heldDrag.current !== null) putBack();
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', putBack);
    window.addEventListener('keydown', onKeyDown);
    return (): void => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', putBack);
      window.removeEventListener('keydown', onKeyDown);
    };
  });

  return {
    drag,
    carries: (itemId) => drag !== null && (carriedIds?.has(itemId) ?? drag.itemId === itemId),
    press: (itemId, event): void => {
      dragged.current = false;
      press.current = {
        itemId,
        x: event.clientX,
        y: event.clientY,
        box: event.currentTarget.getBoundingClientRect(),
      };
    },
    endedInDrag: (): boolean => {
      const ended = dragged.current;
      dragged.current = false;
      return ended;
    },
  };
};
