/**
 * A project's fields on the Board (D-457, F7): a card's line of the fields the view shows, each in the List cell's marks, a
 * ticked box by its field's name, an empty value taking no room, the values said in the card's name; Card options' section that
 * shows a field on the cards of the view, each field hidden there until shown.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import type {
  ProjectField,
  ProjectSnapshot,
  ProjectViewsReceived,
  SnapshotItem,
} from '@purlay/types';
import type { Api } from '../../../data/api';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { WINDOW_ALL_BELOW } from '../../../ui/windowed-rows';
import {
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  item,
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

const SEGMENT: ProjectField = {
  id: id(950),
  name: 'Segment',
  kind: 'select',
  options: [
    { id: id(951), name: 'Kurumsal', tone: 'blue' },
    { id: id(952), name: 'KOBİ', tone: 'green' },
  ],
};
const AMOUNT: ProjectField = {
  id: id(960),
  name: 'Bedel',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 0 },
};
const LEGAL: ProjectField = { id: id(970), name: 'Hukuk onayı', kind: 'checkbox' };
const FIELDS = [SEGMENT, AMOUNT, LEGAL];

/** Raf montajı is a KOBİ's, worth ₺412.500 and ticked by legal; every other item holds nothing. */
const HELD: readonly SnapshotItem[] = ITEMS.map((each) =>
  each.id === id(6) ? { ...each, values: { '0': 1, '1': 412_500, '2': true } } : each,
);

const withFields = (
  items: readonly SnapshotItem[] = HELD,
  fields: readonly ProjectField[] = FIELDS,
): Partial<Api> => ({
  projectSnapshot: () =>
    Promise.resolve<ProjectSnapshot>({
      projectId: PROJECT_ID,
      items: [...items],
      links: [],
      linkedItems: [],
      fields: [...fields],
    }),
});

/** The amount as the screen's language (English here) writes it, its code held to its figures by a no-break space. */
const SHOWN = 'TRY\u00a0412,500';

const cardOf = (world: World, title: string): HTMLElement =>
  must(
    [...world.main().querySelectorAll<HTMLElement>('[data-board-card]')].find((card) =>
      card.textContent.includes(title),
    ),
  );

const refs = (...fields: readonly ProjectField[]): string =>
  fields.map((field) => `f:${field.id}`).join(',');

describe('a card’s fields', () => {
  test('a Board shows none of the project’s fields until its view does', async () => {
    const world = await open({ path: '?view=board', over: withFields() });
    expect(world.main().querySelector('[data-card-values]')).toBeNull();
    await leave(world);
  });

  test('each field shown is a value of the List’s marks, a tick by its field’s name, said in the card’s name', async () => {
    const world = await open({
      path: `?view=board&cols=${refs(SEGMENT, AMOUNT, LEGAL)}`,
      over: withFields(),
    });
    const card = cardOf(world, 'Raf montajı');
    const values = [...card.querySelectorAll<HTMLElement>('[data-card-value]')];
    expect(values.map((value) => value.textContent)).toEqual(['KOBİ', SHOWN, 'Hukuk onayı']);
    // Each value's field is said under the pointer.
    expect(values.map((value) => value.title)).toEqual([
      'Segment: KOBİ',
      `Bedel: ${SHOWN}`,
      'Hukuk onayı: Yes',
    ]);
    expect(card.getAttribute('aria-label')).toContain(
      `Segment: KOBİ, Bedel: ${SHOWN}, Hukuk onayı`,
    );
    // An item that holds none of them has no line at all: an empty value takes no room.
    expect(cardOf(world, 'Tadilat firması seçimi').querySelector('[data-card-values]')).toBeNull();
    await leave(world);
  });

  test('in a column long enough to be windowed, a card’s values keep to one line and are cut at its edge', async () => {
    const many = Array.from({ length: WINDOW_ALL_BELOW }, (_, at) =>
      item(100 + at, { title: `Teklif ${String(at + 1)}`, values: { '0': 0 } }),
    );
    const world = await open({
      path: `?view=board&cols=${refs(SEGMENT)}`,
      items: many,
      over: withFields(many),
    });
    const line = must(world.main().querySelector<HTMLElement>('[data-card-values]'));
    expect(line.className).toContain('overflow-hidden');
    expect(line.className).toContain('whitespace-nowrap');
    await leave(world);
  });

  test('a field deleted since is shown on no card, and an unticked box takes no room', async () => {
    // An unticked box is no value at all, as the server keeps it.
    const unticked = HELD.map((each) =>
      each.id === id(6) ? { ...each, values: { '0': 1 } } : each,
    );
    const world = await open({
      path: `?view=board&cols=${refs(SEGMENT, LEGAL)},f:${id(999)}`,
      over: withFields(unticked),
    });
    const values = [...cardOf(world, 'Raf montajı').querySelectorAll('[data-card-value]')];
    expect(values.map((value) => value.textContent)).toEqual(['KOBİ']);
    await leave(world);
  });
});

describe('the List’s columns and the Board’s cards, both `cols=`', () => {
  test('a List’s field columns light no card when the Board is opened from it, nor the cards the List’s columns', async () => {
    const world = await open({ path: `?cols=title,${refs(SEGMENT)}`, over: withFields() });
    await person().click(within(world.main()).getByRole('link', { name: 'Board' }));
    await settle();
    expect(world.here()).toContain('view=board');
    expect(world.main().querySelector('[data-card-values]')).toBeNull();
    await leave(world);
  });

  test('a Board’s cards’ fields go with it: the List opened from it has its own columns', async () => {
    const world = await open({ path: `?view=board&cols=${refs(SEGMENT)}`, over: withFields() });
    await person().click(within(world.main()).getByRole('link', { name: 'List' }));
    await settle();
    expect(world.here()).not.toContain('cols=');
    await leave(world);
  });
});

describe('Card options’ fields', () => {
  test('lists the project’s fields with their count, each hidden; a check shows it on the cards and in the address', async () => {
    const world = await open({ path: '?view=board', over: withFields() });
    await person().click(within(world.main()).getByRole('button', { name: 'Card options' }));
    const menu = await world.view.findByRole('menu');
    const group = within(menu).getByRole('group', { name: 'This project’s fields (3/8)' });
    const checks = within(group).getAllByRole('menuitemcheckbox');
    expect(checks.map((check) => [check.textContent, check.getAttribute('aria-checked')])).toEqual([
      ['Segment', 'false'],
      ['Bedel', 'false'],
      ['Hukuk onayı', 'false'],
    ]);
    expect(
      within(menu).getByText('Only in this view. An empty value takes no room on a card.'),
    ).toBeDefined();
    await person().click(within(group).getByRole('menuitemcheckbox', { name: 'Bedel' }));
    await settle();
    expect(world.here()).toContain(`cols=${encodeURIComponent(refs(AMOUNT))}`);
    expect(
      [...cardOf(world, 'Raf montajı').querySelectorAll('[data-card-value]')].map(
        (value) => value.textContent,
      ),
    ).toEqual([SHOWN]);
    // The menu stays open, the check now on.
    expect(
      within(group).getByRole('menuitemcheckbox', { name: 'Bedel' }).getAttribute('aria-checked'),
    ).toBe('true');
    await person().click(within(group).getByRole('menuitemcheckbox', { name: 'Bedel' }));
    await settle();
    expect(world.here()).not.toContain('cols=');
    await leave(world);
  });

  test('a saved Board view opens with the fields it keeps on its cards', async () => {
    const views: ProjectViewsReceived = {
      views: [
        {
          id: id(520),
          projectId: PROJECT_ID,
          name: 'Satış',
          kind: 'board',
          visibility: 'personal',
          definition: { v: 1, columns: { order: [`f:${SEGMENT.id}`] } },
          createdBy: IDS.me,
          position: 0,
          createdAt: '2026-12-04T10:00:00.000Z',
          updatedAt: '2026-12-04T10:00:00.000Z',
        },
      ],
      defaults: { project: null, mine: null },
    };
    const world = await open({
      path: `?view=${id(520)}`,
      over: { ...withFields(), projectViews: () => Promise.resolve(views) },
    });
    expect(
      [...cardOf(world, 'Raf montajı').querySelectorAll('[data-card-value]')].map(
        (value) => value.textContent,
      ),
    ).toEqual(['KOBİ']);
    await leave(world);
  });

  test('a project with no fields says so to who may add one, and offers Add field there', async () => {
    const world = await open({ path: '?view=board', over: withFields(HELD, []) });
    await person().click(within(world.main()).getByRole('button', { name: 'Card options' }));
    const menu = await world.view.findByRole('menu');
    expect(within(menu).getByRole('group', { name: 'This project’s fields (0/8)' })).toBeDefined();
    expect(within(menu).getByText('No fields yet.')).toBeDefined();
    expect(within(menu).getByRole('menuitem', { name: 'Add field' })).toBeDefined();
    await leave(world);
  });

  test('to a guest, a project with no fields has no such section at all', async () => {
    const world = await open({ path: '?view=board', guest: true, over: withFields(HELD, []) });
    await person().click(within(world.main()).getByRole('button', { name: 'Card options' }));
    const menu = await world.view.findByRole('menu');
    expect(within(menu).queryByText(/This project’s fields/)).toBeNull();
    await leave(world);
  });

  test('a guest reads the fields and shows them on the cards, with no way to add one', async () => {
    const world = await open({ path: '?view=board', guest: true, over: withFields() });
    await person().click(within(world.main()).getByRole('button', { name: 'Card options' }));
    const menu = await world.view.findByRole('menu');
    expect(within(menu).getAllByRole('menuitemcheckbox').length).toBeGreaterThan(3);
    expect(within(menu).queryByRole('menuitem', { name: 'Add field' })).toBeNull();
    await leave(world);
  });
});
