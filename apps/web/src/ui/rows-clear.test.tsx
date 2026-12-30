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
}: {
  readonly toast?: number;
  readonly bar?: number;
}): React.JSX.Element => {
  useRowsClear(toast, bar);
  return (
    <>
      <div {...SCROLLS_ROWS} data-list="">
        {[300, 700, 860, 940].map((top) => (
          <div key={top} tabIndex={-1} data-item-id={String(top)} />
        ))}
      </div>
      {toast === undefined ? null : <div {...aToast(1)} data-top={toast} style={fixed} />}
      {bar === undefined ? null : <div ref={barAtFoot} data-top={bar} style={fixed} />}
    </>
  );
};

const nextFrame = (): Promise<void> =>
  act(
    () =>
      new Promise<void>((resolve) => {
        requestAnimationFrame(() => {
          resolve();
        });
      }),
  );

const laidOut = (
  page: React.JSX.Element,
): {
  readonly list: HTMLElement;
  readonly focus: (top: number) => Promise<void>;
  readonly draw: (next: React.JSX.Element) => Promise<void>;
  readonly unmount: () => void;
} => {
  const view = render(page);
  const list = view.container.querySelector<HTMLElement>('[data-list]');
  if (list === null) throw new Error('no list');
  const room = (): number => (Number.parseFloat(list.style.paddingBottom) || OWN) - OWN;
  list.getBoundingClientRect = (): DOMRect => new DOMRect(0, LIST.top, 800, LIST.height);
  Object.defineProperty(list, 'clientHeight', { value: LIST.height });
  Object.defineProperty(list, 'scrollHeight', {
    get: () => LIST.height + LIST.scrolls + room(),
  });
  list.scrollTo = ((to: ScrollToOptions): void => {
    list.scrollTop = Math.min(to.top ?? 0, LIST.scrolls + room());
  }) as typeof list.scrollTo;
  for (const row of list.querySelectorAll<HTMLElement>('[data-item-id]'))
    row.getBoundingClientRect = (): DOMRect =>
      new DOMRect(0, Number(row.dataset['itemId']) - list.scrollTop, 800, ROW);
  return {
    list,
    focus: async (top): Promise<void> => {
      act(() => {
        list.querySelector<HTMLElement>(`[data-item-id="${String(top)}"]`)?.focus();
      });
      await nextFrame();
    },
    draw: async (next): Promise<void> => {
      view.rerender(next);
      await nextFrame();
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
    await page.draw(<Page />);
    expect(page.list.style.paddingBottom).toBe('');
    page.unmount();
  });

  test('is brought out from under a bar that comes over it', async () => {
    const page = laidOut(<Page />);
    await page.focus(860);
    expect(page.list.scrollTop).toBe(0);
    await page.draw(<Page bar={828} />);
    expect(page.list.scrollTop).toBe(80);
    page.unmount();
  });

  test('scrolled out of sight by hand, it is not brought back for a toast', async () => {
    const page = laidOut(<Page />);
    page.list.scrollTop = LIST.scrolls;
    await page.focus(940);
    // Back up the list, the row now under its foot.
    page.list.scrollTop = 0;
    await page.draw(<Page toast={700} />);
    expect(page.list.scrollTop).toBe(0);
    page.unmount();
  });
});
