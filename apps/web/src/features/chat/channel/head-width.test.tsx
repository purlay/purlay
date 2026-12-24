/**
 * A wide window's head too narrow for the channel's name gives up its topic, then the panels' buttons and Add people to its
 * menu, by its own width (D-500).
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { mountChannel, page, settle, type ChannelView } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { IDS, aChannel, someChannels } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';

installDom();

const FILES = 'Files in this channel';

/** A test's document lays nothing out: the head's width is said here, and the observers are told of a new one. */
let width = 0;
/** How often the head's width was asked for: each is a layout forced. */
let reads = 0;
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
/** Only the head is told: the rest of the app's observers read what a test's document never has. */
const resize = (next: number): void => {
  width = next;
  act(() => {
    for (const { read, target } of observers) if (target.tagName === 'HEADER') read();
  });
};

/** Whether what draws a button says it is not drawn on a wide window. */
const away = (view: ChannelView, name: string): boolean =>
  view.getByRole('button', { name }).closest('[data-folded]') !== null;

describe('the buttons of a wide head', () => {
  const measured = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth');
  const observed = globalThis.ResizeObserver;
  beforeEach(() => {
    observers = [];
    globalThis.ResizeObserver = Observer as unknown as typeof ResizeObserver;
    Object.defineProperty(HTMLElement.prototype, 'offsetWidth', {
      configurable: true,
      get(this: HTMLElement): number {
        if (this.tagName !== 'HEADER') return 0;
        reads += 1;
        return width;
      },
    });
  });
  afterEach(() => {
    globalThis.ResizeObserver = observed;
    if (measured !== undefined)
      Object.defineProperty(HTMLElement.prototype, 'offsetWidth', measured);
  });

  test('give their room to the name under 720, and the menu then holds them', async () => {
    width = 720;
    const view = await mountChannel({ messages: page([]) });
    expect([away(view, FILES), away(view, 'Add people')]).toEqual([false, false]);
    resize(719);
    expect([away(view, FILES), away(view, 'Add people')]).toEqual([true, true]);
    const asked = reads;
    await person().click(view.getByRole('button', { name: 'Channel menu' }));
    expect(view.getByRole('menuitem', { name: FILES })).toBeDefined();
    expect(view.getByRole('menuitem', { name: 'Add people' })).toBeDefined();
    // The star stays beside the name, so the menu does not offer it twice.
    expect(view.queryByRole('menuitem', { name: 'Star' })).toBeNull();
    // The menu opening drew the head again: nothing around it changed, so nothing was measured.
    expect(reads).toBe(asked);
    view.unmountAll();
  });

  test('leave their side two controls wide, a bell’s room held where none stands', async () => {
    width = 564;
    const seeing = { ...aChannel(IDS.api, 'api'), state: null, notificationLevel: null };
    const view = await mountChannel({
      messages: page([]),
      channels: [seeing, ...someChannels().filter((each) => each.id !== IDS.api)],
    });
    const side = view.getByRole('button', { name: 'Channel menu' }).closest('header > div');
    expect(side?.className.split(' ')).toContain('shrink-0');
    expect(side?.querySelector(':scope > span.size-control[aria-hidden="true"]')).not.toBeNull();
    resize(864);
    expect(side?.querySelector(':scope > span.size-control')).toBeNull();
    view.unmountAll();
  });

  test('close their open menu as its button leaves, the focus going to the first of them', async () => {
    width = 564;
    const view = await mountChannel({ messages: page([]) });
    await settle();
    await person().click(view.getByRole('button', { name: 'Channel menu' }));
    expect(view.getByRole('menu')).toBeDefined();
    resize(864);
    await settle();
    expect(view.queryByRole('menu')).toBeNull();
    expectFocusOn(view.getByRole('button', { name: FILES }));
    view.unmountAll();
  });

  test('hand their focus to the menu as they leave, and take it back as they return', async () => {
    width = 864;
    const view = await mountChannel({ messages: page([]) });
    await settle();
    const pins = view.getByRole('button', { name: 'Pinned messages' });
    const add = view.getByRole('button', { name: 'Add people' });
    const more = view.getByRole('button', { name: 'Channel menu' });
    for (const held of [pins, add]) {
      act(() => {
        held.focus();
      });
      resize(564);
      expectFocusOn(more);
      resize(864);
      expectFocusOn(held);
    }
    view.unmountAll();
  });

  test('take a focus from the menu as it leaves, where no button handed it one', async () => {
    width = 564;
    const view = await mountChannel({ messages: page([]) });
    await settle();
    act(() => {
      view.getByRole('button', { name: 'Channel menu' }).focus();
    });
    resize(864);
    expectFocusOn(view.getByRole('button', { name: FILES }));
    view.unmountAll();
  });

  test('stay away beside a panel only where no button fits, the menu saying which is open and closing it', async () => {
    width = 300;
    const view = await mountChannel({ messages: page([]) });
    const more = (): HTMLElement => view.getByRole('button', { name: 'Channel menu' });
    await person().click(more());
    await person().click(view.getByRole('menuitem', { name: FILES }));
    await settle();
    expect(view.getByRole('complementary', { name: /Files/ })).toBeDefined();

    await person().click(more());
    const current = view.getByRole('menuitemcheckbox', { name: FILES });
    expect(current.getAttribute('aria-checked')).toBe('true');
    await person().click(current);
    await settle();
    expect(view.queryByRole('complementary', { name: /Files/ })).toBeNull();
    view.unmountAll();
  });
});
