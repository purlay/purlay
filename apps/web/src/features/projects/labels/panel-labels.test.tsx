/**
 * The item panel's Labels row (D-528), a phone's sheet's too: the labels the item wears in its order, chosen in the picker its
 * List cell opens, whose last row goes on to the project's labels for who may manage them. A guest reads them.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { ACIL, DEPO, IZMIR, labelsServer } from '../testing/labels-server';
import {
  clearToasts,
  id,
  leave,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const row = (world: World, name: RegExp): Promise<HTMLElement> =>
  world.view.findByRole('button', { name });

describe('the panel’s Labels row', () => {
  test('says the labels in the item’s order, and saves what is ticked once, on Done', async () => {
    const server = labelsServer();
    const world = await open({ path: `?item=${id(3)}`, over: server.over });
    const labels = await row(world, /^Labels: Acil, Depo$/);
    // What is drawn reads as what the name says: two words, not one run together (#3049).
    expect(labels.textContent).toBe('Acil Depo');
    await person().click(labels);
    const picker = await world.view.findByRole('listbox', { name: 'Labels of IZM-3' });
    await person().click(within(picker).getByRole('option', { name: /Acil/ }));
    await person().click(within(picker).getByRole('option', { name: /İzmir/ }));
    expect(server.sent).toEqual([]);
    await person().click(world.view.getByRole('button', { name: /^Done/ }));
    await settle();
    expect(server.sent.map((each) => [each.itemId, each.request.labelIds])).toEqual([
      [id(3), [DEPO.id, IZMIR.id]],
    ]);
    expect(await row(world, /^Labels: Depo, İzmir$/)).toBeDefined();
    await leave(world);
  });

  test('Cmd+Z takes back what was saved last, not an older change (D-530)', async () => {
    const server = labelsServer();
    const world = await open({ path: `?item=${id(3)}`, over: server.over });
    const toggle = async (row: RegExp, label: RegExp): Promise<void> => {
      await person().click(await world.view.findByRole('button', { name: row }));
      await person().click(await world.view.findByRole('option', { name: label }));
      await person().click(world.view.getByRole('button', { name: /^Done/ }));
      await settle();
    };
    await toggle(/^Labels: Acil, Depo$/, /İzmir/);
    await toggle(/^Labels: Acil, Depo, İzmir$/, /Acil/);
    expect(server.wornBy(id(3))).toEqual([DEPO.id, IZMIR.id]);
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await settle();
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id, IZMIR.id]);
    expect(world.view.getByText(/^Undone: .*IZM-3/)).toBeDefined();
    fireEvent.keyDown(document.body, { key: 'z', metaKey: true });
    await settle();
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id]);
    await leave(world);
  });

  test('with none it says so; Escape changes nothing', async () => {
    const server = labelsServer();
    const world = await open({ path: `?item=${id(5)}`, over: server.over });
    await person().click(await row(world, /^Labels: No labels$/));
    await person().click(await world.view.findByRole('option', { name: /Acil/ }));
    await person().keyboard('{Escape}');
    await settle();
    expect(server.sent).toEqual([]);
    await leave(world);
  });

  test('Manage labels… saves what was ticked, then opens the project’s labels; typing hides it', async () => {
    const server = labelsServer();
    const world = await open({ path: `?item=${id(5)}`, over: server.over });
    await person().click(await row(world, /^Labels: No labels$/));
    const find = await world.view.findByRole('combobox', { name: 'Labels of IZM-5' });
    await person().type(find, 'dep');
    expect(world.view.queryByRole('option', { name: 'Manage labels…' })).toBeNull();
    await person().clear(find);
    await person().click(world.view.getByRole('option', { name: /Acil/ }));
    await person().click(world.view.getByRole('option', { name: 'Manage labels…' }));
    expect(await world.view.findByRole('dialog', { name: 'Labels' })).toBeDefined();
    expect(server.wornBy(id(5))).toEqual([ACIL.id]);
    await leave(world);
  });

  test('a guest reads them and has nothing to press; a member picks but does not manage', async () => {
    const guest = await open({ path: `?item=${id(3)}`, guest: true, over: labelsServer().over });
    await guest.view.findByText('Kira sözleşmesi', { selector: 'p' });
    expect(guest.view.queryByRole('button', { name: /^Labels/ })).toBeNull();
    expect(guest.view.getByText('Acil')).toBeDefined();
    await leave(guest);
    const member = await open({
      path: `?item=${id(3)}`,
      role: 'member',
      over: labelsServer().over,
    });
    await person().click(await row(member, /^Labels: Acil, Depo$/));
    expect(await member.view.findByRole('option', { name: /İzmir/ })).toBeDefined();
    expect(member.view.queryByRole('option', { name: 'Manage labels…' })).toBeNull();
    await leave(member);
  });
});
