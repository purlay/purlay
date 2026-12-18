/**
 * The List's row density follows the view (plan PR 5c, amends D-394): three keys in the toolbar and in Fields, the view's state in
 * the address, never this device's; the device's choice stays the Overview's, and carries over once as the standard List's.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { LIST_DENSITY_CARRIED_KEY } from '../parts/density';
import { clearToasts, leave, open, tallViewports } from '../testing/project-world';

installDom();
tallViewports();

const DEVICE_KEY = 'purlay.projects.density';

beforeEach(() => {
  localStorage.clear();
  // A device that has been through the release already: nothing left to carry.
  localStorage.setItem(LIST_DENSITY_CARRIED_KEY, 'done');
});

afterEach(async () => {
  await clearToasts();
  localStorage.clear();
});

const keysOf = (world: Awaited<ReturnType<typeof open>>): HTMLElement =>
  within(world.main()).getByRole('group', { name: 'Row density' });

const pressed = (keys: HTMLElement): string[] =>
  within(keys)
    .getAllByRole('button')
    .filter((key) => key.getAttribute('aria-pressed') === 'true')
    .map((key) => key.getAttribute('aria-label') ?? '');

describe('the List’s density follows the view', () => {
  test('three keys, Comfortable pressed; Spacious puts density in the address and leaves the device alone', async () => {
    const world = await open();
    const keys = keysOf(world);
    expect(
      within(keys)
        .getAllByRole('button')
        .map((key) => key.getAttribute('aria-label')),
    ).toEqual(['Compact rows', 'Comfortable rows', 'Spacious rows']);
    expect(pressed(keys)).toEqual(['Comfortable rows']);
    await person().click(within(keys).getByRole('button', { name: 'Spacious rows' }));
    expect(world.here()).toContain('density=spacious');
    expect(pressed(keysOf(world))).toEqual(['Spacious rows']);
    expect(localStorage.getItem(DEVICE_KEY)).toBeNull();
    await person().click(within(keysOf(world)).getByRole('button', { name: 'Comfortable rows' }));
    expect(world.here()).not.toContain('density=');
    await leave(world);
  });

  test('a link that names a density shows it, and a device Compact does not move the List', async () => {
    localStorage.setItem(DEVICE_KEY, 'compact');
    const world = await open({ path: '?density=compact' });
    expect(pressed(keysOf(world))).toEqual(['Compact rows']);
    await leave(world);
    const plain = await open();
    expect(pressed(keysOf(plain))).toEqual(['Comfortable rows']);
    await leave(plain);
  });

  test('a link with a density no view can keep shows Comfortable, and choosing writes a real one', async () => {
    const world = await open({ path: '?density=huge' });
    expect(pressed(keysOf(world))).toEqual(['Comfortable rows']);
    await person().click(within(keysOf(world)).getByRole('button', { name: 'Compact rows' }));
    expect(world.here()).toContain('density=compact');
    expect(world.here()).not.toContain('density=huge');
    await leave(world);
  });

  test('Fields holds the same three keys and the same choice as the toolbar', async () => {
    const world = await open({ path: '?density=spacious' });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'Fields shown in this view' });
    const inFields = within(dialog).getByRole('group', { name: 'Row density' });
    expect(within(inFields).getAllByRole('button')).toHaveLength(3);
    expect(pressed(inFields)).toEqual(['Spacious rows']);
    await person().click(within(inFields).getByRole('button', { name: 'Compact rows' }));
    expect(world.here()).toContain('density=compact');
    expect(pressed(keysOf(world))).toEqual(['Compact rows']);
    await leave(world);
  });
});

describe('the device’s density, carried over once', () => {
  beforeEach(() => {
    localStorage.removeItem(LIST_DENSITY_CARRIED_KEY);
  });

  test('a device Comfortable, the List’s 48 until now, becomes the standard List’s Spacious, once', async () => {
    localStorage.setItem(DEVICE_KEY, 'comfortable');
    const world = await open();
    expect(world.here()).toContain('density=spacious');
    expect(pressed(keysOf(world))).toEqual(['Spacious rows']);
    // The Overview keeps reading the device's own value.
    expect(localStorage.getItem(DEVICE_KEY)).toBe('comfortable');
    await person().click(within(keysOf(world)).getByRole('button', { name: 'Comfortable rows' }));
    await leave(world);
    const again = await open();
    expect(again.here()).not.toContain('density=');
    expect(pressed(keysOf(again))).toEqual(['Comfortable rows']);
    await leave(again);
  });

  test('a device that chose nothing starts the List at Comfortable, and is not asked again', async () => {
    const world = await open();
    expect(world.here()).not.toContain('density=');
    expect(localStorage.getItem(LIST_DENSITY_CARRIED_KEY)).not.toBeNull();
    await leave(world);
  });

  test('a link that names its own density is kept, the carry-over is not spent on a Board', async () => {
    localStorage.setItem(DEVICE_KEY, 'comfortable');
    const board = await open({ path: '?view=board' });
    expect(board.here()).not.toContain('density=');
    expect(localStorage.getItem(LIST_DENSITY_CARRIED_KEY)).toBeNull();
    await leave(board);
    const named = await open({ path: '?density=compact' });
    expect(named.here()).toContain('density=compact');
    expect(pressed(keysOf(named))).toEqual(['Compact rows']);
    await leave(named);
  });
});
