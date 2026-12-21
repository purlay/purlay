/**
 * The List's key reserves the room of the longest key in the project (scan 0.19, LATER-0): a title starts at one edge whether
 * its item is IZM-9 or IZM-10, as the Ideas list's does. A layout is not measured here (no layout in the test DOM); what is held
 * is that every row's key cell is as many characters wide, the ones short of it padded with an unseen figure.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { installDom } from '../../../testing/dom';
import { clearToasts, item, leave, open, tallViewports } from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const keyCells = (main: HTMLElement): HTMLElement[] =>
  [...main.querySelectorAll<HTMLElement>('[data-item-row]')].map((row) => {
    const cell = row.querySelector<HTMLElement>('[data-item-key]');
    if (cell === null) throw new Error('a row has no key cell');
    return cell;
  });

describe('the List’s key column', () => {
  test('a project past nine items holds every key to the width of its longest', async () => {
    const world = await open({ items: [item(7), item(8), item(9), item(10), item(11)] });
    const cells = keyCells(world.main());
    expect(cells).toHaveLength(5);
    expect(cells.map((cell) => cell.textContent.length)).toEqual([6, 6, 6, 6, 6]);
    const nine = cells.find((cell) => cell.textContent.startsWith('IZM-9'));
    expect(nine?.querySelector('[aria-hidden="true"]')?.textContent).toBe('0');
    expect(cells.find((cell) => cell.textContent.startsWith('IZM-10'))?.children).toHaveLength(0);
    await leave(world);
  });

  test('a project under ten items pads nothing', async () => {
    const world = await open({ items: [item(1), item(2), item(3)] });
    for (const cell of keyCells(world.main())) expect(cell.children).toHaveLength(0);
    await leave(world);
  });
});
