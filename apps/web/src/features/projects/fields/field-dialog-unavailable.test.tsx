/**
 * The field dialog when its code cannot be fetched (offline, a deploy between the page and its chunks): pointing at the "+"
 * fetches it ahead without a word, and choosing a kind says why nothing opens (D-457, D-443).
 */
import { afterAll, describe, expect, mock, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { must, open, settle } from '../testing/project-world';

installDom();

const FAILED = 'The field dialog did not open. Check your connection and try again.';
let fetches = 0;
const realChunks = await import('./field-chunks');
await mock.module('./field-chunks', () => ({
  fieldDialogChunk: {
    Component: (): null => null,
    preload: (): Promise<never> => {
      fetches += 1;
      return Promise.reject(new Error('Failed to fetch dynamically imported module'));
    },
  },
}));
afterAll(async () => {
  await mock.module('./field-chunks', () => realChunks);
});

describe('the field dialog’s code not fetched', () => {
  test('pointing at the "+" asks for it quietly; choosing a kind asks again, says to check the connection and opens nothing', async () => {
    const world = await open({});
    const add = must(world.main().querySelector<HTMLElement>('[data-add-field]'));
    fireEvent.pointerEnter(add);
    await settle();
    expect(fetches).toBeGreaterThan(0);
    expect(world.view.queryByText(FAILED)).toBeNull();

    const before = fetches;
    await person().click(add);
    const menu = await world.view.findByRole('menu', { name: 'Add column' });
    within(menu).getByRole('menuitem', { name: 'New field' }).focus();
    await person().keyboard('{ArrowRight}');
    const kinds = await world.view.findByRole('menu', { name: 'New field' });
    await person().click(within(kinds).getByRole('menuitem', { name: /^Text/ }));
    await settle();
    expect(fetches).toBeGreaterThan(before);
    expect(world.view.queryByRole('dialog', { name: 'New field' })).toBeNull();
    expect(await world.view.findByText(FAILED)).toBeDefined();
    expect(world.view.queryByText(/on our side/)).toBeNull();
  });
});
