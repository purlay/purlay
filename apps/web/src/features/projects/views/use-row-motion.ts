/**
 * How the List's rows move (FLIP, `ui/flip.ts`): measured before a change that moves them, played once the rows drawn change; a
 * row just made tinted; the place of a carried row arriving. Under reduced motion they jump, and the place fades in where it is.
 */
import { useLayoutEffect, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { captureBoxes, layoutMotion, playFlip, type Boxes } from '../../../ui/flip';
import { parseDuration } from '../../../ui/motion';
import type { WorkView } from './project-views';
import { chainAddress } from './sort-chain';
import type { Line } from './tree-lines';

/** How long rows measured before a change wait for it to be drawn: longer, and the move would start from where they no longer are. */
const FLIP_KEPT_MS = 1_000;
/** How long a new row's tint shows, fading as it goes (addendum Q8, left menu spec §11). */
const NEW_ROW_TINT_MS = 1_200;

/** The rows' inner boxes, by item, and by its line's key for a line that holds none. */
export type InnerBoxes = React.RefObject<Map<string, HTMLElement>>;

export interface RowMotion {
  readonly inner: InnerBoxes;
  /** The rows the window is given in this render: the List sets it as it draws. */
  readonly rowsNow: React.RefObject<readonly Line[]>;
  /** Measures the rows before a change that moves them. */
  readonly measure: () => void;
  /** Measures the rows before a drag moves them; with the copy's box, the carried row settles from there, not from its place. */
  readonly measureFrom: (itemId: string, copy: DOMRect | null) => void;
  /** Lets go of what was measured for a change that moved nothing. */
  readonly forget: () => void;
  /** A heading's, a refusal's or an add line's inner box, by its line's key: it moves with the rows as they part or settle. */
  readonly innerBox: (key: string) => (element: HTMLElement | null) => void;
}

/** How the rows are grouped and sorted: a change of it moves them, so they are measured as it is drawn. */
export const useRowMotion = (
  { grouping, subgrouping, sort }: Pick<WorkView, 'grouping' | 'subgrouping' | 'sort'>,
  reduced: boolean,
): RowMotion => {
  const shownAs = [grouping, subgrouping, chainAddress(sort)].join(':');
  // Measured before a change that moves them, played once the rows drawn change — a render in between that draws the same rows
  // (a focus, a toast) keeps them, as the item store's change is drawn a task later. Boxes no change followed are let go, never
  // played late.
  const inner = useRef(new Map<string, HTMLElement>());
  // One function a line, so a heading that says the same is not drawn again to be handed another.
  const innerRefs = useRef(new Map<string, (element: HTMLElement | null) => void>());
  const pending = useRef<{
    readonly boxes: Boxes;
    readonly rows: readonly Line[];
    readonly at: number;
  } | null>(null);
  // The rows the window is given in this render, and those it was given in the last one committed.
  const rowsNow = useRef<readonly Line[]>([]);
  const rowsDrawn = useRef<readonly Line[]>([]);
  const measure = (): void => {
    pending.current = {
      boxes: captureBoxes(inner.current.values()),
      rows: rowsDrawn.current,
      at: performance.now(),
    };
  };
  useLayoutEffect(() => {
    const now = rowsNow.current;
    const first = pending.current;
    rowsDrawn.current = now;
    if (first === null || first.rows === now) return;
    pending.current = null;
    if (performance.now() - first.at > FLIP_KEPT_MS) return;
    const still = new Map([...first.boxes].filter(([element]) => element.isConnected));
    playFlip(still, layoutMotion(reduced));
  });
  const lastShownAs = useRef(shownAs);
  if (lastShownAs.current !== shownAs) {
    lastShownAs.current = shownAs;
    if (pending.current === null) measure();
  }
  return {
    inner,
    rowsNow,
    measure,
    measureFrom: (itemId, copy): void => {
      measure();
      const row = inner.current.get(itemId);
      const measured = pending.current;
      if (copy === null || row === undefined || measured === null) return;
      pending.current = { ...measured, boxes: new Map([...measured.boxes, [row, copy]]) };
    },
    forget: (): void => {
      pending.current = null;
    },
    innerBox: (key): ((element: HTMLElement | null) => void) => {
      const kept = innerRefs.current.get(key);
      if (kept !== undefined) return kept;
      const made = (element: HTMLElement | null): void => {
        if (element === null) inner.current.delete(key);
        else inner.current.set(key, element);
      };
      innerRefs.current.set(key, made);
      return made;
    },
  };
};

/**
 * A row this person just made is tinted once, the tint fading over 1.2 s; under reduced motion it shows as long and goes at once
 * (addendum Q8). Items read on the first draw, made by others, or shown again as a search or a filter lets go, are not new: they
 * are counted among every item of the project, not the ones shown.
 */
export const useNewRowTint = (
  everyItem: readonly SnapshotItem[],
  inner: InnerBoxes,
  me: string,
  reduced: boolean,
): void => {
  const knownIds = useRef<{
    readonly from: readonly SnapshotItem[];
    readonly ids: ReadonlySet<string>;
  } | null>(null);
  useLayoutEffect(() => {
    const known = knownIds.current;
    if (known?.from === everyItem) return;
    // As many items as before (a status change, a move): none is new, and five thousand ids are not walked for it.
    if (known?.ids.size === everyItem.length) {
      knownIds.current = { ...known, from: everyItem };
      return;
    }
    knownIds.current = { from: everyItem, ids: new Set(everyItem.map((item) => item.id)) };
    if (known === null) return;
    const was = known.ids;
    for (const item of everyItem) {
      const row = inner.current.get(item.id);
      if (was.has(item.id) || item.createdBy !== me || typeof row?.animate !== 'function') continue;
      const fade = reduced ? [{ opacity: 1 }, { opacity: 1 }] : [{ opacity: 1 }, { opacity: 0 }];
      const tint = { duration: NEW_ROW_TINT_MS, easing: 'ease-out' };
      row.animate(fade, { ...tint, pseudoElement: '::after' });
      // Pinned, the box and Item paint the row's surface again over that layer: each is washed on its own (`index.css`).
      if (row.closest('[data-pinned]') !== null)
        for (const ground of row.querySelectorAll('[data-row-ground="pinned"]'))
          ground.animate(fade, { ...tint, pseudoElement: '::before' });
    }
  });
};

/** Under reduced motion the rows part at once, and a carried row's place arrives by the calm fade where it stands (`duration-calm`). */
export const usePlaceFade = (
  place: { readonly itemId: string; readonly gap: number } | null,
  inner: InnerBoxes,
  reduced: boolean,
): void => {
  const placeId = place?.itemId ?? null;
  const placeGap = place?.gap ?? null;
  useLayoutEffect(() => {
    if (!reduced || placeId === null) return;
    inner.current.get(placeId)?.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: parseDuration(
        getComputedStyle(document.documentElement).getPropertyValue('--duration-calm'),
      ),
      easing: 'ease-out',
    });
  }, [reduced, placeId, placeGap]);
};
