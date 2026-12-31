/**
 * The List's column heads resize, move and open their menu (D-440, spec §4.1, §5):
 *
 * - the column menu opens from the chevron, a right click, Shift+F10, the menu key and Alt+↓ on a focused head, and gives the
 *   focus back to the head; its sorts, moves, hiding and widths each change the address and are said;
 * - Width… resizes from the keyboard: ← → 4 px, Shift 32 px, Enter keeps, Escape puts it back;
 * - a grip dragged writes the width on the frame alone — **nothing is drawn again until it is let go** — and is the view's then;
 *   a double click puts the standard width back; Escape puts the width back;
 * - a head dragged among the others lands where its line is; Escape puts it back; the click that ends a drag sorts nothing.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { expectNoAxeViolations } from '../../../testing/axe';
import { expectFocusOn } from '../../../testing/focus';
import { installDom } from '../../../testing/dom';
import { holdMenuFade } from '../../../testing/menu-fade';
import { person } from '../../../testing/user';
import {
  clearToasts,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const grid = (world: World): HTMLElement => within(world.main()).getByRole('treegrid');
/** A head by the start of its name: a sorted head's name says its place too. */
const head = (world: World, name: string): HTMLElement =>
  must(
    within(grid(world))
      .getAllByRole('columnheader')
      .find((each) => (each.getAttribute('aria-label') ?? each.textContent).startsWith(name)),
  );
const headKeys = (world: World): readonly string[] =>
  [...grid(world).querySelectorAll<HTMLElement>('[data-head-col]')].map(
    (each) => each.dataset['headCol'] ?? '',
  );
const param = (world: World, name: string): string | null =>
  new URLSearchParams(world.here().split('?')[1] ?? '').get(name);
/** The words on the screen's polite line. */
const said = (world: World, words: string): boolean =>
  world.view.queryAllByText(words).some((each) => each.closest('[role="status"]') !== null);
const theMenu = (world: World, name: string): HTMLElement =>
  world.view.getByRole('menu', { name: `${name} column` });
const items = (menu: HTMLElement): readonly string[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map(
      (each) =>
        // Its first line, its words; a second line is why it is off.
        `${each.querySelector('.truncate')?.textContent ?? ''}${each.hasAttribute('data-disabled') ? ' (off)' : ''}`,
    );
const frameOf = (world: World): HTMLElement =>
  must(world.main().querySelector<HTMLElement>('[data-list-frame]'));
const press = async (key: string, init: Partial<KeyboardEventInit> = {}): Promise<void> => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
  await settle();
};

/** The width's part of the open menu of a column. */
const widthMenu = async (world: World, column: string): Promise<HTMLElement> => {
  await person().click(within(theMenu(world, column)).getByRole('menuitem', { name: 'Width' }));
  return await world.view.findByRole('menu', { name: 'Width' });
};

describe('the column menu', () => {
  test('Shift+F10 on a focused head opens it under the head; Escape gives the focus back to the head', async () => {
    const world = await open();
    head(world, 'Due').focus();
    await press('F10', { shiftKey: true });
    const menu = theMenu(world, 'Due');
    expect(items(menu)).toEqual([
      'Sort ascending',
      'Sort descending',
      'Filter…',
      'Group by due date',
      'Move left',
      'Move right',
      'Hide column',
      'Width',
    ]);
    // The width as it is stands beside the word, and is said after it; what changes it is one level in.
    const width = within(menu).getByRole('menuitem', { name: 'Width' });
    expect(width.textContent).toBe('Width96px');
    expect(
      world.view.container.ownerDocument.getElementById(
        must(width.getAttribute('aria-describedby')),
      )?.textContent,
    ).toBe('96px');
    expect(items(await widthMenu(world, 'Due'))).toEqual([
      'Narrower',
      'Wider',
      'Reset width (off)',
      'Set with the arrow keys',
    ]);
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(head(world, 'Due'));
    await leave(world);
  });

  test('gone elsewhere while its menu fades, the person keeps the focus: the head does not take it (#2624)', async () => {
    const fade = holdMenuFade();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    try {
      const world = await open();
      head(world, 'Due').focus();
      await press('F10', { shiftKey: true });
      await person().keyboard('{Escape}');
      act(() => {
        elsewhere.focus();
      });
      fade.end();
      await settle();
      expect(world.view.queryByRole('menu')).toBeNull();
      expectFocusOn(elsewhere);
      await leave(world);
    } finally {
      fade.release();
      elsewhere.remove();
    }
  });

  test('Alt+↓ opens it too, and the page’s own Alt+↓ (the next unread channel) does not hear it', async () => {
    const world = await open();
    const before = world.here();
    head(world, 'Status').focus();
    await person().keyboard('{Alt>}{ArrowDown}{/Alt}');
    await settle();
    expect(theMenu(world, 'Status')).toBeDefined();
    expect(world.here()).toBe(before);
    await leave(world);
  });

  test('the menu key, a right click and the chevron open it', async () => {
    const world = await open();
    head(world, 'Assignee').focus();
    await press('ContextMenu');
    expect(theMenu(world, 'Assignee')).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    fireEvent.contextMenu(head(world, 'Priority'), { clientX: 400, clientY: 20 });
    await settle();
    expect(theMenu(world, 'Priority')).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    const chevron = must(head(world, 'Estimate').querySelector<HTMLElement>('[data-head-menu]'));
    // Out of the head's name and of the tab order: the keys open the menu from the head itself, which says which they are.
    // No `aria-haspopup`: Enter on the head sorts.
    expect(chevron.getAttribute('aria-hidden')).toBe('true');
    expect(head(world, 'Estimate').getAttribute('aria-keyshortcuts')).toBe(
      'Shift+F10 Alt+ArrowDown Alt+ArrowLeft Alt+ArrowRight',
    );
    // Item has the menu, and is never moved.
    expect(head(world, 'Item').getAttribute('aria-keyshortcuts')).toBe('Shift+F10 Alt+ArrowDown');
    expect(head(world, 'Estimate').hasAttribute('aria-haspopup')).toBe(false);
    // A drag the browser would begin of its own, over selected text, is refused: the pointer's events carry a head.
    expect(fireEvent.dragStart(chevron)).toBe(false);
    fireEvent.click(chevron);
    await settle();
    expect(theMenu(world, 'Estimate')).toBeDefined();
    // The chevron's click sorts nothing.
    expect(param(world, 'sort')).toBeNull();
    await leave(world);
  });

  test('sorts: ascending and descending alone, then added to a chain, flipped in it and removed from it, each said', async () => {
    const world = await open();
    const choose = async (column: string, item: string): Promise<void> => {
      head(world, column).focus();
      await press('F10', { shiftKey: true });
      await person().click(within(theMenu(world, column)).getByRole('menuitem', { name: item }));
      await settle();
    };
    await choose('Due', 'Sort descending');
    expect(param(world, 'sort')).toBe('due.desc');
    expect(said(world, 'Sorted by Due, descending')).toBe(true);
    await choose('Due', 'Sort ascending');
    expect(param(world, 'sort')).toBe('due');
    // Alone in the sort, the two above say it all: no Add or Flip, but Remove.
    head(world, 'Due').focus();
    await press('F10', { shiftKey: true });
    expect(items(theMenu(world, 'Due')).slice(0, 3)).toEqual([
      'Sort ascending',
      'Sort descending',
      'Remove from the sort',
    ]);
    await person().keyboard('{Escape}');
    await settle();
    // Priority joins in its natural direction, most urgent first.
    await choose('Priority', 'Add to the sort');
    expect(param(world, 'sort')).toBe('due.asc,priority.desc');
    await choose('Priority', 'Flip in the sort');
    expect(param(world, 'sort')).toBe('due.asc,priority.asc');
    await choose('Status', 'Add to the sort');
    expect(param(world, 'sort')).toBe('due.asc,priority.asc,status.asc');
    // Three is the most: a fourth is offered, off, with its reason.
    head(world, 'Assignee').focus();
    await press('F10', { shiftKey: true });
    const add = within(theMenu(world, 'Assignee')).getByRole('menuitem', {
      name: 'Add to the sort',
    });
    expect(add.getAttribute('aria-disabled')).toBe('true');
    expect(add.textContent).toContain('Three sorts at most');
    await person().keyboard('{Escape}');
    await settle();
    await choose('Due', 'Remove from the sort');
    expect(param(world, 'sort')).toBe('priority.asc,status.asc');
    await leave(world);
  });

  test('Move left and right: the head moves, the address keeps the order, the focus stays on the head, and it is said', async () => {
    const world = await open();
    const choose = async (column: string, item: string): Promise<void> => {
      head(world, column).focus();
      await press('F10', { shiftKey: true });
      await person().click(within(theMenu(world, column)).getByRole('menuitem', { name: item }));
      await settle();
    };
    await choose('Due', 'Move left');
    expect(headKeys(world)).toEqual(['title', 'status', 'due', 'assignee', 'priority', 'estimate']);
    expect(param(world, 'cols')).toBe('status,due,assignee,priority,estimate');
    expect(said(world, 'Due moved to place 3')).toBe(true);
    expectFocusOn(head(world, 'Due'));
    // At either end the move that has no place is off.
    head(world, 'Status').focus();
    await press('F10', { shiftKey: true });
    expect(items(theMenu(world, 'Status'))).toContain('Move left (off)');
    await person().keyboard('{Escape}');
    await settle();
    await choose('Due', 'Move right');
    expect(param(world, 'cols')).toBeNull();
    await leave(world);
  });

  test('however it is opened, it hangs under its head’s lower edge, from the edge of the column that is in sight', async () => {
    const world = await open();
    /** A frame from 100 to 700 scrolled sideways, Item pinned to 400: Status half under Item, Due whole, Estimate cut by the frame. */
    const places: Readonly<Record<string, readonly [number, number]>> = {
      title: [136, 264],
      status: [340, 128],
      due: [500, 96],
      estimate: [660, 100],
    };
    grid(world).getBoundingClientRect = (): DOMRect => new DOMRect(100, 200, 600, 500);
    must(world.main().querySelector('[data-list-frame]')).setAttribute('data-pinned', '');
    for (const [key, [x, width]] of Object.entries(places))
      must(
        grid(world).querySelector<HTMLElement>(`[data-head-col="${key}"]`),
      ).getBoundingClientRect = (): DOMRect => new DOMRect(x, 200, width, 36);
    const anchor = (): readonly number[] => {
      const { style } = must(document.querySelector<HTMLElement>('[data-context-anchor]'));
      const [left, top, width, height] = [style.left, style.top, style.width, style.height].map(
        Number.parseFloat,
      );
      return [left ?? 0, (left ?? 0) + (width ?? 0), (top ?? 0) + (height ?? 0)];
    };
    for (const [name, left, right] of [
      ['Item', 136, 400],
      ['Status', 400, 468],
      ['Due', 500, 596],
      ['Estimate', 660, 700],
    ] as const) {
      const opened = {
        'a right press': (): unknown =>
          fireEvent.contextMenu(head(world, name), { clientX: right - 5, clientY: 210 }),
        'its button': (): unknown =>
          fireEvent.click(must(head(world, name).querySelector('[data-head-menu]'))),
        'the keys': (): unknown =>
          fireEvent.keyDown(head(world, name), { key: 'F10', shiftKey: true }),
      };
      for (const [how, act] of Object.entries(opened)) {
        act();
        await settle();
        expect([name, how, ...anchor()]).toEqual([name, how, left, right, 236]);
        await person().keyboard('{Escape}');
        await settle();
      }
    }
    await leave(world);
  });

  test('Hide column: the head goes, the address says it, the focus is on the head that takes its place', async () => {
    const world = await open();
    head(world, 'Assignee').focus();
    await press('F10', { shiftKey: true });
    await person().click(
      within(theMenu(world, 'Assignee')).getByRole('menuitem', { name: 'Hide column' }),
    );
    await settle();
    expect(headKeys(world)).toEqual(['title', 'status', 'due', 'priority', 'estimate']);
    expect(said(world, 'Assignee hidden')).toBe(true);
    expectFocusOn(head(world, 'Due'));
    await leave(world);
  });

  test('Item offers its sorts and its width alone: it is never moved or hidden', async () => {
    const world = await open();
    head(world, 'Item').focus();
    await press('F10', { shiftKey: true });
    expect(items(theMenu(world, 'Item'))).toEqual(['Sort ascending', 'Sort descending', 'Width']);
    await leave(world);
  });

  test('passes axe with the chevrons, the grips and the menu open', async () => {
    const world = await open();
    head(world, 'Due').focus();
    await expectNoAxeViolations(world.main());
    await press('F10', { shiftKey: true });
    await expectNoAxeViolations(theMenu(world, 'Due'));
    await leave(world);
  });
});

describe('the width from the keyboard', () => {
  const widthMode = async (world: World, column: string): Promise<void> => {
    head(world, column).focus();
    await press('F10', { shiftKey: true });
    await person().click(
      within(await widthMenu(world, column)).getByRole('menuitem', {
        name: 'Set with the arrow keys',
      }),
    );
    await settle();
  };

  test('→ 4 px and Shift+→ 32 px on the frame alone; Enter keeps it in the address and says it; the head kept its focus', async () => {
    const world = await open();
    await widthMode(world, 'Due');
    expectFocusOn(head(world, 'Due'));
    expect(
      said(
        world,
        'Due is 96px wide. Left and right arrows change it, with Shift in bigger steps. Enter keeps it, Escape puts it back',
      ),
    ).toBe(true);
    await press('ArrowRight');
    await press('ArrowRight', { shiftKey: true });
    // The width as it stands, beside the words, and on the frame; the view is not changed yet.
    expect(head(world, 'Due').textContent).toContain('132px');
    expect(frameOf(world).style.getPropertyValue('--cols')).toContain('132px');
    expect(param(world, 'w')).toBeNull();
    // Neither the grid's ← → nor a sort hears the keys.
    expectFocusOn(head(world, 'Due'));
    await press('Enter');
    expect(param(world, 'w')).toBe('due.132');
    expect(param(world, 'sort')).toBeNull();
    expect(said(world, 'Due is 132px wide')).toBe(true);
    expect(head(world, 'Due').textContent).not.toContain('132px');
    await leave(world);
  });

  test('← goes no narrower than the column’s least; Escape puts the width back and says so', async () => {
    const world = await open();
    const before = frameOf(world).style.getPropertyValue('--cols');
    await widthMode(world, 'Due');
    await press('ArrowLeft', { shiftKey: true });
    await press('ArrowLeft');
    // Due is 80 at the least.
    expect(head(world, 'Due').textContent).toContain('80px');
    expect(frameOf(world).style.getPropertyValue('--cols')).not.toBe(before);
    await press('Escape');
    expect(param(world, 'w')).toBeNull();
    expect(frameOf(world).style.getPropertyValue('--cols')).toBe(before);
    expect(said(world, 'Due back to 96px')).toBe(true);
    // Escape went no further: the focus is still on the head, not on the rows.
    expectFocusOn(head(world, 'Due'));
    await leave(world);
  });

  test('the focus leaving keeps the width', async () => {
    const world = await open();
    await widthMode(world, 'Status');
    await press('ArrowRight');
    act(() => {
      head(world, 'Status').blur();
    });
    await settle();
    expect(param(world, 'w')).toBe('status.132');
    await leave(world);
  });

  test('a grip pressed in the width mode keeps its width, and the drag works from it: neither writes the other back', async () => {
    const world = await open();
    await widthMode(world, 'Due');
    await press('ArrowRight');
    fireEvent.pointerDown(must(head(world, 'Status').querySelector<HTMLElement>('[data-grip]')), {
      button: 0,
      clientX: 500,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 540, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 540, pointerId: 1 });
    await settle();
    expect(param(world, 'w')?.split(',').toSorted()).toEqual(['due.100', 'status.168']);
    await leave(world);
  });

  test('Narrower and Wider in the menu change the width a press at a time, the menu staying open (WCAG 2.5.7)', async () => {
    const world = await open();
    head(world, 'Due').focus();
    await press('F10', { shiftKey: true });
    const menu = await widthMenu(world, 'Due');
    await person().click(within(menu).getByRole('menuitem', { name: 'Wider' }));
    await settle();
    expect(param(world, 'w')).toBe('due.128');
    expect(said(world, 'Due is 128px wide')).toBe(true);
    expect(theMenu(world, 'Due')).toBeDefined();
    await person().click(within(menu).getByRole('menuitem', { name: 'Narrower' }));
    await person().click(within(menu).getByRole('menuitem', { name: 'Narrower' }));
    await settle();
    // 96 is Due's standard, so the address drops it; 64 is under its least, 80.
    expect(param(world, 'w')).toBe('due.80');
    const narrower = within(menu).getByRole('menuitem', {
      name: /^Narrower/,
    });
    expect(narrower.getAttribute('aria-disabled')).toBe('true');
    expect(narrower.textContent).toContain('At its narrowest, 80px');
    await leave(world);
  });

  test('Reset width from the menu gives the standard width back', async () => {
    const world = await open({ path: '?w=due.140' });
    head(world, 'Due').focus();
    await press('F10', { shiftKey: true });
    await person().click(
      within(await widthMenu(world, 'Due')).getByRole('menuitem', { name: 'Reset width' }),
    );
    await settle();
    expect(param(world, 'w')).toBeNull();
    expect(said(world, 'Due back to 96px')).toBe(true);
    await leave(world);
  });
});

describe('a grip dragged', () => {
  const gripOf = (world: World, column: string): HTMLElement =>
    must(head(world, column).querySelector<HTMLElement>('[data-grip]'));

  test('a finger let go within the slop sorts the head under it and resizes nothing; past it, a drag', async () => {
    const world = await open();
    // Priority's grip, and the finger on the head before it, as a grip that lies before its edge has it.
    const under = head(world, 'Due');
    under.getBoundingClientRect = (): DOMRect => new DOMRect(300, 0, 100, 36);
    const finger = { pointerType: 'touch', pointerId: 1 } as const;
    fireEvent.pointerDown(gripOf(world, 'Priority'), { button: 0, clientX: 390, ...finger });
    fireEvent.pointerMove(window, { clientX: 393, ...finger });
    fireEvent.pointerUp(window, { clientX: 393, ...finger });
    fireEvent.click(gripOf(world, 'Priority'), { clientX: 393, detail: 1 });
    await settle();
    expect(param(world, 'sort')).toBe('due');
    expect(param(world, 'w')).toBeNull();
    fireEvent.pointerDown(gripOf(world, 'Priority'), { button: 0, clientX: 390, ...finger });
    fireEvent.pointerMove(window, { clientX: 430, ...finger });
    fireEvent.pointerUp(window, { clientX: 430, ...finger });
    await settle();
    expect(param(world, 'w')).toContain('priority.');
    expect(param(world, 'sort')).toBe('due');
    // A mouse's click on a grip sorts nothing, as before.
    fireEvent.pointerDown(gripOf(world, 'Priority'), {
      button: 0,
      clientX: 390,
      pointerType: 'mouse',
      pointerId: 1,
    });
    fireEvent.pointerUp(window, { clientX: 390, pointerType: 'mouse', pointerId: 1 });
    fireEvent.click(gripOf(world, 'Priority'), { clientX: 390 });
    await settle();
    expect(param(world, 'sort')).toBe('due');
    await leave(world);
  });

  test('a finger’s click that a browser moved to another column does what was pressed, where it was pressed', async () => {
    const world = await open();
    const due = head(world, 'Due');
    due.getBoundingClientRect = (): DOMRect => new DOMRect(300, 0, 100, 36);
    const finger = { pointerType: 'touch', pointerId: 1, button: 0, clientX: 398 } as const;
    must(due.querySelector('[data-head-menu]')).getBoundingClientRect = (): DOMRect =>
      new DOMRect(300, 0, 44, 36);
    const nextButton = must(head(world, 'Priority').querySelector('[data-head-menu]'));
    // A press the browser took back for a scroll leaves nothing behind.
    fireEvent.pointerDown(due, finger);
    fireEvent.pointerCancel(due, finger);
    fireEvent.click(head(world, 'Status'), { detail: 1 });
    await settle();
    expect(param(world, 'sort')).toBe('status');
    // A press that ended with no click (held, or slid away): a key's or a program's click is its own head's, and ends it.
    fireEvent.pointerDown(due, finger);
    fireEvent.click(head(world, 'Priority'));
    await settle();
    expect(param(world, 'sort')).toBe('priority');
    fireEvent.click(head(world, 'Status'), { detail: 1 });
    await settle();
    expect(param(world, 'sort')).toBe('status');
    // Pressed on Due, given to the next head's menu button: Due sorts and no menu opens.
    fireEvent.pointerDown(due, finger);
    fireEvent.click(nextButton, { detail: 1 });
    await settle();
    expect(param(world, 'sort')).toBe('due');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    // Pressed on Due's button, given to the next head: Due's menu.
    fireEvent.pointerDown(due, { ...finger, clientX: 320 });
    fireEvent.click(head(world, 'Priority'), { detail: 1 });
    await settle();
    expect(theMenu(world, 'Due')).toBeDefined();
    expect(param(world, 'sort')).toBe('due');
    await leave(world);
  });

  test('draws no row while it moves — nothing at all is committed — and is the view’s once let go, said', async () => {
    let commits = 0;
    const world = await open({
      onCommit: () => {
        commits += 1;
      },
    });
    const grip = gripOf(world, 'Due');
    const frameBefore = frameOf(world).style.getPropertyValue('--cols');
    commits = 0;
    fireEvent.pointerDown(grip, { button: 0, clientX: 500, pointerId: 1 });
    for (let step = 1; step <= 20; step += 1)
      fireEvent.pointerMove(window, { clientX: 500 + step * 2, pointerId: 1 });
    await settle();
    expect(commits).toBe(0);
    expect(frameOf(world).style.getPropertyValue('--cols')).not.toBe(frameBefore);
    expect(param(world, 'w')).toBeNull();
    fireEvent.pointerUp(window, { clientX: 540, pointerId: 1 });
    await settle();
    expect(commits).toBeGreaterThan(0);
    // A frame not measured (0 px) has no room to spare: the grip is on the end edge, 40 px to the right is 136.
    expect(param(world, 'w')).toBe('due.136');
    expect(said(world, 'Due is 136px wide')).toBe(true);
    // The click the drag ends with sorts nothing.
    fireEvent.click(grip);
    await settle();
    expect(param(world, 'sort')).toBeNull();
    await leave(world);
  });

  test('snaps to 4 px within the column’s bounds', async () => {
    const world = await open();
    fireEvent.pointerDown(gripOf(world, 'Priority'), { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 503, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 1500, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 1500, pointerId: 1 });
    await settle();
    // Priority is 180 at the most.
    expect(param(world, 'w')).toBe('priority.180');
    fireEvent.pointerDown(gripOf(world, 'Priority'), { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 467, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 467, pointerId: 1 });
    await settle();
    // 180 − 33 is 147, on the step 148.
    expect(param(world, 'w')).toBe('priority.148');
    await leave(world);
  });

  test('Escape puts the width back and goes no further; a double click gives the standard width back', async () => {
    const world = await open({ path: '?w=status.160' });
    const before = frameOf(world).style.getPropertyValue('--cols');
    fireEvent.pointerDown(gripOf(world, 'Status'), { button: 0, clientX: 500, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 560, pointerId: 1 });
    expect(frameOf(world).style.getPropertyValue('--cols')).not.toBe(before);
    fireEvent.keyDown(window, { key: 'Escape' });
    expect(frameOf(world).style.getPropertyValue('--cols')).toBe(before);
    fireEvent.pointerUp(window, { clientX: 560, pointerId: 1 });
    await settle();
    expect(param(world, 'w')).toBe('status.160');
    fireEvent.doubleClick(gripOf(world, 'Status'));
    await settle();
    expect(param(world, 'w')).toBeNull();
    expect(said(world, 'Status back to 128px')).toBe(true);
    await leave(world);
  });
});

describe('a head dragged among the others', () => {
  /** Lays the heads out side by side, 100 px each from 0, as a desk's frame would: what a drop is measured against. */
  const layOut = (world: World): void => {
    for (const [at, each] of [
      ...grid(world).querySelectorAll<HTMLElement>('[data-head-col]'),
    ].entries())
      each.getBoundingClientRect = (): DOMRect => new DOMRect(at * 100, 0, 100, 36);
  };

  test('lands where its line is drawn, said; the click it ends with sorts nothing', async () => {
    const world = await open();
    layOut(world);
    // Heads: Item 0–100, Status 100–200, Assignee 200–300, Due 300–400, Priority 400–500, Estimate 500–600.
    fireEvent.pointerDown(head(world, 'Priority'), {
      button: 0,
      clientX: 450,
      clientY: 10,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 440, clientY: 10, pointerId: 1 });
    fireEvent.pointerMove(window, { clientX: 130, clientY: 10, pointerId: 1 });
    await settle();
    // The line stands at Status's start, and the carried head is faint.
    expect(head(world, 'Status').querySelector('.bg-focus-ring')).not.toBeNull();
    expect(head(world, 'Priority').style.opacity).not.toBe('');
    fireEvent.pointerUp(window, { clientX: 130, clientY: 10, pointerId: 1 });
    fireEvent.click(head(world, 'Priority'));
    await settle();
    expect(headKeys(world)).toEqual(['title', 'priority', 'status', 'assignee', 'due', 'estimate']);
    expect(param(world, 'cols')).toBe('priority,status,assignee,due,estimate');
    expect(said(world, 'Priority moved to place 2')).toBe(true);
    expect(param(world, 'sort')).toBeNull();
    await leave(world);
  });

  test('Escape puts it back: nothing moves, nothing sorts', async () => {
    const world = await open();
    layOut(world);
    fireEvent.pointerDown(head(world, 'Status'), {
      button: 0,
      clientX: 150,
      clientY: 10,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 560, clientY: 10, pointerId: 1 });
    await settle();
    fireEvent.keyDown(window, { key: 'Escape' });
    await settle();
    expect(head(world, 'Status').style.opacity).toBe('');
    fireEvent.pointerUp(window, { clientX: 560, clientY: 10, pointerId: 1 });
    fireEvent.click(head(world, 'Status'));
    await settle();
    expect(param(world, 'cols')).toBeNull();
    expect(param(world, 'sort')).toBeNull();
    await leave(world);
  });

  test('a press that does not travel is a click: it sorts', async () => {
    const world = await open();
    layOut(world);
    fireEvent.pointerDown(head(world, 'Due'), {
      button: 0,
      clientX: 350,
      clientY: 10,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 352, clientY: 11, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 352, clientY: 11, pointerId: 1 });
    fireEvent.click(head(world, 'Due'));
    await settle();
    expect(param(world, 'sort')).toBe('due');
    expect(param(world, 'cols')).toBeNull();
    await leave(world);
  });

  test('Item is never carried', async () => {
    const world = await open();
    layOut(world);
    fireEvent.pointerDown(head(world, 'Item'), {
      button: 0,
      clientX: 50,
      clientY: 10,
      pointerId: 1,
    });
    fireEvent.pointerMove(window, { clientX: 560, clientY: 10, pointerId: 1 });
    fireEvent.pointerUp(window, { clientX: 560, clientY: 10, pointerId: 1 });
    await settle();
    expect(param(world, 'cols')).toBeNull();
    await leave(world);
  });
});
