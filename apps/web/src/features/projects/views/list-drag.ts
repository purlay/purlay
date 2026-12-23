/**
 * Dragging a List row among its siblings (addendum A4, g1c triage §3): a press on a row that moves past a few pixels lifts it — a
 * copy under the pointer — and the rows part live: the carried row and its open branch leave the List, and its place, the row
 * faint with a 2px line in the focus colour on its top edge, stands in the gap it would land in, among the siblings of its kind
 * (items among items, stages among stages). Letting go there places it after the sibling above, one change with one Undo; Escape,
 * or letting go where it was, puts it back. The window's rows scroll under the pointer near the List's edges, and the wheel scrolls
 * them too.
 *
 * The parting is a real layout (`carriedLines`), moved by the List's FLIP: a carried branch is taller than the window's overscan,
 * so shifting rows by a transform would leave a blank band. The gaps are found by arithmetic — the window's offsets of the lines
 * without the carried block, read once at the lift — never by measuring the rows, which move: one box is read per pointer move.
 * React state changes only when the place changes gap; the pointer's place is written to the copy's style.
 */
import { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import type { SnapshotItem } from '@purlay/types';
import { offsetsOf } from '../../../ui/windowed-rows';
import { showInPage } from '../parts/show-in-page';
import { useHeldDrag } from '../use-held-drag';
import { gapsAmong, inManualOrder, nearestGap, type Gap } from './manual-order';
import { blockOf, linesWithout, type Block, type Line } from './tree-lines';

/** How far the pointer must travel before a press becomes a drag: a click that wobbles stays a click (as the Board's). */
export const DRAG_SLOP = 6;
/** How near the List's top or bottom edge the pointer scrolls it, and how far a frame scrolls at the edge itself. */
const EDGE = 48;
const EDGE_SPEED = 14;
/** How long a drop holds its place for the item store to draw the row there, at most. */
const DROP_HELD_MS = 1_000;

export interface ListDragState {
  /** The row being carried. */
  readonly itemId: string;
  /** The lines the drag was read from: the List draws the carried lines only while its own lines are these. */
  readonly lines: readonly Line[];
  /** The carried row and its open branch, in `lines`. */
  readonly block: Block;
  /** Where its place stands: an index of the lines without the block. */
  readonly gap: number;
  /** Let go where the order changes: the place holds until the List's lines come back with the row there. */
  readonly dropped: boolean;
  /** Whether the row had the focus when it was lifted: its place is inert, so the List gives it back once it is a row again. */
  readonly focused: boolean;
  /** The lifted copy's width and where it is first drawn: the row's own box, under the pointer from then on. */
  readonly width: number;
  readonly left: number;
  readonly top: number;
}

interface Carried {
  readonly item: SnapshotItem;
  /** Where in the row it was taken, so the copy keeps that point under the pointer. */
  readonly dx: number;
  readonly dy: number;
  /** The places it can land, and the window's offsets of the lines without its block, where each place would be drawn. */
  readonly gaps: readonly Gap[];
  readonly tops: readonly number[];
  /** The sibling it followed where it was: a drop there moves nothing. */
  readonly before: string | null;
}

/** How a drop was taken: shown at once in its new place, or asked of the server, which places it (`placeAfter` gave no key). */
export type DropShown = 'at-once' | 'asked';

export const useListDrag = ({
  enabled,
  box,
  lines,
  heightOf,
  allItems,
  isContainer,
  beforeShift,
  onDrop,
}: {
  readonly enabled: boolean;
  /** The List's box, positioned: its first child is the window's scroller. */
  readonly box: React.RefObject<HTMLElement | null>;
  readonly lines: readonly Line[];
  /** A line's height in the window, as the List lays it out. */
  readonly heightOf: (line: Line) => number;
  readonly allItems: readonly SnapshotItem[];
  readonly isContainer: (item: SnapshotItem) => boolean;
  /**
   * Called just before the rows move — a new gap, a drop, Escape — with the copy's box when the carried row settles from it: the
   * List measures its rows there, to play their move from where they are drawn.
   */
  readonly beforeShift: (copy: DOMRect | null) => void;
  readonly onDrop: (item: SnapshotItem, after: string | null) => DropShown;
}): {
  readonly state: ListDragState | null;
  /** The lifted copy's element: placed under the pointer as it moves. */
  readonly lifted: React.RefObject<HTMLDivElement | null>;
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>, item: SnapshotItem) => void;
  /** Whether a click is the end of a drag, and so not a click on the row. */
  readonly consumeClick: () => boolean;
} => {
  const { drawn: state, held, hold } = useHeldDrag<ListDragState>();
  const lifted = useRef<HTMLDivElement>(null);
  const press = useRef<{ item: SnapshotItem; x: number; y: number; row: HTMLElement } | null>(null);
  const carried = useRef<Carried | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const dragged = useRef(false);
  const latest = useRef({ lines, heightOf, allItems, isContainer, beforeShift, onDrop });
  latest.current = { lines, heightOf, allItems, isContainer, beforeShift, onDrop };

  // The List's lines changed under a drag — a drop shown, or a read of the items: the drag is over, the List's own lines drawn.
  useEffect(() => {
    if (state === null || state.lines === lines) return;
    carried.current = null;
    press.current = null;
    hold(null);
  }, [state, lines, hold]);
  // A drop whose change never reaches the List (refused before it was shown) is not held: the rows go back after a while.
  useEffect(() => {
    if (state?.dropped !== true) return;
    const release = window.setTimeout(() => {
      latest.current.beforeShift(null);
      hold(null);
    }, DROP_HELD_MS);
    return (): void => {
      window.clearTimeout(release);
    };
  }, [state, hold]);

  // While a press may become a drag, the window's pointer is followed: a drag goes where the pointer goes, off the List too.
  useEffect(() => {
    if (!enabled) return;
    const scroller = (): HTMLElement | null =>
      box.current?.firstElementChild instanceof HTMLElement ? box.current.firstElementChild : null;

    const place = (): void => {
      const moving = carried.current;
      const now = held.current;
      const scroll = scroller();
      if (moving === null || now === null || now.dropped || scroll === null) return;
      const { x, y } = pointer.current;
      if (lifted.current !== null)
        lifted.current.style.transform = `translate(${String(x - moving.dx)}px, ${String(y - moving.dy)}px)`;
      // The copy's top among the rows, measured from where they start (below the head row, D-429): the place nearest it is
      // the one drawn under it.
      const rows = scroll.querySelector(':scope > [data-rows]');
      const rowsStart = rows instanceof HTMLElement ? rows.offsetTop : 0;
      const top = y - moving.dy - scroll.getBoundingClientRect().top + scroll.scrollTop - rowsStart;
      const found = nearestGap(moving.gaps, moving.tops, top);
      if (found === null || found.index === now.gap) return;
      latest.current.beforeShift(null);
      // Drawn in this turn, before anything scrolls: the boxes just measured are the rows' boxes at this scroll.
      flushSync(() => {
        hold({ ...now, gap: found.index });
      });
    };

    const begin = (taken: NonNullable<typeof press.current>): void => {
      const { lines: now, heightOf: height, allItems: items, isContainer: holds } = latest.current;
      const from = now.findIndex(
        (line) => (line.kind === 'item' || line.kind === 'stage') && line.item.id === taken.item.id,
      );
      if (from === -1) return;
      const kind = holds(taken.item);
      const siblings = inManualOrder(
        items.filter((each) => each.parentId === taken.item.parentId && each.id !== taken.item.id),
      );
      const previous = new Map<string, string | null>();
      siblings.forEach((sibling, at) => {
        if (holds(sibling) === kind) previous.set(sibling.id, siblings[at - 1]?.id ?? null);
      });
      const last = siblings.filter((sibling) => holds(sibling) === kind).at(-1) ?? null;
      const block = blockOf(now, from);
      const rest = linesWithout(now, block);
      const all = inManualOrder(items.filter((each) => each.parentId === taken.item.parentId));
      const was = all.findIndex((each) => each.id === taken.item.id);
      const rowBox = taken.row.getBoundingClientRect();
      carried.current = {
        item: taken.item,
        dx: taken.x - rowBox.left,
        dy: taken.y - rowBox.top,
        gaps: gapsAmong(rest, previous, last?.id ?? null),
        tops: offsetsOf(rest.map(height)),
        before: all[was - 1]?.id ?? null,
      };
      dragged.current = true;
      // Where the screen scrolls, the List may stand partly past the window's foot, where no pointer reaches its edge: the
      // whole List is brought up. The copy stays under the pointer, its place taken above.
      showInPage(scroller());
      // Its branch folds as it is lifted: the rows under it close up, by the List's FLIP.
      latest.current.beforeShift(null);
      hold({
        itemId: taken.item.id,
        lines: now,
        block,
        gap: block.from,
        dropped: false,
        focused: taken.row.contains(document.activeElement),
        width: rowBox.width,
        left: pointer.current.x - (taken.x - rowBox.left),
        top: pointer.current.y - (taken.y - rowBox.top),
      });
      place();
    };

    const end = (drop: boolean): void => {
      const moving = carried.current;
      const now = held.current;
      press.current = null;
      carried.current = null;
      if (moving === null || now === null) return;
      const copy = lifted.current?.getBoundingClientRect() ?? null;
      const landing = drop ? moving.gaps.find((gap) => gap.index === now.gap) : undefined;
      if (landing !== undefined && landing.after !== moving.before) {
        // Shown at once: the place holds until the List's lines carry the row there, then becomes the row (no jump back).
        if (latest.current.onDrop(moving.item, landing.after) === 'at-once') {
          hold({ ...now, dropped: true });
          return;
        }
      }
      // Escape, a drop where it was, or one the server places: the rows go back, the row settling from the copy.
      latest.current.beforeShift(drop ? copy : null);
      hold(null);
    };

    let frame = 0;
    const edgeScroll = (): void => {
      frame = 0;
      const scroll = scroller();
      if (carried.current === null || scroll === null) return;
      const bounds = scroll.getBoundingClientRect();
      const { y } = pointer.current;
      const by =
        y < bounds.top + EDGE
          ? -EDGE_SPEED * Math.min(1, (bounds.top + EDGE - y) / EDGE)
          : y > bounds.bottom - EDGE
            ? EDGE_SPEED * Math.min(1, (y - bounds.bottom + EDGE) / EDGE)
            : 0;
      if (by === 0) return;
      scroll.scrollTop += by;
      place();
      frame = window.requestAnimationFrame(edgeScroll);
    };
    const onMove = (event: PointerEvent): void => {
      const taken = press.current;
      if (taken === null) return;
      pointer.current = { x: event.clientX, y: event.clientY };
      if (carried.current === null) {
        if (Math.hypot(event.clientX - taken.x, event.clientY - taken.y) < DRAG_SLOP) return;
        begin(taken);
        return;
      }
      place();
      if (frame === 0) frame = window.requestAnimationFrame(edgeScroll);
    };
    // The wheel scrolls the List under a carried row: the place follows what is now under the copy.
    const onScroll = (): void => {
      if (carried.current !== null && frame === 0) place();
    };
    // The click a release fires lands on whatever is under it (the rows ignore the pointer while carrying): it is the drag's for
    // that turn only, so the next click anywhere is a click again. A drag Escape ended is still released later.
    let releasing = false;
    const afterRelease = (): void => {
      releasing = false;
      window.setTimeout(() => {
        dragged.current = false;
      }, 0);
    };
    // The release is the pointer's last move: no other may have been told of it.
    const onUp = (event: PointerEvent): void => {
      onMove(event);
      if (carried.current === null) {
        press.current = null;
        if (releasing) afterRelease();
        return;
      }
      end(true);
      afterRelease();
    };
    const onCancel = (): void => {
      end(false);
      afterRelease();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.key !== 'Escape' || carried.current === null) return;
      // Escape puts it back, and goes no further: the List's chosen rows and the panel keep theirs.
      event.preventDefault();
      event.stopPropagation();
      end(false);
      releasing = true;
    };
    const scrolled = scroller();
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKeyDown, true);
    scrolled?.addEventListener('scroll', onScroll, { passive: true });
    return (): void => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown, true);
      scrolled?.removeEventListener('scroll', onScroll);
    };
  }, [enabled, box, held, hold]);

  return {
    state,
    lifted,
    pointerDown: (event, item): void => {
      // Touch scrolls the List; on touch Move up and Move down move a row. A press on a control is the control's, and so is one
      // in a menu the row opened, which is drawn elsewhere in the page but bubbles here.
      if (!enabled || event.button !== 0 || event.pointerType === 'touch') return;
      if (!event.currentTarget.contains(event.target as Node)) return;
      if (event.target instanceof Element && event.target.closest('button, a, input') !== null)
        return;
      dragged.current = false;
      press.current = { item, x: event.clientX, y: event.clientY, row: event.currentTarget };
    },
    consumeClick: (): boolean => {
      if (!dragged.current) return false;
      dragged.current = false;
      return true;
    },
  };
};
