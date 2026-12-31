/**
 * The chosen rows' bar and the toasts over it (D-449, r3 M2): a desk's bar floats at the foot of its list, which ends above the
 * page's foot when the list is short, so the toasts stand over where the bar really is; a phone's sheet is placed
 * in the window itself, and they stand over that too (D-490). At a desk what its list has no room for is in "⋯" (#2520).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, render, waitFor, within } from '@testing-library/react';
import { lengthPx } from '@purlay/tokens';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { TooltipProvider } from '../../../ui/tooltip';
import { barRoom, type BarRoom } from '../testing/bar-room';
import type { BarAction } from './selection-actions';
import { NarrowPortContext, type NarrowPort } from '../../shell/narrow';
import { SelectionBar } from './selection-bar';
import type { BarFailure, BarWait } from './selection-said';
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

/** Room for the count, Status, “⋯” and Clear, to the pixel. */
const ROOM_FOR_STATUS = 16 + 80 + 100 + 30 + 10 + 30;

const pageWidth = (width: number): void => {
  Object.defineProperty(document.documentElement, 'clientWidth', {
    configurable: true,
    value: width,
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
  /** Opens or closes the item panel. */
  readonly panel: (isOpen: boolean) => void;
}

const STATUS: BarAction = {
  kind: 'press',
  id: 'status',
  label: 'Status',
  glyph: 'task',
  keeps: true,
  onPress: () => undefined,
};

const windowOf =
  (matches: boolean): NarrowPort =>
  () => ({
    matches,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  });
const DESK_WINDOW = windowOf(false);

const CHANGING: BarWait = { count: 2, words: 'projects.bulk.changing' };

const mount = async (
  bar: {
    readonly onClear?: () => void;
    readonly failure?: BarFailure;
    readonly waiting?: BarWait;
    readonly actions?: readonly BarAction[];
    readonly port?: NarrowPort;
  } = {},
): Promise<Mounted> => {
  const drawn = (beside: boolean): React.JSX.Element => (
    <I18nProvider
      ports={{
        storage: memoryStorage(),
        languages: ['en'],
        load: () => Promise.resolve(en),
        target: { setAttribute: () => undefined },
      }}
    >
      <NarrowPortContext.Provider value={bar.port ?? DESK_WINDOW}>
        <TooltipProvider>
          <WorkToaster />
          <div data-list-box="">
            <SelectionBar
              count={2}
              label="Selected items"
              onClear={bar.onClear ?? ((): undefined => undefined)}
              failure={bar.failure ?? null}
              waiting={bar.waiting ?? null}
              beside={beside}
              actions={bar.actions ?? [STATUS]}
            />
          </div>
        </TooltipProvider>
      </NarrowPortContext.Provider>
    </I18nProvider>
  );
  const view = render(drawn(false));
  await view.findByRole('toolbar', { name: 'Selected items' });
  const toasts = view.container.querySelector<HTMLElement>('[data-work-toasts]');
  if (toasts === null) throw new Error('no toasts stack');
  const panel = (isOpen: boolean): void => {
    view.rerender(drawn(isOpen));
  };
  return { toasts, view, panel };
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
        words: 'projects.bulk.failedLeft',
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

describe('the bar fits its list (#2520)', () => {
  /** Eight at each side, and 80 + 3 × 100 + 10 + 30: what the count, the three actions, the line and Clear need. */
  const ROOM_FOR_ALL = 436;
  let room: BarRoom | undefined;
  afterEach(() => {
    room?.restore();
    room = undefined;
  });

  /** Status, which stays, a priority menu chosen by a key too, and Delete; and what was done. */
  const threeActions = (): { readonly actions: readonly BarAction[]; readonly done: string[] } => {
    const done: string[] = [];
    return {
      done,
      actions: [
        STATUS,
        {
          kind: 'menu',
          id: 'priority',
          label: 'Priority',
          glyph: 'signal',
          entries: <span>High</span>,
          onKey: (key): boolean => {
            if (key !== '2') return false;
            done.push('high');
            return true;
          },
        },
        {
          kind: 'press',
          id: 'delete',
          label: 'Delete',
          glyph: 'trash',
          danger: true,
          onPress: (): void => {
            done.push('delete');
          },
        },
      ],
    };
  };
  const names = (view: Mounted['view']): (string | null)[] =>
    view
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);

  test('on a phone “⋯” and Clear draw no tip to lie over each other; at a desk the keys find one (#2772)', async () => {
    for (const phone of [false, true]) {
      const { view } = await mount({ port: windowOf(phone) });
      const clear = view.getByRole('button', { name: 'Clear selection' });
      act(() => {
        clear.focus();
      });
      if (phone) expect(view.queryByRole('tooltip')).toBeNull();
      else expect(await view.findByRole('tooltip')).toBeTruthy();
      view.unmount();
    }
  });

  test('with room for all nothing is in “⋯”; a pixel less, the last action goes in, and comes back with the room', async () => {
    room = barRoom(ROOM_FOR_ALL);
    const { view } = await mount({ actions: threeActions().actions });
    expect(names(view)).toEqual(['Status', 'Priority', 'Delete', 'Clear selection']);
    room.resize(ROOM_FOR_ALL - 1);
    expect(names(view)).toEqual(['Status', 'Priority', 'More', 'Clear selection']);
    room.resize(ROOM_FOR_STATUS);
    expect(names(view)).toEqual(['Status', 'More', 'Clear selection']);
    // As little as the open item panel leaves of a narrow list.
    room.resize(ROOM_FOR_STATUS - 1);
    expect(names(view)).toEqual(['More', 'Clear selection']);
    room.resize(ROOM_FOR_ALL);
    expect(names(view)).toEqual(['Status', 'Priority', 'Delete', 'Clear selection']);
  });

  test('the focus goes with a button into “⋯” and back out; a focus elsewhere is left alone', async () => {
    room = barRoom(ROOM_FOR_ALL);
    const { view } = await mount({ actions: threeActions().actions });
    act(() => {
      view.getByRole('button', { name: 'Delete' }).focus();
    });
    room.resize(ROOM_FOR_STATUS);
    expectFocusOn(view.getByRole('button', { name: 'More' }));
    room.resize(ROOM_FOR_ALL);
    expectFocusOn(view.getByRole('button', { name: 'Priority' }));
    act(() => {
      view.getByRole('button', { name: 'Clear selection' }).focus();
    });
    room.resize(ROOM_FOR_STATUS);
    expectFocusOn(view.getByRole('button', { name: 'Clear selection' }));
  });

  test('what could not be changed takes the count’s place where there is no room for both', async () => {
    const failure = {
      count: 1,
      words: 'projects.bulk.failedLeft',
      onRetry: (): void => undefined,
    } as const;
    room = barRoom(ROOM_FOR_ALL + 200);
    const { view } = await mount({ actions: threeActions().actions, failure });
    const count = view.getByRole('toolbar').querySelector('span');
    expect(count?.textContent).toBe('2 selected');
    expect(count?.classList.contains('hidden')).toBe(false);
    // Status, "⋯", what could not be changed, the line and Clear: 370, and 80 more for the count.
    room.resize(16 + 370);
    expect(names(view)).toEqual(['Status', 'More', 'Retry', 'Clear selection']);
    expect(count?.classList.contains('hidden')).toBe(true);
    room.resize(16 + 450);
    expect(count?.classList.contains('hidden')).toBe(false);
  });

  test('in “⋯” a menu is a submenu that keeps its keys, and Delete is done once the menu has gone', async () => {
    room = barRoom(120);
    const { actions, done } = threeActions();
    const { view } = await mount({ actions });
    const more = view.getByRole('button', { name: 'More' });
    more.focus();
    await person().keyboard('{Enter}');
    const menu = await view.findByRole('menu', { name: 'More' });
    // The toasts, which stand where it opens, go under it; it stays under the palette and every dialog.
    expect(menu.className).toContain('over-toasts');
    expect(menu.className).not.toContain('z-toast');
    act(() => {
      within(menu).getByRole('menuitem', { name: 'Priority' }).focus();
    });
    await person().keyboard('{ArrowRight}');
    const priorities = await view.findByRole('menu', { name: 'Priority' });
    // Another key does nothing; the menu's own key chooses, and closes it whole.
    fireEvent.keyDown(priorities, { key: '9' });
    expect(done).toEqual([]);
    fireEvent.keyDown(priorities, { key: '2' });
    expect(done).toEqual(['high']);
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });

    await person().click(more);
    await person().click(await view.findByRole('menuitem', { name: 'Delete' }));
    await waitFor(() => {
      expect(done).toEqual(['high', 'delete']);
    });
    expect(view.queryByRole('menu')).toBeNull();
    expectFocusOn(more);
  });

  test('a menu open as the list is resized gives the focus to its action, wherever that is now', async () => {
    room = barRoom(ROOM_FOR_ALL);
    const { view } = await mount({ actions: threeActions().actions });
    const open = async (name: string): Promise<void> => {
      view.getByRole('button', { name }).focus();
      await person().keyboard('{Enter}');
      await view.findByRole('menu', { name });
    };
    await open('Priority');
    room.resize(ROOM_FOR_STATUS);
    expect(view.queryByRole('menu')).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'More' }));
    await open('More');
    room.resize(ROOM_FOR_ALL);
    expect(view.queryByRole('menu')).toBeNull();
    expectFocusOn(view.getByRole('button', { name: 'Priority' }));
  });

  test('a submenu of “⋯” whose action goes back on the bar closes “⋯” with it, though “⋯” stays', async () => {
    room = barRoom(120);
    const { view } = await mount({ actions: threeActions().actions });
    view.getByRole('button', { name: 'More' }).focus();
    await person().keyboard('{Enter}');
    const menu = await view.findByRole('menu', { name: 'More' });
    act(() => {
      within(menu).getByRole('menuitem', { name: 'Priority' }).focus();
    });
    await person().keyboard('{ArrowRight}');
    await view.findByRole('menu', { name: 'Priority' });
    room.resize(ROOM_FOR_ALL - 1);
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });
    expect(names(view)).toEqual(['Status', 'Priority', 'More', 'Clear selection']);
    expect(view.getByRole('toolbar').contains(document.activeElement)).toBe(true);
  });

  test('while a change runs its actions say so and neither a menu nor “⋯” opens', async () => {
    room = barRoom(ROOM_FOR_ALL - 1);
    const { view } = await mount({ actions: threeActions().actions, waiting: CHANGING });
    for (const name of ['Priority', 'More']) {
      const button = view.getByRole('button', { name });
      expect(button.getAttribute('aria-disabled')).toBe('true');
      await person().click(button);
      expect(view.queryByRole('menu')).toBeNull();
    }
  });

  test('beside the open item panel it stands in the middle of what is left of its list, and back in the list’s without it', async () => {
    // The page's right end is the panel's, and leaves the list room for the count, Status, “⋯” and Clear.
    pageWidth(lengthPx['size-item-panel'] + ROOM_FOR_STATUS);
    room = barRoom(1000);
    const { view, panel } = await mount({ actions: threeActions().actions });
    const bar = view.getByRole('toolbar');
    panel(true);
    expect(bar.style.left).toBe(`${String(ROOM_FOR_STATUS / 2)}px`);
    expect(names(view)).toEqual(['Status', 'More', 'Clear selection']);
    expect(bar.className).toContain('z-sticky');
    panel(false);
    expect(bar.style.left).toBe('');
    expect(names(view)).toEqual(['Status', 'Priority', 'Delete', 'Clear selection']);
    expect(bar.className).toContain('z-popover');
  });

  test('where the panel leaves nothing of the list it stays as it was, under the panel', async () => {
    pageWidth(lengthPx['size-item-panel']);
    room = barRoom(1000);
    const { view, panel } = await mount({ actions: threeActions().actions });
    panel(true);
    expect(view.getByRole('toolbar').style.left).toBe('');
    expect(names(view)).toEqual(['Status', 'Priority', 'Delete', 'Clear selection']);
  });

  test('it does not come under the mouse that opened the panel: it goes beside it once the mouse has moved', async () => {
    pageWidth(lengthPx['size-item-panel'] + ROOM_FOR_STATUS);
    room = barRoom(1000);
    const { view, panel } = await mount({ actions: threeActions().actions });
    const bar = view.getByRole('toolbar');
    // With no layout, the strip the bar stands in is the page's first point.
    fireEvent.pointerDown(document.body, { clientX: 0, clientY: 0, pointerType: 'mouse' });
    panel(true);
    expect(bar.style.left).toBe('');
    fireEvent.pointerMove(document.body, { clientX: 5, clientY: 5, pointerType: 'mouse' });
    expect(bar.style.left).toBe(`${String(ROOM_FOR_STATUS / 2)}px`);
  });

  test('while a change runs a press does nothing, and it is drawn as waiting', async () => {
    room = barRoom(ROOM_FOR_ALL);
    const { actions, done } = threeActions();
    const { view } = await mount({ actions, waiting: CHANGING });
    await person().click(view.getByRole('button', { name: 'Delete' }));
    expect(done).toEqual([]);
    await waitFor(() => {
      expect(view.getByRole('toolbar').hasAttribute('data-waits')).toBe(true);
    });
  });

  test('what is said of a change on its way folds nothing: without the room for it the count stays, and a screen reader is told', async () => {
    room = barRoom(ROOM_FOR_ALL);
    const { view } = await mount({ actions: threeActions().actions, waiting: CHANGING });
    const bar = view.getByRole('toolbar');
    const drawn = (): string | null | undefined => bar.querySelector('span')?.textContent;
    await waitFor(() => {
      expect(within(bar).getByRole('status').textContent).toBe('Changing 2 items…');
    });
    expect(drawn()).toBe('2 selected');
    expect(names(view)).toEqual(['Status', 'Priority', 'Delete', 'Clear selection']);
    room.resize(ROOM_FOR_ALL + 60);
    expect(drawn()).toBe('Changing 2 items…');
  });

  test('a change on its way is said in the place of what could not be changed, beside a Retry that waits', async () => {
    room = barRoom(ROOM_FOR_ALL + 200);
    let retried = 0;
    const failure = {
      count: 2,
      words: 'projects.bulk.failedLeft',
      onRetry: (): void => {
        retried += 1;
      },
    } as const;
    const { view } = await mount({
      actions: threeActions().actions,
      failure,
      waiting: CHANGING,
    });
    const retry = view.getByRole('button', { name: 'Retry' });
    await waitFor(() => {
      expect(retry.parentElement?.textContent).toBe('Changing 2 items…Retry');
    });
    expect(retry.getAttribute('aria-disabled')).toBe('true');
    await person().click(retry);
    expect(retried).toBe(0);
  });

  test('in the least room a number stands for the words, which head “⋯”, Retry under them', async () => {
    room = barRoom(120);
    let retried = 0;
    const failure = {
      count: 1,
      words: 'projects.bulk.failedLeft',
      onRetry: (): void => {
        retried += 1;
      },
    } as const;
    const plain = await mount({ actions: threeActions().actions });
    const bar = plain.view.getByRole('toolbar');
    expect(bar.querySelector('span:nth-of-type(2)')?.textContent).toBe('2');
    await person().click(plain.view.getByRole('button', { name: 'More' }));
    expect((await plain.view.findByRole('menu', { name: 'More' })).textContent).toStartWith(
      '2 selected',
    );
    plain.view.unmount();

    const { view } = await mount({ actions: threeActions().actions, failure });
    const more = view.getByRole('button', { name: 'More' });
    await person().click(more);
    const menu = await view.findByRole('menu', { name: 'More' });
    expect(menu.textContent).toStartWith('1 could not be changed');
    await person().click(within(menu).getByRole('menuitem', { name: 'Retry' }));
    await waitFor(() => {
      expect(retried).toBe(1);
    });
    expectFocusOn(more);
  });

  test('the focus on Retry goes to “⋯” as the list leaves it no room', async () => {
    room = barRoom(ROOM_FOR_ALL + 200);
    const failure = {
      count: 1,
      words: 'projects.bulk.failedLeft',
      onRetry: (): void => undefined,
    } as const;
    const { view } = await mount({ actions: threeActions().actions, failure });
    act(() => {
      view.getByRole('button', { name: 'Retry' }).focus();
    });
    room.resize(120);
    expect(names(view)).toEqual(['More', 'Clear selection']);
    expectFocusOn(view.getByRole('button', { name: 'More' }));
  });
});
