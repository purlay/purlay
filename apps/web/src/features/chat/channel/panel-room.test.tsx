/**
 * A panel or a thread beside the conversation lies over it where the room the two share would leave the conversation less
 * than its line, however wide the window (D-122 §3).
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { mountChannel, page, settle, type ChannelView } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';

installDom();

/** A test's document lays nothing out: the room's width is said here, and its observer told of a new one. */
let width = 0;
let observers: { readonly read: () => void; readonly target: Element }[] = [];
class Observer {
  private readonly read: () => void;
  constructor(read: () => void) {
    this.read = read;
  }
  observe(target: Element): void {
    observers.push({ read: this.read, target });
  }
  unobserve(): void {
    this.disconnect();
  }
  disconnect(): void {
    observers = observers.filter((each) => each.read !== this.read);
  }
}
const isRoom = (element: Element): boolean => element.hasAttribute('data-panel-room');
const resize = (next: number): void => {
  width = next;
  act(() => {
    for (const { read, target } of observers) if (isRoom(target)) read();
  });
};

const openFiles = async (view: ChannelView): Promise<HTMLElement> => {
  await person().click(view.getByRole('button', { name: 'Files in this channel' }));
  await settle();
  return view.getByRole('complementary', { name: /Files/ });
};
const covers = (panel: HTMLElement): boolean => panel.className.split(' ').includes('absolute');
const column = (panel: HTMLElement): HTMLElement => {
  const first = panel.parentElement?.firstElementChild;
  if (!(first instanceof HTMLElement)) throw new Error('no conversation column');
  return first;
};
const hidden = (panel: HTMLElement): boolean =>
  column(panel).className.split(' ').includes('invisible');

describe('the room a conversation shares with its panel', () => {
  const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const observed = globalThis.ResizeObserver;
  beforeEach(() => {
    observers = [];
    globalThis.ResizeObserver = Observer as unknown as typeof ResizeObserver;
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement): number {
        return isRoom(this) ? width : 0;
      },
    });
  });
  afterEach(() => {
    globalThis.ResizeObserver = observed;
    if (measured !== undefined)
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', measured);
  });

  test('is shared down to the panel and 360 for the conversation, and the panel lies over it under that', async () => {
    width = 800;
    const view = await mountChannel({ messages: page([]) });
    const panel = await openFiles(view);
    expect([covers(panel), hidden(panel)]).toEqual([false, false]);
    resize(799);
    expect([covers(panel), hidden(panel)]).toEqual([true, true]);
    resize(800);
    expect([covers(panel), hidden(panel)]).toEqual([false, false]);
    view.unmountAll();
  });

  test('takes the focus from the conversation it covers, and gives it back', async () => {
    width = 1000;
    const view = await mountChannel({ messages: page([]) });
    await openFiles(view);
    const add = view.getByRole('button', { name: 'Add people' });
    act(() => {
      add.focus();
    });
    resize(600);
    expectFocusOn(view.getByRole('heading', { level: 2, name: /Files/ }));
    resize(1000);
    expectFocusOn(add);
    view.unmountAll();
  });

  test('leaves the focus where the person took it while the conversation was covered', async () => {
    width = 1000;
    const view = await mountChannel({ messages: page([]) });
    await openFiles(view);
    act(() => {
      view.getByRole('button', { name: 'Add people' }).focus();
    });
    resize(600);
    const close = view.getByRole('button', { name: 'Close files' });
    act(() => {
      close.focus();
    });
    resize(1000);
    expectFocusOn(close);
    view.unmountAll();
  });

  test('forgets what it took once the panel is closed', async () => {
    width = 1000;
    const view = await mountChannel({ messages: page([]) });
    await openFiles(view);
    act(() => {
      view.getByRole('button', { name: 'Add people' }).focus();
    });
    resize(600);
    await person().keyboard('{Escape}');
    await settle();
    const files = view.getByRole('button', { name: 'Files in this channel' });
    expectFocusOn(files);
    resize(1000);
    expectFocusOn(files);
    view.unmountAll();
  });
});
