/**
 * An item's fields by their keys (D-531): W status, P priority, A assignee, L labels and G estimate open the field's own picker
 * at the item, in its List cell or in the panel. With several chosen and the focus on one of them every item key is for them
 * all: the fields' choices in ⌘K, I, D and a digit at once; G says that an estimate is one item's.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { en } from '../../i18n/catalogue/en';
import { installDom } from '../../testing/dom';
import { IDS } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import { ACIL, DEPO, labelsServer } from './testing/labels-server';
import {
  DOING,
  ITEMS,
  clearToasts,
  id,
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

afterEach(async () => {
  await clearToasts();
});

const RAF = 'Raf montajı';
const KIRA = 'Kira sözleşmesi';
const OTHER = 'Tadilat firması seçimi';

const focus = (element: HTMLElement): void => {
  act(() => {
    element.focus();
  });
};

const press = async (keys: string): Promise<void> => {
  await person().keyboard(keys);
  await settle();
};

const choose = async (world: World, ...titles: readonly string[]): Promise<void> => {
  for (const title of titles) {
    focus(rowOf(world, title));
    await press(' ');
  }
};

const cardOf = (world: World, itemId: string): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-board-card][data-item-id="${itemId}"]`));

/** ⌘K's field, on the choices a key opened it at. */
const stepField = (world: World, title: string): Promise<HTMLElement> =>
  waitFor(() => world.view.getByRole('combobox', { name: title }));

/**
 * Whether it is on the screen, asked before `expect`: one that is handed an element and falls prints all of happy-dom behind it,
 * 97 s for one line here, and a mutation's run was stopped at its limit for it.
 */
const isThere = (element: Element | null): boolean => element !== null;

const isChosen = (world: World, title: string): boolean =>
  within(rowOf(world, title)).getByRole('checkbox').getAttribute('aria-checked') === 'true';

describe('a field’s key on one item', () => {
  test('on a List row it opens the field’s picker in its cell, and the change is the mouse’s', async () => {
    const world = await open({
      over: labelsServer().over,
      path: '?cols=status,assignee,priority,labels,estimate',
    });
    for (const key of ['w', 'p', 'a', 'l', 'g']) {
      focus(rowOf(world, RAF));
      await press(key);
      expect(world.here()).not.toContain('item=');
      expect([
        key,
        document.activeElement?.closest('[role="menu"], [data-cell-editor]') !== null,
      ]).toEqual([key, true]);
      await press('{Escape}');
      expect(isThere(world.view.queryByRole('menu'))).toBe(false);
    }
    await leave(world);
  });

  test('where the List draws no such column, and on a card, it opens the field in the panel', async () => {
    for (const path of ['?cols=due', '?view=board'])
      for (const [key, choice] of [
        ['w', 'In progress'],
        ['p', 'Urgent'],
      ] as const) {
        const world = await open({ path });
        focus(path.includes('board') ? cardOf(world, id(6)) : rowOf(world, RAF));
        await press(key);
        expect(world.here()).toContain(`item=${id(6)}`);
        expect(world.view.getByRole('menuitemradio', { name: choice })).toBeDefined();
        await leave(world);
      }
  });

  test('the field waits until the panel has come in, and a digit typed meanwhile chooses nothing', async () => {
    const real = Object.getOwnPropertyDescriptor(Element.prototype, 'getAnimations');
    const entrance = Promise.withResolvers<Animation>();
    Element.prototype.getAnimations = function (): Animation[] {
      return this.matches('[data-item-panel]')
        ? [{ finished: entrance.promise } as unknown as Animation]
        : [];
    };
    try {
      const world = await open({ path: '?view=board' });
      focus(cardOf(world, id(6)));
      await press('w');
      expect(world.here()).toContain(`item=${id(6)}`);
      expect(world.view.queryByRole('menu')).toBeNull();
      await press('2');
      expect(world.updated).toEqual([]);
      entrance.resolve({} as Animation);
      await settle();
      expect(world.view.getByRole('menuitemradio', { name: 'In progress' })).toBeDefined();
      await leave(world);
    } finally {
      if (real === undefined) Reflect.deleteProperty(Element.prototype, 'getAnimations');
      else Object.defineProperty(Element.prototype, 'getAnimations', real);
    }
  });

  test('in the open panel each key opens its field there, once for each press', async () => {
    const world = await open({ over: labelsServer().over, path: `?item=${id(6)}` });
    const panel = must(document.querySelector<HTMLElement>('[data-item-panel]'));
    const close = within(panel).getByRole('button', { name: 'Close' });
    // Said to a screen reader on the field's own button.
    expect(
      [...panel.querySelectorAll('button[aria-keyshortcuts]')].map((each) =>
        each.getAttribute('aria-keyshortcuts'),
      ),
    ).toEqual(['W', 'A', 'D', 'G', 'P', 'L']);
    for (const [key, opened] of [
      [
        'w',
        (): HTMLElement | null => world.view.queryByRole('menuitemradio', { name: 'In progress' }),
      ],
      ['p', (): HTMLElement | null => world.view.queryByRole('menuitemradio', { name: 'Urgent' })],
      ['a', (): HTMLElement | null => world.view.queryByRole('combobox', { name: 'Assignee' })],
      ['l', (): HTMLElement | null => world.view.queryByRole('dialog', { name: /Labels/ })],
      ['g', (): HTMLElement | null => within(panel).queryByRole('textbox', { name: 'Estimate' })],
    ] as const)
      for (const turn of [1, 2]) {
        focus(close);
        await press(key);
        expect([key, turn, isThere(opened())]).toEqual([key, turn, true]);
        await press('{Escape}');
        expect([key, turn, isThere(opened())]).toEqual([key, turn, false]);
      }
    await leave(world);
  });

  test('a row outside the choice is changed alone, and the choice stays', async () => {
    const world = await open();
    await choose(world, KIRA, OTHER);
    focus(rowOf(world, RAF));
    await press('i');
    expect(world.updated.map((each) => each.itemId)).toEqual([id(6)]);
    expect(isChosen(world, KIRA)).toBe(true);
    await leave(world);
  });

  test('typed in a field, a key is its letter', async () => {
    const world = await open({ path: `?item=${id(6)}` });
    const title = within(must(document.querySelector<HTMLElement>('[data-item-panel]'))).getByRole(
      'textbox',
      { name: 'Title' },
    );
    focus(title);
    await press('wpalg');
    expect(isThere(world.view.queryByRole('menu'))).toBe(false);
    expect((title as HTMLTextAreaElement).value).toContain('wpalg');
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('a guest’s keys do nothing', async () => {
    const world = await open({ guest: true });
    for (const key of ['w', 'p', 'a', 'l', 'g']) {
      focus(rowOf(world, RAF));
      await press(key);
      expectFocusOn(rowOf(world, RAF));
    }
    expect(world.here()).not.toContain('item=');
    await leave(world);
  });
});

describe('the keys with several chosen', () => {
  test('a field’s key opens ⌘K on its choices for them all: how many it says, the change once, the choice kept', async () => {
    const world = await open();
    await choose(world, RAF, KIRA);
    // Said to a screen reader on the bar's buttons too.
    expect(
      ['Status', 'Priority', 'Assignee', 'Due date'].map((name) =>
        within(world.view.getByRole('toolbar', { name: 'Selected items' }))
          .getByRole('button', { name })
          .getAttribute('aria-keyshortcuts'),
      ),
    ).toEqual(['W', 'P', 'A', 'D']);
    focus(rowOf(world, KIRA));
    await press('p');
    const field = await stepField(world, 'Priority…');
    const palette = must(field.closest<HTMLElement>('[role="dialog"]'));
    expect(within(palette).getByText('2 selected')).toBeDefined();
    // Nothing to go back to: it was opened here.
    expect(isThere(within(palette).queryByRole('button', { name: 'Back' }))).toBe(false);
    await press('urgent');
    await press('{Enter}');
    await waitFor(() => {
      expect(world.view.getByText('Priority set to Urgent on 2 items')).toBeDefined();
    });
    expect(world.updated.map((each) => [each.itemId, each.request.priority]).toSorted()).toEqual(
      [
        [id(3), 'urgent'],
        [id(6), 'urgent'],
      ].toSorted(),
    );
    expectFocusOn(rowOf(world, KIRA));
    expect([isChosen(world, RAF), isChosen(world, KIRA)]).toEqual([true, true]);
    await leave(world);
  });

  test('Escape closes it wholly, the focus back on its row and the choice as it was', async () => {
    const world = await open();
    await choose(world, RAF, KIRA);
    await press('w');
    await stepField(world, 'Status…');
    await press('{Escape}');
    expect(isThere(world.view.queryByRole('combobox'))).toBe(false);
    expectFocusOn(rowOf(world, KIRA));
    expect([isChosen(world, RAF), isChosen(world, KIRA)]).toEqual([true, true]);
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('A and L are for them all too', async () => {
    const server = labelsServer();
    const world = await open({ over: server.over });
    await choose(world, RAF, KIRA);
    await press('a');
    expect(await stepField(world, 'Assignee…')).toBeDefined();
    await press('{Escape}');
    await press('l');
    await stepField(world, 'Labels…');
    await press('acil');
    await press('{Enter}');
    await waitFor(() => {
      expect(server.wornBy(id(6))).toEqual([DEPO.id, ACIL.id]);
    });
    expect(server.wornBy(id(3))).toEqual([ACIL.id, DEPO.id]);
    await leave(world);
  });

  test('G says an estimate is one item’s, and opens nothing', async () => {
    const world = await open();
    await choose(world, RAF, KIRA);
    await press('g');
    expect(world.view.getByText('An estimate is given to one item at a time')).toBeDefined();
    expect(world.here()).not.toContain('item=');
    expect(isThere(document.querySelector('[data-cell-editor]'))).toBe(false);
    expect(world.updated).toEqual([]);
    await leave(world);
  });

  test('L where the project has no labels says so', async () => {
    const world = await open();
    await choose(world, RAF, KIRA);
    await press('l');
    expect(world.view.getByText('This project has no labels yet')).toBeDefined();
    // And where the first is made.
    expect(world.view.getByText(en['projects.menu.makeLabelFirst'])).toBeDefined();
    expect(isThere(world.view.queryByRole('combobox'))).toBe(false);
    await leave(world);
  });

  test('I, a digit and D change them all, each said once', async () => {
    const world = await open({
      items: ITEMS.map((each): SnapshotItem => ({ ...each, startsOn: null, dueOn: null })),
    });
    await choose(world, RAF, KIRA);
    const both = [id(3), id(6)].toSorted();
    const changed = (): string[] =>
      world.updated
        .splice(0)
        .map((each) => each.itemId)
        .toSorted();

    await press('i');
    expect(world.view.getByText('Assigned 2 items to you')).toBeDefined();
    expect(world.updated.every((each) => each.request.assigneeId === IDS.me)).toBe(true);
    expect(changed()).toEqual(both);

    await press('2');
    expect(world.updated.every((each) => each.request.status === DOING)).toBe(true);
    expect(changed()).toEqual(both);

    await press('d');
    const day = document.activeElement;
    expect(isThere(day?.closest('[role="grid"]') ?? null)).toBe(true);
    // Not one row's cell: the picker stands at the row, for them both.
    expect(isThere(day?.closest('[data-cell-editor]') ?? null)).toBe(false);
    await press('{Enter}');
    expect(world.updated.every((each) => typeof each.request.dueOn === 'string')).toBe(true);
    expect(changed()).toEqual(both);
    expectFocusOn(rowOf(world, KIRA));
    await leave(world);
  });

  test('on the Board too: W for the chosen cards, a digit moves them all', async () => {
    const world = await open({ path: '?view=board' });
    for (const itemId of [id(6), id(3)]) {
      focus(cardOf(world, itemId));
      await press(' ');
    }
    await press('w');
    await stepField(world, 'Status…');
    await press('{Escape}');
    expectFocusOn(cardOf(world, id(3)));
    await press('2');
    expect(world.updated.map((each) => each.itemId).toSorted()).toEqual([id(3), id(6)].toSorted());
    expect(world.updated.every((each) => each.request.status === DOING)).toBe(true);
    await leave(world);
  });

  test('one the server refuses is named, the other changed', async () => {
    const world = await open({
      refuse: (itemId) => itemId === id(3) && new ApiError(403, 'FORBIDDEN', 'no'),
    });
    await choose(world, RAF, KIRA);
    await press('i');
    expect(world.view.getByText('Assigned 1 item to you')).toBeDefined();
    expect(world.view.getByText(wholeLine(/IZM-3/))).toBeDefined();
    await leave(world);
  });

  test('in Turkish', async () => {
    const world = await open({ locale: 'tr' });
    await choose(world, RAF, KIRA);
    await press('g');
    expect(world.view.getByText('Tahmin bir seferde tek işe verilir')).toBeDefined();
    await press('p');
    expect(await stepField(world, 'Öncelik…')).toBeDefined();
    await press('{Escape}');
    await leave(world);
  });
});
