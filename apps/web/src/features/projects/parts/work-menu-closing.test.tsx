/**
 * A Projects menu leaves with the shared fade (#2624): it stays drawn, closed, until the fade has ended, and its own keys are
 * no longer heard meanwhile. The test DOM runs no animation, so the stylesheet's one is named here and its end is said here.
 */
import * as RadixMenu from '@radix-ui/react-dropdown-menu';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { createRef } from 'react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { WorkMenu, WorkMenuContent, WorkMenuItem } from './work-menu';

installDom();

const motion = document.createElement('style');
motion.textContent = '[role="menu"][data-state="closed"] { animation-name: pop-out; }';

beforeEach(() => {
  document.head.append(motion);
});
afterEach(() => {
  motion.remove();
});

const openMenu = async (heard: string[], chosen: string[] = []): ReturnType<typeof renderApp> => {
  const view = await renderApp(
    <WorkMenu
      label="Options"
      trigger={<button type="button">Options</button>}
      onKeyDown={(event) => {
        heard.push(event.key);
      }}
    >
      <WorkMenuItem
        onSelect={() => {
          chosen.push('Rename');
        }}
      >
        Rename
      </WorkMenuItem>
    </WorkMenu>,
  );
  view.getByRole('button', { name: 'Options' }).focus();
  await person().keyboard('{Enter}');
  await view.findByRole('menu', { name: 'Options' });
  return view;
};

const menuDrawn = (): HTMLElement | null => document.querySelector<HTMLElement>('[role="menu"]');

const endFade = (): void => {
  act(() => {
    menuDrawn()?.dispatchEvent(
      Object.assign(new Event('animationend', { bubbles: true }), { animationName: 'pop-out' }),
    );
  });
};

/** Radix gives the focus back a task after the card has gone. */
const focusSettled = (): Promise<void> =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 0));
  });

describe('a Projects menu that closes', () => {
  test('gives its card to whoever holds a ref to it, as well as to its own', async () => {
    const card = createRef<HTMLDivElement>();
    await renderApp(
      <RadixMenu.Root open>
        <RadixMenu.Trigger>Options</RadixMenu.Trigger>
        {/* No portal, which would hand the card a ref of its own making: an object ref reaches it as it is. */}
        <WorkMenuContent ref={card} onClose={() => undefined}>
          <WorkMenuItem onSelect={() => undefined}>Rename</WorkMenuItem>
        </WorkMenuContent>
      </RadixMenu.Root>,
    );
    expect(card.current?.getAttribute('role')).toBe('menu');
  });

  test('stays drawn, closed, until its fade has ended, then goes and gives the focus back', async () => {
    const view = await openMenu([]);
    await person().keyboard('{Escape}');
    expect(menuDrawn()?.getAttribute('data-state')).toBe('closed');
    endFade();
    expect(menuDrawn()).toBeNull();
    await focusSettled();
    expectFocusOn(view.getByRole('button', { name: 'Options' }));
  });

  test('chooses nothing by a key while it fades: no status’s number and no Enter after Escape', async () => {
    const heard: string[] = [];
    const chosen: string[] = [];
    await openMenu(heard, chosen);
    await person().keyboard('1');
    await person().keyboard('{Escape}');
    await person().keyboard('2{Enter} ');
    expect(heard).toContain('1');
    expect(heard).not.toContain('2');
    expect(chosen).toEqual([]);
    endFade();
  });

  test('leaves the focus where the person has gone since: neither the pointer leaving its item nor its end takes it back', async () => {
    const view = await openMenu([]);
    const elsewhere = document.createElement('button');
    view.container.append(elsewhere);
    await person().keyboard('{Escape}');
    act(() => {
      elsewhere.focus();
    });
    // Pressed through as it fades, the card is left by a pointer that has not moved, and Radix would take the focus to it.
    fireEvent.pointerLeave(view.getByRole('menuitem', { name: 'Rename', hidden: true }), {
      pointerType: 'mouse',
    });
    expectFocusOn(elsewhere);
    endFade();
    await focusSettled();
    expectFocusOn(elsewhere);
  });

  test('tells the menu’s own word that the person has gone, so that it moves no focus of its own (#2624)', async () => {
    const told: boolean[] = [];
    const view = await renderApp(
      <WorkMenu
        label="Options"
        trigger={<button type="button">Options</button>}
        onCloseAutoFocus={(event) => {
          told.push(event.defaultPrevented);
        }}
      >
        <WorkMenuItem onSelect={() => undefined}>Rename</WorkMenuItem>
      </WorkMenu>,
    );
    const elsewhere = document.createElement('button');
    view.container.append(elsewhere);
    for (const goes of [false, true]) {
      view.getByRole('button', { name: 'Options' }).focus();
      await person().keyboard('{Enter}');
      await view.findByRole('menu', { name: 'Options' });
      await person().keyboard('{Escape}');
      if (goes)
        act(() => {
          elsewhere.focus();
        });
      endFade();
      await focusSettled();
    }
    expect(told).toEqual([false, true]);
    expectFocusOn(elsewhere);
  });

  test('gives it back to its button where the focus only fell to the dialog that holds it', async () => {
    const view = await openMenu([]);
    const dialog = view.container;
    dialog.setAttribute('role', 'dialog');
    dialog.tabIndex = -1;
    await person().keyboard('{Escape}');
    act(() => {
      dialog.focus();
    });
    expectFocusOn(dialog);
    endFade();
    await focusSettled();
    expectFocusOn(view.getByRole('button', { name: 'Options' }));
  });

  test('gives it back to its button after a press beside it, though the press put the focus where it landed', async () => {
    const view = await openMenu([]);
    const beside = document.createElement('div');
    beside.tabIndex = -1;
    view.container.append(beside);
    fireEvent.pointerDown(beside, { button: 0, pointerType: 'mouse' });
    act(() => {
      beside.focus();
    });
    fireEvent.pointerUp(beside, { button: 0, pointerType: 'mouse' });
    expect(menuDrawn()?.getAttribute('data-state')).toBe('closed');
    expectFocusOn(beside);
    endFade();
    await focusSettled();
    expectFocusOn(view.getByRole('button', { name: 'Options' }));
  });

  test('leaves it where the person goes by a second act after the press that closed it', async () => {
    const view = await openMenu([]);
    const elsewhere = document.createElement('button');
    view.container.append(elsewhere);
    fireEvent.pointerDown(view.container, { button: 0, pointerType: 'mouse' });
    fireEvent.pointerUp(view.container, { button: 0, pointerType: 'mouse' });
    act(() => {
      elsewhere.focus();
    });
    endFade();
    await focusSettled();
    expectFocusOn(elsewhere);
  });
});
