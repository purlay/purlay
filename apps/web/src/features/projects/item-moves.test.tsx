/**
 * A move by an item's menu in a project with no stages (a flat one): "Move under…" lists the other items and the top of the
 * project, and says what it did in the words of the place the item went, with Undo.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  PROJECT,
  TASK,
  clearToasts,
  id,
  item,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const FLAT = { ...PROJECT, types: PROJECT.types.filter((type) => type.id === TASK) };
const FLAT_ITEMS = [
  item(1, { title: 'Ana iş' }),
  item(2, { title: 'Alt iş', parentId: id(1), depth: 2 }),
  item(3, { title: 'Başka iş' }),
];

const placeOf = async (world: World, title: string): Promise<HTMLElement> => {
  const row = await waitFor(() => rowOf(world, title));
  await person().click(
    within(within(row).getByRole('group', { name: 'Quick actions' })).getByRole('button', {
      name: /^More for IZM-\d+$/,
    }),
  );
  await person().click(await world.view.findByRole('menuitem', { name: 'Move under…' }));
  await settle();
  return await world.view.findByRole('listbox', { name: 'Move under…' });
};

describe('moving an item in a project with no stages', () => {
  test('to another item says it went under that one, by key and title, and Undo puts it back where it was', async () => {
    const world = await open({ project: FLAT, items: FLAT_ITEMS });
    const places = await placeOf(world, 'Başka iş');
    await person().click(within(places).getByRole('option', { name: 'Ana iş' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(3), request: { parentId: id(1) } });
    expect(await world.view.findByText('Moved IZM-3 under IZM-1 Ana iş')).toBeDefined();
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(3), request: { parentId: null } });
    await leave(world);
  });

  test('to the top of the project says so, and Undo puts it back under its parent', async () => {
    const world = await open({ project: FLAT, items: FLAT_ITEMS });
    const places = await placeOf(world, 'Alt iş');
    await person().click(within(places).getByRole('option', { name: 'The top of the project' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(2), request: { parentId: null } });
    expect(await world.view.findByText('Moved IZM-2 to the top of the project')).toBeDefined();
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(2), request: { parentId: id(1) } });
    await leave(world);
  });

  test('moved on by somebody else since, Undo leaves it where they put it and says why', async () => {
    const world = await open({ project: FLAT, items: FLAT_ITEMS });
    const places = await placeOf(world, 'Başka iş');
    await person().click(within(places).getByRole('option', { name: 'Ana iş' }));
    await settle();
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === id(3)
          ? { ...each, parentId: id(2), depth: 3, updatedAt: '2026-12-02T09:00:00.000Z' }
          : each,
      ),
    );
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated).toHaveLength(1);
    expect(world.items().find((each) => each.id === id(3))?.parentId).toBe(id(2));
    expect(world.view.getByText('IZM-3 was not put back: it changed meanwhile')).toBeDefined();
    await leave(world);
  });

  test('deleted by somebody else since, Undo sends nothing and says it is gone', async () => {
    const world = await open({ project: FLAT, items: FLAT_ITEMS });
    const places = await placeOf(world, 'Başka iş');
    await person().click(within(places).getByRole('option', { name: 'Ana iş' }));
    await settle();
    await world.elsewhere((items) => items.filter((each) => each.id !== id(3)));
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.updated).toHaveLength(1);
    expect(world.view.getByText('IZM-3 was not put back: it is no longer there')).toBeDefined();
    await leave(world);
  });
});
