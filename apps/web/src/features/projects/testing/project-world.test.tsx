/**
 * `open()` reads the project's screen before it draws it (#1707): on a cold run (CI's, every file a fresh transpile) the
 * screen's chunk can land many turns after the render, and a test that looks for a row after `settle` found none. Here
 * the chunk is made to land late on purpose, so the order is not left to the runner.
 */
import { expect, mock, test } from 'bun:test';
import { installDom } from '../../../testing/dom';

installDom();

/** Far more turns than `settle` waits: a chunk that arrives this late would be missed by any fixed number of them. */
const LATE_TURNS = 50;

const SCREEN = '../project-screen';
// Its exports, held apart from the module, which is then taken out of the registry: the mock hands them over late.
const real = { ...(await import('../project-screen')) };
Reflect.deleteProperty(require.cache, require.resolve(SCREEN));
await mock.module(SCREEN, async () => {
  for (let turn = 0; turn < LATE_TURNS; turn += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
  return real;
});

const { leave, open, rowOf, tallViewports } = await import('./project-world');

tallViewports();

test('a project opened by the test world draws its rows even when the screen’s chunk lands late', async () => {
  const world = await open();
  expect(rowOf(world, 'Kira sözleşmesi').textContent).toContain('Kira sözleşmesi');
  await leave(world);
});
