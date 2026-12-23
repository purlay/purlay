/**
 * The chosen rows' bar and the toasts over it (D-449, r3 M2): a desk's bar floats at the foot of its list, which ends above the
 * page's foot when the list is short, so the toasts stand over where the bar really is; a phone's sheet is placed
 * in the window itself, and they stand over that too (D-490).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render } from '@testing-library/react';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { TooltipProvider } from '../../../ui/tooltip';
import { SelectionBar, type BarFailure } from './selection-bar';
import { WorkToaster } from './work-toast';

installDom();

const BOX_TOP = 100;
/** Where the bar's top is in its list's box: lower as the list grows. */
let barTopInBox = 300;

const offsetParent = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetParent');
const offsetTop = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetTop');
const boundingRect = Object.getOwnPropertyDescriptor(Element.prototype, 'getBoundingClientRect');

/** Lays the bar out in its list's box, as a browser would at a desk, or as a phone's sheet with no box. */
const layOut = (sheet: boolean): void => {
  Object.defineProperty(HTMLElement.prototype, 'offsetParent', {
    configurable: true,
    get(this: HTMLElement): Element | null {
      return sheet ? null : this.closest('[data-list-box]');
    },
  });
  Object.defineProperty(HTMLElement.prototype, 'offsetTop', {
    configurable: true,
    get: (): number => barTopInBox,
  });
  Object.defineProperty(Element.prototype, 'getBoundingClientRect', {
    configurable: true,
    value: (): DOMRect => DOMRect.fromRect({ x: 0, y: BOX_TOP, width: 800, height: 400 }),
  });
};

const setWindowHeight = (height: number): void => {
  Object.defineProperty(document.documentElement, 'clientHeight', {
    configurable: true,
    value: height,
  });
};

afterEach(() => {
  for (const [target, name, descriptor] of [
    [HTMLElement.prototype, 'offsetParent', offsetParent],
    [HTMLElement.prototype, 'offsetTop', offsetTop],
    [Element.prototype, 'getBoundingClientRect', boundingRect],
  ] as const)
    if (descriptor !== undefined) Object.defineProperty(target, name, descriptor);
  Reflect.deleteProperty(document.documentElement, 'clientHeight');
  barTopInBox = 300;
});

interface Mounted {
  readonly toasts: HTMLElement;
  readonly view: ReturnType<typeof render>;
}

const mount = async (
  bar: { readonly onClear?: () => void; readonly failure?: BarFailure } = {},
): Promise<Mounted> => {
  const view = render(
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <TooltipProvider>
        <WorkToaster />
        <div data-list-box="">
          <SelectionBar
            count={2}
            label="Selected items"
            onClear={bar.onClear ?? ((): undefined => undefined)}
            failure={bar.failure ?? null}
          >
            <button type="button">Status</button>
          </SelectionBar>
        </div>
      </TooltipProvider>
    </I18nProvider>,
  );
  await view.findByRole('toolbar', { name: 'Selected items' });
  const toasts = view.container.querySelector<HTMLElement>('[data-work-toasts]');
  if (toasts === null) throw new Error('no toasts stack');
  return { toasts, view };
};

describe('the chosen rows’ bar', () => {
  test('at a desk the toasts stand 8 over the bar’s top where its list puts it, and follow it as the window changes', async () => {
    layOut(false);
    setWindowHeight(900);
    const { toasts } = await mount();
    // The bar's top is 100 + 300 from the window's top, 500 above its foot.
    expect(toasts.style.getPropertyValue('--toasts-foot')).toBe('calc(var(--space-2) + 500px)');
    setWindowHeight(1000);
    act(() => {
      window.dispatchEvent(new Event('resize'));
    });
    expect(toasts.style.getPropertyValue('--toasts-foot')).toBe('calc(var(--space-2) + 600px)');
  });

  test('the toasts follow the bar as something over it is scrolled (#1875)', async () => {
    layOut(false);
    setWindowHeight(900);
    const { toasts, view } = await mount();
    const box = view.container.querySelector('[data-list-box]');
    if (box === null) throw new Error('no list box');
    // Scrolled 100 up the window: the bar stands 100 higher above the foot. A scroll does not bubble.
    barTopInBox = 200;
    act(() => {
      box.dispatchEvent(new Event('scroll'));
    });
    expect(toasts.style.getPropertyValue('--toasts-foot')).toBe('calc(var(--space-2) + 600px)');
  });

  test('the toasts follow the bar down as its list grows under the same window', async () => {
    const real = globalThis.ResizeObserver;
    const reports: (() => void)[] = [];
    const observed: Element[] = [];
    globalThis.ResizeObserver = class {
      constructor(callback: () => void) {
        reports.push(callback);
      }
      observe = (target: Element): undefined => {
        observed.push(target);
      };
      unobserve = (): undefined => undefined;
      disconnect = (): undefined => undefined;
    } as unknown as typeof ResizeObserver;
    try {
      layOut(false);
      setWindowHeight(900);
      const { toasts, view } = await mount();
      const box = view.container.querySelector('[data-list-box]');
      if (box === null) throw new Error('no list box');
      expect(observed).toContain(box);
      // A row added: the bar is 100 lower in its box, 400 above the window's foot.
      barTopInBox = 400;
      act(() => {
        for (const report of reports) report();
      });
      expect(toasts.style.getPropertyValue('--toasts-foot')).toBe('calc(var(--space-2) + 400px)');
    } finally {
      globalThis.ResizeObserver = real;
    }
  });

  test('as a phone’s sheet it is placed in the window itself: the toasts stand 8 over it (#2433)', async () => {
    const fixed = document.head.appendChild(document.createElement('style'));
    fixed.textContent = '[data-selection-bar] { position: fixed }';
    try {
      layOut(true);
      setWindowHeight(844);
      barTopInBox = 732;
      const { toasts } = await mount();
      expect(toasts.style.getPropertyValue('--toasts-foot-narrow')).toBe(
        'calc(var(--space-2) + 112px)',
      );
    } finally {
      fixed.remove();
    }
  });

  test('on a page that scrolls it is scrolled into the window; a page that clips is left where it is', async () => {
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollIntoView');
    const shown: string[] = [];
    Object.defineProperty(Element.prototype, 'scrollIntoView', {
      configurable: true,
      value(this: Element): void {
        shown.push(this.getAttribute('role') ?? '');
      },
    });
    try {
      layOut(false);
      (await mount()).view.unmount();
      expect(shown).toEqual([]);
      document.body.setAttribute('data-page-scrolls', '');
      await mount();
      expect(shown).toEqual(['toolbar']);
    } finally {
      document.body.removeAttribute('data-page-scrolls');
      if (real === undefined) Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
      else Object.defineProperty(Element.prototype, 'scrollIntoView', real);
    }
  });

  test('Escape lets the chosen rows go, and what could not be changed is said with Retry', async () => {
    layOut(false);
    let cleared = 0;
    let retried = 0;
    const { view } = await mount({
      onClear: () => {
        cleared += 1;
      },
      failure: {
        count: 1,
        onRetry: () => {
          retried += 1;
        },
      },
    });
    const bar = view.getByRole('toolbar', { name: 'Selected items' });
    fireEvent.keyDown(bar, { key: 'Escape' });
    expect(cleared).toBe(1);
    expect(bar.textContent).toContain('1');
    fireEvent.click(view.getByRole('button', { name: 'Retry' }));
    expect(retried).toBe(1);
  });
});
