/** The hold of the page's place (#2560, #3091); that each engine agrees is the browser suite's (`unreads.e2e.ts`). */
import { afterEach, describe, expect, test } from 'bun:test';
import { cleanup, render } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { TO_COME, useHeldPlace } from './held-place';

installDom();

const LINE = 100;
const realObserver = globalThis.ResizeObserver;
afterEach(() => {
  cleanup();
  globalThis.ResizeObserver = realObserver;
});

const Cards = ({ lines }: { readonly lines: readonly string[] }): React.JSX.Element => (
  <div data-testid="box" style={{ overflowY: 'auto' }}>
    <div>
      <div ref={useHeldPlace()}>
        <ul>
          {lines.map((line) => (
            <li key={line} tabIndex={-1} {...(line.startsWith('…') ? { [TO_COME]: '' } : {})}>
              {line}
            </li>
          ))}
        </ul>
      </div>
    </div>
  </div>
);

/** Under a head as tall as the first line says. */
const Headed = ({ lines }: { readonly lines: readonly string[] }): React.JSX.Element => (
  <div data-testid="box" style={{ overflowY: 'auto' }}>
    <header data-tall={lines[0]} />
    <div ref={useHeldPlace()}>
      <ul>
        {lines.slice(1).map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  </div>
);

const pageOf = (
  lines: readonly string[],
  { under = Cards, tall = LINE }: { under?: typeof Cards; tall?: number } = {},
): {
  readonly box: HTMLElement;
  readonly draw: (next: readonly string[]) => void;
  readonly laidOut: () => void;
  readonly scroll: (to: number) => void;
  readonly leave: () => void;
  readonly watched: () => readonly Element[];
} => {
  const watching = new Map<() => void, Element[]>();
  globalThis.ResizeObserver = class {
    readonly #changed: () => void;
    constructor(changed: () => void) {
      this.#changed = changed;
    }
    observe(part: Element): void {
      watching.set(this.#changed, [...(watching.get(this.#changed) ?? []), part]);
    }
    disconnect(): void {
      watching.delete(this.#changed);
    }
  } as unknown as typeof ResizeObserver;
  const Page = under;
  const view = render(<Page lines={lines} />);
  const box = view.getByTestId('box');
  // Lines of one height, one under the other: what a browser lays out.
  box.getBoundingClientRect = (): DOMRect => new DOMRect(0, 0, 300, 3 * LINE);
  const lay = (): void => {
    const head = Number(box.querySelector('header')?.dataset['tall'] ?? 0);
    [...box.querySelectorAll('li')].forEach((line, index) => {
      line.getBoundingClientRect = (): DOMRect =>
        new DOMRect(0, head + index * tall - box.scrollTop, 300, tall);
    });
  };
  lay();
  // As a browser does once it watches.
  for (const changed of watching.keys()) changed();
  return {
    box,
    draw: (next): void => {
      view.rerender(<Page lines={next} />);
      lay();
    },
    laidOut: (): void => {
      for (const changed of watching.keys()) changed();
    },
    scroll: (to): void => {
      box.scrollTop = to;
      box.dispatchEvent(new Event('scroll'));
    },
    leave: (): void => {
      view.unmount();
    },
    watched: () => [...watching.values()].flat(),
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
    page.laidOut();
    expect(page.box.scrollTop).toBe(370);
  });

  test('is the one just scrolled to, though a line comes before the browser has told of the scroll (#3091)', () => {
    const page = pageOf(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    page.scroll(0);
    page.box.scrollTop = 350;
    page.draw(['a', 'a2', 'b', 'c', 'd', 'e', 'f', 'g']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(450);
  });

  test('is where a jump put it, though a card above grew just before and no layout has been told of yet', async () => {
    const page = pageOf(['a', 'b', 'c', 'd', 'e', 'f', 'g']);
    page.draw(['a', 'a2', 'a3', 'b', 'c', 'd', 'e', 'f', 'g']);
    // What a script does next, a key's jump among it, comes after what the change itself set off.
    await Promise.resolve();
    page.scroll(500);
    page.laidOut();
    expect(page.box.scrollTop).toBe(500);
  });

  test('stays where it is when the head over the cards gets another height', () => {
    const page = pageOf(['60', 'a', 'b', 'c', 'd', 'e'], { under: Headed });
    expect(page.watched()).toContain(page.box.querySelector('header') as Element);
    page.scroll(200);
    page.draw(['20', 'a', 'b', 'c', 'd', 'e']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(160);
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

  test('is the page’s alone to hold, and is let go with the screen', () => {
    const page = pageOf(['a', 'b']);
    // Never both at once, or a card that grows would move the page twice.
    expect(page.box.style.overflowAnchor).toBe('none');
    expect(page.watched()).toHaveLength(1);
    page.leave();
    expect(page.box.style.overflowAnchor).not.toBe('none');
    expect(page.watched()).toHaveLength(0);
  });

  test('is the next one while the first in view is only the shape of what comes', () => {
    const page = pageOf(['a', '… b', 'c', 'd']);
    page.scroll(150);
    page.draw(['a', 'b', 'b2', 'c', 'd']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(250);
  });

  test('is left alone where nothing scrolls', () => {
    const Still = ({ lines }: { readonly lines: readonly string[] }): React.JSX.Element => (
      <div data-testid="box" ref={useHeldPlace()}>
        {lines.join(' ')}
      </div>
    );
    expect(pageOf(['a'], { under: Still }).watched()).toHaveLength(0);
  });
});

describe('what has the focus', () => {
  const focus = (page: ReturnType<typeof pageOf>, line: string): HTMLElement => {
    const found = [...page.box.querySelectorAll('li')].find((each) => each.textContent === line);
    if (found === undefined) throw new Error(`no line ${line}`);
    found.focus();
    return found;
  };

  test('stays where it is while lines above it come, in view too', () => {
    const page = pageOf(['a', 'b', 'c', 'd', 'e']);
    page.scroll(150);
    const line = focus(page, 'd');
    const before = line.getBoundingClientRect().top;
    // Between the first line in view and the focus: holding that line would push the focus down.
    page.draw(['a', 'b', 'c', 'c2', 'c3', 'c4', 'd', 'e']);
    page.laidOut();
    expect(line.getBoundingClientRect().top).toBe(before);
    expect(page.box.scrollTop).toBe(450);
  });

  test('does not drift by the parts of a pixel a browser does not scroll by', () => {
    const page = pageOf(['a', 'b', 'c'], { tall: 100.3 });
    let at = 0;
    Object.defineProperty(page.box, 'scrollTop', {
      get: () => at,
      set: (to: number) => {
        at = Math.floor(to);
      },
    });
    page.scroll(120);
    const line = focus(page, 'c');
    const before = line.getBoundingClientRect().top;
    const above = ['a'];
    for (let n = 1; n <= 12; n += 1) {
      above.push(`new ${String(n)}`);
      page.draw([...above, 'b', 'c']);
      page.laidOut();
    }
    expect(Math.abs(line.getBoundingClientRect().top - before)).toBeLessThan(1);
  });

  test('is held at the very top too', () => {
    const page = pageOf(['a', 'b', 'c']);
    page.scroll(0);
    const line = focus(page, 'b');
    page.draw(['new', 'a', 'b', 'c']);
    page.laidOut();
    expect(line.getBoundingClientRect().top).toBe(LINE);
  });

  test('left by a jump, does not pull the page after it when a line comes in the same moment', () => {
    const page = pageOf(['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j']);
    page.scroll(700);
    focus(page, 'j');
    // The box has moved, its scroll event has not come, and a line comes between the new place and the old one.
    page.box.scrollTop = 100;
    page.draw(['a', 'b', 'c', 'd', 'e', 'f', 'f2', 'g', 'h', 'i', 'j']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(100);
  });

  test('scrolled out of view by the person, no longer decides', () => {
    const page = pageOf(['a', 'b', 'c', 'd', 'e', 'f']);
    page.scroll(0);
    focus(page, 'a');
    page.scroll(250);
    page.draw(['a', 'b', 'c', 'c2', 'd', 'e', 'f']);
    page.laidOut();
    expect(page.box.scrollTop).toBe(250);
  });
});
