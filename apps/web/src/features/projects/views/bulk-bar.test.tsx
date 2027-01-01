/**
 * The List's bar for many items (design §6.34, G1.8): a range by Shift, all by Ctrl or ⌘ A, Escape letting them go; a due date on
 * twelve items with one refused and listed, eleven kept; a move with one refused for depth; one Undo putting back what was kept.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { ApiError } from '../../../data/errors';
import { typeDay } from '../../../testing/date';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { IDS } from '../../../testing/fixtures';
import { barRoom, type BarRoom } from '../testing/bar-room';
import {
  DOING,
  DONE,
  ITEMS,
  PROJECT,
  STAGE,
  TODO,
  blockingLeadRefusal,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
  wholeLine,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const box = (world: World, title: string): HTMLElement =>
  within(rowOf(world, title)).getByRole('checkbox', { name: `Select ${title}` });

const bar = (world: World): HTMLElement =>
  world.view.getByRole('toolbar', { name: 'Selected items' });

/** The refusal of a change whose session is over, or is another person's by now. */
const SESSION_OVER = new ApiError(401, 'UNAUTHENTICATED', 'Sign in first.');

const chosenCount = (world: World): string | null =>
  world.view.queryByRole('toolbar', { name: 'Selected items' })?.querySelector('span')
    ?.textContent ?? null;

describe('choosing rows', () => {
  test('Shift chooses every row from the last one chosen; Ctrl A chooses them all; Escape lets them go', async () => {
    const world = await open();
    await person().click(box(world, 'Kira sözleşmesi'));
    fireEvent.click(box(world, 'Raf montajı'), { shiftKey: true });
    await settle();
    // Kira sözleşmesi, Tadilat firması seçimi and Raf montajı: the stages between are headings, not rows to choose.
    expect(chosenCount(world)).toBe('3 selected');
    act(() => {
      rowOf(world, 'Raf montajı').focus();
    });
    await person().keyboard('{Escape}');
    await settle();
    expect(chosenCount(world)).toBeNull();
    act(() => {
      rowOf(world, 'Kira sözleşmesi').focus();
    });
    await person().keyboard('{Control>}a{/Control}');
    await settle();
    expect(chosenCount(world)).toBe('3 selected');
    await leave(world);
  });
});

describe('Ctrl or ⌘ A with Shift held', () => {
  test('is the browser’s, as on the Board and in My work: nothing is chosen', async () => {
    const world = await open();
    const row = rowOf(world, 'Kira sözleşmesi');
    act(() => {
      row.focus();
    });
    expect(fireEvent.keyDown(row, { key: 'A', ctrlKey: true, shiftKey: true })).toBe(true);
    await settle();
    expect(chosenCount(world)).toBeNull();
    await leave(world);
  });
});

describe('choosing rows by Shift+arrow', () => {
  test('grows a range row by row past the stages between, the focus going with it; Shift+↑ adds the row above', async () => {
    const world = await open();
    act(() => {
      rowOf(world, 'Kira sözleşmesi').focus();
    });
    await person().keyboard('{Shift>}{ArrowDown}{/Shift}');
    await settle();
    expect(chosenCount(world)).toBe('2 selected');
    await person().keyboard('{Shift>}{ArrowDown}{/Shift}');
    await settle();
    expect(chosenCount(world)).toBe('3 selected');
    expectFocusOn(rowOf(world, 'Raf montajı'));
    expect(box(world, 'Tadilat firması seçimi').getAttribute('aria-checked')).toBe('true');
    await leave(world);
  });

  test('a reader’s Shift+arrow chooses nothing', async () => {
    const world = await open({ guest: true });
    act(() => {
      rowOf(world, 'Kira sözleşmesi').focus();
    });
    await person().keyboard('{Shift>}{ArrowDown}{/Shift}');
    await settle();
    expect(chosenCount(world)).toBeNull();
    await leave(world);
  });
});

describe('letting the chosen rows go from the bar', () => {
  test('Clear or Escape on the bar gives the focus back to the chosen row last focused, else to the first row', async () => {
    const world = await open();
    act(() => {
      rowOf(world, 'Raf montajı').focus();
    });
    await person().keyboard(' ');
    await person().click(box(world, 'Kira sözleşmesi'));
    await settle();
    await person().click(within(bar(world)).getByRole('button', { name: 'Clear selection' }));
    await settle();
    expect(chosenCount(world)).toBeNull();
    expectFocusOn(rowOf(world, 'Raf montajı'));
    // No chosen row was focused: the first row takes it.
    await person().click(box(world, 'Tadilat firması seçimi'));
    act(() => {
      within(bar(world)).getByRole('button', { name: 'Status' }).focus();
    });
    fireEvent.keyDown(within(bar(world)).getByRole('button', { name: 'Status' }), {
      key: 'Escape',
    });
    await settle();
    expect(chosenCount(world)).toBeNull();
    expectFocusOn(rowOf(world, 'Kira sözleşmesi'));
    await leave(world);
  });
});

describe('choosing rows by their boxes', () => {
  test('the head’s box chooses every row shown, is mixed while some are, and lets them all go (addendum Q2)', async () => {
    const world = await open();
    const all = within(world.main()).getByRole('checkbox', { name: 'Select every item shown' });
    expect(all.getAttribute('aria-checked')).toBe('false');
    await person().click(all);
    await settle();
    expect(chosenCount(world)).toBe('3 selected');
    expect(all.getAttribute('aria-checked')).toBe('true');
    await person().click(box(world, 'Raf montajı'));
    expect(all.getAttribute('aria-checked')).toBe('mixed');
    await person().click(all);
    expect(chosenCount(world)).toBe('3 selected');
    await person().click(all);
    await settle();
    expect(chosenCount(world)).toBeNull();
    expect(all.getAttribute('aria-checked')).toBe('false');
    await leave(world);
  });

  test('a reader is offered no head box', async () => {
    const world = await open({ guest: true });
    expect(
      within(world.main()).queryByRole('checkbox', { name: 'Select every item shown' }),
    ).toBeNull();
    await leave(world);
  });

  test('Escape lets the chosen rows go from a box, as a mouse leaves the focus there (r3 S3)', async () => {
    const world = await open();
    await person().click(box(world, 'Kira sözleşmesi'));
    await person().click(box(world, 'Raf montajı'));
    expect(chosenCount(world)).toBe('2 selected');
    expectFocusOn(box(world, 'Raf montajı'));
    await person().keyboard('{Escape}');
    await settle();
    expect(chosenCount(world)).toBeNull();
    await leave(world);
  });
});

describe('the bar', () => {
  test('gives twelve items a due date: one that starts after it is refused and named, eleven kept, one Undo for them all', async () => {
    const twelve = Array.from({ length: 12 }, (_, at) =>
      item(10 + at, {
        parentId: id(1),
        depth: 2,
        title: `Görev ${String(10 + at)}`,
        ...(at === 3 ? { startsOn: '2026-12-20' } : {}),
      }),
    );
    const world = await open({
      items: [item(1, { typeId: ITEMS[0]?.typeId ?? '', title: 'Plan' }), ...twelve],
    });
    act(() => {
      rowOf(world, 'Görev 10').focus();
    });
    await person().keyboard('{Control>}a{/Control}');
    await settle();
    expect(chosenCount(world)).toBe('12 selected');
    await typeDay(within(bar(world)), 'Due date', '15.12.2026');
    await waitFor(
      () => {
        expect(world.updated.filter((each) => each.request.dueOn === '2026-12-15')).toHaveLength(
          11,
        );
      },
      { timeout: 3000 },
    );
    expect(world.updated.some((each) => each.itemId === id(13))).toBe(false);
    const said = await world.view.findByText('Due date set to Dec 15 on 11 items');
    expect(said.parentElement?.textContent).toContain('IZM-13 (it starts after that day)');
    await person().click(
      world.view.getAllByRole('button', { name: 'Undo' }).at(-1) ?? document.body,
    );
    await waitFor(
      () => {
        expect(world.updated.filter((each) => each.request.dueOn === null)).toHaveLength(11);
      },
      { timeout: 3000 },
    );
    await leave(world);
  });

  test('moves the chosen under an item: one too deep there is refused and named, the other moved, and Undo puts it back', async () => {
    const world = await open({
      items: [...ITEMS, item(7, { parentId: id(2), depth: 2, title: 'Montaj planı' })],
    });
    await person().click(box(world, 'Tadilat firması seçimi'));
    await person().click(box(world, 'Raf montajı'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Montaj planı' }));
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(6), request: { parentId: id(7) } }]);
    const said = await world.view.findByText('Moved 1 item to Montaj planı');
    expect(said.parentElement?.textContent).toContain('IZM-4 (it would be too deep there)');
    await person().click(
      world.view.getAllByRole('button', { name: 'Undo' }).at(-1) ?? document.body,
    );
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { parentId: id(2) } });
    await leave(world);
  });

  test('a status for the chosen is said once, with one Undo', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    await person().click(box(world, 'Tadilat firması seçimi'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Status' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /^To do/ }));
    await settle();
    // Raf montajı is To do already: one item changed.
    expect(world.updated).toHaveLength(1);
    expect(await world.view.findByText('Moved 1 item to To do')).toBeDefined();
    await leave(world);
  });

  test('Assignee lists the people as every picker does: the person first, then by name in the screen’s language (r5 Coord 4)', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Assignee' }));
    const menu = await world.view.findByRole('menu', { name: 'Assignee' });
    const [nobody, ...people] = within(menu)
      .getAllByRole('menuitemradio')
      .map((choice) => choice.textContent);
    expect(nobody).toBe('Nobody');
    // Each person's choice draws their face before the name; its initials are no words of the choice.
    expect(people).toEqual(['Dogancan', 'Ayşe Yılmaz']);
    await leave(world);
  });

  test('a priority for the chosen (addendum Q1): between Assignee and Due date, the five with their keys, one Undo', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    await person().click(box(world, 'Tadilat firması seçimi'));
    const names = within(bar(world))
      .getAllByRole('button')
      .map((button) => button.textContent);
    expect(names.indexOf('Priority')).toBe(names.indexOf('Assignee') + 1);
    expect(names.indexOf('Due date')).toBe(names.indexOf('Priority') + 1);
    await person().click(within(bar(world)).getByRole('button', { name: 'Priority' }));
    const menu = await world.view.findByRole('menu', { name: 'Priority' });
    expect(
      within(menu)
        .getAllByRole('menuitemradio')
        .map((choice) => choice.textContent),
      // Both have none yet: it is checked, where the others show their keys.
    ).toEqual(['!Urgent1', 'High2', 'Medium3', 'Low4', '—No priority']);
    expect(
      within(menu)
        .getByRole('menuitemradio', { name: /No priority/ })
        .getAttribute('aria-checked'),
    ).toBe('true');
    // Its key chooses it, as the menu shows beside each.
    await person().keyboard('2');
    await settle();
    expect(world.updated.map((each) => each.request.priority)).toEqual(['high', 'high']);
    expect(await world.view.findByText('Priority set to High on 2 items')).toBeDefined();
    await person().click(
      world.view.getAllByRole('button', { name: 'Undo' }).at(-1) ?? document.body,
    );
    await waitFor(() => {
      expect(world.updated.filter((each) => each.request.priority === 'none')).toHaveLength(2);
    });
    await leave(world);
  });

  test('No priority takes it off, said as taken off', async () => {
    const world = await open({
      items: ITEMS.map((each) =>
        each.title === 'Raf montajı' ? { ...each, priority: 'urgent' as const } : each,
      ),
    });
    await person().click(box(world, 'Raf montajı'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Priority' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /No priority/ }));
    await settle();
    expect(world.updated.map((each) => each.request.priority)).toEqual(['none']);
    expect(await world.view.findByText('Priority taken off 1 item')).toBeDefined();
    await leave(world);
  });
});

describe('the bar, round 3', () => {
  /** Opens Tadilat firması seçimi's branch, which starts closed, to show Açılış daveti under it. */
  const openBranch = async (world: World): Promise<void> => {
    act(() => {
      rowOf(world, 'Tadilat firması seçimi').focus();
    });
    await person().keyboard('{ArrowRight}');
    await settle();
  };

  /** Many tasks under one stage, chosen all by Ctrl A. */
  const chosenOf = async (
    count: number,
    over: Pick<
      NonNullable<Parameters<typeof open>[0]>,
      'refuse' | 'over' | 'arrives' | 'path'
    > = {},
  ): Promise<World> => {
    const world = await open({
      ...over,
      items: [
        item(1, { typeId: STAGE, title: 'Plan' }),
        ...Array.from({ length: count }, (_, at) =>
          item(10 + at, { parentId: id(1), depth: 2, title: `Görev ${String(10 + at)}` }),
        ),
      ],
    });
    act(() => {
      rowOf(world, 'Görev 10').focus();
    });
    await person().keyboard('{Control>}a{/Control}');
    await settle();
    return world;
  };

  test('moves a task with its sub-items as one branch: only the task is sent, its sub-item stays under it (M7)', async () => {
    const world = await open();
    await openBranch(world);
    await person().click(box(world, 'Tadilat firması seçimi'));
    await person().click(box(world, 'Açılış daveti'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Hazırlık' }));
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(4), request: { parentId: id(2) } }]);
    expect(world.updated).toHaveLength(1);
    expect(await world.view.findByText('Moved 1 item to Hazırlık')).toBeDefined();
    await leave(world);
  });

  test('Delete is offered to a member only where every chosen item is theirs to delete, as the item menu does (M16)', async () => {
    const world = await open({
      role: 'member',
      items: ITEMS.map((each) => (each.id === id(6) ? { ...each, createdBy: IDS.alice } : each)),
    });
    await person().click(box(world, 'Tadilat firması seçimi'));
    expect(within(bar(world)).queryAllByRole('button', { name: 'Delete' })).toHaveLength(1);
    await person().click(box(world, 'Raf montajı'));
    expect(within(bar(world)).queryAllByRole('button', { name: 'Delete' })).toHaveLength(0);
    await leave(world);
  });

  const inProgress = async (world: World): Promise<void> => {
    await person().click(within(bar(world)).getByRole('button', { name: 'Status' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /^In progress/ }));
    await settle();
  };

  const undo = async (world: World): Promise<void> => {
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
  };

  test('deletes a task with its sub-item once, the branch going with it, and many in one request, as their Undo is (M16)', async () => {
    const world = await open();
    await openBranch(world);
    await person().click(box(world, 'Tadilat firması seçimi'));
    await person().click(box(world, 'Açılış daveti'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(world.deleted).toEqual([id(4)]);
    await leave(world);

    const many = await chosenOf(25);
    await person().click(within(bar(many)).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(many.deleted).toHaveLength(25);
    expect(many.view.getByText('25 items moved to the trash')).toBeDefined();
    await undo(many);
    expect(many.view.getByText('25 items restored')).toBeDefined();
    expect(many.manyRequests).toEqual([25, 25]);
    await leave(many);
  });

  test('a sub-item chosen with a task the server keeps is deleted by itself, as the server would, and the task alone is named', async () => {
    const world = await open({
      over: {
        deleteWorkItem: (_workspace, itemId) =>
          itemId === id(4)
            ? Promise.reject(blockingLeadRefusal('delete'))
            : Promise.resolve({ deletionId: itemId, subItems: 0 }),
      },
    });
    await openBranch(world);
    await person().click(box(world, 'Tadilat firması seçimi'));
    await person().click(box(world, 'Açılış daveti'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Delete' }));
    await settle();
    const said = world.view.getByText('1 item moved to the trash').parentElement?.textContent;
    expect(said).toMatch(/Not deleted: IZM-4\. /);
    expect(said).not.toContain('IZM-5');
    expect(chosenCount(world)).toBe('1 selected');
    await leave(world);
  });

  test('48 items are one request, and one for their Undo, which is said', async () => {
    const world = await chosenOf(48);
    await inProgress(world);
    expect(world.view.getByText('Moved 48 items to In progress')).toBeDefined();
    expect(world.manyRequests).toEqual([48]);
    // The items stay chosen, and the focus where the next change is made from.
    expect(document.activeElement?.closest('[role="toolbar"]')).toBe(bar(world));
    await undo(world);
    expect(world.manyRequests).toEqual([48, 48]);
    expect(world.updated.slice(48).every((each) => each.request.status === TODO)).toBe(true);
    // The rows put back may be out of sight, as the key is pressed anywhere (D-530).
    expect(
      world.view
        .getByText('Undone: Moved 48 items to In progress')
        .closest('[data-work-toasts]') !== null,
    ).toBe(true);
    await leave(world);
  });

  test('501 items are two requests, how far it is said between them, the page guarded, on to the end when the List is left (M9)', async () => {
    let arrive: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const world = await chosenOf(501, {
      arrives: (itemId) => (itemId === id(510) ? held : Promise.resolve()),
    });
    await inProgress(world);
    expect(await world.view.findByText('Changing 500 of 501 items…')).toBeDefined();
    const leaving = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(leaving);
    expect(leaving.defaultPrevented).toBe(true);
    // Left mid-run: it still ends, one toast for all of it.
    await person().click(within(world.main()).getByRole('link', { name: 'Board' }));
    arrive();
    await settle();
    expect(world.manyRequests).toEqual([500, 1]);
    expect(await world.view.findByText('Moved 501 items to In progress')).toBeDefined();
    expect(world.view.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    const after = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
    await leave(world);
  });

  test('a connection lost is said once, as nobody knows what became of the items, with no alert for each', async () => {
    const world = await chosenOf(25, {
      refuse: () => new ApiError(0, 'NETWORK', 'No answer.'),
    });
    await inProgress(world);
    expect(world.manyRequests).toEqual([25, 25]);
    expect(world.view.getByText('The connection was lost')).toBeDefined();
    expect(
      world.view.getByText(
        wholeLine(
          'Unknown: IZM-10, IZM-11, IZM-12, and 22 more. Check your connection and try again.',
        ),
      ),
    ).toBeDefined();
    expect(world.view.queryAllByRole('alert')).toHaveLength(1);
    await leave(world);
  });

  test('a server an update has not reached yet is said to be tried again, not that the items are gone', async () => {
    const missing = (): Promise<never> =>
      Promise.reject(new ApiError(404, 'ROUTE_NOT_FOUND', 'No such route.'));
    const world = await chosenOf(2, {
      over: { changeWorkItems: missing, deleteWorkItems: missing },
    });
    await inProgress(world);
    expect(
      world.view.getByText(
        wholeLine(
          'Remaining: IZM-10 and IZM-11. Something went wrong on our side. Try again in a moment.',
        ),
      ),
    ).toBeDefined();
    await person().click(within(bar(world)).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(
      world.view.getByText(
        wholeLine(
          'Not deleted: IZM-10 and IZM-11. Something went wrong on our side. Try again in a moment.',
        ),
      ),
    ).toBeDefined();
    await leave(world);
  });

  test('a session over is said once, with what was not changed, and so for an Undo', async () => {
    let over = true;
    const world = await chosenOf(25, { refuse: () => over && SESSION_OVER });
    await inProgress(world);
    expect(world.manyRequests).toEqual([25]);
    expect(world.view.getByText('Nothing was changed')).toBeDefined();
    expect(
      world.view.getByText(
        wholeLine(
          'Remaining: IZM-10, IZM-11, IZM-12, and 22 more. Your session ended. Sign in again to carry on.',
        ),
      ),
    ).toBeDefined();
    expect(world.view.queryAllByRole('alert')).toHaveLength(1);
    await clearToasts();
    over = false;
    await inProgress(world);
    over = true;
    await undo(world);
    expect(world.view.getByText('Nothing was put back')).toBeDefined();
    expect(
      world.view.getByText(
        wholeLine(
          'Remaining: IZM-10, IZM-11, IZM-12, and 22 more. Your session ended. Sign in again to carry on.',
        ),
      ),
    ).toBeDefined();
    await leave(world);
  });

  test('a delete says what went and what did not, those of one reason together, and so does its Undo', async () => {
    const refusals = new Map([
      [id(12), blockingLeadRefusal('delete')],
      [id(13), new ApiError(409, 'TRASH_LIMIT', 'Full.')],
      [id(14), new ApiError(409, 'TRASH_LIMIT', 'Full.')],
    ]);
    const world = await chosenOf(5, {
      over: {
        deleteWorkItem: (_workspace, itemId) => {
          const refusal = refusals.get(itemId);
          return refusal === undefined
            ? Promise.resolve({ deletionId: itemId, subItems: 0 })
            : Promise.reject(refusal);
        },
        restoreFromTrash: () => Promise.reject(SESSION_OVER),
      },
    });
    await person().click(within(bar(world)).getByRole('button', { name: 'Delete' }));
    await settle();
    const said = world.view.getByText('2 items moved to the trash').parentElement?.textContent;
    expect(said).toMatch(/Not deleted: IZM-12\. .+Not deleted: IZM-13 and IZM-14\. /);
    await undo(world);
    expect(world.view.getByText('Nothing was restored')).toBeDefined();
    expect(
      world.view.getByText(
        wholeLine(
          'Not restored: IZM-10 and IZM-11. Your session ended. Sign in again to carry on.',
        ),
      ),
    ).toBeDefined();
    await leave(world);
  });

  test('the open panel follows a change of many and its Undo, and a change made in it then goes against the item as it is', async () => {
    const world = await chosenOf(2, { path: `?item=${id(10)}` });
    const status = (): HTMLElement =>
      within(must(document.querySelector<HTMLElement>('[data-item-panel]'))).getByRole('button', {
        name: /^Status of Görev 10/,
      });
    const before = status().textContent;
    await inProgress(world);
    expect(status().textContent).toContain('In progress');
    await undo(world);
    expect(status().textContent).toBe(before);
    await person().click(status());
    await person().click(await world.view.findByRole('menuitemradio', { name: /^Done/ }));
    await settle();
    expect(status().textContent).toContain('Done');
    // The third change of the four before it: this item as its Undo left it.
    expect(world.updated.slice(4)).toMatchObject([
      { itemId: id(10), request: { status: DONE, expectedUpdatedAt: '2026-12-01T09:00:02.000Z' } },
    ]);
    await leave(world);
  });

  test('one of the chosen changed alone while their request is on its way: it goes after it, and both changes stand', async () => {
    let arrive = (): void => undefined;
    const held = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const world = await chosenOf(2, { arrives: () => held });
    await inProgress(world);
    fireEvent.keyDown(rowOf(world, 'Görev 10'), { key: 'Escape' });
    await settle();
    act(() => {
      rowOf(world, 'Görev 10').focus();
    });
    await person().keyboard('i');
    await settle();
    // Only the first of the chosen has reached the server: the row's own change waits for all of them.
    expect(world.updated.map((each) => each.itemId)).toEqual([id(10)]);
    arrive();
    await settle();
    await settle();
    expect(world.updated.at(-1)).toMatchObject({
      itemId: id(10),
      request: { assigneeId: IDS.me, expectedUpdatedAt: '2026-12-01T09:00:00.000Z' },
    });
    expect(world.items().find((each) => each.id === id(10))).toMatchObject({
      statusId: DOING,
      assigneeId: IDS.me,
    });
    expect(rowOf(world, 'Görev 10').textContent).toContain('In progress');
    await leave(world);
  });

  test('Undo leaves an item somebody changed since as they put it, and names it with why', async () => {
    const world = await chosenOf(3);
    await inProgress(world);
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(11) ? { ...each, statusId: DONE } : each)),
    );
    await undo(world);
    expect(world.updated.slice(3).map((each) => each.itemId)).toEqual([id(10), id(12)]);
    expect(world.view.getByText(/^Undone: .* 2 items/u)).toBeDefined();
    expect(
      world.view.getByText(wholeLine('Not put back: IZM-11 (it changed meanwhile)')),
    ).toBeDefined();
    await leave(world);
  });

  test('a move puts the chosen in the order they stood in, though the first change is slow to arrive', async () => {
    const three = ['B', 'D', 'F'].map((rank, at) =>
      item(20 + at, { parentId: id(1), depth: 2, rank, title: `Sıra ${String(at + 1)}` }),
    );
    const world = await open({
      items: [
        item(1, { typeId: STAGE, title: 'Plan' }),
        item(2, { typeId: STAGE, title: 'Hazırlık' }),
        ...three,
      ],
      // Sent beside the others, it would reach the server after them.
      arrives: async (itemId) => {
        if (itemId === id(20))
          for (let turn = 0; turn < 3; turn += 1)
            await new Promise((resolve) => {
              setTimeout(resolve, 0);
            });
      },
    });
    for (const each of three) await person().click(box(world, each.title));
    await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Hazırlık' }));
    expect(await world.view.findByText('Moved 3 items to Hazırlık')).toBeDefined();
    const order = [...world.main().querySelectorAll('[data-item-row]')]
      .map((row) => /Sıra \d/.exec(row.textContent)?.[0])
      .filter((title) => title !== undefined);
    expect(order).toEqual(['Sıra 1', 'Sıra 2', 'Sıra 3']);
    await leave(world);
  });

  test('Undo of a move puts the chosen back in their places and order, one after another (M8)', async () => {
    const five = ['B', 'D', 'F', 'H', 'K'].map((rank, at) =>
      item(20 + at, { parentId: id(1), depth: 2, rank, title: `Sıra ${String(at + 1)}` }),
    );
    const world = await open({
      items: [
        item(1, { typeId: STAGE, title: 'Plan' }),
        item(2, { typeId: STAGE, title: 'Hazırlık' }),
        ...five,
      ],
    });
    await person().click(box(world, 'Sıra 2'));
    await person().click(box(world, 'Sıra 3'));
    await person().click(box(world, 'Sıra 4'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Hazırlık' }));
    await settle();
    expect(world.updated).toHaveLength(3);
    await person().click(
      world.view.getAllByRole('button', { name: 'Undo' }).at(-1) ?? document.body,
    );
    await waitFor(
      () => {
        expect(world.updated).toHaveLength(6);
      },
      { timeout: 3000 },
    );
    expect(world.updated.slice(3)).toMatchObject([
      { itemId: id(21), request: { parentId: id(1), after: id(20) } },
      { itemId: id(22), request: { parentId: id(1), after: id(21) } },
      { itemId: id(23), request: { parentId: id(1), after: id(22) } },
    ]);
    const order = [...world.main().querySelectorAll('[data-item-row]')]
      .map((row) => /Sıra \d/.exec(row.textContent)?.[0])
      .filter((title) => title !== undefined);
    expect(order).toEqual(['Sıra 1', 'Sıra 2', 'Sıra 3', 'Sıra 4', 'Sıra 5']);
    await leave(world);
  });

  test('Undo of a move puts back every item it can when one is refused, and names the one it could not (r4 F4)', async () => {
    const five = ['B', 'D', 'F', 'H', 'K'].map((rank, at) =>
      item(20 + at, { parentId: id(1), depth: 2, rank, title: `Sıra ${String(at + 1)}` }),
    );
    const world = await open({
      items: [
        item(1, { typeId: STAGE, title: 'Plan' }),
        item(2, { typeId: STAGE, title: 'Hazırlık' }),
        ...five,
      ],
      // Sıra 3's way back is refused by the server.
      refuse: (itemId, request) =>
        itemId === id(22) &&
        request.parentId === id(1) &&
        new ApiError(409, 'CONTAINER_DONE', 'Done.'),
    });
    await person().click(box(world, 'Sıra 2'));
    await person().click(box(world, 'Sıra 3'));
    await person().click(box(world, 'Sıra 4'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Hazırlık' }));
    await settle();
    expect(world.updated).toHaveLength(3);
    await person().click(
      world.view.getAllByRole('button', { name: 'Undo' }).at(-1) ?? document.body,
    );
    expect(
      await world.view.findByText('Undone: Moved 2 items to Hazırlık', {}, { timeout: 3000 }),
    ).toBeDefined();
    expect(
      world.view.getByText(wholeLine('Not put back: IZM-22 (that place is done)')),
    ).toBeDefined();
    // Sıra 4 asked to follow Sıra 3, which is not back: asked again, it follows Sıra 2, the nearest before it that is there.
    expect(world.updated.slice(3)).toMatchObject([
      { itemId: id(21), request: { parentId: id(1), after: id(20) } },
      { itemId: id(22), request: { parentId: id(1), after: id(21) } },
      { itemId: id(23), request: { parentId: id(1), after: id(22) } },
      { itemId: id(23), request: { parentId: id(1), after: id(21) } },
    ]);
    const order = [...world.main().querySelectorAll('[data-item-row]')]
      .map((row) => /Sıra \d/.exec(row.textContent)?.[0])
      .filter((title) => title !== undefined);
    // Sıra 3, not put back, is still under Hazırlık, after Plan's items.
    expect(order).toEqual(['Sıra 1', 'Sıra 2', 'Sıra 4', 'Sıra 5', 'Sıra 3']);
    await leave(world);
  });

  // Two stages put by hand the other way round from their numbers, and an item of neither between them.
  const REORDERED = [
    item(1, { typeId: STAGE, title: 'Plan', number: 1, rank: 'K' }),
    item(2, { typeId: STAGE, title: 'Hazırlık', number: 2, rank: 'B' }),
    item(3, { typeId: STAGE, title: 'Açılış', number: 3, rank: 'k' }),
    item(20, { parentId: id(1), depth: 2, rank: 'B', title: 'Sıra 1' }),
    item(21, { parentId: id(1), depth: 2, rank: 'K', title: 'Sıra 2' }),
    item(22, { parentId: id(2), depth: 2, rank: 'B', title: 'Sıra 3' }),
    item(23, { parentId: id(2), depth: 2, rank: 'K', title: 'Sıra 4' }),
    item(24, { rank: 'F', title: 'Sıra 5' }),
  ];
  for (const [order, path, expected] of [
    ['put by hand', '', ['Sıra 3', 'Sıra 4', 'Sıra 5', 'Sıra 1', 'Sıra 2']],
    ['sorted by name', '?sort=title', ['Sıra 1', 'Sıra 2', 'Sıra 5', 'Sıra 3', 'Sıra 4']],
  ] as const)
    test(`a move of items from two stages keeps the order the List draws the stages in, ${order}`, async () => {
      const world = await open({ path, items: REORDERED });
      const drawnItems = (): (string | undefined)[] =>
        [...world.main().querySelectorAll('[data-item-row]')].flatMap(
          (row) => /Sıra \d/.exec(row.textContent)?.[0] ?? [],
        );
      const before = drawnItems();
      for (const title of before) await person().click(box(world, title ?? ''));
      await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
      const picker = await world.view.findByRole('listbox', { name: 'Move' });
      await person().click(within(picker).getByRole('option', { name: 'Açılış' }));
      await settle();
      const titleOf = new Map(REORDERED.map((each) => [each.id, each.title]));
      const sent: (string | undefined)[] = world.updated.map((each) => titleOf.get(each.itemId));
      expect(sent).toEqual([...expected]);
      // The stages stand in the same order on the screen; sorted by name, the loose item has a place of its own there.
      const staged = (titles: readonly (string | undefined)[]): (string | undefined)[] =>
        titles.filter((title) => title !== 'Sıra 5');
      expect(staged(sent)).toEqual(staged(before));
      await leave(world);
    });

  test('a change that changes nothing says so, rather than nothing at all (r3 S15)', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Status' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /^To do/ }));
    await settle();
    expect(world.updated).toHaveLength(0);
    expect(
      await world.view.findByText('Nothing to change: the chosen items have that already'),
    ).toBeDefined();
    await leave(world);
  });
});

describe('the bar, items that already have what is asked', () => {
  test('a priority the chosen item has already is left alone: only the others change, and the count says so', async () => {
    const world = await open({
      items: [
        item(1, { typeId: STAGE, title: 'Plan' }),
        item(10, { parentId: id(1), depth: 2, title: 'Alfa', priority: 'high' }),
        item(11, { parentId: id(1), depth: 2, title: 'Beta' }),
      ],
    });
    await person().click(box(world, 'Alfa'));
    await person().click(box(world, 'Beta'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Priority' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /^High/ }));
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(11), request: { priority: 'high' } }]);
    expect(await world.view.findByText('Priority set to High on 1 item')).toBeDefined();
    await leave(world);
  });

  test('a due day typed and left by a press outside changes no chosen row: only Enter takes it for many', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    await person().click(box(world, 'Tadilat firması seçimi'));
    const due = within(bar(world)).getByRole('button', { name: 'Due date' });
    due.focus();
    await person().keyboard('{Enter}');
    const picker = await world.view.findByRole('dialog', { name: 'Due date' });
    const typed = within(picker).getByRole('textbox', { name: 'Due date' });
    // Its hint says what takes the day, the bar having no Set of its own.
    expect(typed.getAttribute('placeholder')).toBe('Type a date, then press Enter');
    typed.focus();
    await person().keyboard('3.12.2026');
    await person().click(world.main());
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Due date' })).toBeNull();
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a due day typed and taken with Enter skips the item that has it already; No date takes it off the rest', async () => {
    const world = await open();
    // Raf montajı is due Nov 20 already; Tadilat firması seçimi is due Nov 25.
    await person().click(box(world, 'Raf montajı'));
    await person().click(box(world, 'Tadilat firması seçimi'));
    await typeDay(within(bar(world)), 'Due date', '20.11.2026');
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(4), request: { dueOn: '2026-11-20' } }]);
    expect(await world.view.findByText('Due date set to Nov 20 on 1 item')).toBeDefined();
    await clearToasts();
    // The rows' days differ: none is shown chosen, and No date is offered though no one day is set.
    const due = within(bar(world)).getByRole('button', { name: 'Due date' });
    due.focus();
    await person().keyboard('{Enter}');
    const picker = await world.view.findByRole('dialog', { name: 'Due date' });
    expect(within(picker).queryByRole('gridcell', { selected: true })).toBeNull();
    within(picker).getByRole('button', { name: 'No date' }).focus();
    await person().keyboard('{Enter}');
    await settle();
    expectFocusOn(due);
    expect(world.updated.filter((each) => each.request.dueOn === null)).toHaveLength(2);
    expect(await world.view.findByText('Due date taken off 2 items')).toBeDefined();
    await leave(world);
  });
});

describe('the bar in a list with no room for all of it (#2520)', () => {
  /** Room for what stays, Status and Assignee, and "⋯". */
  const NARROW = 370;
  let room: BarRoom;
  beforeEach(() => {
    room = barRoom(NARROW);
  });
  afterEach(() => {
    room.restore();
  });
  const more = (world: World): HTMLElement =>
    within(bar(world)).getByRole('button', { name: 'More' });
  const choose = async (world: World, name: string): Promise<void> => {
    await person().click(more(world));
    await person().click(await world.view.findByRole('menuitem', { name }));
    await settle();
  };

  test('Status and Assignee stay; Priority, Due date, Move and Delete are in “⋯”, in the bar’s order', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    expect(
      within(bar(world))
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Status', 'Assignee', 'More', 'Clear selection']);
    await person().click(more(world));
    const menu = await world.view.findByRole('menu', { name: 'More' });
    expect(
      within(menu)
        .getAllByRole('menuitem')
        .map((entry) => entry.textContent),
    ).toEqual(['Priority', 'Due date', 'Estimate', 'Move', 'Delete']);
    await leave(world);
  });

  test('Due date opens its picker, taken by the keys; the day is set and “⋯” has the focus', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    await choose(world, 'Due date');
    const picker = await world.view.findByRole('dialog', { name: 'Due date' });
    within(picker).getByRole('textbox', { name: 'Due date' }).focus();
    await person().keyboard('21.11.2026{Enter}');
    await settle();
    expect(world.updated.map((each) => each.request.dueOn)).toEqual(['2026-11-21']);
    expectFocusOn(more(world));
    // Asked for again, it opens again; back from the bar into "⋯", it stays closed until it is.
    await choose(world, 'Due date');
    expect(await world.view.findByRole('dialog', { name: 'Due date' })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(more(world));
    room.resize(NARROW + 250);
    expect(within(bar(world)).getByRole('button', { name: 'Due date' })).toBeDefined();
    room.resize(NARROW);
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Due date' })).toBeNull();
    await leave(world);
  });

  test('Move opens the places; Escape gives the focus back to “⋯”, and a place takes the chosen item', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    await choose(world, 'Move');
    await world.view.findByRole('listbox', { name: 'Move' });
    await person().keyboard('{Escape}');
    await waitFor(() => {
      expect(world.view.queryByRole('listbox', { name: 'Move' })).toBeNull();
    });
    await settle();
    expectFocusOn(more(world));
    await choose(world, 'Move');
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Tadilat firması seçimi' }));
    await settle();
    expect(world.updated).toMatchObject([{ request: { parentId: id(4) } }]);
    await leave(world);
  });

  test('a priority is chosen from its submenu by its key', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    more(world).focus();
    await person().keyboard('{Enter}{ArrowRight}');
    fireEvent.keyDown(await world.view.findByRole('menu', { name: 'Priority' }), { key: '2' });
    await settle();
    expect(world.updated.map((each) => each.request.priority)).toEqual(['high']);
    await leave(world);
  });
});

describe('the bar, its keys and its places', () => {
  test('Escape lets the chosen go from a button on the bar itself', async () => {
    const world = await open();
    await person().click(box(world, 'Raf montajı'));
    act(() => {
      within(bar(world)).getByRole('button', { name: 'Status' }).focus();
    });
    await person().keyboard('{Escape}');
    await settle();
    expect(chosenCount(world)).toBeNull();
    await leave(world);
  });

  test('moving an item under its own sub-item is refused and named; what can go there goes', async () => {
    // No stages: Anne is at the top with Alt under it, Yan is at the top too.
    const world = await open({
      project: { ...PROJECT, types: PROJECT.types.filter((type) => !type.contains) },
      items: [
        item(10, { title: 'Anne' }),
        item(11, { parentId: id(10), depth: 2, title: 'Alt' }),
        item(12, { title: 'Yan' }),
      ],
    });
    act(() => {
      rowOf(world, 'Anne').focus();
    });
    await person().keyboard('{ArrowRight}');
    await settle();
    await person().click(box(world, 'Anne'));
    await person().click(box(world, 'Yan'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    await person().click(within(picker).getByRole('option', { name: 'Alt' }));
    await settle();
    expect(world.updated).toMatchObject([{ itemId: id(12), request: { parentId: id(11) } }]);
    const said = await world.view.findByText('Moved 1 item to Alt');
    expect(said.parentElement?.textContent).toContain('IZM-10 (that place is under it)');
    await leave(world);
  });

  test('in a project with no stages the place to move out to is called the top of the project', async () => {
    const world = await open({
      project: {
        ...PROJECT,
        types: PROJECT.types.filter((type) => !type.contains),
      },
      items: [item(1, { title: 'Görev bir' }), item(2, { title: 'Görev iki' })],
    });
    await person().click(box(world, 'Görev bir'));
    await person().click(within(bar(world)).getByRole('button', { name: 'Move' }));
    const picker = await world.view.findByRole('listbox', { name: 'Move' });
    expect(within(picker).queryByText('The top of the project')).not.toBeNull();
    await leave(world);
  });
});
