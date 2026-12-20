/**
 * The List's Fields popover (D-433, spec §4.2) and its columns: the columns a view shows and their order are its own, Start,
 * Created by, Last edited by and Last edited hidden until someone shows them; a choice is the view's state in the address,
 * Modified says it, and Show the default fields gives the standard List's back.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const cellsOf = (row: HTMLElement): number =>
  row.querySelectorAll(':scope > div > [role="gridcell"]').length;

describe('the List’s Fields', () => {
  test('Start and the who and when columns are hidden at first; Fields shows one, the address keeps it, and the default comes back', async () => {
    const world = await open();
    const row = (): HTMLElement => rowOf(world, 'Raf montajı');
    const before = cellsOf(row());
    expect(within(row()).queryByText('Dogancan')).toBeNull();

    // The button says how many of the fields past Item are shown: the launch set's five of ten.
    const button = within(world.main()).getByRole('button', { name: 'Fields 5 of 10 shown' });
    expect(button.textContent).toContain('5/10');
    await person().click(button);
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    const createdBy = within(dialog).getByRole('checkbox', { name: 'Created by' });
    expect(createdBy.getAttribute('aria-checked')).toBe('false');
    expect(
      within(dialog).getByRole('checkbox', { name: 'Start' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(
      within(dialog).getByRole('checkbox', { name: 'Estimate' }).getAttribute('aria-checked'),
    ).toBe('true');
    await person().click(createdBy);
    await settle();
    // The popover stays open, so several are set in one visit; the row draws the column, the address names the shown ones.
    expect(
      within(dialog).getByRole('checkbox', { name: 'Created by' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(cellsOf(row())).toBe(before + 1);
    expect(within(row()).getByText('Dogancan')).toBeDefined();
    expect(decodeURIComponent(world.here())).toContain(
      'cols=status,assignee,due,priority,estimate,createdBy',
    );
    expect(within(dialog).getByRole('status').textContent).toBe('Created by shown');

    // Priority off too: one column fewer.
    await person().click(within(dialog).getByRole('checkbox', { name: 'Priority' }));
    await settle();
    expect(cellsOf(row())).toBe(before);
    expect(within(dialog).getByRole('status').textContent).toBe('Priority hidden');

    await person().click(within(dialog).getByRole('button', { name: 'Show the default fields' }));
    await settle();
    // The button is disabled now; the focus is the popover's, never the page's.
    expectFocusOn(dialog);
    expect(cellsOf(row())).toBe(before);
    expect(within(row()).queryByText('Dogancan')).toBeNull();
    expect(world.here()).not.toContain('cols=');
    await leave(world);
  });

  test('Item is listed first and locked: it has no box to clear and no place to move to', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    const items = within(dialog).getAllByRole('listitem');
    const [first] = items;
    if (first === undefined) throw new Error('Fields lists its columns');
    expect(first.textContent).toContain('Item');
    expect(within(first).queryByRole('checkbox')).toBeNull();
    expect(
      items.map(
        (item) => item.querySelector('[role="checkbox"]')?.getAttribute('aria-label') ?? 'Item',
      ),
    ).toEqual([
      'Item',
      'Status',
      'Assignee',
      'Start',
      'Due',
      'Priority',
      'Estimate',
      'Labels',
      'Created by',
      'Last edited by',
      'Last edited',
    ]);
    await leave(world);
  });

  test('Alt+↓ moves a column one place: the head follows, the address says the order, the focus stays, and it is said', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    within(dialog).getByRole('checkbox', { name: 'Status' }).focus();
    await person().keyboard('{Alt>}{ArrowDown}{/Alt}');
    await settle();
    const heads = [...world.main().querySelectorAll('[role="columnheader"]')].map(
      (head) => head.textContent,
    );
    expect(heads.slice(1, 4)).toEqual(['Item', 'Assignee', 'Status']);
    expect(decodeURIComponent(world.here())).toContain(
      'cols=assignee,status,due,priority,estimate',
    );
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Status');
    expect(within(dialog).getByRole('status').textContent).toBe('Status moved to place 3');
    // Up again, and back where it was: the standard order writes nothing.
    await person().keyboard('{Alt>}{ArrowUp}{/Alt}');
    await settle();
    expect(world.here()).not.toContain('cols=');
    // ↑ and ↓ alone walk the boxes.
    await person().keyboard('{ArrowDown}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Assignee');
    await leave(world);
  });

  test('Alt+↑ moves a column past a hidden one, as the address keeps it; a hidden column does not move', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    // Start is hidden between Assignee and Due: Due goes over it, to Assignee's place.
    within(dialog).getByRole('checkbox', { name: 'Due' }).focus();
    await person().keyboard('{Alt>}{ArrowUp}{/Alt}');
    await settle();
    expect(decodeURIComponent(world.here())).toContain(
      'cols=status,due,assignee,priority,estimate',
    );
    expect(within(dialog).getByRole('status').textContent).toBe('Due moved to place 3');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Due');
    // Start itself, hidden, has no place the address keeps: nothing moves, and it is said why.
    within(dialog).getByRole('checkbox', { name: 'Start' }).focus();
    await person().keyboard('{Alt>}{ArrowUp}{/Alt}');
    await settle();
    expect(decodeURIComponent(world.here())).toContain(
      'cols=status,due,assignee,priority,estimate',
    );
    expect(within(dialog).getByRole('status').textContent).toBe(
      'Start is hidden. Show it to move it',
    );
    const startLine = within(dialog).getByRole('checkbox', { name: 'Start' }).closest('li');
    expect(startLine?.getAttribute('draggable')).toBe('false');
    await leave(world);
  });

  test('a column dragged by its row lands before the one it is dropped on, a line showing where while it is carried', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    const line = (name: string): HTMLElement => {
      const found = within(dialog).getByRole('checkbox', { name }).closest('li');
      if (found === null) throw new Error(`${name} has no row`);
      return found;
    };
    const carried = { effectAllowed: '', setData: (): void => undefined };
    fireEvent.dragStart(line('Priority'), { dataTransfer: carried });
    // Over itself it offers no place; over Status the line shows, and leaves with the pointer.
    fireEvent.dragOver(line('Priority'));
    expect(line('Priority').querySelector('.bg-focus-ring')).toBeNull();
    fireEvent.dragOver(line('Status'));
    expect(line('Status').querySelector('.bg-focus-ring')).not.toBeNull();
    fireEvent.dragLeave(line('Status'));
    expect(line('Status').querySelector('.bg-focus-ring')).toBeNull();
    fireEvent.dragOver(line('Status'));
    fireEvent.drop(line('Status'));
    await settle();
    expect(world.here()).toContain('cols=priority%2Cstatus%2Cassignee%2Cdue%2Cestimate');
    expect(world.view.getByText('Priority moved to place 2')).toBeDefined();
    // A drag let go anywhere else moves nothing and leaves no line.
    fireEvent.dragStart(line('Due'), { dataTransfer: carried });
    fireEvent.dragOver(line('Assignee'));
    fireEvent.dragEnd(line('Due'));
    expect(dialog.querySelector('.bg-focus-ring')).toBeNull();
    expect(world.here()).toContain('cols=priority%2Cstatus%2Cassignee%2Cdue%2Cestimate');
    await leave(world);
  });

  test('opened from the keyboard, Fields gives the focus to its first box', async () => {
    const world = await open();
    const trigger = within(world.main()).getByRole('button', { name: /^Fields/ });
    act(() => {
      trigger.focus();
    });
    await person().keyboard('{Enter}');
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    expectFocusOn(within(dialog).getByRole('checkbox', { name: 'Status' }));
    await leave(world);
  });

  test('a column’s name is its box’s label: a click on it shows or hides the column', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    await person().click(within(dialog).getByText('Start'));
    await settle();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Start' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(within(dialog).getByRole('status').textContent).toBe('Start shown');
    await leave(world);
  });

  test('the width’s way back, Show the default fields and the density keys are 32px targets', async () => {
    const world = await open({ path: '?w=due.120' });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    const back = within(dialog).getByRole('button', {
      name: 'Due: 120px. Back to the standard 96px',
    });
    expect(back.className).toMatch(/\bh-8\b/);
    expect(
      within(dialog).getByRole('button', { name: 'Show the default fields' }).className,
    ).toMatch(/\bh-8\b/);
    for (const key of within(
      within(dialog).getByRole('group', { name: 'Row density' }),
    ).getAllByRole('button'))
      expect(key.className).toMatch(/\bsize-control\b/);
    await leave(world);
  });

  test('a changed width is shown with its way back to the standard one', async () => {
    const world = await open({ path: '?w=due.120' });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    expect(within(dialog).getAllByText('96px').length).toBeGreaterThan(0);
    await person().click(
      within(dialog).getByRole('button', { name: 'Due: 120px. Back to the standard 96px' }),
    );
    await settle();
    expect(world.here()).not.toContain('w=');
    // Said with its column, and the focus goes to that column's box, not to the page.
    expect(within(dialog).getByRole('status').textContent).toBe('Due back to 96px');
    expectFocusOn(within(dialog).getByRole('checkbox', { name: 'Due' }));
    await leave(world);
  });

  test('a link that hides the status column draws no status, in the head or the row', async () => {
    const world = await open({ path: '?fields=status' });
    expect(
      within(rowOf(world, 'Raf montajı')).queryByRole('button', { name: /^Status of/ }),
    ).toBeNull();
    // The who and when columns show, as the link names only status hidden.
    expect(within(rowOf(world, 'Raf montajı')).getByText('Dogancan')).toBeDefined();
    await leave(world);
  });

  test('Fields holds the rows’ density too, which the toolbar gives up to it narrower than a desk', async () => {
    const world = await open();
    const main = within(world.main());
    const toolbarDensity = main.getByRole('group', { name: 'Row density' });
    expect(toolbarDensity.className).toContain('max-desk:hidden');
    const trigger = main.getByRole('button', { name: /^Fields/ });
    // Narrower than a desk the button is its glyph and count, its name kept for a screen reader.
    expect(within(trigger).getByText('Fields').className).toContain('max-desk:sr-only');
    await person().click(trigger);
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    expect(within(dialog).getByText('Rows')).toBeDefined();
    await person().click(
      within(within(dialog).getByRole('group', { name: 'Row density' })).getByRole('button', {
        name: 'Compact rows',
      }),
    );
    expect(
      within(toolbarDensity)
        .getByRole('button', { name: 'Compact rows' })
        .getAttribute('aria-pressed'),
    ).toBe('true');
    // Escape closes it and gives the focus back to the button that opened it.
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog')).toBeNull();
    expectFocusOn(trigger);
    await person().click(within(toolbarDensity).getByRole('button', { name: 'Comfortable rows' }));
    await leave(world);
  });

  test('a grouped List says beside each heading what its work comes to: late, estimate and share done', async () => {
    const world = await open({ path: '?group=assignee' });
    const headings = [...world.main().querySelectorAll<HTMLElement>('[role="row"][aria-level="1"]')]
      .map((row) => row.textContent)
      .filter((words) => words.includes('done'));
    expect(headings.length).toBeGreaterThan(0);
    expect(headings.some((words) => /\d+ late/.test(words))).toBe(true);
    expect(headings.every((words) => /\d+% done/.test(words))).toBe(true);
    await leave(world);
  });

  test('grouped by status, a heading says no share done: every item in it is one or the other', async () => {
    const world = await open({ path: '?group=status' });
    const headings = [...world.main().querySelectorAll('[role="row"][aria-level="1"]')];
    expect(headings.length).toBeGreaterThan(0);
    expect(headings.map((row) => row.textContent).join(' ')).not.toMatch(/\d+% done/);
    await leave(world);
  });

  test('Escape closes Fields even when the first-use hint opens beside it: the hint first, then the menu', async () => {
    window.localStorage.removeItem('purlay.projects.viewsHintSeen');
    // A view someone else shared: a project with only its standard views says it under the bar instead (D-389).
    const shared = {
      id: id(501),
      projectId: PROJECT_ID,
      name: 'Haftalık',
      kind: 'list' as const,
      visibility: 'shared' as const,
      definition: { v: 1 as const },
      createdBy: id(611),
      position: 0,
      createdAt: '2026-12-04T10:00:00.000Z',
      updatedAt: '2026-12-04T10:00:00.000Z',
    };
    const world = await open({
      over: {
        projectViews: () =>
          Promise.resolve({ views: [shared], defaults: { project: null, mine: null } }),
      },
    });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    await person().click(await world.view.findByRole('checkbox', { name: 'Created by' }));
    await world.view.findByText('Make a view of your own');
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByText('Make a view of your own')).toBeNull();
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Fields shown in this view' })).toBeNull();
    await leave(world);
  });
});
