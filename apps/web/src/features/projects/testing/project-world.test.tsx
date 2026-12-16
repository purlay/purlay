/**
 * `open()` reads the project's screen and the sidebar before it draws them (#1707, #1799): on a cold run (CI's, every file a
 * fresh transpile) a chunk can land many turns after the render, and a test that looks for a row or the sidebar's New item
 * after `settle` found none. Here both chunks are made to land late on purpose, so the order is not left to the runner.
 */
import { expect, mock, test } from 'bun:test';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';

installDom();

/** Far more turns than `settle` waits: a chunk that arrives this late would be missed by any fixed number of them. */
const LATE_TURNS = 50;

/** The module's exports, held apart from it, which is then taken out of the registry: the mock hands them over late. */
const landLate = async (path: string, real: object): Promise<void> => {
  Reflect.deleteProperty(require.cache, require.resolve(path));
  await mock.module(path, async () => {
    for (let turn = 0; turn < LATE_TURNS; turn += 1)
      await new Promise((resolve) => setTimeout(resolve, 0));
    return real;
  });
};

await landLate('../project-screen', { ...(await import('../project-screen')) });
// The sidebar's rows and its head's New item come from the manifest's `sidebar` chunk (`manifest.ts`), loaded lazily.
await landLate('../projects-sidebar', { ...(await import('../projects-sidebar')) });

const { leave, open, rowOf, tallViewports } = await import('./project-world');

tallViewports();

test('a project opened by the test world draws its rows even when the screen’s chunk lands late', async () => {
  const world = await open();
  expect(rowOf(world, 'Kira sözleşmesi').textContent).toContain('Kira sözleşmesi');
  await leave(world);
});

test('a project opened by the test world draws the sidebar’s New item and projects even when the sidebar’s chunk lands late', async () => {
  const world = await open();
  const sidebar = world.view.getByRole('complementary', { name: 'Workspace' });
  expect(within(sidebar).getByRole('button', { name: 'New item' })).toBeDefined();
  expect(within(sidebar).getByRole('link', { name: /Yeni şube açılışı/ })).toBeDefined();
  await leave(world);
});
