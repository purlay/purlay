/**
 * The List filtered, grouped, sorted and shown by a project's own fields (D-457, F6), as a guest sees it: who may not manage the
 * fields still narrows, groups, sorts and hides them, since a view is the person's own. The filter card's condition a field, the
 * Group menu's groupable fields, the Sort menu's fields and the Fields menu's box a field.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { ProjectField, ProjectSnapshot, SnapshotItem, WorkspaceMember } from '@purlay/types';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { IDS, NO_PROFILE, aUser } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import { addCondition, openFilterCard, valueButton, valuesOf } from '../testing/filter-card';
import {
  ITEMS,
  MEMBERS,
  PROJECT_ID,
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

const SEGMENT = '0199155c-8100-7b7f-8c11-2a4d3f9e1c01';
const BUDGET = '0199155c-8100-7b7f-8c11-2a4d3f9e1c02';
const LEGAL = '0199155c-8100-7b7f-8c11-2a4d3f9e1c03';
const NOTE = '0199155c-8100-7b7f-8c11-2a4d3f9e1c04';

const FIELDS: readonly ProjectField[] = [
  {
    id: SEGMENT,
    name: 'Segment',
    kind: 'select',
    options: [
      { id: '0199155c-8100-7b7f-8c11-2a4d3f9e1d01', name: 'Kurumsal', tone: 'blue' },
      { id: '0199155c-8100-7b7f-8c11-2a4d3f9e1d02', name: 'KOBİ', tone: 'green' },
    ],
  },
  { id: BUDGET, name: 'Bedel', kind: 'number', number: { style: 'plain', decimals: 0 } },
  { id: LEGAL, name: 'Hukuk onayı', kind: 'checkbox' },
  { id: NOTE, name: 'Not', kind: 'text' },
];

/** Tadilat: KOBİ, 1 200, approved; Raf montajı: Kurumsal, 300; Açılış daveti: a note; Kira sözleşmesi: nothing. */
const VALUES: Readonly<Record<string, SnapshotItem['values']>> = {
  [id(4)]: { '0': 1, '1': 1200, '2': true },
  [id(6)]: { '0': 0, '1': 300 },
  [id(5)]: { '3': 'Davetiye' },
};

const ITEMS_VALUED = ITEMS.map((each) => {
  const values = VALUES[each.id];
  return values === undefined ? each : { ...each, values };
});

const serving: Partial<Api> = {
  projectSnapshot: () =>
    Promise.resolve<ProjectSnapshot>({
      projectId: PROJECT_ID,
      items: [...ITEMS_VALUED],
      links: [],
      linkedItems: [],
      fields: [...FIELDS],
    }),
};

const asGuest = async (path = ''): Promise<World> =>
  await open({ guest: true, path, items: ITEMS_VALUED, over: serving });

/** The card opened, and a condition on `field` in it, its values open. */
const asking = async (
  world: World,
  field: string,
): Promise<{ readonly card: HTMLElement; readonly values: HTMLElement }> => {
  const card = await openFilterCard(world);
  return { card, values: await addCondition(world, card, field) };
};

const boxes = (values: HTMLElement): string[] =>
  within(values)
    .getAllByRole('checkbox')
    .map((each) => each.textContent);

const tick = async (values: HTMLElement, name: string | RegExp): Promise<void> => {
  await person().click(within(values).getByRole('checkbox', { name }));
  await settle();
};

const shownTitles = (world: World): string[] =>
  [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent);

const shows = (world: World, title: string): boolean =>
  shownTitles(world).some((text) => text.includes(title));

describe('the filter card on a project’s fields, for a guest', () => {
  test('every field is offered after the item’s own facts; an option narrows the List and the address keeps it', async () => {
    const world = await asGuest();
    const card = await openFilterCard(world);
    await person().click(within(card).getByRole('button', { name: 'Add condition' }));
    const offered = (await world.view.findAllByRole('menuitem')).map((each) => each.textContent);
    expect(offered.slice(-5)).toEqual(['Created by', 'Segment', 'Bedel', 'Hukuk onayı', 'Not']);
    await person().click(world.view.getByRole('menuitem', { name: 'Segment' }));
    const values = await valuesOf(world, 'Segment');
    expect(boxes(values)).toEqual(['Kurumsal', 'KOBİ', 'Empty']);
    await tick(values, 'KOBİ');
    expect(decodeURIComponent(world.here())).toContain(`field=${SEGMENT}.o.`);
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    // Empty is OR'ed in the same condition: the work with no segment comes back too.
    await tick(values, 'Empty');
    expect(shows(world, 'Açılış daveti')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    await leave(world);
  });

  test('a number’s least narrows at once; a least above the most is refused with why and filters nothing', async () => {
    const world = await asGuest();
    const { card, values } = await asking(world, 'Bedel');
    const least = within(values).getByRole('textbox', { name: 'Bedel: at least' });
    const most = within(values).getByRole('textbox', { name: 'Bedel: at most' });
    fireEvent.change(least, { target: { value: '1000' } });
    await settle();
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    expect(valueButton(card, 'Bedel').textContent).toBe('At least 1,000');
    fireEvent.change(most, { target: { value: '500' } });
    await settle();
    expect(within(values).getByRole('alert').textContent).toBe(
      'The least cannot be greater than the most',
    );
    expect(least.getAttribute('aria-invalid')).toBe('true');
    expect(least.getAttribute('aria-describedby')).toBe(within(values).getByRole('alert').id);
    expect(world.here()).not.toContain('field=');
    expect(shows(world, 'Raf montajı')).toBe(true);
    fireEvent.change(most, { target: { value: '' } });
    await settle();
    expect(within(values).queryByRole('alert')).toBeNull();
    expect(shows(world, 'Raf montajı')).toBe(false);
    await leave(world);
  });

  test('Yes and No are one of two, and so are Filled and Empty; choosing one closes the values', async () => {
    const world = await asGuest();
    const { card, values } = await asking(world, 'Hukuk onayı');
    await person().click(within(values).getByRole('radio', { name: 'Yes' }));
    await settle();
    expect(shows(world, 'Raf montajı')).toBe(false);
    expect(values.isConnected).toBe(false);
    await person().click(valueButton(card, 'Hukuk onayı'));
    const again = await valuesOf(world, 'Hukuk onayı');
    expect(within(again).getByRole('radio', { name: 'Yes' }).getAttribute('aria-checked')).toBe(
      'true',
    );
    await person().click(within(again).getByRole('radio', { name: 'No' }));
    await settle();
    expect(shows(world, 'Raf montajı')).toBe(true);
    await person().click(
      within(card).getByRole('button', { name: 'Remove condition: Hukuk onayı' }),
    );
    const note = await addCondition(world, card, 'Not');
    await person().click(within(note).getByRole('radio', { name: 'Filled' }));
    await settle();
    expect(shownTitles(world).filter((text) => text.includes('Açılış daveti'))).toHaveLength(1);
    expect(shows(world, 'Raf montajı')).toBe(false);
    await leave(world);
  });

  test('a link naming a field since deleted opens the List unfiltered by it', async () => {
    const gone = '0199155c-8100-7b7f-8c11-2a4d3f9e1c99';
    const world = await asGuest(`?field=${gone}.t.1&group=f:${gone}&sort=f:${gone}`);
    expect(shows(world, 'Raf montajı')).toBe(true);
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    await leave(world);
  });
});

describe('the filter card on a day, a person and a multi-select field', () => {
  const REVIEW = '0199155c-8100-7b7f-8c11-2a4d3f9e1c05';
  const APPROVER = '0199155c-8100-7b7f-8c11-2a4d3f9e1c06';
  const UNITS = '0199155c-8100-7b7f-8c11-2a4d3f9e1c07';
  const more: readonly ProjectField[] = [
    { id: REVIEW, name: 'Denetim', kind: 'date' },
    { id: APPROVER, name: 'Onaylayan', kind: 'person' },
    {
      id: UNITS,
      name: 'Birimler',
      kind: 'multi_select',
      options: [
        { id: '0199155c-8100-7b7f-8c11-2a4d3f9e1d11', name: 'Finans', tone: 'teal' },
        { id: '0199155c-8100-7b7f-8c11-2a4d3f9e1d12', name: 'Hukuk', tone: 'violet' },
      ],
    },
  ];
  // Tadilat: reviewed on a day long past, in Finans; Raf montajı: approved by Ayşe.
  const valued = ITEMS.map((each) =>
    each.id === id(4)
      ? { ...each, values: { '0': '2026-01-05', '2': [0] } }
      : each.id === id(6)
        ? { ...each, values: { '1': IDS.alice } }
        : each,
  );
  const people: WorkspaceMember[] = [
    ...MEMBERS,
    ...['cem', 'deniz', 'ece', 'fikret'].map((name, at) => ({
      user: aUser(name, `00000000-0000-4000-8000-0000000001${String(at).padStart(2, '0')}`),
      role: 'member' as const,
      joinedAt: '2026-11-01T09:00:00.000Z',
      profile: NO_PROFILE,
    })),
  ];
  const opened = async (): Promise<World> =>
    await open({
      items: valued,
      over: {
        members: () => Promise.resolve(people),
        projectSnapshot: () =>
          Promise.resolve<ProjectSnapshot>({
            projectId: PROJECT_ID,
            items: [...valued],
            links: [],
            linkedItems: [],
            fields: [...more],
          }),
      },
    });

  test('a day: the ranges or none, either-or', async () => {
    const world = await opened();
    const { values } = await asking(world, 'Denetim');
    expect(
      within(values)
        .getAllByRole('checkbox')
        .map((each) => each.querySelector('.flex-1')?.textContent),
    ).toEqual(['Past', 'Today', 'This week', 'Next week', 'This month', 'Empty']);
    await tick(values, 'Past');
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    await tick(values, 'Empty');
    expect(shows(world, 'Raf montajı')).toBe(true);
    await tick(values, 'Past');
    await tick(values, 'Empty');
    expect(world.here()).not.toContain('field=');
    await leave(world);
  });

  test('a person: Nobody first, then everyone; a choice narrows', async () => {
    const world = await opened();
    const { values } = await asking(world, 'Onaylayan');
    expect(boxes(values)).toHaveLength(7);
    expect(boxes(values)[0]).toBe('Nobody');
    await tick(values, /Ayşe Yılmaz/);
    expect(shows(world, 'Raf montajı')).toBe(true);
    expect(shows(world, 'Tadilat firması seçimi')).toBe(false);
    await tick(values, 'Nobody');
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    await leave(world);
  });

  test('a multi-select: its options and Empty; an item with any option chosen passes', async () => {
    const world = await opened();
    const { values } = await asking(world, 'Birimler');
    expect(boxes(values)).toEqual(['Finans', 'Hukuk', 'Empty']);
    await tick(values, 'Finans');
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    await leave(world);
  });
});

describe('the Group and Sort menus offer the fields, for a guest', () => {
  test('Group lists the select and checkbox fields alone, says why the others are not, and groups by one', async () => {
    const world = await asGuest();
    await person().click(within(world.main()).getByRole('button', { name: /^Group/ }));
    const menu = await world.view.findByRole('menu');
    const fields = within(menu).getByRole('group', { name: 'Fields' });
    expect(
      [...fields.querySelectorAll('[role^="menuitem"]')].map((each) => each.textContent),
    ).toEqual(['Segment', 'Hukuk onayı']);
    expect(within(menu).getByText(/sort, but do not group/)).toBeDefined();
    await person().click(within(fields).getByRole('menuitemradio', { name: 'Segment' }));
    await settle();
    expect(decodeURIComponent(world.here())).toContain(`group=f:${SEGMENT}`);
    const heads = [...world.main().querySelectorAll('[data-group-pill]')].map(
      (each) => each.textContent,
    );
    expect(heads.map((text) => text.replace(/\d+$/, ''))).toEqual(['Kurumsal', 'KOBİ', 'Empty']);
    expect(within(world.main()).getByRole('button', { name: /^Group/ }).textContent).toContain(
      'Segment',
    );
    await leave(world);
  });

  test('Sort offers every field under its own heading, says empty values stay last, and names it on the button', async () => {
    const world = await asGuest(`?sort=f:${BUDGET}.desc`);
    const sort = within(world.main()).getByRole('button', { name: /^Sort/ });
    expect(sort.textContent).toContain('Bedel');
    await person().click(sort);
    const menu = await world.view.findByRole('menu', { name: /^Sort/ });
    // The fields after the List's own keys, under their heading; the one sorted by is checked.
    const group = within(menu).getByRole('group', { name: 'Fields' });
    const fields = within(group).getAllByRole('menuitemradio');
    expect(fields.map((each) => each.textContent)).toEqual([
      'Segment',
      'Bedel',
      'Hukuk onayı',
      'Not',
    ]);
    expect(fields.map((each) => each.getAttribute('aria-checked'))).toEqual([
      'false',
      'true',
      'false',
      'false',
    ]);
    expect(within(menu).getAllByText('Empty values stay last either way.')).toHaveLength(1);
    // Chosen, a field goes first in its own first direction.
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Segment' }));
    await settle();
    expect(decodeURIComponent(world.here())).toContain(`sort=f:${SEGMENT}.asc,f:${BUDGET}.desc`);
    await leave(world);
  });
});

describe('the Fields menu hides a field, for a guest', () => {
  test('each field has its box; hiding one drops its column and the address keeps it as hide=', async () => {
    const world = await asGuest();
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const dialog = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    const box = within(dialog).getByRole('checkbox', { name: 'Bedel' });
    expect(box.getAttribute('aria-checked')).toBe('true');
    const heads = (): string[] =>
      [...world.main().querySelectorAll('[role="columnheader"]')].map((each) => each.textContent);
    expect(heads().some((text) => text.includes('Bedel'))).toBe(true);
    await person().click(box);
    await settle();
    expect(
      within(dialog).getByRole('checkbox', { name: 'Bedel' }).getAttribute('aria-checked'),
    ).toBe('false');
    expect(heads().some((text) => text.includes('Bedel'))).toBe(false);
    expect(decodeURIComponent(world.here())).toContain(`hide=f:${BUDGET}`);
    // Every field is shown by default: Show the default fields shows it again.
    await person().click(within(dialog).getByRole('button', { name: 'Show the default fields' }));
    await settle();
    expect(heads().some((text) => text.includes('Bedel'))).toBe(true);
    expect(world.here()).not.toContain('hide=');
    await leave(world);
  });
});
