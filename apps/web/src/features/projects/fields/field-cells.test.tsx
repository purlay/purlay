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
import { pressedPart } from '../../../testing/pressed-part';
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
    // Drawn as one box of its line, which an ellipsis takes out whole: an amount cut among its digits reads as another.
    const amount = [...cell.querySelectorAll('span')].find((span) => span.children.length === 0);
    expect(amount?.textContent).toContain('1,250.50');
    expect(amount?.className.split(' ')).toContain('inline-block');
    expect(amount?.parentElement?.className.split(' ')).toContain('before:inline-block');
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

  test('a text’s counter counts characters, as its bound does: an emoji is one', async () => {
    const { server, world } = await opening(NOTE_FIELD);
    const box = await world.view.findByRole('textbox', { name: /Not/ });
    fireEvent.change(box, { target: { value: '🚀'.repeat(150) } });
    expect(world.view.queryByText('150/200')).not.toBeNull();
    await person().keyboard('{Enter}');
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [NOTE_FIELD.id]: '🚀'.repeat(150) });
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

  const searching = async (
    items: readonly SnapshotItem[] = ITEMS,
  ): Promise<{ readonly server: Server; readonly world: World; readonly box: HTMLElement }> => {
    const server = serving([CITY_FIELD], items);
    const world = await open({ over: server.over });
    const cell = cellOf(world, 'Tadilat firması seçimi', CITY_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    const box = await world.view.findByRole('combobox', { name: /Şehir/ });
    return { server, world, box };
  };

  test('a name no option holds says so, and the pointer takes an option it is over', async () => {
    const { server, world, box } = await searching();
    await person().type(box, 'zzz');
    expect(world.view.getByRole('listbox', { name: /Şehir/ }).nextElementSibling?.textContent).toBe(
      'No option by that name',
    );
    await person().clear(box);
    const bursa = within(world.view.getByRole('listbox', { name: /Şehir/ })).getByRole('option', {
      name: 'Bursa',
    });
    fireEvent.pointerMove(bursa);
    fireEvent.pointerDown(bursa);
    fireEvent.click(bursa);
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [CITY_FIELD.id]: id(1003) });
    await leave(world);
  });

  test('End and Home go to the last row and the first, and an Enter that ends a composition takes none', async () => {
    const { server, world, box } = await searching();
    const active = (): string | undefined =>
      document.getElementById(box.getAttribute('aria-activedescendant') ?? '')?.textContent;
    const first = active();
    await person().keyboard('{End}');
    expect(active()).toBe('Edit options…');
    await person().keyboard('{Home}');
    expect(active()).toBe(first);
    // In Safari's order: the Enter comes after the composition says it ended.
    fireEvent.compositionStart(box);
    fireEvent.compositionEnd(box);
    fireEvent.keyDown(box, { key: 'Enter' });
    await settle();
    expect(world.view.getByRole('combobox', { name: /Şehir/ })).toBeDefined();
    expect(server.sent).toHaveLength(0);
    await leave(world);
  });

  test('a held city is cleared from the last rows, and Escape or Tab leave with nothing sent', async () => {
    const held = ITEMS.map((each) =>
      each.title === 'Tadilat firması seçimi' ? { ...each, values: { '0': 8 } } : each,
    );
    const first = await searching(held);
    const rows = within(first.world.view.getByRole('listbox', { name: /Şehir/ })).getAllByRole(
      'option',
    );
    expect(rows.map((row) => row.textContent).slice(-2)).toEqual(['Clear choice', 'Edit options…']);
    await person().keyboard('{Escape}');
    await settle();
    expect(first.world.view.queryByRole('combobox', { name: /Şehir/ })).toBeNull();
    const cell = cellOf(first.world, 'Tadilat firması seçimi', CITY_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    await first.world.view.findByRole('combobox', { name: /Şehir/ });
    await person().keyboard('{Tab}');
    await settle();
    expect(first.world.view.queryByRole('combobox', { name: /Şehir/ })).toBeNull();
    expect(first.server.sent).toHaveLength(0);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    await first.world.view.findByRole('combobox', { name: /Şehir/ });
    await person().keyboard('{ArrowUp}{ArrowUp}{Enter}');
    await settle();
    expect(first.server.sent.at(-1)?.request.fieldValues).toEqual({ [CITY_FIELD.id]: null });
    await leave(first.world);
  });

  test('a press outside its card ends it, with nothing sent', async () => {
    const { server, world } = await searching();
    await person().click(document.body);
    await settle();
    expect(world.view.queryByRole('combobox', { name: /Şehir/ })).toBeNull();
    expect(server.sent).toHaveLength(0);
    await leave(world);
  });
});

describe('an editor’s other keys and ways out', () => {
  const ROW = 'Tadilat firması seçimi';
  const RATE_FIELD: ProjectField = {
    id: id(1130),
    name: 'Oran',
    kind: 'number',
    number: { style: 'percent', decimals: 0 },
  };
  const COUNT_FIELD: ProjectField = {
    id: id(1140),
    name: 'Adet',
    kind: 'number',
    number: { style: 'plain', decimals: 0 },
  };
  const MAIL_FIELD: ProjectField = { id: id(1150), name: 'E-posta', kind: 'email' };
  const TAGS_FIELD: ProjectField = {
    id: id(1160),
    name: 'Etiketler',
    kind: 'multi_select',
    options: ['Acil', 'Şantiye', 'Ofis'].map((name, at) => ({
      id: id(1161 + at),
      name,
      tone: 'neutral' as const,
    })),
  };
  const KINDS = [STAGE_FIELD, RATE_FIELD, COUNT_FIELD, MAIL_FIELD, SITE_FIELD, SIGNED_FIELD];

  const editing = async (
    field: ProjectField,
    fields: readonly ProjectField[] = KINDS,
    items: readonly SnapshotItem[] = ITEMS,
    title = ROW,
  ): Promise<{ readonly server: Server; readonly world: World }> => {
    const server = serving(fields, items);
    const world = await open({ over: server.over });
    const cell = cellOf(world, title, field);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    await settle();
    return { server, world };
  };

  test('a select’s number key takes its option at once', async () => {
    const { server, world } = await editing(STAGE_FIELD);
    await world.view.findByRole('menu', { name: /Aşama/ });
    await person().keyboard('2');
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [STAGE_FIELD.id]: id(952) });
    await leave(world);
  });

  test('Escape and Tab leave a select’s menu with nothing sent', async () => {
    const { server, world } = await editing(STAGE_FIELD);
    await world.view.findByRole('menu', { name: /Aşama/ });
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('menu', { name: /Aşama/ })).toBeNull();
    const cell = cellOf(world, ROW, STAGE_FIELD);
    cell.focus();
    fireEvent.keyDown(cell, { key: 'Enter' });
    await world.view.findByRole('menu', { name: /Aşama/ });
    await person().keyboard('{Tab}');
    await settle();
    expect(world.view.queryByRole('menu', { name: /Aşama/ })).toBeNull();
    expect(server.sent).toHaveLength(0);
    await leave(world);
  });

  test('Clear choice takes a held option off, sent as none', async () => {
    const { server, world } = await editing(STAGE_FIELD, FIELDS, HELD, 'Raf montajı');
    const menu = await world.view.findByRole('menu', { name: /Aşama/ });
    await person().click(within(menu).getByRole('menuitem', { name: 'Clear choice' }));
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [STAGE_FIELD.id]: null });
    await leave(world);
  });

  test('Edit options… in a short select’s menu opens the field’s dialog once the menu has gone', async () => {
    const { server, world } = await editing(STAGE_FIELD);
    const menu = await world.view.findByRole('menu', { name: /Aşama/ });
    await person().click(within(menu).getByRole('menuitem', { name: 'Edit options…' }));
    expect(await world.view.findByRole('dialog', { name: 'Edit field' })).toBeDefined();
    expect(server.sent).toHaveLength(0);
    await leave(world);
  });

  test('Enter on a box’s cell ticks it where it is, as Space does: it opens no editor', async () => {
    const { server, world } = await editing(SIGNED_FIELD);
    expect(world.view.queryByRole('dialog', { name: /İmzalandı/ })).toBeNull();
    expect(world.view.queryByRole('menu', { name: /İmzalandı/ })).toBeNull();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [SIGNED_FIELD.id]: true });
    await leave(world);
  });

  test('a percent opens on its value with its sign, and Escape leaves it as it was', async () => {
    const held = ITEMS.map((each) =>
      each.title === ROW ? { ...each, values: { '1': 45 } } : each,
    );
    const { server, world } = await editing(RATE_FIELD, KINDS, held);
    const box = await world.view.findByRole('textbox', { name: /Oran/ });
    expect((box as HTMLInputElement).value).toBe('45');
    expect(world.view.getByText('%')).toBeDefined();
    await person().type(box, '0');
    await person().keyboard('{Escape}');
    await settle();
    expect(server.sent).toHaveLength(0);
    await leave(world);
  });

  test('a press on a part that stops it ends a typed card and saves what was typed (D-549)', async () => {
    const { server, world } = await editing(COUNT_FIELD);
    await world.view.findByRole('textbox', { name: /Adet/ });
    // Typed as it opens, its field focused: no press into the card first.
    await person().keyboard('12');
    const part = pressedPart(undefined, { stubborn: true });
    await person().click(part);
    part.remove();
    await settle();
    expect(world.view.queryByRole('textbox', { name: /Adet/ })).toBeNull();
    expect(server.sent.map((each) => each.request.fieldValues)).toEqual([{ [COUNT_FIELD.id]: 12 }]);
    await leave(world);
  });

  test('a press outside after one inside the card saves too; Escape after one sends nothing (#3025)', async () => {
    for (const [way, sent] of [
      ['outside', [{ [COUNT_FIELD.id]: 12 }]],
      ['Escape', []],
    ] as const) {
      const { server, world } = await editing(COUNT_FIELD);
      const box = await world.view.findByRole('textbox', { name: /Adet/ });
      await person().click(box);
      await person().type(box, '12');
      if (way === 'Escape') await person().keyboard('{Escape}');
      else await person().click(world.main());
      await settle();
      expect(world.view.queryByRole('textbox', { name: /Adet/ })).toBeNull();
      expect(server.sent.map((each) => each.request.fieldValues)).toEqual([...sent]);
      await leave(world);
    }
  });

  test('a typed card whose focus is taken elsewhere ends, saving what was typed as a field saves on leaving', async () => {
    const { server, world } = await editing(COUNT_FIELD);
    const box = await world.view.findByRole('textbox', { name: /Adet/ });
    await person().type(box, '12');
    rowOf(world, ROW).focus();
    await settle();
    expect(world.view.queryByRole('textbox', { name: /Adet/ })).toBeNull();
    expect(server.sent.map((each) => each.request.fieldValues)).toEqual([{ [COUNT_FIELD.id]: 12 }]);
    await leave(world);
  });

  test('an e-mail and a link are typed in a field the keyboard of a phone fits', async () => {
    const mail = await editing(MAIL_FIELD);
    const address = await mail.world.view.findByRole('textbox', { name: /E-posta/ });
    expect(address.getAttribute('inputmode')).toBe('email');
    await leave(mail.world);
    const site = await editing(SITE_FIELD);
    const link = await site.world.view.findByRole('textbox', { name: /Site/ });
    expect(link.getAttribute('inputmode')).toBe('url');
    expect(link.getAttribute('placeholder')).toBe('https://');
    await leave(site.world);
  });

  test('a multi-select of more than two shows two and says how many more', async () => {
    const held = ITEMS.map((each) =>
      each.title === ROW ? { ...each, values: { '0': [0, 1, 2] } } : each,
    );
    const world = await open({ over: serving([TAGS_FIELD], held).over });
    const cell = cellOf(world, ROW, TAGS_FIELD);
    expect(cell.textContent).toContain('Acil');
    expect(cell.textContent).toContain('+1');
    await leave(world);
  });

  test('a later choice too long for the cell beside the first is counted in the “+n”, never cut', async () => {
    const long: ProjectField = {
      ...TAGS_FIELD,
      options: ['Kamu kurumları', 'Özel sektör', 'KOBİ'].map((name, at) => ({
        id: id(1161 + at),
        name,
        tone: 'neutral' as const,
      })),
    };
    const held = ITEMS.map((each) =>
      each.title === ROW ? { ...each, values: { '0': [0, 1, 2] } } : each,
    );
    const world = await open({ over: serving([long], held).over });
    const cell = cellOf(world, ROW, long);
    expect(cell.textContent).toContain('Kamu kurumları');
    expect(cell.textContent).not.toContain('Özel sektör');
    expect(cell.textContent).toContain('+2');
    expect(within(cell).getByText('and 2 more options')).toBeDefined();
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

  test('a link’s open action stays on its value’s line: the two are one group, which the row does not wrap apart', async () => {
    const world = await open({ path: `?item=${id(6)}`, over: serving().over });
    const section = await panelOf(world);
    const action = within(section).getByRole('link', { name: 'Open link' });
    const group = must(action.parentElement);
    // The row's value cell (`dd`) wraps what it holds on purpose; the link and its action are held apart from that.
    expect(group.tagName).not.toBe('DD');
    expect(within(group).getByRole('button', { name: /^Site: / })).toBeDefined();
    await leave(world);
  });

  test('an amount typed is saved by a press outside its card; one that cannot be read is said not to be (D-549)', async () => {
    const server = serving();
    const world = await open({ path: `?item=${id(6)}`, over: server.over });
    const section = await panelOf(world);
    const typed = async (words: string): Promise<void> => {
      await person().click(within(section).getByRole('button', { name: /^Bedel: / }));
      const box = await world.view.findByRole('textbox', { name: /Bedel/ });
      await person().clear(box);
      await person().type(box, words);
      await person().click(within(section).getByRole('heading', { name: /^Fields/ }));
      await settle();
      expect(world.view.queryByRole('textbox', { name: /Bedel/ })).toBeNull();
    };
    await typed('on iki');
    expect(server.sent).toHaveLength(0);
    expect(await world.view.findByText('Bedel of IZM-6 wasn’t saved')).toBeDefined();
    await typed('12');
    expect(server.sent.map((each) => each.request.fieldValues)).toEqual([
      { [AMOUNT_FIELD.id]: 12 },
    ]);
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

  test('a value’s button opens its kind’s editor; a choice is sent and the focus comes back to the button', async () => {
    const server = serving();
    const world = await open({ path: `?item=${id(6)}`, over: server.over });
    const section = await panelOf(world);
    await person().click(within(section).getByRole('button', { name: 'Aşama: Sözleşme' }));
    const menu = await world.view.findByRole('menu', { name: /Aşama/ });
    await person().click(within(menu).getByRole('menuitemradio', { name: /Teklif/ }));
    await settle();
    expect(server.sent.at(-1)?.request.fieldValues).toEqual({ [STAGE_FIELD.id]: id(951) });
    expect(world.view.queryByRole('menu', { name: /Aşama/ })).toBeNull();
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

  test('with no fields, who manages them is invited after the description to add one, and a member sees no section', async () => {
    const owner = await open({ path: `?item=${id(6)}`, over: serving([]).over });
    const section = await panelOf(owner);
    // After the description, so the description does not move when the project's fields arrive.
    const description = owner.view.getByRole('heading', { name: 'Description' });
    expect(
      description.compareDocumentPosition(section) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(within(section).queryByText(/\/8$/u)).toBeNull();
    await person().click(within(section).getByRole('button', { name: 'Add field' }));
    // A menu is named by its button, as Radix wires it.
    const kinds = await owner.view.findByRole('menu', { name: 'Add field' });
    await person().click(within(kinds).getByRole('menuitem', { name: /Text/ }));
    expect(await owner.view.findByRole('dialog', { name: 'New field' })).toBeDefined();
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
