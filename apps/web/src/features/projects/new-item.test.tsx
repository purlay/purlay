/**
 * New item from anywhere in Projects (design §6.34, G1.4): the sidebar head's button and C open the current stage's add line
 * on a project's screen and No project's elsewhere; an item made there is said, with Open, and shown where it landed; a guest is
 * offered neither.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import { clearToasts, leave, open, settle, tallViewports } from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

describe('New item', () => {
  test('the sidebar head’s button opens the add line of the current stage', async () => {
    const world = await open();
    const sidebar = await world.view.findByRole('complementary', { name: 'Workspace' });
    await person().click(within(sidebar).getByRole('button', { name: 'New item' }));
    await settle();
    expect(document.activeElement?.getAttribute('placeholder')).toBe('Add an item and press Enter');
    expect(world.main().textContent).toContain('In “Hazırlık”');
    await leave(world);
  });

  test('an item it makes is said with Open, which opens it', async () => {
    const world = await open({ path: '?new=item' });
    await person().keyboard('Kira ödemesi{Enter}');
    await settle();
    expect(world.created.at(-1)).toMatchObject({ title: 'Kira ödemesi' });
    const said = await world.view.findByText('IZM-41 added');
    const openIt = within(said.parentElement?.parentElement ?? document.body).getByRole('button', {
      name: 'Open',
    });
    await person().click(openIt);
    await settle();
    expect(world.here()).toContain('item=');
    await leave(world);
  });

  test('C on the Overview opens No project with its add line', async () => {
    const world = await open();
    const sidebar = await world.view.findByRole('complementary', { name: 'Workspace' });
    // A project's address opens its own level (left menu v1): the Overview is a step back, on the projects' level.
    await person().click(within(sidebar).getByRole('button', { name: 'Back to all projects' }));
    await person().click(within(sidebar).getByRole('link', { name: 'Overview' }));
    expect(world.here()).toBe('/w/acme/projects');
    // C belongs to the Overview once it is drawn: its route's screen is a lazy one, which a loaded machine draws after the
    // address has changed, so the key waits for the Overview's heading rather than for a count of turns.
    await world.view.findByRole('heading', { level: 1, name: 'Overview' });
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await person().keyboard('c');
    await settle();
    // No project, its add line asked for (`?new=item`, which it lets go once it has drawn it).
    expect(world.here()).toMatch(/^\/w\/acme\/projects\/none(\?new=item)?$/);
    await leave(world);
  });

  test('a guest is offered no New item', async () => {
    const world = await open({ guest: true });
    const sidebar = await world.view.findByRole('complementary', { name: 'Workspace' });
    expect(within(sidebar).queryByRole('button', { name: 'New item' })).toBeNull();
    await leave(world);
  });
});
