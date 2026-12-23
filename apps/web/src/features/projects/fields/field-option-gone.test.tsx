/**
 * An option another person deletes while its editor is open (#2179): the editor says so in one sentence, stays open and offers
 * what is left; a multi-select keeps the other ticks. The searched editor also says how many options its words leave.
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
  optionScene as scene,
  said,
} from '../testing/option-scene';
import { clearToasts, id, leave, settle, tallViewports } from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

describe('an option deleted while its editor is open (#2179)', () => {
  test('a select’s menu says so, stays open and offers the rest, under their new keys', async () => {
    const { world, sent, remove } = await scene([STAGE]);
    await openCell(world, STAGE);
    await remove(STAGE, 'Keşif');
    await said('“Keşif” was removed from Aşama.');
    const menu = world.view.getByRole('menu', { name: /Aşama/ });
    const offered = within(menu).getAllByRole('menuitemradio');
    expect(offered.map((each) => each.textContent.replace(/\d/u, ''))).toEqual([
      'Sözleşme',
      'Teslim',
    ]);
    await person().keyboard('1');
    await settle();
    expect(sent.at(-1)?.fieldValues).toEqual({ [STAGE.id]: id(952) });
    await leave(world);
  });

  test('a searched select says so and keeps its words and the rest', async () => {
    const { world, sent, remove } = await scene([CITY]);
    await openCell(world, CITY);
    const announced = spyOn(announcer, 'announce');
    await person().type(world.view.getByRole('combobox', { name: /Şehir/ }), 'i');
    // How many the words leave is said, once they rest.
    await waitFor(() => {
      expect(announced).toHaveBeenCalledWith('polite', expect.stringMatching(/^\d+ options$/));
    });
    announced.mockRestore();
    await remove(CITY, 'İstanbul');
    await said('“İstanbul” was removed from Şehir.');
    expect(world.view.getByRole('combobox', { name: /Şehir/ })).toHaveProperty('value', 'i');
    const names = within(world.view.getByRole('listbox', { name: /Şehir/ }))
      .getAllByRole('option')
      .map((each) => each.textContent);
    expect(names).not.toContain('İstanbul');
    expect(names).toContain('İzmir');
    expect(sent).toEqual([]);
    await leave(world);
  });

  test('a multi-select keeps the other ticks, and saves them with the next one', async () => {
    const { world, sent, remove } = await scene([TAGS], { values: { '0': [0, 1] } });
    await openCell(world, TAGS);
    await remove(TAGS, 'Acil');
    await said('“Acil” was removed from Etiketler.');
    const list = world.view.getByRole('listbox', { name: /Etiketler/ });
    expect(world.view.getByText('1 chosen')).toBeDefined();
    await person().click(within(list).getByRole('option', { name: /Depo/ }));
    await person().keyboard('{Control>}{Enter}{/Control}');
    await settle();
    expect(sent.at(-1)?.fieldValues).toEqual({ [TAGS.id]: [id(1102), id(1103)] });
    await leave(world);
  });

  test('a multi-select left as it was sends nothing', async () => {
    const { world, sent, remove } = await scene([TAGS], { values: { '0': [0, 1] } });
    await openCell(world, TAGS);
    await remove(TAGS, 'Acil');
    await person().keyboard('{Control>}{Enter}{/Control}');
    await settle();
    expect(sent).toEqual([]);
    await leave(world);
  });

  test('a choice of an option deleted unseen is said, and the menu opens over the rest', async () => {
    const { world, sent, erase } = await scene([STAGE]);
    await openCell(world, STAGE);
    erase(STAGE, 'Keşif');
    await person().keyboard('1');
    await settle();
    await said('“Keşif” was removed from Aşama.');
    expect(document.body.textContent).not.toContain('That was refused');
    const menu = world.view.getByRole('menu', { name: /Aşama/ });
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2);
    await person().keyboard('1');
    await settle();
    expect(sent.at(-1)?.fieldValues).toEqual({ [STAGE.id]: id(952) });
    await leave(world);
  });

  test('ticks with one deleted unseen among them: the rest are saved', async () => {
    const { world, sent, erase } = await scene([TAGS]);
    await openCell(world, TAGS);
    await person().keyboard('acil{Enter}');
    await person().keyboard('{Control>}a{/Control}{Backspace}depo{Enter}');
    erase(TAGS, 'Acil');
    await person().keyboard('{Control>}{Enter}{/Control}');
    await settle();
    await said('“Acil” was removed from Etiketler.');
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    expect(sent.at(-1)?.fieldValues).toEqual({ [TAGS.id]: [id(1103)] });
    await leave(world);
  });

  test('the item panel says an option deleted unseen, and opens its editor again', async () => {
    const { world, erase } = await scene([STAGE], { path: `?item=${ROW_ID}` });
    const section = await world.view.findByRole('region', { name: /^Fields/ });
    await person().click(within(section).getByRole('button', { name: /^Aşama/ }));
    erase(STAGE, 'Keşif');
    await person().keyboard('1');
    await settle();
    await said('“Keşif” was removed from Aşama.');
    await waitFor(() => {
      const menu = world.view.getByRole('menu', { name: /Aşama/ });
      expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2);
    });
    expect(document.body.textContent).not.toContain('That was refused');
    await leave(world);
  });

  test('the item panel saves a multi-select’s other ticks where one was deleted unseen', async () => {
    const { world, sent, erase } = await scene([TAGS], { path: `?item=${ROW_ID}` });
    const section = await world.view.findByRole('region', { name: /^Fields/ });
    await person().click(within(section).getByRole('button', { name: /^Etiketler/ }));
    const list = world.view.getByRole('listbox', { name: /Etiketler/ });
    await person().click(within(list).getByRole('option', { name: /Acil/ }));
    await person().click(within(list).getByRole('option', { name: /Depo/ }));
    erase(TAGS, 'Acil');
    await person().keyboard('{Control>}{Enter}{/Control}');
    await said('“Acil” was removed from Etiketler.');
    await waitFor(() => {
      expect(sent.at(-1)?.fieldValues).toEqual({ [TAGS.id]: [id(1103)] });
    });
    await leave(world);
  });

  test('ticks swapped for one deleted unseen leave the value cleared', async () => {
    const { world, sent, erase } = await scene([TAGS], { values: { '0': [1] } });
    await openCell(world, TAGS);
    const list = world.view.getByRole('listbox', { name: /Etiketler/ });
    await person().click(within(list).getByRole('option', { name: /Şantiye/ }));
    await person().click(within(list).getByRole('option', { name: /Acil/ }));
    erase(TAGS, 'Acil');
    await person().keyboard('{Control>}{Enter}{/Control}');
    await said('“Acil” was removed from Etiketler.');
    await waitFor(() => {
      expect(sent.at(-1)?.fieldValues).toEqual({ [TAGS.id]: null });
    });
    await leave(world);
  });

  test('a choice refused while its option still stands is said as any refusal', async () => {
    const { world } = await scene([STAGE], { refuses: true });
    await openCell(world, STAGE);
    await person().keyboard('2');
    await said('That was refused');
    expect(document.body.textContent).not.toContain('“Sözleşme” was removed');
    await leave(world);
  });

  test('the item panel’s editor says so too', async () => {
    const { world, remove } = await scene([STAGE], { path: `?item=${ROW_ID}` });
    const section = await world.view.findByRole('region', { name: /^Fields/ });
    await person().click(within(section).getByRole('button', { name: /^Aşama/ }));
    await remove(STAGE, 'Keşif');
    await said('“Keşif” was removed from Aşama.');
    const menu = world.view.getByRole('menu', { name: /Aşama/ });
    expect(within(menu).getAllByRole('menuitemradio')).toHaveLength(2);
    await leave(world);
  });
});
