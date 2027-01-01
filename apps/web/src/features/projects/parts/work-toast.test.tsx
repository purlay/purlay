/**
 * The Projects toast (approved design, 2026-11-30): bottom centre and apart from chat's, its glyph or face, its words, a
 * quieter line and one action; an error said at once; at most three, the oldest not being read sinking away when a fourth comes.
 */
import { afterEach, describe, expect, jest, mock, test } from 'bun:test';
import { act, fireEvent, render, within } from '@testing-library/react';
import { keys } from '../../../data/keys';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider, type I18nPorts } from '../../../i18n/i18n-provider';
import { settle } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { aSession, aSignedInApi } from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { expectFocusOn } from '../../../testing/focus';
import { COVERED_AT_MOST_MS, OVER_TOASTS } from '../../../ui/over-toasts';
import { ToastProvider, Toaster } from '../../../ui/toast';
import { TooltipProvider } from '../../../ui/tooltip';
import { SessionGate } from '../../session/session';
import { ApiError } from '../../../data/errors';
import { useWorkToast, WorkToaster, type WorkToast } from './work-toast';

installDom();

const ports: I18nPorts = {
  storage: memoryStorage(),
  languages: ['en'],
  load: () => Promise.resolve(en),
  target: { setAttribute: () => undefined },
};
const English = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
  <I18nProvider ports={ports}>
    <TooltipProvider>{children}</TooltipProvider>
  </I18nProvider>
);
/** Lets the words arrive, before which nothing is drawn. */
const worded = (): Promise<void> => act(() => Promise.resolve());

const mount = async (
  hoverHoldMs?: number,
): Promise<{ readonly container: HTMLElement; readonly toast: () => WorkToast }> => {
  let toast: WorkToast | null = null;
  const Grab = (): null => {
    toast = useWorkToast();
    return null;
  };
  const { container } = render(
    <English>
      <ToastProvider>
        <Grab />
        <Toaster dismissLabel="Dismiss" />
        <WorkToaster {...(hoverHoldMs === undefined ? {} : { hoverHoldMs })} />
      </ToastProvider>
    </English>,
  );
  await worded();
  return {
    container,
    toast: (): WorkToast => {
      if (toast === null) throw new Error('not mounted');
      return toast;
    },
  };
};

const stack = (container: HTMLElement): Element[] => [
  ...(container.querySelector('[data-work-toasts]')?.children ?? []),
];

describe('the Projects toast', () => {
  test('a low narrow window keeps the one that is drawn; an Undo waits unsaid, is not gone, and an error is said at once', async () => {
    const root = document.documentElement;
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: 360 });
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 150 });
    try {
      const { container, toast } = await mount();
      const gone = mock(() => undefined);
      const ids: number[] = [];
      act(() => {
        ids.push(
          toast().show({ message: 'First', actionLabel: 'Undo', onAction: () => undefined }),
        );
      });
      const button = stack(container)[0]?.querySelector('button');
      act(() => {
        button?.focus();
        const id = toast().show({
          message: 'Deleted',
          actionLabel: 'Undo',
          onAction: () => undefined,
        });
        ids.push(id);
        toast().whenGone(id, gone);
        for (const n of [3, 4, 5, 6]) ids.push(toast().show({ message: `Toast ${String(n)}` }));
      });
      expect(stack(container)).toHaveLength(1);
      expectFocusOn(button ?? null);
      expect(gone).not.toHaveBeenCalled();
      act(() => {
        ids.push(toast().show({ tone: 'error', message: 'Refused' }));
      });
      expect(container.querySelector('[role="alert"]')?.textContent).toBe('Refused');
      act(() => {
        toast().dismiss(ids[0] ?? 0);
      });
      expect(gone).not.toHaveBeenCalled();
      act(() => {
        for (const id of ids) toast().dismiss(id);
      });
      expect(gone).toHaveBeenCalledTimes(1);
    } finally {
      Reflect.deleteProperty(root, 'clientWidth');
      Reflect.deleteProperty(root, 'clientHeight');
    }
  });

  test('on a narrow window a group shares one card: Next goes round it, what arrives waits its turn, and each is closed by itself', async () => {
    const root = document.documentElement;
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: 390 });
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 844 });
    try {
      const { container, toast } = await mount();
      const used: string[] = [];
      const offered: number[] = [];
      const offer = (words: string, group = 'one'): void => {
        offered.push(
          toast().show({
            message: words,
            group,
            closeLabel: 'Close',
            actionLabel: 'Use mine',
            onAction: () => used.push(words),
          }),
        );
      };
      const words = (): (string | null)[] =>
        stack(container)
          .filter((card) => !card.classList.contains('animate-work-toast-out'))
          .map((card) => card.querySelector('span')?.textContent ?? null);
      const press = (name: string | RegExp): void => {
        fireEvent.click(within(container).getByRole('button', { name }));
      };
      act(() => {
        offer('First');
      });
      expect(within(container).queryByRole('button', { name: /^Next/ })).toBeNull();
      act(() => {
        offer('Second');
        offer('Third');
        // Another group has a card of its own, though three of the first are waiting for the person.
        offer('Elsewhere', 'two');
      });
      expect(words()).toEqual(['First', 'Elsewhere']);
      press('Next (1 of 3)');
      expect(words()).toEqual(['Second', 'Elsewhere']);
      act(() => {
        offer('Fourth');
      });
      expect(words()).toEqual(['Second', 'Elsewhere']);
      const card = stack(container)[0];
      press('Next (2 of 4)');
      // The card is the same one, so a focus on Next stays.
      expect(stack(container)[0]).toBe(card);
      fireEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Use mine' }));
      expect(used).toEqual(['Third']);
      expect(words()).toEqual(['First', 'Elsewhere']);
      press('Next (1 of 3)');
      fireEvent.click(within(card as HTMLElement).getByRole('button', { name: 'Close' }));
      expect(words()).toEqual(['First', 'Elsewhere']);
      expect(within(container).getByRole('button', { name: 'Next (1 of 2)' })).toBeDefined();
      // A desk's window draws each, in the order they were said.
      Object.defineProperty(root, 'clientWidth', { configurable: true, value: 1440 });
      act(() => {
        window.dispatchEvent(new Event('resize'));
      });
      expect(words()).toEqual(['First', 'Elsewhere', 'Fourth']);
      expect(within(container).queryByRole('button', { name: /^Next/ })).toBeNull();
      // The store outlives the test.
      act(() => {
        for (const id of offered) toast().dismiss(id);
      });
    } finally {
      Reflect.deleteProperty(root, 'clientWidth');
      Reflect.deleteProperty(root, 'clientHeight');
    }
  });

  test('an error said again is new words in the same toast, so it is heard again, and keeps the focus on it', async () => {
    const { container, toast } = await mount();
    const offline = { message: 'Check your connection.', tone: 'error' } as const;
    act(() => {
      toast().show(offline);
    });
    const [only] = stack(container);
    const words = (): Element | null | undefined => only?.querySelector('span:not([aria-hidden])');
    const before = words();
    const button = document.createElement('button');
    only?.append(button);
    let id = 0;
    act(() => {
      button.focus();
      id = toast().show(offline);
    });
    expect(stack(container)).toHaveLength(1);
    expect(stack(container)[0]).toBe(only);
    expect(words()?.textContent).toBe(offline.message);
    expect(words()).not.toBe(before);
    expectFocusOn(button);
    // The store outlives the test.
    act(() => {
      toast().dismiss(id);
    });
  });

  test('the line of items left out never breaks inside an item’s key (#2749)', async () => {
    const { container, toast } = await mount();
    let id = 0;
    act(() => {
      id = toast().show({ message: 'Nothing changed', detail: 'Not changed: IAS-27 and ŞUBE-3.' });
    });
    const [only] = stack(container);
    const whole = [...(only?.querySelectorAll('.whitespace-nowrap') ?? [])];
    expect(whole.map((each) => each.textContent)).toEqual(['IAS-27', 'ŞUBE-3']);
    expect(only?.textContent).toBe('Nothing changedNot changed: IAS-27 and ŞUBE-3.');
    // The store outlives the test.
    act(() => {
      toast().dismiss(id);
    });
  });

  test('names Ctrl+Z on the Undo of the newest change alone, and not on another action', async () => {
    const { container, toast } = await mount();
    const ids: number[] = [];
    const keysSaid = (): (string | null)[] =>
      [...container.querySelectorAll('button')].map((each) =>
        each.getAttribute('aria-keyshortcuts'),
      );
    const says = (message: string, actionLabel: string): void => {
      act(() => {
        ids.push(toast().show({ message, actionLabel, onAction: () => undefined }));
      });
    };
    says('Moved', 'Undo');
    expect(keysSaid()).toEqual(['Control+Z']);
    says('Assigned', 'Undo');
    says('Made', 'Open');
    expect(keysSaid()).toEqual([null, 'Control+Z', null]);
    act(() => {
      for (const id of ids) toast().dismiss(id);
    });
  });

  test('stands apart from chat’s: a face, its words, a quieter line and one action', async () => {
    const { container, toast } = await mount();
    const useMine = mock(() => undefined);
    act(() => {
      toast().show({
        face: { name: 'Ayşe Kaya', username: 'ayse' },
        message: 'Ayşe Kaya changed the due date while you were editing.',
        detail: 'Showing her value, Nov 20.',
        actionLabel: 'Use mine',
        onAction: useMine,
      });
    });
    const [only] = stack(container);
    expect(only?.textContent).toBe(
      'Ayşe Kaya changed the due date while you were editing.Showing her value, Nov 20.Use mine',
    );
    expect(only?.firstElementChild?.getAttribute('aria-hidden')).toBe('true');
    expect(container.querySelector('[role="status"]')?.textContent).toBe('');
    fireEvent.click(only?.querySelector('button') ?? container);
    expect(useMine).toHaveBeenCalledTimes(1);
  });

  test('whenGone is called once the toast has gone, after its action, and at once for one already gone (G9.6 V2)', async () => {
    const { container, toast } = await mount();
    const order: string[] = [];
    let id = 0;
    act(() => {
      id = toast().show({
        message: 'View deleted',
        actionLabel: 'Undo',
        onAction: () => order.push('undo'),
      });
    });
    toast().whenGone(id, () => order.push('gone'));
    expect(order).toEqual([]);
    act(() => {
      fireEvent.click(stack(container)[0]?.querySelector('button') ?? container);
    });
    expect(order).toEqual(['undo', 'gone']);
    toast().whenGone(id, () => order.push('late'));
    expect(order).toEqual(['undo', 'gone', 'late']);
    act(() => {
      toast().dismiss(id);
    });
    expect(order).toEqual(['undo', 'gone', 'late']);
  });

  test('an error is said at once; a fourth takes the oldest away, which sinks before it is gone', async () => {
    const { container, toast } = await mount();
    act(() => {
      toast().show({ tone: 'error', message: 'Couldn’t save the status.' });
    });
    expect(container.querySelector('[role="alert"]')?.textContent).toContain('Couldn’t save');
    act(() => {
      for (const n of [2, 3, 4]) toast().show({ message: `Toast ${String(n)}` });
    });
    expect(stack(container)).toHaveLength(4);
    expect(stack(container)[0]?.className).toContain('animate-work-toast-out');
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    expect(stack(container).map((each) => each.textContent)).toEqual([
      'Toast 2',
      'Toast 3',
      'Toast 4',
    ]);
  });

  test('one that goes is never out of the page before it has sunk, and lets a press through as it sinks (#3167)', async () => {
    const { container, toast } = await mount();
    const ids: number[] = [];
    act(() => {
      for (const message of ['One', 'Two', 'Three']) ids.push(toast().show({ message }));
    });
    const drawn = (): (Element | null)[] =>
      ids.map((id) => container.querySelector(`[data-toast="${String(id)}"]`));
    const before = drawn();
    expect(before[1]?.classList.contains('pointer-events-auto')).toBe(true);
    act(() => {
      toast().dismiss(ids[1] ?? 0);
    });
    // The same elements: one put in again is said again, and for a moment it was not there.
    for (const [at, element] of drawn().entries()) expect(element === before[at]).toBe(true);
    // In its own place: to be drawn first it would be moved, or move the others and the focus in them.
    const order = stack(container).map((each) => Number(each.getAttribute('data-toast')));
    expect(order.slice(-3)).toEqual(ids);
    expect(before[1]?.classList.contains('animate-work-toast-out')).toBe(true);
    expect(before[1]?.classList.contains('pointer-events-none')).toBe(true);
    expect(before[1]?.classList.contains('pointer-events-auto')).toBe(false);
    act(() => {
      for (const id of ids) toast().dismiss(id);
    });
  });

  test('a toast dismissed and another shown at once: the first still sinks away and goes', async () => {
    const { container, toast } = await mount();
    let first = 0;
    act(() => {
      first = toast().show({ message: 'First' });
    });
    act(() => {
      toast().dismiss(first);
      toast().show({ message: 'Second' });
    });
    act(() => {
      toast().show({ message: 'Third' });
    });
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 200));
    });
    const texts = stack(container).map((each) => each.textContent);
    expect(texts).not.toContain('First');
    expect(texts.slice(-2)).toEqual(['Second', 'Third']);
  });

  test('stays while the pointer or the focus is on it, goes once both have left, and Escape closes it', async () => {
    const { container, toast } = await mount();
    const wait = async (ms: number): Promise<void> => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
      });
    };
    const shownWith = (words: string): Element | undefined =>
      stack(container).find(
        (each) => each.textContent === words && !each.className.includes('-out'),
      );
    act(() => {
      toast().show({ message: 'Hovered', glyph: 'check', durationMs: 60 });
    });
    const hovered = shownWith('Hovered');
    fireEvent.pointerEnter(hovered ?? container);
    await wait(150);
    expect(shownWith('Hovered')).toBeDefined();
    fireEvent.pointerLeave(hovered ?? container);
    await wait(150);
    expect(shownWith('Hovered')).toBeUndefined();

    act(() => {
      toast().show({
        message: 'Focused',
        actionLabel: 'Undo',
        onAction: () => undefined,
        durationMs: 60,
      });
    });
    const button = shownWith('FocusedUndo')?.querySelector('button');
    act(() => {
      button?.focus();
    });
    await wait(150);
    expect(shownWith('FocusedUndo')).toBeDefined();
    act(() => {
      button?.blur();
    });
    await wait(150);
    expect(shownWith('FocusedUndo')).toBeUndefined();

    act(() => {
      toast().show({ message: 'Closed by a key' });
    });
    fireEvent.keyDown(shownWith('Closed by a key') ?? container, { key: 'Escape' });
    expect(shownWith('Closed by a key')).toBeUndefined();
  });

  test('a pointer resting on it holds it a while, never for ever: a toast over the next control goes by itself (r3 M2)', async () => {
    const { container, toast } = await mount(200);
    const wait = async (ms: number): Promise<void> => {
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, ms));
      });
    };
    const shown = (): Element | undefined =>
      stack(container).find(
        (each) => each.textContent === 'Rested on' && !each.className.includes('-out'),
      );
    act(() => {
      toast().show({ message: 'Rested on', glyph: 'check', durationMs: 60 });
    });
    fireEvent.pointerEnter(shown() ?? container);
    await wait(150);
    expect(shown()).toBeDefined();
    // The pointer never leaves: past the hold, the toast's own time runs again.
    await wait(300);
    expect(shown()).toBeUndefined();
  });

  describe('with its own time', () => {
    afterEach(() => {
      jest.useRealTimers();
      document.querySelector(`.${OVER_TOASTS}`)?.remove();
    });
    const shownNow = (container: HTMLElement, words: string): boolean =>
      stack(container).some(
        (each) => each.textContent === words && !each.className.includes('-out'),
      );
    const tick = async (ms: number): Promise<void> => {
      await act(async () => {
        jest.advanceTimersByTime(ms);
        await Promise.resolve();
      });
    };

    test('a toast that offers an action outlasts a plain one, long enough to reach Undo, then goes by itself', async () => {
      jest.useFakeTimers();
      const { container, toast } = await mount();
      act(() => {
        toast().show({ message: 'Moved', actionLabel: 'Undo', onAction: () => undefined });
        toast().show({ message: 'Said' });
      });
      await tick(6_500);
      expect(shownNow(container, 'Said')).toBe(false);
      expect(shownNow(container, 'MovedUndo')).toBe(true);
      await tick(8_000);
      expect(shownNow(container, 'MovedUndo')).toBe(false);
    });

    test('under a menu that covers it a toast waits, and has its full time once the menu has gone (#2520)', async () => {
      jest.useFakeTimers();
      const { container, toast } = await mount();
      act(() => {
        toast().show({ message: 'Moved', actionLabel: 'Undo', onAction: () => undefined });
      });
      await tick(11_000);
      const menu = document.createElement('div');
      menu.className = OVER_TOASTS;
      document.body.append(menu);
      // What watches the page hears of it a moment after, before any time has passed.
      await tick(1);
      await tick(60_000);
      expect(shownNow(container, 'MovedUndo')).toBe(true);
      menu.remove();
      await tick(1);
      await tick(11_000);
      expect(shownNow(container, 'MovedUndo')).toBe(true);
      await tick(1_500);
      expect(shownNow(container, 'MovedUndo')).toBe(false);
    });

    test('under a row’s menu a toast waits too, and for no longer than a menu is read (#2749)', async () => {
      jest.useFakeTimers();
      const { container, toast } = await mount();
      act(() => {
        toast().show({ message: 'Moved', actionLabel: 'Undo', onAction: () => undefined });
      });
      const menu = document.createElement('div');
      menu.className = 'covers-toasts';
      document.body.append(menu);
      await tick(1);
      await tick(COVERED_AT_MOST_MS - 1_000);
      expect(shownNow(container, 'MovedUndo')).toBe(true);
      // Left open, it keeps no toast for ever: the clocks start again, and run their full time.
      await tick(1_000);
      expect(shownNow(container, 'MovedUndo')).toBe(true);
      await tick(15_000);
      expect(shownNow(container, 'MovedUndo')).toBe(false);
      menu.remove();
    });

    test('a toast with an action given a time of its own keeps it', async () => {
      jest.useFakeTimers();
      const { container, toast } = await mount();
      act(() => {
        toast().show({
          message: 'Brief',
          actionLabel: 'Undo',
          onAction: () => undefined,
          durationMs: 1_000,
        });
      });
      await tick(1_500);
      expect(shownNow(container, 'BriefUndo')).toBe(false);
    });

    test('one that waits stays until it is closed: no time, no focus come and gone and no later toast takes it away', async () => {
      jest.useFakeTimers();
      const { container, toast } = await mount();
      act(() => {
        toast().show({
          message: 'Theirs',
          actionLabel: 'Use mine',
          onAction: () => undefined,
          closeLabel: 'Close',
        });
      });
      const waiting = (): Element | undefined =>
        stack(container).find(
          (each) => each.textContent.startsWith('Theirs') && !each.className.includes('-out'),
        );
      const [useMine, close] = waiting()?.querySelectorAll('button') ?? [];
      act(() => {
        useMine?.focus();
      });
      act(() => {
        useMine?.blur();
      });
      act(() => {
        for (const n of [2, 3, 4, 5]) toast().show({ message: `Toast ${String(n)}` });
      });
      await tick(3_600_000);
      expect(shownNow(container, 'Toast 5')).toBe(false);
      expect(waiting()).toBeDefined();
      expect(close?.getAttribute('aria-label')).toBe('Close');
      act(() => {
        close?.click();
      });
      expect(waiting()).toBeUndefined();
    });

    test('at a desk it is no one of the three, stands under them, and its Close gives the focus back to where it came from', async () => {
      const { container, toast } = await mount();
      const field = document.createElement('button');
      document.body.append(field);
      act(() => {
        field.focus();
        toast().show({ message: 'Theirs', closeLabel: 'Close' });
        for (const n of [1, 2, 3, 4]) toast().show({ message: `Toast ${String(n)}` });
      });
      const drawn = stack(container).filter((each) => !each.className.includes('-out'));
      expect(drawn.map((each) => each.textContent)).toEqual([
        'Toast 2',
        'Toast 3',
        'Toast 4',
        'Theirs',
      ]);
      const close = drawn.at(-1)?.querySelector('button');
      act(() => {
        close?.focus();
      });
      act(() => {
        close?.click();
      });
      expectFocusOn(field);
      field.remove();
    });

    test('the keyboard focus in an action toast holds it past its time, and it runs again from the full time once focus leaves', async () => {
      jest.useFakeTimers();
      const { container, toast } = await mount();
      act(() => {
        toast().show({ message: 'Moved', actionLabel: 'Undo', onAction: () => undefined });
      });
      const button = stack(container)
        .find((each) => each.textContent === 'MovedUndo')
        ?.querySelector('button');
      act(() => {
        button?.focus();
      });
      await tick(60_000);
      expect(shownNow(container, 'MovedUndo')).toBe(true);
      act(() => {
        button?.blur();
      });
      await tick(6_500);
      expect(shownNow(container, 'MovedUndo')).toBe(true);
      await tick(8_000);
      expect(shownNow(container, 'MovedUndo')).toBe(false);
    });
  });

  test('is the same toast on every render, so what a screen memoises on it is not made again for an item’s change (D-369)', async () => {
    const seen: WorkToast[] = [];
    const Grab = ({ count }: { readonly count: number }): React.JSX.Element => {
      seen.push(useWorkToast());
      return <span>{count}</span>;
    };
    const page = (count: number): React.JSX.Element => (
      <English>
        <ToastProvider>
          <Grab count={count} />
          <Toaster dismissLabel="Dismiss" />
          <WorkToaster />
        </ToastProvider>
      </English>
    );
    const { container, rerender } = render(page(1));
    await worded();
    rerender(page(2));
    expect(seen.length).toBe(2);
    expect(seen[1]).toBe(seen[0]);
    // The same object still says things and takes them away: a toast going is drawn going out.
    const standing = (): boolean =>
      stack(container).some(
        (each) => each.textContent === 'Saved once' && !each.className.includes('-out'),
      );
    let id = 0;
    act(() => {
      id = seen[1]?.show({ message: 'Saved once' }) ?? 0;
    });
    expect(standing()).toBe(true);
    act(() => {
      seen[1]?.dismiss(id);
    });
    expect(standing()).toBe(false);
  });
});

describe('when the page’s person changes (#694, #2668)', () => {
  interface Visit {
    readonly view: Awaited<ReturnType<typeof renderApp>>;
    /** The toast the first person's screens took. */
    readonly toast: WorkToast;
    /** The toast of whoever the page is now. */
    readonly ofNow: () => WorkToast;
    readonly becomesAnothers: () => Promise<void>;
    readonly sessionEnds: () => Promise<void>;
    readonly comesBack: () => Promise<void>;
  }
  const visit = async (): Promise<Visit> => {
    const first = aSession();
    const other = { ...first, user: { ...first.user, id: 'another-person', username: 'another' } };
    let answer = (): Promise<typeof first> => Promise.resolve(first);
    const taken: WorkToast[] = [];
    const Grab = (): null => {
      const toast = useWorkToast();
      if (taken.at(-1) !== toast) taken.push(toast);
      return null;
    };
    const view = await renderApp(
      <SessionGate>
        <Grab />
        <WorkToaster />
      </SessionGate>,
      { api: aSignedInApi({ me: () => answer() }) },
    );
    await settle();
    const [toast] = taken;
    if (toast === undefined) throw new Error('nobody is signed in');
    const readAgain = async (next: () => Promise<typeof first>): Promise<void> => {
      answer = next;
      await act(async () => {
        await view.world.client.invalidateQueries({ queryKey: keys.me });
      });
      await settle();
    };
    return {
      view,
      toast,
      ofNow: (): WorkToast => taken.at(-1) ?? toast,
      becomesAnothers: (): Promise<void> => readAgain(() => Promise.resolve(other)),
      sessionEnds: (): Promise<void> =>
        readAgain(() => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'ended'))),
      comesBack: (): Promise<void> => readAgain(() => Promise.resolve(first)),
    };
  };

  test('what was said to the first one goes with them, and what they did ends as it does with any toast gone', async () => {
    const { view, toast, becomesAnothers } = await visit();
    const gone = mock(() => undefined);
    act(() => {
      toast.whenGone(toast.show({ message: 'Remaining: PUR-7 and 12 more.' }), gone);
    });
    expect(view.getByText('Remaining: PUR-7 and 12 more.')).toBeDefined();
    await becomesAnothers();
    expect(view.queryByText('Remaining: PUR-7 and 12 more.')).toBeNull();
    expect(gone).toHaveBeenCalledTimes(1);
  });

  test('what the first one’s run says late is not shown, and the next one’s own is', async () => {
    const { view, toast, ofNow, becomesAnothers } = await visit();
    await becomesAnothers();
    const gone = mock(() => undefined);
    act(() => {
      toast.whenGone(toast.show({ message: 'Remaining: PUR-7 and 12 more.' }), gone);
      ofNow().show({ message: 'Priority set to Urgent' });
    });
    expect(view.queryByText('Remaining: PUR-7 and 12 more.')).toBeNull();
    expect(gone).toHaveBeenCalledTimes(1);
    expect(view.getByText('Priority set to Urgent')).toBeDefined();
  });

  test('a session that only ended keeps them for the same person', async () => {
    const { view, toast, sessionEnds, comesBack } = await visit();
    act(() => {
      toast.show({ message: 'Remaining: PUR-7 and 12 more.' });
    });
    await sessionEnds();
    act(() => {
      toast.show({ message: 'Your session ended.' });
    });
    await comesBack();
    expect(view.getByText('Remaining: PUR-7 and 12 more.')).toBeDefined();
    expect(view.getByText('Your session ended.')).toBeDefined();
  });
});

describe('the one being read when a fourth comes (#2499)', () => {
  // One store for every test here: what an earlier one left is evicted as these are shown, and sinks away.
  const live = (container: HTMLElement): Element[] =>
    stack(container).filter((each) => !each.className.includes('-out'));
  const words = (container: HTMLElement): (string | null)[] =>
    live(container).map((each) => each.textContent);
  const buttonOf = (container: HTMLElement, at: number): HTMLElement => {
    const button = live(container)[at]?.querySelector('button');
    if (button == null) throw new Error('no button');
    return button;
  };
  const three = (toast: () => WorkToast, undo: () => void): void => {
    act(() => {
      for (const message of ['One', 'Two', 'Three'])
        toast().show({ message, actionLabel: 'Undo', onAction: undo });
    });
  };
  const fourth = (toast: () => WorkToast): void => {
    act(() => {
      toast().show({ message: 'Four' });
    });
  };

  test('the focus on the oldest keeps it, the next oldest goes, and its Undo still works', async () => {
    const { container, toast } = await mount();
    const undo = mock(() => undefined);
    three(toast, undo);
    const read = buttonOf(container, 0);
    act(() => {
      read.focus();
    });
    fourth(toast);
    expect(words(container)).toEqual(['OneUndo', 'ThreeUndo', 'Four']);
    expectFocusOn(read);
    act(() => {
      fireEvent.click(read);
    });
    expect(undo).toHaveBeenCalledTimes(1);
  });

  test('a pointer on the oldest keeps it too', async () => {
    const { container, toast } = await mount();
    three(toast, () => undefined);
    fireEvent.pointerEnter(live(container)[0] ?? container);
    fourth(toast);
    expect(words(container)).toEqual(['OneUndo', 'ThreeUndo', 'Four']);
  });

  test('the focus and the pointer on two keep both, and the third goes', async () => {
    const { container, toast } = await mount();
    three(toast, () => undefined);
    act(() => {
      buttonOf(container, 0).focus();
    });
    fireEvent.pointerEnter(live(container)[1] ?? container);
    fourth(toast);
    expect(words(container)).toEqual(['OneUndo', 'TwoUndo', 'Four']);
  });

  test('one with the focus that is taken away once its act is done gives the focus back, never to the page', async () => {
    const { container, toast } = await mount();
    const from = document.body.appendChild(document.createElement('button'));
    try {
      let id = 0;
      act(() => {
        id = toast().show({ message: 'One', actionLabel: 'Undo', onAction: () => undefined });
      });
      from.focus();
      // By its id: what earlier tests left is drawn over it.
      act(() => {
        container.querySelector<HTMLElement>(`[data-toast="${String(id)}"] button`)?.focus();
      });
      act(() => {
        toast().dismiss(id);
      });
      expectFocusOn(from);
    } finally {
      from.remove();
    }
  });
});
