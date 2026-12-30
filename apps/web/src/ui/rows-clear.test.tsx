/** The row the keyboard is on, out from under the toasts and the bar: how far it is scrolled, and the room it is given. */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, render } from '@testing-library/react';
import { installDom } from '../testing/dom';
import { SCROLLS_ROWS, useRowsClear } from './rows-clear';
import { aToast, barAtFoot } from './window-foot';

installDom();

const HEIGHT = 900;
const ROW = 40;
/** The list from 100 to the foot, with 60 of scrolling left under its last row. */
const LIST = { top: 100, height: HEIGHT - 100, scrolls: 60 };
/** The padding the style sheet gives it. */
const OWN = 16;

const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');

beforeEach(() => {
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: HEIGHT,
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get(this: HTMLElement): number {
      return Number(this.dataset['top']);
    },
  });
});
afterEach(() => {
  Reflect.deleteProperty(document.documentElement, 'clientHeight');
  if (offsetTop !== undefined) Object.defineProperty(HTMLElement.prototype, 'offsetTop', offsetTop);
});

const styles = document.createElement('style');
styles.textContent = `[data-list] { padding-bottom: ${String(OWN)}px }`;
document.head.append(styles);

const fixed = { position: 'fixed' } as const;
const Page = ({
  toast,
  bar,
  cards = false,
}: {
  readonly toast?: number;
  readonly bar?: number;
  /** The rows are the Board's cards, which glide into sight. */
  readonly cards?: boolean;
}): React.JSX.Element => {
  useRowsClear(toast, bar);
  return (
    <>
      <div {...SCROLLS_ROWS} data-list="">
        {[300, 700, 860, 940].map((top) => (
          <div
            key={top}
            tabIndex={-1}
            data-item-id={String(top)}
            data-board-card={cards ? '' : undefined}
          />
        ))}
      </div>
      {toast === undefined ? null : <div {...aToast(1)} data-top={toast} style={fixed} />}
      {bar === undefined ? null : <div ref={barAtFoot} data-top={bar} style={fixed} />}
    </>
  );
};

/** The task after this one: what a focus asked for has read where things stand. */
const nextTask = (): Promise<void> =>
  act(
    () =>
      new Promise<void>((resolve) => {
        setTimeout(resolve);
      }),
  );
/** The frames asked for, drawn when a test says so: none comes between two of its steps by itself. */
const frames = new Map<number, FrameRequestCallback>();
let lastFrame = 0;
const { requestAnimationFrame: ownRequest, cancelAnimationFrame: ownCancel } = globalThis;
beforeEach(() => {
  globalThis.requestAnimationFrame = (draw): number => {
    lastFrame += 1;
    frames.set(lastFrame, draw);
    return lastFrame;
  };
  globalThis.cancelAnimationFrame = (asked): void => {
    frames.delete(asked);
  };
});
afterEach(() => {
  frames.clear();
  globalThis.requestAnimationFrame = ownRequest;
  globalThis.cancelAnimationFrame = ownCancel;
});
const nextFrame = (): void => {
  const due = [...frames.values()];
  frames.clear();
  act(() => {
    for (const draw of due) draw(0);
  });
};

const laidOut = (
  page: React.JSX.Element,
): {
  readonly list: HTMLElement;
  /** Puts the focus on a row, nothing answered yet. */
  readonly start: (top: number) => void;
  readonly focus: (top: number) => Promise<void>;
  readonly blur: () => void;
  readonly draw: (next: React.JSX.Element) => void;
  readonly unmount: () => void;
} => {
  const view = render(page);
  const list = view.container.querySelector<HTMLElement>('[data-list]');
  if (list === null) throw new Error('no list');
  const room = (): number => (Number.parseFloat(list.style.paddingBottom) || OWN) - OWN;
  list.getBoundingClientRect = (): DOMRect => new DOMRect(0, LIST.top, 800, list.clientHeight);
  // Padding taller than the box makes the box the taller.
  Object.defineProperty(list, 'clientHeight', { get: () => Math.max(LIST.height, OWN + room()) });
  Object.defineProperty(list, 'scrollHeight', {
    get: () => LIST.height + LIST.scrolls + room(),
  });
  list.scrollTo = ((to: ScrollToOptions): void => {
    list.scrollTop = Math.min(to.top ?? 0, LIST.scrolls + room());
  }) as typeof list.scrollTo;
  for (const row of list.querySelectorAll<HTMLElement>('[data-item-id]'))
    row.getBoundingClientRect = (): DOMRect =>
      new DOMRect(0, Number(row.dataset['itemId']) - list.scrollTop, 800, ROW);
  const start = (top: number): void => {
    act(() => {
      list.querySelector<HTMLElement>(`[data-item-id="${String(top)}"]`)?.focus();
    });
  };
  return {
    list,
    start,
    focus: async (top): Promise<void> => {
      start(top);
      await nextTask();
      nextFrame();
    },
    blur: (): void => {
      act(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
    },
    draw: (next): void => {
      view.rerender(next);
      nextFrame();
    },
    unmount: view.unmount,
  };
};

describe('the row the keyboard is on', () => {
  test('is scrolled up from under the toasts, clear of them by 8, and one above them moves nothing', async () => {
    const page = laidOut(<Page toast={700} />);
    await page.focus(300);
    expect(page.list.scrollTop).toBe(0);
    await page.focus(700);
    // 48 of the 60 there are: its foot at 692, and no room was made for it.
    expect(page.list.scrollTop).toBe(48);
    expect(page.list.style.paddingBottom).toBe('');
    page.unmount();
  });

  test('with nothing left to scroll by it is given the room, for as long as they stand', async () => {
    const page = laidOut(<Page toast={700} />);
    await page.focus(860);
    expect(page.list.scrollTop).toBe(208);
    // 148 over its own.
    expect(page.list.style.paddingBottom).toBe('164px');
    page.draw(<Page />);
    expect(page.list.style.paddingBottom).toBe('');
    page.unmount();
  });

  test('is brought out from under a bar that comes over it', async () => {
    const page = laidOut(<Page />);
    await page.focus(860);
    expect(page.list.scrollTop).toBe(0);
    page.draw(<Page bar={828} />);
    expect(page.list.scrollTop).toBe(80);
    page.unmount();
  });

  test('scrolled out of sight by hand, it is not brought back for a toast', async () => {
    const page = laidOut(<Page />);
    page.list.scrollTop = LIST.scrolls;
    await page.focus(940);
    // Back up the list, the row now under its foot.
    page.list.scrollTop = 0;
    page.draw(<Page toast={700} />);
    expect(page.list.scrollTop).toBe(0);
    page.unmount();
  });

  test('scrolled out of sight in the frame that answers the focus, it is not brought back (#2990)', async () => {
    const page = laidOut(<Page toast={700} />);
    // Once with no room given yet, once with the room it was given still there.
    for (const room of ['', '244px']) {
      page.list.scrollTop = LIST.scrolls;
      const focused = page.focus(940);
      page.list.scrollTop = 0;
      await focused;
      expect(page.list.scrollTop).toBe(0);
      expect(page.list.style.paddingBottom).toBe(room);
      page.blur();
      page.list.scrollTop = LIST.scrolls;
      await page.focus(940);
      expect(page.list.scrollTop).toBe(288);
      page.blur();
    }
    page.unmount();
  });

  test('scrolled a little by hand before that frame, it stays under the toast it is under (#2990)', async () => {
    const page = laidOut(<Page toast={700} />);
    page.start(700);
    await nextTask();
    page.list.scrollTop = 10;
    nextFrame();
    expect(page.list.scrollTop).toBe(10);
    page.unmount();
  });

  test('what the view scrolls as it moves the focus is not the person’s, and a key held down ends clear', async () => {
    const page = laidOut(<Page toast={700} />);
    for (const top of [300, 700, 860, 940]) {
      page.start(top);
      // The view's own, after the focus is told: the row whole in the list.
      page.list.scrollTop = Math.max(page.list.scrollTop, top + ROW - HEIGHT);
      await nextTask();
    }
    nextFrame();
    expect(page.list.scrollTop).toBe(288);
    page.unmount();
  });

  test('a toast that comes as the focus is answered does not undo a scroll by hand (#2990)', async () => {
    const page = laidOut(<Page toast={860} />);
    page.start(700);
    await nextTask();
    page.list.scrollTop = 10;
    page.draw(<Page toast={700} />);
    expect(page.list.scrollTop).toBe(10);
    page.unmount();
  });

  test('a card still gliding into sight is met on its way; one scrolled further off is left (#2990)', async () => {
    const page = laidOut(<Page toast={700} cards />);
    // 10 under the list's foot as it takes the focus, and 40 by the next frame.
    page.list.scrollTop = 30;
    page.start(940);
    await nextTask();
    page.list.scrollTop = 0;
    nextFrame();
    expect(page.list.scrollTop).toBe(0);
    page.blur();
    page.start(940);
    await nextTask();
    // Its glide has begun.
    page.list.scrollTop = 4;
    nextFrame();
    expect(page.list.scrollTop).toBe(288);
    page.unmount();
  });
});
