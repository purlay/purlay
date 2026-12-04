/**
 * New item from anywhere in Projects (design §6.34, G1.4, addendum Q6): the sidebar head's button and C open the current stage's
 * add line on a project's screen and the New item dialog on the Overview; an item made is said, with Open; a guest is offered
 * neither.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import { expectFocusOn } from '../../testing/focus';
import {
  PROJECT,
  PROJECT_ID,
  TASK,
  clearToasts,
  id,
  leave,
  open,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';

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

  /** The Overview, reached from a project's level as a person would, its heading drawn (its screen is a lazy one). */
  const toOverview = async (world: World): Promise<void> => {
    const sidebar = await world.view.findByRole('complementary', { name: 'Workspace' });
    await person().click(within(sidebar).getByRole('button', { name: 'Back to all projects' }));
    await person().click(within(sidebar).getByRole('link', { name: 'Overview' }));
    await world.view.findByRole('heading', { level: 1, name: 'Overview' });
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
  };

  test('C on the Overview opens the New item dialog there: Title, Project (No project), Type; Enter makes it in no project', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    // The person stays where they were (addendum Q6): no jump to No project's add line.
    expect(world.here()).toBe('/w/acme/projects?new=item');
    expectFocusOn(within(dialog).getByRole('textbox', { name: 'Title' }));
    expect(within(dialog).getByRole('button', { name: 'Project: No project' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Type: Item' })).toBeDefined();
    await person().keyboard('Tabela ölçüleri{Enter}');
    await settle();
    expect(world.created.at(-1)).toEqual({ title: 'Tabela ölçüleri' });
    expect(await world.view.findByText('“Tabela ölçüleri” added')).toBeDefined();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    expect(world.here()).toBe('/w/acme/projects');
    await leave(world);
  });

  test('in a chosen project its first type of work goes into the current stage; ⌘/Ctrl Enter makes it and keeps the dialog open', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    expect(await within(dialog).findByRole('button', { name: 'Type: Task' })).toBeDefined();
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('Kapı ölçüsü{Control>}{Enter}{/Control}');
    await settle();
    expect(world.created.at(-1)).toEqual({
      title: 'Kapı ölçüsü',
      projectId: PROJECT_ID,
      typeId: TASK,
      parentId: id(2),
    });
    expect(await world.view.findByText('IZM-41 added')).toBeDefined();
    // Still open, emptied for the next one, the focus in its title.
    const title = within(dialog).getByRole('textbox', { name: 'Title' });
    expect((title as HTMLInputElement).value).toBe('');
    expectFocusOn(title);
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'New item' })).toBeNull();
    expect(world.here()).toBe('/w/acme/projects');
    await leave(world);
  });

  test('a second Create while the project’s place is read makes nothing more', async () => {
    const world = await open();
    await toOverview(world);
    await person().keyboard('c');
    const dialog = await world.view.findByRole('dialog', { name: 'New item' });
    await person().click(within(dialog).getByRole('button', { name: 'Project: No project' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: PROJECT.name }));
    await within(dialog).findByRole('button', { name: 'Type: Task' });
    await person().click(within(dialog).getByRole('textbox', { name: 'Title' }));
    await person().keyboard('Kapı ölçüsü{Control>}{Enter}{Enter}{/Control}');
    await settle();
    expect(world.created.filter((each) => each.title === 'Kapı ölçüsü')).toHaveLength(1);
    await leave(world);
  });

  test('a guest is offered no New item', async () => {
    const world = await open({ guest: true });
    const sidebar = await world.view.findByRole('complementary', { name: 'Workspace' });
    expect(within(sidebar).queryByRole('button', { name: 'New item' })).toBeNull();
    await leave(world);
  });
});
