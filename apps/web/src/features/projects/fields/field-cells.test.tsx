/**
 * A project's fields in the List and the item panel (D-457, F5): each field a column with its kind's glyph, an empty cell one
 * node that says what it lacks, a value set in place by its kind's editor or by the keys, a tick ticked where it is, a link opened
 * from the keys; in the panel, the "Fields" section by role.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type {
  ChangedWorkItem,
  FieldValue,
  ProjectDetail,
  ProjectField,
  ProjectSnapshot,
  SnapshotItem,
  UpdateWorkItemRequest,
} from '@purlay/types';
import type { Api } from '../../../data/api';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { openAddressOf } from './field-cell';
import {
  ITEMS,
  PROJECT,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  recordOf,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const STAGE_FIELD: ProjectField = {
  id: id(950),
  name: 'Aşama',
  kind: 'select',
  options: [
    { id: id(951), name: 'Teklif', tone: 'blue' },
    { id: id(952), name: 'Sözleşme', tone: 'green' },
  ],
};
const AMOUNT_FIELD: ProjectField = {
  id: id(960),
  name: 'Bedel',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 2 },
};
const SIGNED_FIELD: ProjectField = { id: id(970), name: 'İmzalandı', kind: 'checkbox' };
const SITE_FIELD: ProjectField = { id: id(980), name: 'Site', kind: 'url' };
const OWNER_FIELD: ProjectField = { id: id(990), name: 'Sorumlu', kind: 'person' };
const FIELDS = [STAGE_FIELD, AMOUNT_FIELD, SIGNED_FIELD, SITE_FIELD, OWNER_FIELD];

/** Raf montajı holds a stage, a link and a person who has left; every other item holds nothing. */
const HELD: readonly SnapshotItem[] = ITEMS.map((each) =>
  each.id === id(6)
    ? { ...each, values: { '0': 1, '3': 'https://acme.example/raf', '4': id(999) } }
    : each,
);

/** Raf montajı's values as the server keeps them, by field id. */
const HELD_BY_ID: Readonly<Record<string, FieldValue>> = {
  [STAGE_FIELD.id]: id(952),
  [SITE_FIELD.id]: 'https://acme.example/raf',
  [OWNER_FIELD.id]: id(999),
};

interface Server {
  readonly over: Partial<Api>;
  /** Every change asked of an item, in order. */
  readonly sent: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
}

/**
 * A server that holds the items' values by field id and answers a change with all of them, as the API does (`ChangedWorkItem`
 * always says `fieldValues`).
 */
const serving = (
  fields: readonly ProjectField[] = FIELDS,
  items: readonly SnapshotItem[] = HELD,
): Server => {
  const sent: Server['sent'] = [];
  const values = new Map<string, Record<string, FieldValue>>([[id(6), { ...HELD_BY_ID }]]);
  return {
    sent,
    over: {
      projectSnapshot: () =>
        Promise.resolve<ProjectSnapshot>({
          projectId: PROJECT_ID,
          items: [...items],
          links: [],
          linkedItems: [],
          fields: [...fields],
        }),
      updateWorkItem: (_workspace, itemId, request): Promise<ChangedWorkItem> => {
        sent.push({ itemId, request });
        const asked = request.fieldValues ?? {};
        const kept = Object.entries(values.get(itemId) ?? {}).filter(
          ([fieldId]) => !(fieldId in asked),
        );
        const set = Object.entries(asked).flatMap(([fieldId, value]) =>
          value === null || value === false || (Array.isArray(value) && value.length === 0)
            ? []
            : [[fieldId, value] as const],
        );
        const held: Record<string, FieldValue> = Object.fromEntries([...kept, ...set]);
        values.set(itemId, held);
        const was = must(items.find((each) => each.id === itemId));
        return Promise.resolve<ChangedWorkItem>({
          ...recordOf({ ...was, updatedAt: '2026-12-01T09:00:00.000Z' }),
          fieldValues: held,
          previousUpdatedBy: null,
        });
      },
    },
  };
};

const cellOf = (world: World, title: string, field: ProjectField): HTMLElement =>
  must(rowOf(world, title).querySelector<HTMLElement>(`[data-cell="f:${field.id}"]`));

describe('the List’s field columns', () => {
  test('each field is a column headed by its name, after the List’s own', async () => {
    const world = await open({ over: serving().over });
    const heads = within(world.main())
      .getAllByRole('columnheader')
      .map((head) => head.textContent.trim());
    // The "+" that adds a field is a control cell of the head row, not a column's head: the fields' heads are the last.
    expect(heads.slice(-FIELDS.length)).toEqual(['Aşama', 'Bedel', 'İmzalandı', 'Site', 'Sorumlu']);
    await leave(world);
  });

  test('a value reads as its kind draws it; an empty cell is one node that names what it lacks', async () => {
    const world = await open({ over: serving().over });
    expect(cellOf(world, 'Raf montajı', STAGE_FIELD).textContent).toBe('Sözleşme');
    const empty = cellOf(world, 'Tadilat firması seçimi', AMOUNT_FIELD);
    expect(empty.childElementCount).toBe(0);
    expect(empty.getAttribute('aria-label')).toBe('Empty');
    expect(empty.getAttribute('data-hint')).toBe('Enter an amount');
    // An unticked box is blank in the List (the owner's ruling).
    expect(cellOf(world, 'Tadilat firması seçimi', SIGNED_FIELD).textContent).toBe('');
    await leave(world);
  });

  test('a value whose option is gone since is drawn, named and hinted as an empty cell', async () => {
    const gone = HELD.map((each) =>
      each.title === 'Tadilat firması seçimi' ? { ...each, values: { '0': 7 } } : each,
    );
    const world = await open({ over: serving(FIELDS, gone).over });
    const cell = cellOf(world, 'Tadilat firması seçimi', STAGE_FIELD);
    expect(cell.childElementCount).toBe(0);
    expect(cell.getAttribute('aria-label')).toBe('Empty');
    expect(cell.hasAttribute('data-hint')).toBe(true);
    await leave(world);
  });

  test('a person who has left reads as a former member', async () => {
    const world = await open({ over: serving().over });
    expect(cellOf(world, 'Raf montajı', OWNER_FIELD).textContent).toContain('A former member');
    await leave(world);
  });

  test('a guest reads the values with no hint to fill them', async () => {
    const world = await open({ guest: true, over: serving().over });
    const empty = cellOf(world, 'Tadilat firması seçimi', AMOUNT_FIELD);
    expect(empty.getAttribute('aria-label')).toBe('Empty');
    expect(empty.hasAttribute('data-hint')).toBe(false);
    fireEvent.keyDown(empty, { key: 'Enter' });
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Bedel of OM-1' })).toBeNull();
    await leave(world);
  });
});

describe('setting a value in the List', () => {
  test('Enter on a select’s cell opens its options, and a choice is sent by its id alone', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    const cell = cellOf(world, 'Tadilat firması seçimi', STAGE_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    const menu = await world.view.findByRole('menu', { name: /Aşama/ });
    await person().click(within(menu).getByRole('menuitemradio', { name: /Teklif/ }));
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [STAGE_FIELD.id]: id(951) });
    expect(cellOf(world, 'Tadilat firması seçimi', STAGE_FIELD).textContent).toBe('Teklif');
    await leave(world);
  });

  test('an amount is read by the language’s marks (English here), a misread one refused unsent', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    const cell = cellOf(world, 'Tadilat firması seçimi', AMOUNT_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    const box = await world.view.findByRole('textbox', { name: /Bedel/ });
    await person().type(box, '1250,5');
    await person().keyboard('{Enter}');
    await settle();
    // The test's language is English: a comma there groups, so 1250,5 is refused and nothing is sent.
    expect(server.sent).toHaveLength(0);
    await person().clear(box);
    await person().type(box, '1250.5');
    await person().keyboard('{Enter}');
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [AMOUNT_FIELD.id]: 1250.5 });
    await leave(world);
  });

  test('Space ticks a checkbox’s cell, and again takes its tick off', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    const cell = cellOf(world, 'Tadilat firması seçimi', SIGNED_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: ' ' });
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [SIGNED_FIELD.id]: true });
    fireEvent.keyDown(cellOf(world, 'Tadilat firması seçimi', SIGNED_FIELD), { key: ' ' });
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [SIGNED_FIELD.id]: null });
    await leave(world);
  });

  test('Space on any other field’s cell still chooses the row', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    const cell = cellOf(world, 'Tadilat firması seçimi', STAGE_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: ' ' });
    await settle();
    expect(server.sent).toHaveLength(0);
    expect(rowOf(world, 'Tadilat firması seçimi').getAttribute('aria-selected')).toBe('true');
    await leave(world);
  });

  test('Ctrl+Enter on a link’s cell opens the link, which is no tab stop of its own', async () => {
    const world = await open({ over: serving().over });
    const cell = cellOf(world, 'Raf montajı', SITE_FIELD);
    const link = within(cell).getByRole('link', { name: 'Open link', hidden: true });
    expect(link.getAttribute('tabindex')).toBe('-1');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');
    let opened = 0;
    link.addEventListener('click', (event) => {
      event.preventDefault();
      opened += 1;
    });
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter', ctrlKey: true });
    expect(opened).toBe(1);
    await leave(world);
  });

  test('a choice made while another’s write lands is sent against the item as its editor opened (#1980)', async () => {
    const server = serving();
    const world = await open({ over: server.over });
    const opened = must(ITEMS.find((each) => each.title === 'Tadilat firması seçimi'));
    const cell = cellOf(world, 'Tadilat firması seçimi', STAGE_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    const menu = await world.view.findByRole('menu', { name: /Aşama/ });
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === opened.id ? { ...each, updatedAt: '2026-12-01T08:00:00.000Z' } : each,
      ),
    );
    await person().click(within(menu).getByRole('menuitemradio', { name: /Sözleşme/ }));
    await settle();
    expect(server.sent.at(-1)?.request).toEqual({
      fieldValues: { [STAGE_FIELD.id]: id(952) },
      expectedUpdatedAt: opened.updatedAt,
    });
    await leave(world);
  });
});

describe('each kind’s editor in its cell', () => {
  const TAGS_FIELD: ProjectField = {
    id: id(1100),
    name: 'Etiketler',
    kind: 'multi_select',
    options: [
      { id: id(1101), name: 'Acil', tone: 'red' },
      { id: id(1102), name: 'Şantiye', tone: 'green' },
    ],
  };
  const DAY_FIELD: ProjectField = { id: id(1110), name: 'Teslim', kind: 'date' };
  const NOTE_FIELD: ProjectField = { id: id(1120), name: 'Not', kind: 'text' };
  const KINDS = [TAGS_FIELD, DAY_FIELD, NOTE_FIELD, OWNER_FIELD];
  const ROW = 'Tadilat firması seçimi';

  const opening = async (
    field: ProjectField,
  ): Promise<{ readonly server: Server; readonly world: World }> => {
    const server = serving(KINDS, ITEMS);
    const world = await open({ over: server.over });
    const cell = cellOf(world, ROW, field);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    await settle();
    return { server, world };
  };

  test('a multi-select’s picker ticks options by their names, Ş by its own letter, and saves them once', async () => {
    const { server, world } = await opening(TAGS_FIELD);
    await person().keyboard('acil{Enter}');
    await person().keyboard('{Control>}a{/Control}{Backspace}şan{Enter}');
    await person().keyboard('{Control>}{Enter}{/Control}');
    await settle();
    expect(server.sent).toHaveLength(1);
    expect(server.sent[0]?.request.fieldValues).toEqual({ [TAGS_FIELD.id]: [id(1101), id(1102)] });
    expect(cellOf(world, ROW, TAGS_FIELD).textContent).toContain('Acil');
    await leave(world);
  });

  test('a date’s picker sends the day picked with the keys', async () => {
    const { server, world } = await opening(DAY_FIELD);
    await person().keyboard('{ArrowRight}{Enter}');
    await settle();
    const sent = server.sent.at(-1)?.request.fieldValues?.[DAY_FIELD.id];
    expect(typeof sent === 'string' && /^\d{4}-\d{2}-\d{2}$/u.test(sent)).toBe(true);
    expect(cellOf(world, ROW, DAY_FIELD).textContent).not.toBe('');
    await leave(world);
  });

  test('a person’s picker searches first, and Enter takes the first found', async () => {
    const { server, world } = await opening(OWNER_FIELD);
    const search = await world.view.findByRole('combobox', { name: /Sorumlu/ });
    expectFocusOn(search);
    await person().keyboard('{Enter}');
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [OWNER_FIELD.id]: IDS.me });
    await leave(world);
  });

  test('a text is typed in its card, Turkish letters and all, and Enter saves it', async () => {
    const { server, world } = await opening(NOTE_FIELD);
    const box = await world.view.findByRole('textbox', { name: /Not/ });
    await person().type(box, 'Kadıköy şubesi önce');
    await person().keyboard('{Enter}');
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({
      [NOTE_FIELD.id]: 'Kadıköy şubesi önce',
    });
    expect(cellOf(world, ROW, NOTE_FIELD).textContent).toBe('Kadıköy şubesi önce');
    await leave(world);
  });
});

describe('a select of many options', () => {
  const CITY_FIELD: ProjectField = {
    id: id(940),
    name: 'Şehir',
    kind: 'select',
    options: [
      'Adana',
      'Ankara',
      'Antalya',
      'Bursa',
      'Çanakkale',
      'Diyarbakır',
      'Edirne',
      'Erzurum',
      'İstanbul',
      'İzmir',
      'Kayseri',
    ].map((name, at) => ({ id: id(1000 + at), name, tone: 'neutral' as const })),
  };

  test('past ten options is found by typing, by the names’ Turkish folding, and Enter takes the one found', async () => {
    const server = serving([CITY_FIELD], ITEMS);
    const world = await open({ over: server.over });
    const cell = cellOf(world, 'Tadilat firması seçimi', CITY_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    const box = await world.view.findByRole('combobox', { name: /Şehir/ });
    // The eleven options, then the way to their dialog for who manages the fields (an owner, here).
    const listed = within(world.view.getByRole('listbox', { name: /Şehir/ })).getAllByRole(
      'option',
    );
    expect(listed).toHaveLength(12);
    expect(listed.at(-1)?.textContent).toBe('Edit options…');
    await person().type(box, 'ist');
    const found = within(world.view.getByRole('listbox', { name: /Şehir/ })).getAllByRole('option');
    expect(found.map((option) => option.textContent)).toEqual(['İstanbul']);
    await person().keyboard('{Enter}');
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [CITY_FIELD.id]: id(1008) });
    expect(cellOf(world, 'Tadilat firması seçimi', CITY_FIELD).textContent).toBe('İstanbul');
    await leave(world);
  });

  test('Edit options… opens the field’s dialog with the focus in it, and the cell’s edit ends', async () => {
    const server = serving([CITY_FIELD], ITEMS);
    const world = await open({ over: server.over });
    const cell = cellOf(world, 'Tadilat firması seçimi', CITY_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    await world.view.findByRole('combobox', { name: /Şehir/ });
    await person().keyboard('{ArrowUp}{Enter}');
    const dialog = await world.view.findByRole('dialog', { name: 'Edit field' });
    await settle();
    expect(world.view.queryByRole('combobox', { name: /Şehir/ })).toBeNull();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(server.sent).toHaveLength(0);
    await leave(world);
  });
});

describe('where a link or an address opens', () => {
  test('a link opens on http or https alone, an e-mail as a new message', () => {
    expect(openAddressOf(SITE_FIELD, 'https://acme.example/raf')).toBe('https://acme.example/raf');
    expect(openAddressOf(SITE_FIELD, 'HTTP://acme.example')).toBe('HTTP://acme.example');
    expect(openAddressOf(SITE_FIELD, 'javascript:alert(1)')).toBeNull();
    expect(openAddressOf(SITE_FIELD, 'data:text/html,x')).toBeNull();
    expect(openAddressOf({ id: id(981), name: 'E-posta', kind: 'email' }, 'a@b.co')).toBe(
      'mailto:a@b.co',
    );
    expect(openAddressOf(STAGE_FIELD, 'https://acme.example')).toBeNull();
  });
});

describe('the item panel’s Fields', () => {
  const panelOf = async (world: World): Promise<HTMLElement> =>
    await world.view.findByRole('region', { name: /^Fields/ });

  test('lists every field with its value, an unticked box reading No', async () => {
    const world = await open({ path: `?item=${id(6)}`, over: serving().over });
    const section = await panelOf(world);
    expect(within(section).getByRole('button', { name: 'Aşama: Sözleşme' })).toBeDefined();
    expect(within(section).getByRole('checkbox', { name: 'İmzalandı' }).textContent).toBe('No');
    // The link opens from a tab stop of its own here.
    expect(within(section).getByRole('link', { name: 'Open link' }).hasAttribute('tabindex')).toBe(
      false,
    );
    await leave(world);
  });

  test('a tick is set where it is, sent by the field’s id', async () => {
    const server = serving();
    const world = await open({ path: `?item=${id(6)}`, over: server.over });
    const section = await panelOf(world);
    await person().click(within(section).getByRole('checkbox', { name: 'İmzalandı' }));
    await settle();
    expect(server.sent.at(-1)).toEqual({
      itemId: id(6),
      request: expect.objectContaining({ fieldValues: { [SIGNED_FIELD.id]: true } }) as never,
    });
    await leave(world);
  });

  test('a guest reads the values, with nothing to press', async () => {
    const world = await open({ path: `?item=${id(6)}`, guest: true, over: serving().over });
    const section = await panelOf(world);
    expect(within(section).queryByRole('button')).toBeNull();
    expect(within(section).queryByRole('checkbox')).toBeNull();
    expect(within(section).getByText('Sözleşme')).toBeDefined();
    await leave(world);
  });

  test('with no fields, who manages them is invited to add one, and a member sees no section', async () => {
    const owner = await open({ path: `?item=${id(6)}`, over: serving([]).over });
    const section = await panelOf(owner);
    expect(within(section).getByRole('button', { name: 'Add field' })).toBeDefined();
    await leave(owner);
    const member = await open({
      path: `?item=${id(6)}`,
      role: 'member',
      project: { ...PROJECT, leadId: IDS.alice } satisfies ProjectDetail,
      over: serving([]).over,
    });
    await settle();
    expect(member.view.queryByRole('region', { name: 'Fields' })).toBeNull();
    await leave(member);
  });
});
