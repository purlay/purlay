/**
 * Dragging a My work row to a section, or to a slot in one (D-386, design spec v1 §3): a press on a row that travels past a few
 * pixels lifts a copy that follows the pointer **straight** — a translation and the lifted shadow, never the Board's tilt or
 * scale (owner note 8) — from the point it was taken. The row left behind dims; a 2px line in the focus colour marks the slot
 * it would land in; a section that is collapsed or empty takes the drop into its whole heading. To plan takes an item out of a
 * section (it lands by its due date) but has no slots: a drag inside it moves nothing. Escape puts it back; the window scrolls
 * near the list's edges.
 *
 * The slot is found from the rows drawn now (their `data-line` marks), one read of their boxes a pointer move: the window draws
 * at most a few dozen. React state changes only when the slot does; the copy's place is written to its style.
 */
import { useCallback, useEffect, useRef } from 'react';
import { showInPage } from '../parts/show-in-page';
import { useHeldDrag } from '../use-held-drag';
import { tokenPixels } from '../views/row-parts';
import type { SectionKey } from './model';

/** How far a press travels before it is a drag: a click that wobbles stays a click (as the List's and the Board's). */
const DRAG_SLOP = 6;
/** How near the list's top or bottom edge the pointer scrolls it, and how far a frame scrolls at the edge itself. */
const EDGE = 48;
const EDGE_SPEED = 14;
/**
 * The lifted copy is the row's title part (spec §3): set in from the row's start by the box's column and as wide as the row's
 * columns up to its status, so the drop line and its end dot stay in sight on either side of it.
 */
const LIFTED_SHARE = 0.72;

/** Where a drop would land: a section and an index among its rows without the carried one; `whole` for its heading. */
export interface DropTarget {
  readonly section: SectionKey;
  readonly index: number;
  readonly whole: boolean;
  /** The drop line's top in the list's box, or null where the heading takes the drop. */
  readonly lineTop: number | null;
}

export interface MyWorkDragState {
  readonly itemId: string;
  readonly from: SectionKey;
  readonly target: DropTarget | null;
  readonly width: number;
}

/** A line of the list as its element marks it. */
interface Marked {
  readonly kind: 'head' | 'item' | 'add' | 'empty';
  readonly section: SectionKey;
  readonly index: number;
  readonly itemId: string | null;
  readonly collapsed: boolean;
  readonly box: DOMRect;
}

const SECTIONS: readonly string[] = ['plan', 'today', 'next_week', 'later'];

const markedLines = (root: HTMLElement): Marked[] =>
  [...root.querySelectorAll<HTMLElement>('[data-line]')].flatMap((element) => {
    const kind = element.dataset['line'];
    const section = element.dataset['section'] ?? '';
    if (
      (kind !== 'head' && kind !== 'item' && kind !== 'add' && kind !== 'empty') ||
      !SECTIONS.includes(section)
    )
      return [];
    return [
      {
        kind,
        section: section as SectionKey,
        index: Number(element.dataset['index'] ?? '0'),
        itemId: element.dataset['item'] ?? null,
        collapsed: element.dataset['collapsed'] === 'true',
        box: element.getBoundingClientRect(),
      },
    ];
  });

/** The slot by a line of a section that takes slots: its index among the lines drawn, and where its drop line stands. */
const slotAt = (
  over: Marked,
  inSection: readonly Marked[],
  y: number,
): { readonly index: number; readonly lineTop: number } => {
  if (over.kind === 'item') {
    const after = y >= over.box.top + over.box.height / 2;
    return {
      index: over.index + (after ? 1 : 0),
      lineTop: after ? over.box.bottom : over.box.top,
    };
  }
  if (over.kind === 'head') return { index: 0, lineTop: over.box.bottom };
  const last = inSection.at(-1);
  return last === undefined
    ? { index: 0, lineTop: over.box.top }
    : { index: last.index + 1, lineTop: last.box.bottom };
};

/**
 * The slot under the pointer's `y`, among the lines drawn: before or after the row it is over by the row's middle; a heading,
 * an add line or an empty section's line puts it at that section's top or end; To plan is only ever whole.
 */
export const targetAt = (
  lines: readonly Marked[],
  y: number,
  carried: { readonly itemId: string; readonly from: SectionKey; readonly fromIndex: number },
  origin: number,
): DropTarget | null => {
  const over =
    lines.find((line) => y >= line.box.top && y < line.box.bottom) ??
    (lines.length > 0 && y >= (lines.at(-1)?.box.bottom ?? 0) ? lines.at(-1) : undefined);
  if (over === undefined) return null;
  const { section } = over;
  if (section === 'plan')
    return carried.from === 'plan' ? null : { section, index: 0, whole: true, lineTop: null };
  const inSection = lines.filter((line) => line.section === section && line.kind === 'item');
  if (over.kind === 'head' && (over.collapsed || inSection.length === 0))
    return { section, index: 0, whole: true, lineTop: null };
  if (over.kind === 'empty') return { section, index: 0, whole: true, lineTop: null };
  const { index, lineTop } = slotAt(over, inSection, y);
  // Counted without the carried row, as the move is (`dropMove`).
  const without = carried.from === section && carried.fromIndex < index ? index - 1 : index;
  return { section, index: without, whole: false, lineTop: lineTop - origin };
};

const sameTarget = (one: DropTarget | null, two: DropTarget | null): boolean =>
  one === two ||
  (one !== null &&
    one.section === two?.section &&
    one.index === two.index &&
    one.whole === two.whole &&
    one.lineTop === two.lineTop);

/** A press that may become a drag: the row, its place, and where on it the pointer took it. */
interface Press {
  readonly id: string;
  readonly section: SectionKey;
  readonly index: number;
  readonly x: number;
  readonly y: number;
  readonly dx: number;
  readonly dy: number;
  readonly width: number;
}

/** What the window's listeners read and write of one list's drag. */
interface Carry {
  readonly box: React.RefObject<HTMLElement | null>;
  readonly press: React.RefObject<Press | null>;
  readonly pointer: React.RefObject<{ x: number; y: number }>;
  readonly dragged: React.RefObject<boolean>;
  readonly drop: React.RefObject<
    (itemId: string, target: DropTarget, copy: DOMRect | null) => void
  >;
  readonly lifted: React.RefObject<HTMLDivElement | null>;
  readonly held: React.RefObject<MyWorkDragState | null>;
  readonly hold: (state: MyWorkDragState | null) => void;
  readonly end: () => void;
}

/** The copy stays where it was taken from, under the pointer. */
const followPointer = (
  lifted: HTMLElement,
  { x, y }: { readonly x: number; readonly y: number },
  { dx, dy }: Press,
): void => {
  lifted.style.transform = `translate(${String(x - dx)}px, ${String(y - dy)}px)`;
};

/** How far a frame scrolls the list for a pointer at `y`: faster the nearer the edge, not at all away from both. */
const scrollStep = (y: number, edges: DOMRect): number =>
  y < edges.top + EDGE
    ? -EDGE_SPEED * Math.min(1, (edges.top + EDGE - y) / EDGE)
    : y > edges.bottom - EDGE
      ? EDGE_SPEED * Math.min(1, (y - (edges.bottom - EDGE)) / EDGE)
      : 0;

/** Draws the copy under the pointer and finds the slot there. */
const place = ({ box, press, pointer, lifted, held, hold }: Carry): void => {
  const carried = press.current;
  const root = box.current;
  if (carried === null || held.current === null || root === null) return;
  if (lifted.current !== null) followPointer(lifted.current, pointer.current, carried);
  const target = targetAt(
    markedLines(root),
    pointer.current.y,
    { itemId: carried.id, from: carried.section, fromIndex: carried.index },
    root.getBoundingClientRect().top,
  );
  if (!sameTarget(target, held.current.target)) hold({ ...held.current, target });
};

/** Listens to the window for the press to travel, drop or be given up; what it returns stops listening. */
const listenForDrag = (carry: Carry): (() => void) => {
  const { box, press, pointer, dragged, drop, lifted, held, hold, end } = carry;
  // Found by its role: the box's first child is the key column's hidden probe.
  const scroller = (): HTMLElement | null =>
    box.current?.querySelector<HTMLElement>('[role="grid"]') ?? null;

  let frame = 0;
  const scrollNearEdges = (): void => {
    frame = window.requestAnimationFrame(scrollNearEdges);
    const scroll = scroller();
    if (held.current === null || scroll === null) return;
    const by = scrollStep(pointer.current.y, scroll.getBoundingClientRect());
    if (by === 0) return;
    scroll.scrollTop += by;
    place(carry);
  };

  const onMove = (event: PointerEvent): void => {
    const carried = press.current;
    if (carried === null) return;
    pointer.current = { x: event.clientX, y: event.clientY };
    if (held.current === null) {
      if (Math.hypot(event.clientX - carried.x, event.clientY - carried.y) < DRAG_SLOP) return;
      dragged.current = true;
      // Its edges scroll the list: the whole of it is brought into a page that scrolls, where a pointer reaches them.
      showInPage(scroller());
      hold({
        itemId: carried.id,
        from: carried.section,
        target: null,
        width: carried.width,
      });
      if (frame === 0) frame = window.requestAnimationFrame(scrollNearEdges);
    }
    place(carry);
  };
  // The release is the pointer's last move: no other may have been told of it.
  const onUp = (event: PointerEvent): void => {
    onMove(event);
    const carried = press.current;
    const target = held.current?.target ?? null;
    if (carried !== null && target !== null)
      drop.current(carried.id, target, lifted.current?.getBoundingClientRect() ?? null);
    end();
  };
  const onKey = (event: KeyboardEvent): void => {
    if (event.key !== 'Escape' || held.current === null) return;
    event.preventDefault();
    event.stopPropagation();
    end();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', onUp);
  window.addEventListener('pointercancel', end);
  window.addEventListener('keydown', onKey, true);
  return (): void => {
    window.cancelAnimationFrame(frame);
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', onUp);
    window.removeEventListener('pointercancel', end);
    window.removeEventListener('keydown', onKey, true);
  };
};

export const useMyWorkDrag = ({
  enabled,
  box,
  onDrop,
}: {
  readonly enabled: boolean;
  /** The list's box, positioned: the grid in it is the window's scroller. */
  readonly box: React.RefObject<HTMLElement | null>;
  /** A drop with a target; the copy's box, for the row to arrive from it. */
  readonly onDrop: (itemId: string, target: DropTarget, copy: DOMRect | null) => void;
}): {
  readonly state: MyWorkDragState | null;
  readonly lifted: React.RefObject<HTMLDivElement | null>;
  readonly pointerDown: (
    event: React.PointerEvent<HTMLElement>,
    item: { readonly id: string; readonly section: SectionKey; readonly index: number },
  ) => void;
  /** Whether a click is the end of a drag, and so not a click on the row. */
  readonly consumeClick: () => boolean;
} => {
  const { drawn: state, held, hold } = useHeldDrag<MyWorkDragState>();
  const lifted = useRef<HTMLDivElement>(null);
  const press = useRef<Press | null>(null);
  const pointer = useRef({ x: 0, y: 0 });
  const dragged = useRef(false);
  const drop = useRef(onDrop);
  drop.current = onDrop;

  const end = useCallback((): void => {
    press.current = null;
    hold(null);
  }, [hold]);

  useEffect(() => {
    if (!enabled) return;
    return listenForDrag({ box, press, pointer, dragged, drop, lifted, held, hold, end });
  }, [enabled, box, end, held, hold]);

  // While nothing is carried no frame runs; once something is, a frame keeps the list scrolling under a resting pointer.
  useEffect(() => {
    if (state !== null && lifted.current !== null && press.current !== null)
      followPointer(lifted.current, pointer.current, press.current);
  }, [state]);

  const pointerDown = useCallback(
    (
      event: React.PointerEvent<HTMLElement>,
      item: { readonly id: string; readonly section: SectionKey; readonly index: number },
    ): void => {
      if (!enabled || event.button !== 0 || event.pointerType === 'touch') return;
      // A press in what the row opened (a menu, portaled) or on one of the row's own controls is theirs.
      if (!(event.target instanceof Node) || !event.currentTarget.contains(event.target)) return;
      // A press on one of the row's own controls is that control's.
      if (
        event.target instanceof Element &&
        event.target.closest('button, a, input, [role="checkbox"]')
      )
        return;
      const row = event.currentTarget.getBoundingClientRect();
      dragged.current = false;
      press.current = {
        id: item.id,
        section: item.section,
        index: item.index,
        x: event.clientX,
        y: event.clientY,
        dx: event.clientX - row.left - tokenPixels('--space-8'),
        dy: event.clientY - row.top,
        width: Math.round(row.width * LIFTED_SHARE),
      };
      pointer.current = { x: event.clientX, y: event.clientY };
    },
    [enabled],
  );

  const consumeClick = useCallback((): boolean => {
    const was = dragged.current;
    dragged.current = false;
    return was;
  }, []);

  return { state, lifted, pointerDown, consumeClick };
};
