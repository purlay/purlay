/**
 * The Projects menu (`work-menu.tsx`), the one source every Projects dropdown is drawn from: its keyboard model past what Radix
 * gives (the arrows wrap, Tab leaves), an item's second line and a disabled item's reason, a submenu, a note, and the room a long
 * menu scrolls in. Overlays render into a portal, so queries run on the whole document and the audit on the menu itself.
 */
import { describe, expect, test } from 'bun:test';
import { waitFor } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectNoAxeViolations } from '../../../testing/axe';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import {
  WorkMenu,
  WorkMenuItem,
  WorkMenuLabel,
  WorkMenuNote,
  WorkMenuSeparator,
  WorkMenuSub,
} from './work-menu';

installDom();

const nothing = (): void => undefined;

/** What a screen reader says after an element's name: the words of the elements its `aria-describedby` names. */
const descriptionOf = (element: HTMLElement): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter((each) => each !== '')
    .map((each) => document.getElementById(each)?.textContent ?? '')
    .join(' ');

const draw = async (children: React.ReactNode): ReturnType<typeof renderApp> =>
  await renderApp(
    <WorkMenu label="Options" trigger={<button type="button">Options</button>}>
      {children}
    </WorkMenu>,
  );

const openByKeyboard = async (view: Awaited<ReturnType<typeof renderApp>>): Promise<void> => {
  view.getByRole('button', { name: 'Options' }).focus();
  await person().keyboard('{Enter}');
  await view.findByRole('menu', { name: 'Options' });
};

describe('the Projects menu', () => {
  test('the arrows wrap: up from the first item reaches the last, down from the last the first', async () => {
    const view = await draw(
      <>
        <WorkMenuItem onSelect={nothing}>Rename</WorkMenuItem>
        <WorkMenuItem onSelect={nothing}>Duplicate</WorkMenuItem>
        <WorkMenuItem onSelect={nothing}>Copy link</WorkMenuItem>
      </>,
    );
    await openByKeyboard(view);
    expectFocusOn(view.getByRole('menuitem', { name: 'Rename' }));
    await person().keyboard('{ArrowUp}');
    expectFocusOn(view.getByRole('menuitem', { name: 'Copy link' }));
    await person().keyboard('{ArrowDown}');
    expectFocusOn(view.getByRole('menuitem', { name: 'Rename' }));
  });

  test('Tab leaves the menu: it closes and the focus is back on its button, never kept inside', async () => {
    const view = await draw(<WorkMenuItem onSelect={nothing}>Rename</WorkMenuItem>);
    await openByKeyboard(view);
    await person().keyboard('{Tab}');
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });
    expectFocusOn(view.getByRole('button', { name: 'Options' }));
  });

  test('a long menu scrolls inside the room the window leaves it, and a long name never widens it past a tip', async () => {
    const view = await draw(<WorkMenuItem onSelect={nothing}>Rename</WorkMenuItem>);
    await openByKeyboard(view);
    // The test DOM draws no layout: what is checked is that the card asks for the room, the scroll and the cap.
    const menu = view.getByRole('menu', { name: 'Options' });
    expect(menu.className).toContain('max-h-menu-room');
    expect(menu.className).toContain('max-w-tip');
    expect(menu.className).toContain('overflow-y-auto');
  });

  test('an item’s second line is its description: drawn under its words and said after its name', async () => {
    const view = await draw(
      <WorkMenuItem onSelect={nothing} description="Opens first for you">
        Set as my default
      </WorkMenuItem>,
    );
    await openByKeyboard(view);
    const item = view.getByRole('menuitem', { name: 'Set as my default' });
    expect(descriptionOf(item)).toBe('Opens first for you');
  });

  test('a disabled item says why it is off, in words, and cannot be chosen', async () => {
    let chosen = 0;
    const view = await draw(
      <>
        <WorkMenuItem onSelect={nothing}>Open</WorkMenuItem>
        <WorkMenuItem
          onSelect={() => {
            chosen += 1;
          }}
          disabled
          description="Already yours"
        >
          Assign to me
        </WorkMenuItem>
      </>,
    );
    await openByKeyboard(view);
    const item = view.getByRole('menuitem', { name: 'Assign to me' });
    expect(item.getAttribute('aria-disabled')).toBe('true');
    expect(descriptionOf(item)).toBe('Already yours');
    // Reached by the arrows, so its reason is said; Enter on it does nothing and the menu stays.
    await person().keyboard('{ArrowDown}');
    expectFocusOn(item);
    await person().keyboard('{Enter}');
    await person().click(item);
    expect(chosen).toBe(0);
    expect(view.getByRole('menu', { name: 'Options' })).toBeDefined();
  });

  test('a disabled item with no reason is passed by, as Radix passes it', async () => {
    const view = await draw(
      <>
        <WorkMenuItem onSelect={nothing}>Open</WorkMenuItem>
        <WorkMenuItem onSelect={nothing} disabled>
          Move up
        </WorkMenuItem>
        <WorkMenuItem onSelect={nothing}>Copy link</WorkMenuItem>
      </>,
    );
    await openByKeyboard(view);
    await person().keyboard('{ArrowDown}');
    expectFocusOn(view.getByRole('menuitem', { name: 'Copy link' }));
  });

  test('a submenu opens with → and its items are the menu’s own; ← closes it back onto the item that opened it', async () => {
    let moved = '';
    const view = await draw(
      <>
        <WorkMenuItem onSelect={nothing}>Open</WorkMenuItem>
        <WorkMenuSub glyph="arrow-right" label="Move to project">
          <WorkMenuItem
            onSelect={() => {
              moved = 'Website';
            }}
          >
            Website
          </WorkMenuItem>
        </WorkMenuSub>
      </>,
    );
    await openByKeyboard(view);
    await person().keyboard('{ArrowDown}');
    const opener = view.getByRole('menuitem', { name: 'Move to project' });
    expect(opener.getAttribute('aria-haspopup')).toBe('menu');
    await person().keyboard('{ArrowRight}');
    const website = await view.findByRole('menuitem', { name: 'Website' });
    await waitFor(() => {
      expectFocusOn(website);
    });
    await person().keyboard('{ArrowLeft}');
    await waitFor(() => {
      expectFocusOn(opener);
    });
    await person().keyboard('{ArrowRight}');
    await person().keyboard('{Enter}');
    expect(moved).toBe('Website');
  });

  test('Tab in a submenu leaves the whole menu, as it does the menu: both close and the focus is on the button', async () => {
    const view = await draw(
      <WorkMenuSub glyph="arrow-right" label="Move to project">
        <WorkMenuItem onSelect={nothing}>Website</WorkMenuItem>
      </WorkMenuSub>,
    );
    await openByKeyboard(view);
    await person().keyboard('{ArrowRight}');
    await view.findByRole('menuitem', { name: 'Website' });
    await person().keyboard('{Tab}');
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });
    expectFocusOn(view.getByRole('button', { name: 'Options' }));
  });

  test('a group’s label, a note and a separator are not items: the arrows pass them by, and the menu passes the audit', async () => {
    const view = await draw(
      <>
        <WorkMenuLabel glyph="layers">Standard view</WorkMenuLabel>
        <WorkMenuItem onSelect={nothing}>Duplicate</WorkMenuItem>
        <WorkMenuSeparator />
        <WorkMenuItem onSelect={nothing}>Copy link</WorkMenuItem>
        <WorkMenuNote>Sorted by due: the order follows the sort</WorkMenuNote>
      </>,
    );
    await openByKeyboard(view);
    expect(view.getAllByRole('menuitem').map((item) => item.textContent)).toEqual([
      'Duplicate',
      'Copy link',
    ]);
    expect(view.getByText('Standard view')).toBeDefined();
    expect(view.getByText('Sorted by due: the order follows the sort')).toBeDefined();
    await person().keyboard('{ArrowDown}');
    expectFocusOn(view.getByRole('menuitem', { name: 'Copy link' }));
    await expectNoAxeViolations(view.getByRole('menu', { name: 'Options' }));
  });
});
