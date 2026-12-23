/**
 * `openIdeas()` reads the chunks the Ideas screen loads on demand before it draws the screen (#1707's rule for `open()`): on a
 * cold run a chunk can land many turns after the click that asks for it, and the first test to open the convert dialog found
 * none after `settle`. Here that chunk is made to land late on purpose, so the order is not left to the runner.
 */
import { expect, mock, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { aDecidedIdea } from './idea-world';

installDom();

/** Far more turns than `settle` waits: a chunk that arrives this late would be missed by any fixed number of them. */
const LATE_TURNS = 50;

const realDialog = { ...(await import('../ideas/convert-dialog')) };
Reflect.deleteProperty(require.cache, require.resolve('../ideas/convert-dialog'));
await mock.module('../ideas/convert-dialog', async () => {
  for (let turn = 0; turn < LATE_TURNS; turn += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
  return realDialog;
});

const { openIdeas, panelOf } = await import('./idea-screen-world');
const { leave, settle } = await import('./project-world');

test('the Ideas test world opens the convert dialog even when its chunk lands late', async () => {
  const idea = aDecidedIdea('do');
  const world = await openIdeas([idea], {}, `?tab=decided&idea=${idea.id}`);
  fireEvent.click(within(panelOf()).getByRole('button', { name: 'Turn into work' }));
  await settle();
  expect(within(document.body).getByRole('heading', { name: 'Turn into work' })).toBeTruthy();
  await leave(world);
});
