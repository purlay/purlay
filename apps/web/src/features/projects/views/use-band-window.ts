/**
 * Which cards of a Board of bands are drawn (D-542): those in sight of its own scroller, a little either side, and those kept for
 * the focus or a drag; all by one arithmetic (`band-layout.ts`), whatever the number of cards, so no count of them changes how
 * one is drawn or where the scroll stands. Each card is measured as it is drawn and as it changes, before it is painted.
 */
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import type { SnapshotItem } from '@purlay/types';
import type { BoardBand } from './board-bands';
import { bandAt, drawnBetween, layoutBands, type BandLayout, type BandSizes } from './band-layout';

/** Cards are drawn half of what is seen past its edges, and asked again as the scroll moves by a part of it. */
const STEPS_IN_SIGHT = 4;
const STEPS_AROUND = STEPS_IN_SIGHT / 2;

/** A height read under half a pixel off is the same height. */
const same = (a: number, b: number): boolean => Math.abs(a - b) < 0.5;

/** A card drawn in its well: where, and which of the well's cards it is. */
export interface PlacedCard {
  readonly card: SnapshotItem;
  readonly top: number;
  readonly index: number;
}

/** What is drawn of a band's wells; the same object while it says the same. */
export interface DrawnBand {
  readonly body: number;
  /** Where one more card would start in each well. */
  readonly ends: readonly number[];
  readonly cells: readonly (readonly PlacedCard[])[];
}

interface Span {
  readonly from: number;
  readonly to: number;
}

const spanOf = (scroller: HTMLElement | null, covered: number): Span => {
  const top = scroller?.scrollTop ?? 0;
  // Not laid out yet, it is taken for as tall as the window.
  const height = Math.max(0, (scroller?.clientHeight ?? 0) - covered) || window.innerHeight;
  const step = height / STEPS_IN_SIGHT;
  return {
    from: (Math.floor(top / step) - STEPS_AROUND) * step,
    to: (Math.ceil((top + height) / step) + STEPS_AROUND) * step,
  };
};

const sameBand = (a: DrawnBand | undefined, b: DrawnBand): a is DrawnBand =>
  a?.body === b.body &&
  a.cells.length === b.cells.length &&
  a.ends.every((end, column) => end === b.ends[column]) &&
  a.cells.every((cell, column) => {
    const other = b.cells[column] ?? [];
    return (
      cell.length === other.length &&
      cell.every((placed, at) => {
        const twin = other[at];
        return placed.card === twin?.card && placed.top === twin.top && placed.index === twin.index;
      })
    );
  });

const EMPTY: DrawnBand = { body: 0, ends: [], cells: [] };

const drawnOf = (
  band: BoardBand,
  { top, body, tops, ends }: BandLayout['bands'][number],
  head: number,
  { from, to }: Span,
  kept: ReadonlySet<string>,
): DrawnBand => {
  if (!band.line.expanded) return EMPTY;
  const start = top + head;
  const inSight = start < to && start + body > from;
  return {
    body,
    ends,
    cells: band.cells.map((cards, column): readonly PlacedCard[] => {
      const placed = tops[column] ?? [];
      // A folded column's cards have no place.
      if (placed.length === 0) return [];
      const seen = inSight ? drawnBetween(placed, from - start, to - start) : { start: 0, end: 0 };
      return cards.flatMap((card, index) =>
        (index >= seen.start && index < seen.end) || kept.has(card.id)
          ? [{ card, top: placed[index] ?? 0, index }]
          : [],
      );
    }),
  };
};

/** How far the scroll goes for what stands at its top to stay there, the layout being another than it was. */
const shiftBetween = (
  was: { readonly bands: readonly BoardBand[]; readonly layout: BandLayout },
  now: { readonly bands: readonly BoardBand[]; readonly layout: BandLayout },
  top: number,
  head: number,
): number => {
  const at = bandAt(was.layout, top);
  const [band, place] = [was.bands[at], was.layout.bands[at]];
  if (band === undefined || place === undefined || top <= place.top) return 0;
  const nowAt = now.bands.findIndex((each) => each.line.fold === band.line.fold);
  const placeNow = now.layout.bands[nowAt];
  if (placeNow === undefined) return 0;
  // Folded from its held head: the head stays under the pointer that pressed it.
  if (placeNow.body === 0) return placeNow.top - top;
  const moved = placeNow.top - place.top;
  // Cards that came or went in its own wells move those alone. A height put right moves the cards under it, seen or not.
  if (was.bands !== now.bands) return moved;
  for (const [column, tops] of place.tops.entries()) {
    const { start, end } = drawnBetween(tops, top - place.top, top - place.top + head);
    if (end > start)
      return moved + (placeNow.tops[column]?.[start + 1] ?? 0) - (tops[start + 1] ?? 0);
  }
  return moved;
};

export interface BandWindow {
  readonly drawn: readonly DrawnBand[];
  /** Measures a drawn card's box until what it answers is called. */
  readonly watch: (element: HTMLElement, itemId: string) => () => void;
}

export const useBandWindow = ({
  scroller,
  bands,
  open,
  guess,
  sizes,
  covered,
  kept,
  order,
}: {
  readonly scroller: React.RefObject<HTMLElement | null>;
  readonly bands: readonly BoardBand[];
  readonly open: readonly boolean[];
  /** How tall a card not drawn yet is taken to be; another function where the cards are drawn another way. */
  readonly guess: (card: SnapshotItem) => number;
  readonly sizes: BandSizes;
  /** What the held column heads cover at the scroller's top. */
  readonly covered: number;
  /** The cards drawn wherever the scroll is. */
  readonly kept: ReadonlySet<string>;
  /** What the cards stand in order by: another one moves them as the person asked, and nothing is held still for it. */
  readonly order: unknown;
}): BandWindow => {
  const [span, setSpan] = useState<Span>(() => spanOf(null, 0));
  const [measured, setMeasured] = useState(0);
  const heights = useRef<{ guess: unknown; by: Map<string, number> }>({ guess, by: new Map() });
  if (heights.current.guess !== guess) heights.current = { guess, by: new Map() };

  const layout = useMemo(() => {
    const { by } = heights.current;
    return layoutBands(bands, open, (card) => by.get(card.id) ?? guess(card), sizes);
    // `measured` says the heights held in the ref changed.
  }, [bands, open, guess, sizes, measured]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (element === null) return;
    const read = (): void => {
      const next = spanOf(element, covered);
      setSpan((was) => (was.from === next.from && was.to === next.to ? was : next));
    };
    read();
    element.addEventListener('scroll', read, { passive: true });
    const sized = new ResizeObserver(read);
    sized.observe(element);
    return (): void => {
      element.removeEventListener('scroll', read);
      sized.disconnect();
    };
  }, [scroller, covered]);

  // What stands at the top of what is seen stays there as cards come and go above it, or are measured.
  const last = useRef({ bands, layout, order });
  useLayoutEffect(() => {
    const was = last.current;
    last.current = { bands, layout, order };
    const element = scroller.current;
    if (element === null || was.layout === layout || was.order !== order) return;
    const by = shiftBetween(was, { bands, layout }, element.scrollTop, sizes.head);
    if (!same(by, 0)) element.scrollTop += by;
  }, [scroller, bands, layout, order, sizes]);

  const watched = useRef(new Map<Element, string>());
  const observer = useRef<ResizeObserver | null>(null);
  const watching = useCallback((): ResizeObserver => {
    observer.current ??= new ResizeObserver((entries) => {
      let changed = false;
      const { by } = heights.current;
      for (const entry of entries) {
        const itemId = watched.current.get(entry.target);
        const height = entry.borderBoxSize[0]?.blockSize ?? 0;
        if (itemId === undefined || height === 0) continue;
        if (same(by.get(itemId) ?? Number.NaN, height)) continue;
        changed ||= true;
        by.set(itemId, height);
      }
      // Laid out again before the frame that drew them is painted.
      if (changed)
        flushSync(() => {
          setMeasured((count) => count + 1);
        });
    });
    return observer.current;
  }, []);
  useEffect(
    () => (): void => {
      observer.current?.disconnect();
    },
    [],
  );
  const watch = useCallback(
    (element: HTMLElement, itemId: string): (() => void) => {
      watched.current.set(element, itemId);
      watching().observe(element);
      return (): void => {
        watching().unobserve(element);
        watched.current.delete(element);
      };
    },
    [watching],
  );

  // The heights went with the last guess, and the page tells of a box again only once it is another size: each is asked anew.
  const measuredBy = useRef(guess);
  useLayoutEffect(() => {
    if (measuredBy.current === guess) return;
    measuredBy.current = guess;
    for (const element of watched.current.keys()) {
      watching().unobserve(element);
      watching().observe(element);
    }
  }, [guess, watching]);

  const before = useRef<ReadonlyMap<string, DrawnBand>>(new Map());
  const drawn = useMemo(() => {
    const now = bands.map((band, at): DrawnBand => {
      const place = layout.bands[at];
      if (place === undefined) return EMPTY;
      const next = drawnOf(band, place, sizes.head, span, kept);
      const was = before.current.get(band.line.fold);
      return sameBand(was, next) ? was : next;
    });
    before.current = new Map(bands.map((band, at) => [band.line.fold, now[at] ?? EMPTY]));
    return now;
  }, [bands, layout, sizes, span, kept]);
  return { drawn, watch };
};
