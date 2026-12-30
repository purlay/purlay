/** The label dialog when its code cannot be fetched (offline, a deploy between the page and its chunks): why nothing opens is said. */
import { afterAll, expect, mock, test } from 'bun:test';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { labelsServer } from '../testing/labels-server';
import { leave, must, open, settle, tallViewports } from '../testing/project-world';

installDom();
tallViewports();

const realChunks = await import('./label-chunks');
await mock.module('./label-chunks', () => ({
  labelDialogChunk: {
    Component: (): null => null,
    preload: (): Promise<never> =>
      Promise.reject(new Error('Failed to fetch dynamically imported module')),
  },
}));
afterAll(async () => {
  await mock.module('./label-chunks', () => realChunks);
});

test('Manage labels… says to check the connection and opens nothing', async () => {
  const world = await open({ path: '?view=board&group=label', over: labelsServer().over });
  await person().click(must(world.main().querySelector<HTMLElement>('[data-column-menu]')));
  await person().click(
    within(await world.view.findByRole('menu')).getByRole('menuitem', { name: 'Manage labels…' }),
  );
  await settle();
  expect(world.view.queryByRole('dialog', { name: 'Labels' })).toBeNull();
  expect(
    await world.view.findByText(
      'The label dialog did not open. Check your connection and try again.',
    ),
  ).toBeDefined();
  await leave(world);
});
