/**
 * A project's labels managed in their dialog (D-528): opened from the label picker, the List's Labels column and a label's column
 * of the Board, only by who the server lets; renamed, recoloured, ordered, added and deleted together by one Save, each label by
 * its own call; what the server refuses, and what somebody else changed meanwhile, said where the person is.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import {
  FIELD_NAME_KEY_MAX,
  FIELD_NAME_MAX,
  LABEL_NAME_KEY_MAX,
  LABEL_NAME_MAX,
} from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { ACIL, DEPO, IZMIR, labelsServer } from '../testing/labels-server';
import {
  PROJECT,
  clearToasts,
  leave,
  must,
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

const BOARD = '?view=board&group=label';

const columnMenu = async (world: World): Promise<HTMLElement> => {
  await person().click(must(world.main().querySelector<HTMLElement>('[data-column-menu]')));
  return await world.view.findByRole('menu');
};
/** Opens the dialog from the first label's column. */
const manage = async (world: World): Promise<HTMLElement> => {
  await person().click(
    within(await columnMenu(world)).getByRole('menuitem', { name: 'Manage labels…' }),
  );
  return await world.view.findByRole('dialog', { name: 'Labels' });
};
const names = (dialog: HTMLElement): HTMLInputElement[] =>
  within(dialog).getAllByRole<HTMLInputElement>('textbox');
const save = async (dialog: HTMLElement): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name: 'Save' }));
  await settle();
};
/** Lets go of what was written, which the page would keep for the next opening. */
const cancel = (dialog: HTMLElement): Promise<void> =>
  person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
const closed = (world: World): boolean =>
  world.view.queryByRole('dialog', { name: 'Labels' }) === null;

describe('who is offered the labels', () => {
  test('the project’s lead, though a plain member; not another member', async () => {
    const lead = await open({
      path: BOARD,
      role: 'member',
      project: { ...PROJECT, leadId: IDS.me },
      over: labelsServer().over,
    });
    expect(await manage(lead)).toBeDefined();
    await leave(lead);
    const member = await open({ path: BOARD, role: 'member', over: labelsServer().over });
    expect(
      within(await columnMenu(member)).queryByRole('menuitem', { name: 'Manage labels…' }),
    ).toBeNull();
    await leave(member);
  });

  test('from the List’s Labels column', async () => {
    const world = await open({ path: '?cols=status,labels', over: labelsServer().over });
    const head = must(world.main().querySelector<HTMLElement>('[data-head-col="labels"]'));
    fireEvent.contextMenu(head);
    await person().click(await world.view.findByRole('menuitem', { name: 'Manage labels…' }));
    expect(await world.view.findByRole('dialog', { name: 'Labels' })).toBeDefined();
    await leave(world);
  });
});

describe('the labels changed together', () => {
  test('renamed, recoloured, deleted, added and moved: a call each in that order, and the Board draws them', async () => {
    const server = labelsServer();
    const world = await open({ path: BOARD, over: server.over });
    const dialog = await manage(world);
    expect(names(dialog).map((field) => field.value)).toEqual(['Acil', 'Depo', 'İzmir']);
    // It opens on the first name, its caret at the end, not on the colour before it.
    expectFocusOn(must(names(dialog)[0]));
    expect(names(dialog)[0]?.selectionStart).toBe('Acil'.length);
    await person().clear(must(names(dialog)[0]));
    await person().type(must(names(dialog)[0]), 'Çok acil');
    await person().click(within(dialog).getByRole('button', { name: /^Colour of “Çok acil”: / }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Amber' }));
    // İzmir is worn by nothing: it goes at once.
    await person().click(within(dialog).getByRole('button', { name: 'Delete “İzmir”' }));
    await person().click(within(dialog).getByRole('button', { name: 'Add label' }));
    await person().type(must(names(dialog)[2]), 'Saha');
    fireEvent.keyDown(must(names(dialog)[2]), { key: 'ArrowUp', altKey: true });
    fireEvent.keyDown(must(names(dialog)[1]), { key: 'ArrowUp', altKey: true });
    expect(server.writes).toEqual([]);
    await save(dialog);
    const saha = must(server.labels()[0]);
    expect(server.writes).toEqual([
      [`DELETE ${IZMIR.id}`],
      [`PATCH ${ACIL.id}`, { name: 'Çok acil', tone: 'amber' }],
      ['POST', { name: 'Saha', tone: saha.tone }],
      ['PUT order', [saha.id, ACIL.id, DEPO.id]],
    ]);
    expect(closed(world)).toBe(true);
    expect(world.view.getAllByText('Labels saved').length).toBeGreaterThan(0);
    // Each card is still under the label it wears, though the labels' places moved.
    expect(
      [...world.main().querySelectorAll('section[data-board-column]')].map((column) =>
        column.getAttribute('aria-label'),
      ),
    ).toEqual(['Saha, 0 items', 'Çok acil, 1 item', 'Depo, 1 item', 'No label, 2 items']);
    await leave(world);
  });

  test('moved by its named buttons, the focus staying with the move, and at an end going to the other one', async () => {
    const world = await open({ path: BOARD, over: labelsServer().over });
    const dialog = await manage(world);
    const move = (name: string): HTMLButtonElement =>
      within(dialog).getByRole<HTMLButtonElement>('button', { name });
    const order = (): string[] => names(dialog).map((field) => field.value);
    // Nowhere to go from an end.
    expect(move('Move “Acil” up').disabled).toBe(true);
    expect(move('Move “İzmir” down').disabled).toBe(true);
    await person().click(move('Move “İzmir” up'));
    expect(order()).toEqual(['Acil', 'İzmir', 'Depo']);
    expectFocusOn(move('Move “İzmir” up'));
    expect(within(dialog).getByText('“İzmir” moved to position 2')).toBeDefined();
    await person().click(move('Move “İzmir” up'));
    expect(order()).toEqual(['İzmir', 'Acil', 'Depo']);
    expectFocusOn(move('Move “İzmir” down'));
    await cancel(dialog);
    await leave(world);
  });

  test('a label items wear asks before it goes, with how many; Keep it leaves it', async () => {
    const server = labelsServer();
    const world = await open({ path: BOARD, over: server.over });
    const dialog = await manage(world);
    const remove = (): HTMLElement => within(dialog).getByRole('button', { name: 'Delete “Depo”' });
    await person().click(remove());
    expect(within(dialog).getByRole('alert').textContent).toContain('“Depo” is on 2 items.');
    await person().click(within(dialog).getByRole('button', { name: 'Keep it' }));
    expect(names(dialog)).toHaveLength(3);
    await person().click(remove());
    await person().click(within(dialog).getByRole('button', { name: 'Delete label' }));
    await save(dialog);
    expect(server.writes).toEqual([[`DELETE ${DEPO.id}`]]);
    await leave(world);
  });

  test('Enter in a name saves; Clear puts back what is saved', async () => {
    const server = labelsServer();
    const world = await open({ path: BOARD, over: server.over });
    await person().type(must(names(await manage(world))[2]), ' 2');
    await person().keyboard('{Escape}');
    await settle();
    const dialog = await manage(world);
    await person().click(within(dialog).getByRole('button', { name: 'Clear' }));
    expect(must(names(dialog)[2]).value).toBe('İzmir');
    await person().type(must(names(dialog)[2]), ' 3{Enter}');
    await settle();
    expect(server.writes).toEqual([[`PATCH ${IZMIR.id}`, { name: 'İzmir 3' }]]);
    expect(closed(world)).toBe(true);
    await leave(world);
  });

  test('refused after the dialog was closed, a toast says why', async () => {
    let answer = (): void => undefined;
    const world = await open({
      path: BOARD,
      over: {
        ...labelsServer().over,
        updateLabel: () =>
          new Promise((_, reject) => {
            answer = (): void => {
              reject(new ApiError(409, 'LABEL_NAME_TAKEN', 'Refused.'));
            };
          }),
      },
    });
    const dialog = await manage(world);
    await person().type(must(names(dialog)[2]), ' 2');
    await save(dialog);
    await person().keyboard('{Escape}');
    await settle();
    expect(closed(world)).toBe(true);
    answer();
    await settle();
    expect(
      world.view.getAllByText('Another label of this project already has one of these names.')
        .length,
    ).toBeGreaterThan(0);
    await cancel(await manage(world));
    await leave(world);
  });

  test('untouched, Save sends nothing; a name emptied or held already stops it and is said', async () => {
    const server = labelsServer();
    const world = await open({ path: BOARD, over: server.over });
    await save(await manage(world));
    expect(closed(world)).toBe(true);
    const dialog = await manage(world);
    await person().clear(must(names(dialog)[1]));
    await save(dialog);
    expect(within(dialog).getByRole('alert').textContent).toContain('Name the label');
    // One letter to the project's folding of names: İ, I, ı and i.
    await person().type(must(names(dialog)[1]), 'IZMIR');
    expect(within(dialog).getByRole('alert').textContent).toContain(
      'This project already has a label with this name',
    );
    await save(dialog);
    expect(server.writes).toEqual([]);
    await cancel(dialog);
    await leave(world);
  });

  test('closed by Escape it opens again as it was left; cancelled, as it is saved', async () => {
    const world = await open({ path: BOARD, over: labelsServer().over });
    await person().type(must(names(await manage(world))[1]), ' 2');
    await person().keyboard('{Escape}');
    await settle();
    expect(closed(world)).toBe(true);
    const again = await manage(world);
    expect(must(names(again)[1]).value).toBe('Depo 2');
    await cancel(again);
    await settle();
    expect(must(names(await manage(world))[1]).value).toBe('Depo');
    await leave(world);
  });

  test.each([
    ['LABEL_NAME_TAKEN', 'Another label of this project already has one of these names.'],
    ['LABELS_LIMIT', 'This project has 100 labels, the most it can hold'],
    ['LABEL_NOT_FOUND', 'The project’s labels changed meanwhile and were read again.'],
    ['FORBIDDEN', 'The labels were not saved.'],
  ] as const)(
    'refused as %s, the dialog stays with what was written and says why',
    async (code, words) => {
      const server = labelsServer({
        refuse: (write) =>
          write.startsWith('PATCH') ? new ApiError(409, code, 'Refused.') : undefined,
      });
      const world = await open({ path: BOARD, over: server.over });
      const dialog = await manage(world);
      await person().type(must(names(dialog)[1]), ' 2');
      await save(dialog);
      expect(dialog.textContent).toContain(words);
      expect(must(names(dialog)[1]).value).toBe('Depo 2');
      await cancel(dialog);
      await leave(world);
    },
  );

  test('one somebody else renamed meanwhile is said before anything is sent; pressed again, the person’s stands', async () => {
    const server = labelsServer();
    const world = await open({ path: BOARD, over: server.over });
    const dialog = await manage(world);
    await person().type(must(names(dialog)[1]), ' 2');
    server.elsewhere((labels) =>
      labels.map((label) => (label.id === ACIL.id ? { ...label, name: 'İvedi' } : label)),
    );
    await save(dialog);
    expect(server.writes).toEqual([]);
    expect(must(names(dialog)[0]).value).toBe('İvedi');
    await save(dialog);
    expect(server.writes).toEqual([[`PATCH ${DEPO.id}`, { name: 'Depo 2' }]]);
    expect(closed(world)).toBe(true);
    await leave(world);
  });
});

test('a label’s name is bounded as an option’s is, which the lines they share count on', () => {
  expect([LABEL_NAME_MAX, LABEL_NAME_KEY_MAX]).toEqual([FIELD_NAME_MAX, FIELD_NAME_KEY_MAX]);
});
