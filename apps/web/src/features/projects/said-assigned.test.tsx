/**
 * An item taken from somebody who has left the workspace, whichever way it is given to another: it cannot go back to them, so no
 * Undo is offered, and why is said (D-530).
 */
import { afterEach, beforeEach, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { personLeft } from '../../lib/page-person';
import { IDS } from '../../testing/fixtures';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  ITEMS,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  wholeLine,
  type World,
} from './testing/project-world';

installDom();
tallViewports();
beforeEach(() => {
  personLeft();
});
afterEach(async () => {
  await clearToasts();
});

const LEFT = id(990);
const items = [
  ...ITEMS,
  item(8, { title: 'Eski iş', parentId: id(2), depth: 2, assigneeId: LEFT }),
  item(9, { title: 'Öteki iş', parentId: id(2), depth: 2, assigneeId: LEFT }),
];
const WHY = 'It can’t go back to a former member.';

const pressOn = async (world: World, title: string, key: string): Promise<void> => {
  act(() => {
    rowOf(world, title).focus();
  });
  await person().keyboard(key);
  await settle();
};
const undoKey = async (): Promise<void> => {
  fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
  await settle();
};
const choose = async (world: World, ...titles: readonly string[]): Promise<void> => {
  for (const title of titles)
    await person().click(within(rowOf(world, title)).getByRole('checkbox'));
  await settle();
};
const given = (world: World): readonly unknown[] =>
  world.updated.map(({ itemId, request }) => [itemId, request.assigneeId]);

test('taken by the I key', async () => {
  const world = await open({ items });
  await pressOn(world, 'Eski iş', 'i');
  expect(world.view.getByText(WHY)).toBeDefined();
  expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
  await undoKey();
  expect(given(world)).toEqual([[id(8), IDS.me]]);
  await leave(world);
});

test('given to another in the panel', async () => {
  const world = await open({ items, path: `?item=${id(8)}` });
  const panel = await waitFor(() =>
    must(world.view.container.querySelector<HTMLElement>('[data-item-panel]')),
  );
  await person().click(within(panel).getByRole('button', { name: /former member/i }));
  await person().click(await world.view.findByRole('option', { name: /Ayşe/ }));
  await settle();
  expect(world.view.getByText(WHY)).toBeDefined();
  await undoKey();
  expect(given(world)).toEqual([[id(8), IDS.alice]]);
  await leave(world);
});

test('taken with the rows chosen: none of them can go back', async () => {
  const world = await open({ items });
  await choose(world, 'Eski iş', 'Öteki iş');
  await pressOn(world, 'Eski iş', 'i');
  expect(world.view.getByText(WHY)).toBeDefined();
  expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
  await leave(world);
});

test('taken with the rows chosen: Undo gives back those it can and names the other', async () => {
  const world = await open({ items });
  await choose(world, 'Eski iş', 'Raf montajı');
  await pressOn(world, 'Eski iş', 'i');
  await undoKey();
  expect(given(world).slice(2)).toEqual([[id(6), null]]);
  expect(world.view.getByText(wholeLine(/IZM-8 \(it was a former member’s\)/u))).toBeDefined();
  await leave(world);
});
