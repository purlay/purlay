/** The hold for a browser without scroll anchoring (#2560); that each engine agrees is the browser suite's (`unreads.e2e.ts`). */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { useHeldPlace } from './held-place';

installDom();

const LINE = 100;
const realObserver = globalThis.ResizeObserver;
let supports: { mockRestore: () => void } | undefined;
afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = realObserver;
  supports?.mockRestore();
});

const Cards = ({ lines }: { readonly lines: readonly string[] }): React.JSX.Element => (
  <div data-testid="box" style={{ overflowY: 'auto' }}>
    <div>
      <div ref={useHeldPlace()}>
        <ul>
          {lines.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      </div>
    </div>
  </div>
);

const pageOf = (
  lines: readonly string[],
  { anchors = false, under = Cards }: { anchors?: boolean; under?: typeof Cards } = {},
): {
  readonly box: HTMLElement;
  readonly draw: (next: readonly string[]) => void;
  readonly laidOut: () => void;
  readonly scroll: (to: number) => void;
  readonly leave: () => void;
  readonly watched: () => number;
} => {
  const watching = new Set<() => void>();
  globalThis.ResizeObserver = class {
    readonly #changed: () => void;
    constructor(changed: () => void) {
      this.#changed = changed;
    }
    observe(): void {
      watching.add(this.#changed);
    }
    unobserve(): void {
      watching.delete(this.#changed);
    }
    disconnect(): void {
      watching.delete(this.#changed);
    }
  } as unknown as typeof ResizeObserver;
  supports?.mockRestore();
  // The test DOM makes a new `CSS` each time it is read, so the answer is given on its class.
  supports = spyOn(Object.getPrototypeOf(CSS) as typeof CSS, 'supports').mockReturnValue(anchors);
  const Page = under;
  const view = render(<Page lines={lines} />);
  const box = view.getByTestId('box');
  // Lines of one height, one under the other: what a browser lays out.
  const lay = (): void => {
    [...box.querySelectorAll('li')].forEach((line, index) => {
      line.getBoundingClientRect = (): DOMRect =>
        new DOMRect(0, index * LINE - box.scrollTop, 300, LINE);
    });
  };
  lay();
  return {
    box,
    draw: (next): void => {
      view.rerender(<Page lines={next} />);
      lay();
    },
    laidOut: (): void => {
      for (const changed of watching) changed();
    },
    scroll: (to): void => {
      box.scrollTop = to;
      box.dispatchEvent(new Event('scroll'));
    },
    leave: (): void => {
      view.unmount();
    },
    watched: () => watching.size,
  };
};

describe('the line a person reads', () => {
  test('stays where it is when a line comes over it, and when one goes', () => {
    const page = pageOf(['a', 'b', 'c', 'd']);
    page.scroll(250);
    page.draw(['a', 'a2', 'b', 'c', 'd']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(350);
    page.draw(['b', 'c', 'd']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(150);
  });

  test('stays under a scroll of the person’s own that comes in the same moment', () => {
    const page = pageOf(['a', 'b', 'c', 'd']);
    page.scroll(250);
    page.draw(['a', 'a2', 'b', 'c', 'd']);
    page.scroll(270);
    expect(page.box.scrollTop).toBe(370);
    page.laidOut();
    expect(page.box.scrollTop).toBe(370);
  });

  test('is not held at the top of the page, nor after a change under it', () => {
    const page = pageOf(['a', 'b', 'c']);
    page.scroll(0);
    page.draw(['new', 'a', 'b', 'c']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(0);
    page.scroll(150);
    page.draw(['new', 'a', 'b', 'c', 'd']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(150);
  });

  test('gone itself, moves nothing, and the next one is held', () => {
    const page = pageOf(['a', 'b', 'c', 'd']);
    page.scroll(150);
    page.draw(['a', 'c', 'd']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(150);
    page.draw(['a', 'a2', 'c', 'd']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(250);
  });

  test('is the browser’s to hold where it can, and is let go with the screen', () => {
    expect(pageOf(['a', 'b'], { anchors: true }).watched()).toBe(0);
    cleanup();
    const page = pageOf(['a', 'b']);
    expect(page.watched()).toBe(1);
    page.leave();
    expect(page.watched()).toBe(0);
  });

  test('is left alone where nothing scrolls', () => {
    const Still = ({ lines }: { readonly lines: readonly string[] }): React.JSX.Element => (
      <div data-testid="box" ref={useHeldPlace()}>
        {lines.join(' ')}
      </div>
    );
    expect(pageOf(['a'], { under: Still }).watched()).toBe(0);
  });
});
