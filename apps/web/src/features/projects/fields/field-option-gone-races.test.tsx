/**
 * A deleted option's refusal met by what else happens meanwhile (#2179): another person's write, a late answer, a list that
 * changes under the highlight.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import * as announcer from '../../../ui/announcer';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  CITY,
  ROW_ID,
  STAGE,
  TAGS,
  openCell,
  optionScene,
  said,
  type Scene,
} from '../testing/option-scene';
import { clearToasts, id, leave, settle, tallViewports } from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const [SITE, STORE] = [id(1102), id(1103)];

/** The panel's Tags picker with Urgent and Store ticked, not yet saved. */
const tickedInPanel = async (): Promise<Scene> => {
  const scene = await optionScene([TAGS], { path: `?item=${ROW_ID}` });
  const section = await scene.world.view.findByRole('region', { name: /^Fields/ });
  await person().click(within(section).getByRole('button', { name: /^Etiketler/ }));
  const list = scene.world.view.getByRole('listbox', { name: /Etiketler/ });
  await person().click(within(list).getByRole('option', { name: /Acil/ }));
  await person().click(within(list).getByRole('option', { name: /Depo/ }));
  return scene;
};

const commit = async (): Promise<void> => {
  await person().keyboard('{Control>}{Enter}{/Control}');
  await settle();
};

describe('a refusal after a conflict (the panel)', () => {
  test('another field changed meanwhile: the option is said gone and the other tick saved', async () => {
    const { world, sent, erase, write } = await tickedInPanel();
    erase(TAGS, 'Acil');
    write({ title: 'Yeni başlık' });
    await commit();
    await said('“Acil” was removed from Etiketler.');
    await waitFor(() => {
      expect(sent.at(-1)?.fieldValues).toEqual({ [TAGS.id]: [STORE] });
    });
    expect(document.body.textContent).not.toContain('That was refused');
    await leave(world);
  });

  test('the same after Use mine', async () => {
    const { world, sent, erase, write } = await tickedInPanel();
    erase(TAGS, 'Acil');
    write({ values: { '0': [0] } });
    await commit();
    await person().click(await world.view.findByRole('button', { name: 'Use mine' }));
    await settle();
    await said('“Acil” was removed from Etiketler.');
    await waitFor(() => {
      expect(sent.at(-1)?.fieldValues).toEqual({ [TAGS.id]: [STORE] });
    });
    expect(document.body.textContent).not.toContain('That was refused');
    await leave(world);
  });
});

describe('a write between the refusal and the reread is never overwritten', () => {
  test('in the List’s cell: theirs stays, and the person is asked', async () => {
    const { world, erase, write, meanwhile, stored } = await optionScene([TAGS]);
    await openCell(world, TAGS);
    const list = world.view.getByRole('listbox', { name: /Etiketler/ });
    await person().click(within(list).getByRole('option', { name: /Acil/ }));
    await person().click(within(list).getByRole('option', { name: /Şantiye/ }));
    erase(TAGS, 'Acil');
    meanwhile(() => {
      write({ values: { '0': [1] } });
    });
    await commit();
    await said('Use mine');
    expect(stored(TAGS)).toEqual([STORE]);
    await leave(world);
  });

  test('in the panel: theirs stays, and the person is asked', async () => {
    const { world, sent, erase, write, meanwhile, stored } = await tickedInPanel();
    erase(TAGS, 'Acil');
    meanwhile(() => {
      write({ values: { '0': [0] } });
    });
    await commit();
    await said('Use mine');
    expect(stored(TAGS)).toEqual([SITE]);
    expect(sent.filter((each) => each.expectedUpdatedAt !== undefined)).toHaveLength(sent.length);
    await leave(world);
  });
});

describe('a late answer takes the person nowhere', () => {
  test('in the List: with the search box taken, only the notice comes', async () => {
    const { world, erase, hold } = await optionScene([STAGE]);
    await openCell(world, STAGE);
    erase(STAGE, 'Keşif');
    const release = hold();
    await person().keyboard('1');
    await settle();
    const search = world.view.getByRole('searchbox');
    await person().click(search);
    release();
    await said('“Keşif” was removed from Aşama.');
    await settle();
    expect(document.activeElement === search).toBe(true);
    expect(world.view.queryByRole('menu', { name: /Aşama/ })).toBeNull();
    await leave(world);
  });

  test('in the panel: typing the title, only the notice comes', async () => {
    const { world, erase, hold } = await optionScene([STAGE], { path: `?item=${ROW_ID}` });
    const section = await world.view.findByRole('region', { name: /^Fields/ });
    await person().click(within(section).getByRole('button', { name: /^Aşama/ }));
    erase(STAGE, 'Keşif');
    const release = hold();
    await person().keyboard('1');
    await settle();
    const title = world.view.getByRole('textbox', { name: 'Title' });
    await person().click(title);
    release();
    await said('“Keşif” was removed from Aşama.');
    await settle();
    expect(document.activeElement === title).toBe(true);
    expect(world.view.queryByRole('menu', { name: /Aşama/ })).toBeNull();
    await leave(world);
  });
});

const highlighted = (): string | undefined =>
  document.querySelector('[role=option][data-highlighted]')?.textContent;

describe('the highlight stays on its option as the list changes', () => {
  test('another option deleted: Enter writes the one still highlighted', async () => {
    const { world, sent, remove } = await optionScene([CITY]);
    await openCell(world, CITY);
    await person().keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    await remove(CITY, 'Adana');
    expect(highlighted()).toBe('Bursa');
    await person().keyboard('{Enter}');
    await settle();
    expect(sent.at(-1)?.fieldValues).toEqual({ [CITY.id]: id(1004) });
    await leave(world);
  });

  test('the highlighted one deleted: none, and Enter writes nothing until a key moves', async () => {
    const { world, sent, remove } = await optionScene([CITY]);
    await openCell(world, CITY);
    await person().keyboard('{ArrowDown}{ArrowDown}{ArrowDown}');
    await remove(CITY, 'Bursa');
    expect(highlighted()).toBeUndefined();
    await person().keyboard('{Enter}');
    await settle();
    expect(sent).toEqual([]);
    await person().keyboard('{ArrowDown}{Enter}');
    await settle();
    expect(sent.at(-1)?.fieldValues).toEqual({ [CITY.id]: id(1001) });
    await leave(world);
  });
});

describe('a searched multi-select’s words', () => {
  test('no match is said of options, and how many are left is announced', async () => {
    const { world } = await optionScene([TAGS]);
    await openCell(world, TAGS);
    const announced = spyOn(announcer, 'announce');
    await person().keyboard('zzz');
    expect(document.body.textContent).toContain('No option by that name');
    expect(document.body.textContent).not.toContain('Nobody by that name');
    await waitFor(() => {
      expect(announced).toHaveBeenCalledWith('polite', 'No option by that name');
    });
    announced.mockRestore();
    await leave(world);
  });
});
