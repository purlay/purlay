/**
 * The thread that covers the channel is a step in the history (`UX.md` §2, D-122, #3035): the rule, on the real channel
 * screen, with the window's width in the test's hands. What a real browser does with a reload, the scroll and Forward over a
 * page load is `e2e/thread-back.e2e.ts`'s.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { MessagePage } from '@purlay/types';
import {
  mountChannel,
  page,
  settle,
  type ChannelOptions,
  type ChannelView,
} from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { aMessage, BOB, IDS, messageIdAt } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';

installDom();

const FIRST = 2;
const SECOND = 4;
const answered = {
  replyCount: 1,
  lastReplyAt: '2026-09-09T11:48:00.000Z',
  resolvedAt: null,
  resolvedBy: null,
};
const CHANNEL = page([
  aMessage(FIRST, { thread: answered }),
  aMessage(SECOND, { thread: answered }),
  aMessage(6),
]);
const HERE = window.location.pathname;

/** The window's width, on either side of the narrow line. */
const widthLine = { narrow: true, listeners: new Set<() => void>() };
const resize = async (narrow: boolean): Promise<void> => {
  await act(async () => {
    widthLine.narrow = narrow;
    for (const listener of widthLine.listeners) listener();
    await Promise.resolve();
  });
};

const own = globalThis.matchMedia;
beforeEach(() => {
  widthLine.narrow = true;
  globalThis.matchMedia = ((query: string) => ({
    get matches(): boolean {
      return query.startsWith('(width <') && widthLine.narrow;
    },
    media: query,
    addEventListener: (_type: string, listener: () => void): void => {
      widthLine.listeners.add(listener);
    },
    removeEventListener: (_type: string, listener: () => void): void => {
      widthLine.listeners.delete(listener);
    },
  })) as unknown as typeof globalThis.matchMedia;
  // An entry of the test's own under everything it does.
  window.history.pushState(null, '', HERE);
});
afterEach(() => {
  globalThis.matchMedia = own;
  window.history.pushState(null, '', HERE);
});

const mount = async (options: ChannelOptions = {}): Promise<ChannelView> =>
  await mountChannel({
    messages: CHANNEL,
    api: {
      thread: (rootId) =>
        Promise.resolve({
          data: [aMessage(8, { parentId: rootId, thread: null, sender: BOB })],
          nextCursor: null,
        }),
    },
    ...options,
  });

const openIn = (view: ChannelView): string | null =>
  view.container.querySelector<HTMLElement>('[data-thread-root]')?.dataset['threadRoot'] ?? null;
const feedRow = (view: ChannelView, n: number): HTMLElement | null =>
  view.container.querySelector<HTMLElement>(
    `[role="feed"] [data-message-row][data-message-id="${messageIdAt(n)}"]`,
  );
const show = async (view: ChannelView, n: number): Promise<void> => {
  const line = feedRow(view, n)?.querySelector<HTMLElement>('button[aria-expanded="false"]');
  if (line === null || line === undefined) throw new Error('the message has no thread to show');
  await person().click(line);
  await settle();
};
const close = async (view: ChannelView): Promise<void> => {
  await person().click(view.getByRole('button', { name: /^Close thread/ }));
  await settle();
};
const go = async (way: 'back' | 'forward'): Promise<void> => {
  act(() => {
    window.history[way]();
  });
  await settle();
};
const steps = (): number => window.history.length;

describe('a thread that covers the channel', () => {
  test('is one step: Back closes it onto its message, Forward opens it again', async () => {
    const view = await mount();
    const before = steps();
    await show(view, FIRST);
    expect(steps()).toBe(before + 1);
    await go('back');
    expect(openIn(view)).toBeNull();
    expectFocusOn(feedRow(view, FIRST));
    await go('forward');
    expect(openIn(view)).toBe(messageIdAt(FIRST));
    view.unmountAll();
  });

  test('closed by its own button, its step is stepped back over', async () => {
    const view = await mount();
    await show(view, FIRST);
    expect(window.history.state).not.toBeNull();
    await close(view);
    expect(openIn(view)).toBeNull();
    expect(window.history.state).toBeNull();
    expectFocusOn(feedRow(view, FIRST));
    view.unmountAll();
  });

  test('is open again when the page is read again on its step', async () => {
    const first = await mount();
    await show(first, SECOND);
    first.unmountAll();
    const again = await mount();
    expect(openIn(again)).toBe(messageIdAt(SECOND));
    await go('back');
    expect(openIn(again)).toBeNull();
    again.unmountAll();
  });

  test('opened by its address it takes no step of its own, and what is opened after it does', async () => {
    const before = steps();
    const view = await mount({ path: `/w/acme/c/${IDS.api}?thread=${messageIdAt(FIRST)}` });
    expect(openIn(view)).toBe(messageIdAt(FIRST));
    expect(steps()).toBe(before);
    await close(view);
    await show(view, SECOND);
    expect(steps()).toBe(before + 1);
    await go('back');
    expect(openIn(view)).toBeNull();
    view.unmountAll();
  });

  test('opened by an address, it closes when Back leaves that address for the channel', async () => {
    const view = await mount({ path: `/w/acme/c/${IDS.api}?thread=${messageIdAt(FIRST)}` });
    // The person goes back from the link's step to the channel's own, on the same screen.
    window.history.replaceState(null, '', `${HERE}?from=elsewhere`);
    act(() => {
      window.dispatchEvent(new window.Event('popstate'));
    });
    await settle();
    expect(openIn(view)).toBeNull();
    view.unmountAll();
  });

  test('going to another screen’s step leaves it to that screen', async () => {
    const view = await mount();
    await show(view, FIRST);
    window.history.replaceState(null, '', '/elsewhere');
    act(() => {
      window.dispatchEvent(new window.Event('popstate'));
    });
    await settle();
    expect(openIn(view)).toBe(messageIdAt(FIRST));
    view.unmountAll();
  });
});

describe('closed before its message is drawn', () => {
  /** A thread open again after a reload, closed by Back while the channel's messages are still on their way. */
  const closedEarly = async (): Promise<{
    readonly view: ChannelView;
    readonly arrive: () => Promise<void>;
  }> => {
    const first = await mount();
    await show(first, FIRST);
    first.unmountAll();
    const answer = Promise.withResolvers<MessagePage>();
    const view = await mount({ messages: () => answer.promise });
    expect(openIn(view)).toBe(messageIdAt(FIRST));
    await go('back');
    expect(openIn(view)).toBeNull();
    expectFocusOn(document.getElementById('main'));
    return {
      view,
      arrive: async (): Promise<void> => {
        answer.resolve(CHANNEL);
        await settle();
        expect(feedRow(view, FIRST)).not.toBeNull();
      },
    };
  };

  test('the message has the focus as it comes', async () => {
    const { view, arrive } = await closedEarly();
    await arrive();
    expectFocusOn(feedRow(view, FIRST));
    view.unmountAll();
  });

  test('also where the box to write in took the focus by itself meanwhile', async () => {
    const { view, arrive } = await closedEarly();
    act(() => {
      view.getByRole('textbox', { name: /^Message / }).focus();
    });
    await arrive();
    expectFocusOn(feedRow(view, FIRST));
    view.unmountAll();
  });

  test('a person who has gone on keeps the focus where it is', async () => {
    const { view, arrive } = await closedEarly();
    await person().tab();
    const chosen = document.activeElement;
    if (!(chosen instanceof HTMLElement)) throw new Error('Tab reached nothing');
    expect(chosen).not.toBe(document.getElementById('main'));
    await arrive();
    expectFocusOn(chosen);
    view.unmountAll();
  });

  test('something else that has the focus by then keeps it', async () => {
    const { view, arrive } = await closedEarly();
    const other = view.getByRole('button', { name: 'Files in this channel' });
    act(() => {
      other.focus();
    });
    await arrive();
    expectFocusOn(other);
    view.unmountAll();
  });

  test('and a thread opened again by Forward keeps it too', async () => {
    const { view, arrive } = await closedEarly();
    await go('forward');
    const heading = view.container.querySelector<HTMLElement>('[data-thread-root] h2');
    await arrive();
    expectFocusOn(heading);
    view.unmountAll();
  });
});

describe('the window changes its width', () => {
  test('widened, another thread takes the first one’s step, and Back closes that', async () => {
    const view = await mount();
    const before = steps();
    await show(view, FIRST);
    await resize(false);
    await show(view, SECOND);
    expect(openIn(view)).toBe(messageIdAt(SECOND));
    expect(steps()).toBe(before + 1);
    await go('back');
    expect(openIn(view)).toBeNull();
    await go('forward');
    expect(openIn(view)).toBe(messageIdAt(SECOND));
    view.unmountAll();
  });

  test('widened, the files take the thread’s place, and its step goes with it', async () => {
    const view = await mount();
    await show(view, FIRST);
    await resize(false);
    await person().click(view.getByRole('button', { name: 'Files in this channel' }));
    await settle();
    expect(openIn(view)).toBeNull();
    expect(window.history.state).toBeNull();
    expect(view.getByRole('complementary', { name: /^Files/ })).toBeDefined();
    view.unmountAll();
  });

  test('beside the feed a thread is no step, and Back leaves it open', async () => {
    widthLine.narrow = false;
    const view = await mount();
    const before = steps();
    await show(view, FIRST);
    expect(steps()).toBe(before);
    act(() => {
      window.dispatchEvent(new window.Event('popstate'));
    });
    await settle();
    expect(openIn(view)).toBe(messageIdAt(FIRST));
    // Narrowed until it covers the channel, it becomes one.
    await resize(true);
    expect(steps()).toBe(before + 1);
    await go('back');
    expect(openIn(view)).toBeNull();
    view.unmountAll();
  });
});
