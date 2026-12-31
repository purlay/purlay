/**
 * The Projects menu (`work-menu.tsx`), the one source every Projects dropdown is drawn from: its keyboard model past what Radix
 * gives (the arrows wrap, Tab leaves), an item's second line and a disabled item's reason, a submenu, a note, and the room a long
 * menu scrolls in. Overlays render into a portal, so queries run on the whole document and the audit on the menu itself.
 */
import { describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectNoAxeViolations } from '../../../testing/axe';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { TOUCH_ONLY_QUERY } from '../../../ui/touch-only';
import {
  WorkMenu,
  WorkMenuChoice,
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

  describe('a pointer that goes to a submenu in one step', () => {
    /** The menu on the right with its item, the submenu to its left, a step between them. */
    const crossing = async (): Promise<{
      readonly opener: HTMLElement;
      readonly website: HTMLElement;
      readonly step: (to: { readonly x: number; readonly into?: Element }) => Promise<void>;
    }> => {
      const view = await draw(
        <WorkMenuSub glyph="arrow-right" label="Move to project">
          <WorkMenuItem onSelect={nothing}>Website</WorkMenuItem>
        </WorkMenuSub>,
      );
      await openByKeyboard(view);
      const opener = view.getByRole('menuitem', { name: 'Move to project' });
      // By the press alone: the pointer's own moves are the test's.
      fireEvent.click(opener);
      const website = await view.findByRole('menuitem', { name: 'Website' });
      const card = website.closest<HTMLElement>('[role="menu"]');
      if (card === null) throw new Error('no submenu');
      card.dataset['side'] = 'left';
      spyOn(card, 'getBoundingClientRect').mockReturnValue(new DOMRect(100, 0, 200, 300));
      const at = (x: number): PointerEventInit => ({
        bubbles: true,
        pointerType: 'mouse',
        clientX: x,
        clientY: 20,
      });
      // The way before it: to the right.
      fireEvent(opener, new PointerEvent('pointermove', at(390)));
      fireEvent(opener, new PointerEvent('pointermove', at(400)));
      return {
        opener,
        website,
        step: async ({ x, into = document.body }): Promise<void> => {
          await act(async () => {
            opener.dispatchEvent(new PointerEvent('pointerout', { ...at(x), relatedTarget: into }));
            await Promise.resolve();
          });
        },
      };
    };

    test('and is on its way to it finds it open, though it went the other way before', async () => {
      const { opener, step } = await crossing();
      await step({ x: 320 });
      expect(opener.getAttribute('aria-expanded')).toBe('true');
    });

    test('and goes away from it closes it', async () => {
      const { opener, step } = await crossing();
      await step({ x: 480 });
      expect(opener.getAttribute('aria-expanded')).toBe('false');
    });

    test('and is in it already finds it open, whichever side it came from', async () => {
      const { opener, website, step } = await crossing();
      await step({ x: 480, into: website });
      expect(opener.getAttribute('aria-expanded')).toBe('true');
    });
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

describe('a List cell’s menu (D-458, #2025)', () => {
  const drawChoices = async (
    inCell: boolean,
    chosen: string | null,
  ): ReturnType<typeof renderApp> =>
    await renderApp(
      <WorkMenu
        label="Priority"
        inCell={inCell}
        trigger={<button type="button">Priority of OM-12: High</button>}
      >
        {['Urgent', 'High', 'Low'].map((name, at) => (
          <WorkMenuChoice
            key={name}
            checked={name === chosen}
            shortcut={String(at + 1)}
            onSelect={nothing}
          >
            {name}
          </WorkMenuChoice>
        ))}
      </WorkMenu>,
    );
  const openIt = async (view: Awaited<ReturnType<typeof renderApp>>): Promise<HTMLElement> => {
    view.getByRole('button', { name: 'Priority of OM-12: High' }).focus();
    await person().keyboard('{Enter}');
    return await view.findByRole('menu');
  };
  /** The digits a choice draws at its end, whatever draws them. */
  const keyOf = (choice: HTMLElement): string | null =>
    [...choice.querySelectorAll('[aria-hidden="true"]')]
      .map((each) => each.textContent)
      .find((words) => /^\d$/.test(words)) ?? null;

  test('is named by its label, not its button; opens on the chosen choice; every choice keeps its key and says it', async () => {
    const view = await drawChoices(true, 'High');
    const menu = await openIt(view);
    expect(menu.getAttribute('aria-label')).toBe('Priority');
    expect(menu.hasAttribute('aria-labelledby')).toBe(false);
    expect(view.getByRole('menu', { name: 'Priority' })).toBe(menu);
    expectFocusOn(view.getByRole('menuitemradio', { name: 'High' }));
    const choices = view.getAllByRole('menuitemradio');
    expect(choices.map((choice) => choice.getAttribute('aria-keyshortcuts'))).toEqual([
      '1',
      '2',
      '3',
    ]);
    // The chosen one keeps its key beside its check, which the others keep room for, unseen.
    expect(choices.map(keyOf)).toEqual(['1', '2', '3']);
    expect(choices.map((choice) => choice.querySelectorAll('svg').length)).toEqual([1, 1, 1]);
    expect(choices.map((choice) => choice.querySelector('svg.invisible') !== null)).toEqual([
      true,
      false,
      true,
    ]);
    await person().keyboard('{ArrowDown}');
    expectFocusOn(view.getByRole('menuitemradio', { name: 'Low' }));
    await expectNoAxeViolations(menu);
  });

  test('a choice with no key (a tenth status) keeps the check’s room and says no key', async () => {
    const view = await renderApp(
      <WorkMenu label="Status" inCell trigger={<button type="button">Status of Raf: Tenth</button>}>
        <WorkMenuChoice checked={false} shortcut="9" onSelect={nothing}>
          Ninth
        </WorkMenuChoice>
        <WorkMenuChoice checked onSelect={nothing}>
          Tenth
        </WorkMenuChoice>
      </WorkMenu>,
    );
    view.getByRole('button', { name: 'Status of Raf: Tenth' }).focus();
    await person().keyboard('{Enter}');
    await view.findByRole('menu', { name: 'Status' });
    const [ninth, tenth] = view.getAllByRole('menuitemradio');
    expect(ninth?.getAttribute('aria-keyshortcuts')).toBe('9');
    expect(tenth?.hasAttribute('aria-keyshortcuts')).toBe(false);
    expect(ninth?.querySelector('svg.invisible')).not.toBeNull();
    expect(tenth?.querySelector('svg:not(.invisible)')).not.toBeNull();
    expect(tenth === undefined ? null : keyOf(tenth)).toBeNull();
    expectFocusOn(view.getByRole('menuitemradio', { name: 'Tenth' }));
  });

  test('with nothing chosen it opens as any menu does, on its first choice from the keyboard', async () => {
    const view = await drawChoices(true, null);
    await openIt(view);
    expectFocusOn(view.getByRole('menuitemradio', { name: 'Urgent' }));
  });

  test('any other menu is named by its button, the chosen one its check alone; each key is said as a key', async () => {
    const view = await drawChoices(false, 'High');
    const menu = await openIt(view);
    expect(view.getByRole('menu', { name: 'Priority of OM-12: High' })).toBe(menu);
    expectFocusOn(view.getByRole('menuitemradio', { name: 'Urgent' }));
    const choices = view.getAllByRole('menuitemradio');
    // The chosen one keeps its key, which still chooses it, though its check is drawn in the key's place.
    expect(choices.map((choice) => choice.getAttribute('aria-keyshortcuts'))).toEqual([
      '1',
      '2',
      '3',
    ]);
    expect(choices.map(keyOf)).toEqual(['1', null, '3']);
  });
});

describe('the keys a menu draws', () => {
  /** A media query answered for one device: only touch (a phone), or not (a desk, an iPad with a keyboard). */
  const onADevice = (touchOnly: boolean): (() => void) => {
    const spy = spyOn(window, 'matchMedia').mockImplementation(((query: string) => ({
      matches: touchOnly && query === TOUCH_ONLY_QUERY,
      addEventListener: (): void => undefined,
      removeEventListener: (): void => undefined,
    })) as unknown as typeof window.matchMedia);
    return (): void => {
      spy.mockRestore();
    };
  };

  const keyed = (inCell: boolean): React.JSX.Element => (
    <WorkMenu label="Options" inCell={inCell} trigger={<button type="button">Options</button>}>
      <WorkMenuItem onSelect={nothing} shortcut="F2">
        Rename
      </WorkMenuItem>
      <WorkMenuChoice checked={false} onSelect={nothing} shortcut="7">
        Blocked
      </WorkMenuChoice>
    </WorkMenu>
  );

  for (const inCell of [false, true]) {
    const where = inCell ? 'a List cell’s menu' : 'a menu';

    test(`${where} draws none on a device that is only touch, where there is no key to press`, async () => {
      const restore = onADevice(true);
      try {
        const view = await renderApp(keyed(inCell));
        await openByKeyboard(view);
        const menu = view.getByRole('menu');
        expect(menu.textContent).not.toContain('F2');
        expect(menu.textContent).not.toContain('7');
      } finally {
        restore();
      }
    });

    test(`${where} draws them where a keyboard may be`, async () => {
      const restore = onADevice(false);
      try {
        const view = await renderApp(keyed(inCell));
        await openByKeyboard(view);
        const menu = view.getByRole('menu');
        expect(menu.textContent).toContain('F2');
        expect(menu.textContent).toContain('7');
      } finally {
        restore();
      }
    });
  }

  test('a key is said as a key in every menu, by the names a browser knows the keys by', async () => {
    const view = await renderApp(
      <WorkMenu label="Options" trigger={<button type="button">Options</button>}>
        <WorkMenuItem onSelect={nothing} shortcut="⌥↑">
          Move up
        </WorkMenuItem>
        <WorkMenuChoice checked={false} onSelect={nothing} shortcut="2">
          High
        </WorkMenuChoice>
      </WorkMenu>,
    );
    await openByKeyboard(view);
    const up = view.getByRole('menuitem', { name: 'Move up' });
    expect(up.getAttribute('aria-keyshortcuts')).toBe('Alt+ArrowUp');
    // Named by its content, which leaves the drawn key out: a name pointed at its words alone fails axe's visible-words rule.
    expect(up.getAttribute('aria-labelledby')).toBeNull();
    const high = view.getByRole('menuitemradio', { name: 'High' });
    expect(high.getAttribute('aria-keyshortcuts')).toBe('2');
  });

  test('how many a choice would show is said after its name, and is no key', async () => {
    const view = await draw(
      <WorkMenuChoice checked={false} onSelect={nothing} count="4">
        Overdue
      </WorkMenuChoice>,
    );
    await openByKeyboard(view);
    const choice = view.getByRole('menuitemradio', { name: 'Overdue' });
    expect(descriptionOf(choice)).toBe('4');
    expect(choice.getAttribute('aria-keyshortcuts')).toBeNull();
    expect(choice.textContent).toContain('4');
  });

  test('a List cell’s choice still says its key to a screen reader on a device that is only touch', async () => {
    const restore = onADevice(true);
    try {
      const view = await renderApp(keyed(true));
      await openByKeyboard(view);
      const choice = view.getByRole('menuitemradio', { name: 'Blocked' });
      expect(choice.getAttribute('aria-keyshortcuts')).toBe('7');
    } finally {
      restore();
    }
  });
});
