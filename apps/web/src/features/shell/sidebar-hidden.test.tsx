/**
 * The sidebar hidden on a wide window (left menu v1, decision 7), as a person meets it through the real frame: the head's
 * Hide button and ⌘\ (Ctrl \) take it away on a module's screen, the open module's door and the same key bring it back, the
 * choice is remembered on the device, and a core screen, a screen's dialog or a browser that keeps nothing never strands it.
 * On a narrow window the same key opens and closes the overlay instead.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { MeResponse } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { NarrowPortContext, type NarrowPort } from './narrow';
import { MAIN_ID } from '../../ui/main';

installDom();

/** Where the device keeps the choice: `nav.tsx`'s key, which a reload reads back. */
const HIDDEN_KEY = 'purlay.sidebar.hidden';

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const serving = (modules: MeResponse['modules']): Api =>
  aSignedInApi({
    me: () => Promise.resolve({ ...aSession(), modules: [...modules] }),
    workItems: () => Promise.resolve({ data: [], nextCursor: null }),
    projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
    inbox: () => Promise.resolve({ data: [], nextCursor: null, unreadCount: 0 }),
  });

/** A window as narrow or as wide as the test says. */
const aWindow =
  (narrow: boolean): NarrowPort =>
  () => ({
    matches: narrow,
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined,
  });

type View = Awaited<ReturnType<typeof renderApp>>;

const open = async (path: string, narrow = false): Promise<View> => {
  const view = await renderApp(
    <NarrowPortContext.Provider value={aWindow(narrow)}>
      <Outlet />
    </NarrowPortContext.Provider>,
    { path, api: serving(['chat', 'projects']) },
  );
  await settle();
  // On a narrow window the rail is in the overlay, which is closed.
  if (!narrow) await view.findByRole('navigation', { name: 'Places' });
  return view;
};

const sidebarOf = (view: View): HTMLElement | null =>
  view.container.querySelector<HTMLElement>('[data-shell="sidebar"]');

const doorOf = (view: View): HTMLElement =>
  within(view.getByRole('navigation', { name: 'Places' })).getByRole('link', {
    name: 'Projects',
  });

/** ⌘\ as a key press on what has focus, or on the page; `init` changes how it was pressed. */
const pressSidebarKey = async (
  init: Partial<KeyboardEventInit> = {},
  target: Element | Document = document.activeElement ?? document.body,
): Promise<void> => {
  fireEvent.keyDown(target, { key: '\\', code: 'Backslash', metaKey: true, ...init });
  await settle();
};

afterEach(() => {
  localStorage.clear();
});

describe('on a module’s screen on a wide window', () => {
  test('Hide takes the sidebar away and the device remembers it; the open module’s door brings it back and forgets it', async () => {
    const view = await open('/w/acme/projects');
    expect(sidebarOf(view)).not.toBeNull();
    const hide = view.getByRole('button', { name: 'Hide sidebar' });
    expect(hide.getAttribute('aria-keyshortcuts')).toBe('Control+Backslash Meta+Backslash');

    await person().click(hide);
    await settle();
    expect(sidebarOf(view)).toBeNull();
    expect(localStorage.getItem(HIDDEN_KEY)).toBe('1');
    // The rail stays, and its current door is the way back.
    const door = doorOf(view);
    expect(door.getAttribute('aria-current')).toBe('true');

    const before = view.world.history.stack.length;
    await person().click(door);
    await settle();
    expect(sidebarOf(view)).not.toBeNull();
    expect(localStorage.getItem(HIDDEN_KEY)).toBeNull();
    // The door only brought the sidebar back: it went nowhere.
    expect(view.world.history.stack.length).toBe(before);
  });

  test('a sidebar the device remembers hidden opens hidden', async () => {
    localStorage.setItem(HIDDEN_KEY, '1');
    const view = await open('/w/acme/projects');
    expect(sidebarOf(view)).toBeNull();
    expect(view.queryByRole('button', { name: 'Hide sidebar' })).toBeNull();
  });

  test('⌘\\ and Ctrl \\ hide and show it, by the character or by the key’s place', async () => {
    const view = await open('/w/acme/projects');
    await pressSidebarKey();
    expect(sidebarOf(view)).toBeNull();
    expect(localStorage.getItem(HIDDEN_KEY)).toBe('1');
    await pressSidebarKey({ metaKey: false, ctrlKey: true });
    expect(sidebarOf(view)).not.toBeNull();
    // A layout where that key types another character: its place still counts.
    await pressSidebarKey({ key: 'ş' });
    expect(sidebarOf(view)).toBeNull();
    // A layout that types `\` with Option (a Turkish Q Mac): the character counts.
    await pressSidebarKey({ code: 'Minus', altKey: true });
    expect(sidebarOf(view)).not.toBeNull();
  });

  test('the key pressed another way, already handled, or without ⌘ or Ctrl leaves the sidebar be', async () => {
    const view = await open('/w/acme/projects');
    await pressSidebarKey({ shiftKey: true });
    await pressSidebarKey({ metaKey: false });
    // Option with the key's place but another character: a different character, not this key.
    await pressSidebarKey({ key: '«', altKey: true });
    await pressSidebarKey({ isComposing: true });
    const handled = new KeyboardEvent('keydown', {
      key: '\\',
      code: 'Backslash',
      metaKey: true,
      bubbles: true,
      cancelable: true,
    });
    handled.preventDefault();
    document.body.dispatchEvent(handled);
    await settle();
    expect(sidebarOf(view)).not.toBeNull();
    expect(localStorage.getItem(HIDDEN_KEY)).toBeNull();
  });

  test('inside a screen’s dialog the key is the dialog’s: the sidebar behind it does not move', async () => {
    const view = await open('/w/acme/projects');
    const dialog = document.createElement('div');
    dialog.setAttribute('role', 'dialog');
    const field = document.createElement('input');
    dialog.append(field);
    document.body.append(dialog);
    try {
      await pressSidebarKey({}, field);
      expect(sidebarOf(view)).not.toBeNull();
    } finally {
      dialog.remove();
    }
  });

  test('focus that was in the sidebar goes to the door that brings it back', async () => {
    const view = await open('/w/acme/projects');
    const hide = view.getByRole('button', { name: 'Hide sidebar' });
    act(() => {
      hide.focus();
    });
    await pressSidebarKey();
    expect(sidebarOf(view)).toBeNull();
    expectFocusOn(doorOf(view));
  });

  test('a browser that keeps nothing still hides it for this page, and opens it shown', async () => {
    // Remembered hidden before the browser stopped keeping anything: unreadable now, so not applied.
    localStorage.setItem(HIDDEN_KEY, '1');
    const kept = Object.getOwnPropertyDescriptor(window, 'localStorage');
    let asked = 0;
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      get: (): Storage => {
        asked += 1;
        throw new DOMException('The operation is insecure.', 'SecurityError');
      },
    });
    try {
      const view = await open('/w/acme/projects');
      expect(sidebarOf(view)).not.toBeNull();
      await person().click(view.getByRole('button', { name: 'Hide sidebar' }));
      await settle();
      expect(sidebarOf(view)).toBeNull();
      await pressSidebarKey();
      expect(sidebarOf(view)).not.toBeNull();
      // Read once, then written on each change: every time refused, and nothing broke.
      expect(asked).toBeGreaterThanOrEqual(3);
    } finally {
      if (kept !== undefined) Object.defineProperty(window, 'localStorage', kept);
      else Reflect.deleteProperty(window, 'localStorage');
    }
  });
});

describe('on a core screen', () => {
  test('the sidebar cannot be hidden: no Hide button, the key leaves it be, and a remembered choice does not apply', async () => {
    localStorage.setItem(HIDDEN_KEY, '1');
    const view = await open('/w/acme/settings/profile');
    expect(sidebarOf(view)).not.toBeNull();
    expect(view.queryByRole('button', { name: 'Hide sidebar' })).toBeNull();
    await pressSidebarKey();
    expect(sidebarOf(view)).not.toBeNull();
    expect(localStorage.getItem(HIDDEN_KEY)).toBe('1');
  });
});

describe('on a narrow window', () => {
  test('the key opens the overlay and closes it again, and leaves the remembered choice alone', async () => {
    const view = await open('/w/acme/projects', true);
    expect(view.queryByRole('dialog')).toBeNull();
    await pressSidebarKey();
    const panel = view.getByRole('dialog', { name: 'Workspace' });
    // Focus is inside the panel, which owns the key there.
    expect(panel.contains(document.activeElement)).toBe(true);
    await pressSidebarKey();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(localStorage.getItem(HIDDEN_KEY)).toBeNull();
  });

  test('in Projects the drawer’s rail and menu are chat’s: one navigation family, no hairline between them (D-437)', async () => {
    const view = await open('/w/acme/projects', true);
    await pressSidebarKey();
    const panel = view.getByRole('dialog', { name: 'Workspace' });
    const rail = within(panel).getByRole('navigation', { name: 'Places' }).className.split(' ');
    expect(rail).toContain('bg-nav-rail');
    expect(rail).not.toContain('border-r-hairline');
    const side = within(panel).getByRole('complementary', { name: 'Workspace' }).className;
    expect(side.split(' ')).toContain('bg-nav-surface');
    expect(side).not.toContain('work-nav');
  });

  test('a door keeps the drawer open on its module’s places; a place chosen closes it and focus goes to the page (D-437)', async () => {
    const view = await open('/w/acme/projects', true);
    await pressSidebarKey();
    const rail = (): HTMLElement =>
      within(view.getByRole('dialog', { name: 'Workspace' })).getByRole('navigation', {
        name: 'Places',
      });
    await person().click(within(rail()).getByRole('link', { name: 'Chat' }));
    await settle();
    // Chat's door is the workspace's front door, which goes on to the channel you were last in.
    expect(view.world.history.stack.at(-1)).toMatch(/^\/w\/acme\/c\//);
    // Still open, now on chat's places.
    expect(within(rail()).getByRole('link', { name: 'Chat' }).getAttribute('aria-expanded')).toBe(
      'true',
    );
    await person().click(within(rail()).getByRole('link', { name: 'Projects' }));
    await settle();
    // Chosen on the phone, a place carries its name under its glyph: the name is the link's own text.
    const mine = within(rail()).getByRole('link', { name: 'My work' });
    expect(mine.querySelector('.max-narrow\\:not-sr-only')?.textContent).toBe('My work');
    // Centred under the glyph like a door's name, never broken left-aligned ("Genel bakış"), and never wider than the tray:
    // a long name wraps, a long word ("Kaydedilenler") is hyphenated in the page's language rather than spilling out.
    expect(mine.className.split(' ')).toContain('max-narrow:items-center');
    const nameClasses = mine.querySelector('.max-narrow\\:not-sr-only')?.className.split(' ') ?? [];
    for (const wanted of [
      'max-narrow:text-center',
      'max-narrow:max-w-full',
      'max-narrow:hyphens-auto',
      'max-narrow:wrap-break-word',
    ])
      expect(nameClasses).toContain(wanted);
    expect(nameClasses).not.toContain('max-narrow:whitespace-nowrap');
    await person().click(mine);
    await settle();
    expect(view.world.history.stack.at(-1)).toBe('/w/acme/projects/mine');
    expect(view.queryByRole('dialog')).toBeNull();
    expect(document.activeElement?.id).toBe(MAIN_ID);
  });

  test('the band offers Close navigation in place of Hide, and it closes the overlay', async () => {
    const view = await open('/w/acme/projects', true);
    await pressSidebarKey();
    const panel = view.getByRole('dialog', { name: 'Workspace' });
    expect(within(panel).queryByRole('button', { name: 'Hide sidebar' })).toBeNull();
    await person().click(within(panel).getByRole('button', { name: 'Close navigation' }));
    await settle();
    expect(view.queryByRole('dialog')).toBeNull();
  });
});

describe('a key press with no element to come from', () => {
  test('pressed on the page itself, it still hides and shows the sidebar', async () => {
    const view = await open('/w/acme/projects');
    await pressSidebarKey({}, document);
    expect(sidebarOf(view)).toBeNull();
    await pressSidebarKey({}, document);
    expect(sidebarOf(view)).not.toBeNull();
  });
});
