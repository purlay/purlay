/**
 * The List filtered, grouped, sorted and shown by a project's own fields (D-457, F6), as a guest sees it: who may not manage the
 * fields still narrows, groups, sorts and hides them, since a view is the person's own. More filters' section a field, the Group
 * menu's groupable fields, the Sort menu's fields and the Fields menu's box a field.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { ProjectField, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  ITEMS,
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

const moreFilters = async (world: World): Promise<HTMLElement> => {
  await person().click(within(world.main()).getByRole('button', { name: /^Filter/ }));
  await person().click(await world.view.findByRole('menuitem', { name: 'More filters…' }));
  return await world.view.findByRole('dialog', { name: 'More filters' });
};

const sectionOf = (panel: HTMLElement, name: string): HTMLElement => {
  const found = panel.querySelector<HTMLElement>(`[data-filter-section][aria-label="${name}"]`);
  if (found === null) throw new Error(`No section ${name}`);
  return found;
};

const shownTitles = (world: World): string[] =>
  [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent);

const shows = (world: World, title: string): boolean =>
  shownTitles(world).some((text) => text.includes(title));

describe('More filters on a project’s fields, for a guest', () => {
  test('a section a field after the List’s own; an option narrows the List and the address keeps it', async () => {
    const world = await asGuest();
    const panel = await moreFilters(world);
    const sections = [...panel.querySelectorAll('[data-filter-section]')].map((section) =>
      section.getAttribute('aria-label'),
    );
    expect(sections.slice(-4)).toEqual(['Segment', 'Bedel', 'Hukuk onayı', 'Not']);
    expect(
      within(sectionOf(panel, 'Segment'))
        .getAllByRole('checkbox')
        .map((each) => each.textContent),
    ).toEqual(['Kurumsal', 'KOBİ', 'Empty']);
    await person().click(
      within(sectionOf(panel, 'Segment')).getByRole('checkbox', { name: 'KOBİ' }),
    );
    await settle();
    expect(decodeURIComponent(world.here())).toContain(`field=${SEGMENT}.o.`);
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    // Empty is OR'ed in the same section: the work with no segment comes back too.
    await person().click(
      within(sectionOf(panel, 'Segment')).getByRole('checkbox', { name: 'Empty' }),
    );
    await settle();
    expect(shows(world, 'Açılış daveti')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    await leave(world);
  });

  test('a number’s least narrows at once; a least above the most is refused with why and filters nothing', async () => {
    const world = await asGuest();
    const panel = await moreFilters(world);
    const least = within(panel).getByRole('textbox', { name: 'Bedel: at least' });
    const most = within(panel).getByRole('textbox', { name: 'Bedel: at most' });
    fireEvent.change(least, { target: { value: '1000' } });
    await settle();
    expect(shows(world, 'Tadilat firması seçimi')).toBe(true);
    expect(shows(world, 'Raf montajı')).toBe(false);
    fireEvent.change(most, { target: { value: '500' } });
    await settle();
    expect(within(panel).getByRole('alert').textContent).toBe(
      'The least cannot be greater than the most',
    );
    expect(least.getAttribute('aria-invalid')).toBe('true');
    expect(least.getAttribute('aria-describedby')).toBe(within(panel).getByRole('alert').id);
    expect(world.here()).not.toContain('field=');
    expect(shows(world, 'Raf montajı')).toBe(true);
    fireEvent.change(most, { target: { value: '' } });
    await settle();
    expect(within(panel).queryByRole('alert')).toBeNull();
    expect(shows(world, 'Raf montajı')).toBe(false);
    await leave(world);
  });

  test('Yes and No are one at a time, and so are Filled and Empty; choosing one again lets it go', async () => {
    const world = await asGuest();
    const panel = await moreFilters(world);
    const legal = within(sectionOf(panel, 'Hukuk onayı'));
    await person().click(legal.getByRole('checkbox', { name: 'Yes' }));
    await settle();
    expect(shows(world, 'Raf montajı')).toBe(false);
    await person().click(legal.getByRole('checkbox', { name: 'No' }));
    await settle();
    expect(legal.getByRole('checkbox', { name: 'Yes' }).getAttribute('aria-checked')).toBe('false');
    expect(legal.getByRole('checkbox', { name: 'No' }).getAttribute('aria-checked')).toBe('true');
    expect(shows(world, 'Raf montajı')).toBe(true);
    await person().click(legal.getByRole('checkbox', { name: 'No' }));
    await settle();
    expect(world.here()).not.toContain('field=');
    const note = within(sectionOf(panel, 'Not'));
    await person().click(note.getByRole('checkbox', { name: 'Filled' }));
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
    const dialog = await world.view.findByRole('dialog', { name: 'Sort items in each group' });
    const group = dialog.querySelector('optgroup[label="Fields"]');
    expect([...(group?.querySelectorAll('option') ?? [])].map((each) => each.textContent)).toEqual([
      'Segment',
      'Bedel',
      'Hukuk onayı',
      'Not',
    ]);
    expect(within(dialog).getByText('Empty values stay last either way.')).toBeDefined();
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
    await leave(world);
  });
});
