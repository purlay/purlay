/**
 * The window over a Board of bands (D-542): a windowful of thousands is drawn, whatever their number, and what stands at the top of
 * what is seen stays there while cards above it come, go, are folded away or are measured.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { act, renderHook } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { id, item } from '../testing/project-world';
import { bandsOf, type BoardBand } from './board-bands';
import type { DrawnGroup } from './group-lines';
import { useBandWindow } from './use-band-window';

installDom();

const SIZES = { head: 56, pad: 8, gap: 6, empty: 36 };
const CARD = 100;
const OPEN = [true];
const NONE: ReadonlySet<string> = new Set();
const guess = (): number => CARD;

/** How tall each box is: nothing is laid out here. */
const sizes = new Map<Element, number>();
/** What the page's observers say before a frame: of a box, once it is observed, then only as its size is another. */
const observers = new Set<() => void>();
const frame = (): void => {
  act(() => {
    for (const say of observers) say();
  });
};
const real = globalThis.ResizeObserver;
beforeAll(() => {
  globalThis.ResizeObserver = class {
    readonly told = new Map<Element, number>();
    constructor(said: ResizeObserverCallback) {
      observers.add(() => {
        const entries = [...this.told].flatMap(([target, was]) => {
          const height = sizes.get(target) ?? 0;
          if (height === was) return [];
          this.told.set(target, height);
          return [{ target, borderBoxSize: [{ blockSize: height, inlineSize: 1 }] }];
        });
        if (entries.length > 0) said(entries as unknown as ResizeObserverEntry[], this);
      });
    }
    observe = (element: Element): void => {
      if (!this.told.has(element)) this.told.set(element, 0);
    };
    unobserve = (element: Element): void => {
      this.told.delete(element);
    };
    disconnect = (): void => {
      this.told.clear();
    };
  };
});
afterAll(() => {
  globalThis.ResizeObserver = real;
});

const cards = (from: number, count: number): SnapshotItem[] =>
  Array.from({ length: count }, (_none, at) => item(from + at));
const banded = (
  held: Readonly<Record<string, readonly SnapshotItem[]>>,
  folded = NONE,
): readonly BoardBand[] => {
  const groups = Object.entries(held).map(([fold, items]): DrawnGroup => ({
    id: fold,
    items,
    line: {
      kind: 'group',
      key: fold,
      fold,
      level: 1,
      title: fold,
      count: items.length,
      hue: 'neutral',
      mark: null,
    },
  }));
  return bandsOf(groups, [Object.values(held).flat()], folded, []);
};

const drawnAt = (
  bands: readonly BoardBand[],
  kept = NONE,
): {
  readonly scroller: HTMLElement;
  readonly result: { readonly current: ReturnType<typeof useBandWindow> };
  readonly scrollTo: (top: number) => void;
  readonly change: (bands: readonly BoardBand[], order?: string) => void;
  /** The cards drawn another way: a field of them hidden or shown. */
  readonly drawnAnew: () => void;
  readonly leave: () => void;
} => {
  const scroller = document.createElement('div');
  Object.defineProperty(scroller, 'clientHeight', { value: 600 });
  Object.defineProperty(scroller, 'scrollTop', { value: 0, writable: true });
  const { result, rerender, unmount } = renderHook(
    (props: {
      readonly bands: readonly BoardBand[];
      readonly order: string;
      readonly guess: () => number;
    }) =>
      useBandWindow({
        scroller: { current: scroller },
        open: OPEN,
        sizes: SIZES,
        covered: 40,
        kept,
        ...props,
      }),
    { initialProps: { bands, order: 'rank', guess } },
  );
  return {
    scroller,
    result,
    scrollTo: (top): void => {
      act(() => {
        scroller.scrollTop = top;
        scroller.dispatchEvent(new Event('scroll'));
      });
    },
    change: (next, order = 'rank'): void => {
      rerender({ bands: next, order, guess });
    },
    drawnAnew: (): void => {
      rerender({ bands, order: 'rank', guess: () => CARD });
    },
    leave: unmount,
  };
};
/** A card's box, drawn as tall as `height`. */
const measured = (view: ReturnType<typeof drawnAt>, n: number, height: number): void => {
  const box = document.createElement('div');
  sizes.set(box, height);
  view.result.current.watch(box, id(n));
  frame();
};
const drawnOf = (view: ReturnType<typeof drawnAt>, band = 0): number[] =>
  (view.result.current.drawn[band]?.cells[0] ?? []).map(({ index }) => index);

describe('what is drawn', () => {
  test('is a windowful, however many cards there are, and follows the scroll', () => {
    for (const count of [199, 200, 201, 2000]) {
      const view = drawnAt(banded({ ada: cards(1, count) }));
      expect({ count, drawn: drawnOf(view) }).toEqual({ count, drawn: [0, 1, 2, 3, 4, 5, 6, 7] });
      view.leave();
    }
    const view = drawnAt(banded({ ada: cards(1, 2000) }));
    view.scrollTo(20_000);
    const drawn = drawnOf(view);
    expect(drawn.length).toBeLessThan(15);
    expect(drawn).toContain(Math.floor(20_000 / (CARD + SIZES.gap)));
    view.leave();
  });

  test('is a kept card too, far from what is seen', () => {
    const view = drawnAt(banded({ ada: cards(1, 2000) }), new Set([id(1500)]));
    expect(drawnOf(view).at(-1)).toBe(1499);
    view.leave();
  });
});

test('a card as tall as before once the cards are drawn another way is measured again: none lies over the next', () => {
  const view = drawnAt(banded({ ada: cards(1, 3) }));
  measured(view, 1, CARD + 50);
  const second = (): number | undefined => view.result.current.drawn[0]?.cells[0]?.[1]?.top;
  const under = SIZES.pad + CARD + 50 + SIZES.gap;
  expect(second()).toBe(under);
  view.drawnAnew();
  frame();
  expect(second()).toBe(under);
  view.leave();
});

describe('what stands at the top stays there', () => {
  const ADA = cards(1, 10);
  const BERK = cards(100, 10);
  /** The head of the second band, and 100 into it. */
  const INTO = SIZES.head + 2 * SIZES.pad + 10 * CARD + 9 * SIZES.gap + 100;
  const scrolled = (): ReturnType<typeof drawnAt> => {
    const view = drawnAt(banded({ ada: ADA, berk: BERK }));
    view.scrollTo(INTO);
    return view;
  };

  test('as a card comes above it, or goes', () => {
    const view = scrolled();
    view.change(banded({ ada: [...ADA, item(50)], berk: BERK }));
    expect(view.scroller.scrollTop).toBe(INTO + CARD + SIZES.gap);
    view.change(banded({ ada: ADA, berk: BERK }));
    expect(view.scroller.scrollTop).toBe(INTO);
    view.leave();
  });

  test('as one above it is measured taller than was guessed', () => {
    const view = scrolled();
    measured(view, 1, CARD + 50);
    expect(view.scroller.scrollTop).toBe(INTO + 50);
    view.leave();
  });

  test('but not as the person sorts them another way, which moves them all', () => {
    const view = scrolled();
    view.change(banded({ ada: [...ADA, item(50)], berk: BERK }), 'due');
    expect(view.scroller.scrollTop).toBe(INTO);
    view.leave();
  });

  test('and a band folded by its held head leaves the head where it was pressed', () => {
    const view = scrolled();
    view.change(banded({ ada: ADA, berk: BERK }, new Set(['berk'])));
    expect(view.scroller.scrollTop).toBe(INTO - 100);
    view.leave();
  });
});
