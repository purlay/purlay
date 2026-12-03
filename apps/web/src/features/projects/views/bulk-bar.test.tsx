/**
 * The List's bar for many items (design §6.34, G1.8): a range by Shift, all by Ctrl or ⌘ A, Escape letting them go; a due date on
 * twelve items with one refused and listed, eleven kept; a move with one refused for depth; one Undo putting back what was kept.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  ITEMS,
  clearToasts,
  id,
  item,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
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
    await person().click(within(bar(world)).getByRole('button', { name: 'Due date' }));
    const field = await world.view.findByLabelText('Due date', { selector: 'input' });
    fireEvent.change(field, { target: { value: '2026-12-15' } });
    await person().click(world.view.getByRole('button', { name: 'Set' }));
    await waitFor(
      () => {
        expect(world.updated.filter((each) => each.request.dueOn === '2026-12-15')).toHaveLength(
          11,
        );
      },
      { timeout: 3000 },
    );
    expect(world.updated.some((each) => each.itemId === id(13))).toBe(false);
    const said = await world.view.findByText('Due date set on 11 items');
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
});
