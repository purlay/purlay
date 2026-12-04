/**
 * Dragging a List row among its siblings (addendum A4): a press on a row that moves past a few pixels lifts it — its place left
 * faint, a copy under the pointer — and a 2px line in the focus colour marks the gap it would land in, among the siblings of its
 * kind (items among items, stages among stages). Letting go there places it after the sibling above, one change with one Undo;
 * Escape, or letting go away from any gap, puts it back. The window's rows scroll under the pointer near the List's edges.
 *
 * Only what is drawn is measured: the rows in the window, read as the pointer moves; the pointer's place is written to the lifted
 * copy's style, never to React state, so a move draws nothing but the line when it changes gap.
 */
import { useEffect, useRef, useState } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { inManualOrder, nearestGap, type Gap } from './manual-order';
import type { Line } from './tree-lines';

/** How far the pointer must travel before a press becomes a drag: a click that wobbles stays a click (as the Board's). */
const DRAG_SLOP = 6;
/** How near the List's top or bottom edge the pointer scrolls it, and how far a frame scrolls at the edge itself. */
const EDGE = 48;
const EDGE_SPEED = 14;

export interface ListDragState {
  /** The row being carried, faint in its place. */
  readonly itemId: string;
  /** The drop line's height in the List's box, `null` while no gap is near. */
  readonly lineTop: number | null;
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
  /** The line index after the last sibling's branch: the gap after every sibling. */
  readonly endAt: number;
  /** The sibling each gap's sibling follows, the carried row left out. */
  readonly previous: ReadonlyMap<string, string | null>;
  readonly lastSibling: string | null;
  /** The sibling it followed where it was: a drop there moves nothing. */
  readonly before: string | null;
}

export const useListDrag = ({
  enabled,
  box,
  lines,
  allItems,
  isContainer,
  onDrop,
}: {
  readonly enabled: boolean;
  /** The List's box, positioned: its first child is the window's scroller. */
  readonly box: React.RefObject<HTMLElement | null>;
  readonly lines: readonly Line[];
  readonly allItems: readonly SnapshotItem[];
  readonly isContainer: (item: SnapshotItem) => boolean;
  readonly onDrop: (item: SnapshotItem, after: string | null) => void;
}): {
  readonly state: ListDragState | null;
  /** The lifted copy's element: placed under the pointer as it moves. */
  readonly lifted: React.RefObject<HTMLDivElement | null>;
  readonly pointerDown: (event: React.PointerEvent<HTMLElement>, item: SnapshotItem) => void;
  /** Whether a click is the end of a drag, and so not a click on the row. */
  readonly consumeClick: () => boolean;
} => {
  const [state, setState] = useState<ListDragState | null>(null);
  const lifted = useRef<HTMLDivElement>(null);
  const press = useRef<{ item: SnapshotItem; x: number; y: number; row: HTMLElement } | null>(null);
  const carried = useRef<Carried | null>(null);
  const gap = useRef<Gap | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const dragged = useRef(false);
  const latest = useRef({ lines, allItems, isContainer, onDrop });
  latest.current = { lines, allItems, isContainer, onDrop };

  // While a press may become a drag, the window's pointer is followed: a drag goes where the pointer goes, off the List too.
  useEffect(() => {
    if (!enabled) return;
    const scroller = (): HTMLElement | null =>
      box.current?.firstElementChild instanceof HTMLElement ? box.current.firstElementChild : null;

    /** The gaps among the rows drawn now: before each sibling of the carried row's kind, and after the last one's branch. */
    const gapsNow = (moving: Carried): Gap[] => {
      const gaps: Gap[] = [];
      const rows = scroller()?.querySelectorAll<HTMLElement>('[aria-rowindex]') ?? [];
      for (const row of rows) {
        const at = Number(row.getAttribute('aria-rowindex')) - 1;
        const line = latest.current.lines[at];
        if (line !== undefined && (line.kind === 'item' || line.kind === 'stage')) {
          const after = moving.previous.get(line.item.id);
          if (after !== undefined) gaps.push({ after, y: row.getBoundingClientRect().top });
        }
        if (at === moving.endAt - 1 && moving.lastSibling !== null)
          gaps.push({ after: moving.lastSibling, y: row.getBoundingClientRect().bottom });
      }
      return gaps;
    };

    const place = (): void => {
      const moving = carried.current;
      if (moving === null) return;
      const { x, y } = pointer.current;
      if (lifted.current !== null)
        lifted.current.style.transform = `translate(${String(x - moving.dx)}px, ${String(y - moving.dy)}px)`;
      const found = nearestGap(gapsNow(moving), y);
      const boxTop = box.current?.getBoundingClientRect().top ?? 0;
      gap.current = found;
      const lineTop = found === null ? null : Math.round(found.y - boxTop);
      setState((was) => (was === null || was.lineTop === lineTop ? was : { ...was, lineTop }));
    };

    const begin = (taken: NonNullable<typeof press.current>): void => {
      const { lines: now, allItems: items, isContainer: holds } = latest.current;
      const kind = holds(taken.item);
      const siblings = inManualOrder(
        items.filter((each) => each.parentId === taken.item.parentId && each.id !== taken.item.id),
      );
      const previous = new Map<string, string | null>();
      siblings.forEach((sibling, at) => {
        if (holds(sibling) === kind) previous.set(sibling.id, siblings[at - 1]?.id ?? null);
      });
      const ofKind = siblings.filter((sibling) => holds(sibling) === kind);
      const last = ofKind.at(-1) ?? null;
      // The gap after the last sibling is under its whole branch, where the next line not under it starts.
      let endAt = now.findIndex(
        (line) => (line.kind === 'item' || line.kind === 'stage') && line.item.id === last?.id,
      );
      if (endAt !== -1 && last !== null) {
        endAt += 1;
        while (endAt < now.length) {
          const line = now[endAt];
          if (line?.kind !== 'item' || line.item.depth <= last.depth) break;
          endAt += 1;
        }
      }
      const all = inManualOrder(items.filter((each) => each.parentId === taken.item.parentId));
      const was = all.findIndex((each) => each.id === taken.item.id);
      const rowBox = taken.row.getBoundingClientRect();
      carried.current = {
        item: taken.item,
        dx: taken.x - rowBox.left,
        dy: taken.y - rowBox.top,
        endAt,
        previous,
        lastSibling: last?.id ?? null,
        before: all[was - 1]?.id ?? null,
      };
      dragged.current = true;
      setState({
        itemId: taken.item.id,
        lineTop: null,
        width: rowBox.width,
        left: pointer.current.x - (taken.x - rowBox.left),
        top: pointer.current.y - (taken.y - rowBox.top),
      });
    };

    const end = (drop: boolean): void => {
      const moving = carried.current;
      const landing = gap.current;
      press.current = null;
      carried.current = null;
      gap.current = null;
      setState(null);
      if (!drop || moving === null || landing === null || landing.after === moving.before) return;
      latest.current.onDrop(moving.item, landing.after);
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
      }
      place();
      if (frame === 0) frame = window.requestAnimationFrame(edgeScroll);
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
    const onUp = (): void => {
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
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
    window.addEventListener('pointercancel', onCancel);
    window.addEventListener('keydown', onKeyDown, true);
    return (): void => {
      if (frame !== 0) window.cancelAnimationFrame(frame);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onCancel);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [enabled, box]);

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
