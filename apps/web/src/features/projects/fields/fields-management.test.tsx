/**
 * Making, changing and deleting a project's fields from the List (D-457, F4): who is offered the "+", the kind menu and its limit,
 * the dialog's rules (the name's Turkish folding, the options, the keys that reorder them), the delete's confirmation, and what
 * the screen says when the server refuses.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type {
  CreateProjectFieldRequest,
  ProjectDetail,
  ProjectField,
  ProjectFieldOption,
  ProjectSnapshot,
  SnapshotItem,
} from '@purlay/types';
import { ApiError } from '../../../data/errors';
import type { Api } from '../../../data/api';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import type { Made } from '../../../data/http';
import { personLeft } from '../../../lib/page-person';
import {
  ITEMS,
  PROJECT,
  PROJECT_ID,
  clearToasts,
  item,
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
  personLeft();
});

const fieldId = (n: number): string =>
  `0197a2c0-0000-7000-8000-0000000002${String(n).padStart(2, '0')}`;
const optionId = (n: number): string =>
  `0197a2c0-0000-7000-8000-0000000003${String(n).padStart(2, '0')}`;

const STAGE_FIELD: ProjectField = {
  id: fieldId(1),
  name: 'Aşama',
  kind: 'select',
  options: [
    { id: optionId(1), name: 'Teklif', tone: 'blue' },
    { id: optionId(2), name: 'Sözleşme', tone: 'green' },
  ],
};
const NOTE_FIELD: ProjectField = { id: fieldId(2), name: 'Işık', kind: 'text' };

/** A project's snapshot that holds fields and the items' values in them, which a test's server keeps as it is changed. */
const serving = (
  fields: ProjectField[],
  items: readonly SnapshotItem[] = ITEMS,
): {
  readonly over: Partial<Api>;
  readonly made: CreateProjectFieldRequest[];
  readonly deletedFields: string[];
} => {
  const made: CreateProjectFieldRequest[] = [];
  const deletedFields: string[] = [];
  return {
    made,
    deletedFields,
    over: {
      projectSnapshot: () =>
        Promise.resolve<ProjectSnapshot>({
          projectId: PROJECT_ID,
          items: [...items],
          links: [],
          linkedItems: [],
          fields: [...fields],
        }),
      projectFields: () => Promise.resolve({ projectId: PROJECT_ID, fields: [...fields] }),
      createField: (_workspace, _project, input): Promise<Made<ProjectField>> => {
        made.push(input);
        const field: ProjectField =
          input.kind === 'number'
            ? { id: input.id, name: input.name, kind: 'number', number: input.number }
            : input.kind === 'select' || input.kind === 'multi_select'
              ? {
                  id: input.id,
                  name: input.name,
                  kind: input.kind,
                  options: (input.options ?? []).map((each) => ({
                    id: each.id,
                    name: each.name,
                    tone: each.tone ?? 'neutral',
                  })),
                }
              : { id: input.id, name: input.name, kind: input.kind };
        fields.push(field);
        return Promise.resolve({ answer: field, made: true });
      },
      deleteField: (_workspace, _project, id): Promise<void> => {
        deletedFields.push(id);
        const at = fields.findIndex((field) => field.id === id);
        if (at >= 0) fields.splice(at, 1);
        return Promise.resolve();
      },
    },
  };
};

const addButton = (world: World): HTMLElement | null =>
  world.main().querySelector<HTMLElement>('[data-add-field]');

const openKindMenu = async (world: World): Promise<HTMLElement> => {
  await person().click(must(addButton(world)));
  // A menu is named by its button, as Radix wires it. The standard List hides columns, so the kinds are under New field.
  const menu = await world.view.findByRole('menu', { name: 'Add column' });
  within(menu).getByRole('menuitem', { name: 'New field' }).focus();
  await person().keyboard('{ArrowRight}');
  return await world.view.findByRole('menu', { name: 'New field' });
};

const chooseKind = async (world: World, kind: string): Promise<HTMLElement> => {
  const menu = await openKindMenu(world);
  await person().click(within(menu).getByRole('menuitem', { name: new RegExp(`^${kind}`) }));
  return await world.view.findByRole('dialog', { name: 'New field' });
};

const nameBox = (dialog: HTMLElement): HTMLElement => within(dialog).getByLabelText('Name');

const typeInto = async (box: HTMLElement, words: string): Promise<void> => {
  await person().clear(box);
  await person().type(box, words);
};

describe('who is offered the "+" that adds a field', () => {
  test('an owner is, and the kind menu lists the nine kinds in their four groups with how many of the eight are used', async () => {
    const server = serving([STAGE_FIELD]);
    const world = await open({ over: server.over });
    const menu = await openKindMenu(world);
    for (const group of ['Choices', 'Numbers and dates', 'People and contact', 'Text'])
      expect(within(menu).getByRole('group', { name: group })).toBeDefined();
    expect(within(menu).getAllByRole('menuitem')).toHaveLength(9);
    expect(within(menu).getByText('1/8 fields in use')).toBeDefined();
  });

  test('the "+" is a control cell of the head row, not a column head: no column stands under it, so no row has a cell for it', async () => {
    const world = await open({ over: serving([]).over });
    const cell = must(must(addButton(world)).closest('[role="gridcell"], [role="columnheader"]'));
    expect(cell.getAttribute('role')).toBe('gridcell');
    expect(cell.closest('[role="row"]')?.getAttribute('aria-rowindex')).toBe('1');
  });

  test('the project’s lead is, though only a member', async () => {
    const lead: ProjectDetail = { ...PROJECT, leadId: IDS.me };
    const world = await open({ role: 'member', project: lead, over: serving([]).over });
    expect(addButton(world)).not.toBeNull();
  });

  test('a member who does not lead the project is not', async () => {
    const world = await open({ role: 'member', over: serving([]).over });
    expect(addButton(world)).toBeNull();
  });

  test('a guest is not', async () => {
    const world = await open({ guest: true, over: serving([]).over });
    expect(addButton(world)).toBeNull();
  });

  test('nobody is in an archived project, not even its owner', async () => {
    const world = await open({
      project: { ...PROJECT, archivedAt: '2026-12-01T09:00:00.000Z' },
      over: serving([]).over,
    });
    expect(addButton(world)).toBeNull();
  });

  test('a member sees the project’s fields in Fields, with no way to change them and the reason', async () => {
    const world = await open({ role: 'member', over: serving([STAGE_FIELD]).over });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const popover = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    expect(within(popover).getByText('Aşama')).toBeDefined();
    expect(within(popover).queryByRole('button', { name: 'Add field' })).toBeNull();
    expect(within(popover).queryByRole('button', { name: /Options for/ })).toBeNull();
    expect(within(popover).getByText(/lead, owners and admins change its fields/)).toBeDefined();
  });
});

describe('the limit of eight', () => {
  const eight = (): ProjectField[] =>
    Array.from({ length: 8 }, (_, n) => ({
      id: fieldId(10 + n),
      name: `Alan ${String(n)}`,
      kind: 'text',
    }));

  test('the kind menu says why there is no kind to choose and leads to Fields', async () => {
    const world = await open({ over: serving(eight()).over });
    const menu = await openKindMenu(world);
    expect(within(menu).getByText(/uses all 8 of its fields/)).toBeDefined();
    expect(within(menu).queryByText('Text')).toBeNull();
    await person().click(within(menu).getByRole('menuitem', { name: 'Manage fields…' }));
    const popover = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    expect(within(popover).getByText('8/8 fields')).toBeDefined();
    expect(within(popover).getByText('Limit reached')).toBeDefined();
  });
});

describe('the field dialog: making a field', () => {
  test('opens with its empty name not yet wrong, and says so once the name is left for the dialog’s next control', async () => {
    const world = await open({ over: serving([]).over });
    const dialog = await chooseKind(world, 'Text');
    await settle();
    expect(within(dialog).queryByText('Give the field a name')).toBeNull();
    expect(nameBox(dialog).getAttribute('aria-invalid')).not.toBe('true');
    expectFocusOn(nameBox(dialog));
    await person().tab();
    expect(within(dialog).getByText('Give the field a name')).toBeDefined();
  });

  test('refuses an empty name without asking the server, then makes the field with the name as the server keeps it', async () => {
    const server = serving([]);
    const world = await open({ over: server.over });
    const dialog = await chooseKind(world, 'Text');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    expect(within(dialog).getByText('Give the field a name')).toBeDefined();
    expect(server.made).toEqual([]);
    await typeInto(nameBox(dialog), '  Sözleşme no ');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(server.made).toHaveLength(1);
    expect(server.made[0]).toMatchObject({ kind: 'text', name: 'Sözleşme no' });
    expect(world.view.queryByRole('dialog', { name: 'New field' })).toBeNull();
    expect(await world.view.findByText('“Sözleşme no” added')).toBeDefined();
  });

  test('refuses a name another field holds by the Turkish folding: ı, I and İ are one letter', async () => {
    const server = serving([NOTE_FIELD]);
    const world = await open({ over: server.over });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'IŞIK');
    expect(within(dialog).getByText(/already has a “Işık” field/)).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    expect(server.made).toEqual([]);
  });

  test('a choice starts with two options; an option named twice blocks the save, a new one never named is dropped', async () => {
    const server = serving([]);
    const world = await open({ over: server.over });
    const dialog = await chooseKind(world, 'Select');
    await typeInto(nameBox(dialog), 'Segment');
    const first = within(dialog).getByLabelText('Option 1 of 2');
    const second = within(dialog).getByLabelText('Option 2 of 2');
    await typeInto(first, 'Kurumsal');
    await typeInto(second, 'KURUMSAL');
    expect(
      within(dialog).getByText('This field already has an option with this name'),
    ).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    expect(server.made).toEqual([]);
    await person().clear(second);
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(server.made).toHaveLength(1);
    const request = server.made[0];
    expect(request).toMatchObject({ kind: 'select', name: 'Segment' });
    expect(request !== undefined && 'options' in request ? request.options : null).toEqual([
      expect.objectContaining({ name: 'Kurumsal', tone: 'blue' }),
    ]);
  });

  test('Alt+↓ moves an option down a place and the move is said', async () => {
    const world = await open({ over: serving([]).over });
    const dialog = await chooseKind(world, 'Select');
    await typeInto(within(dialog).getByLabelText('Option 1 of 2'), 'Bir');
    await typeInto(within(dialog).getByLabelText('Option 2 of 2'), 'İki');
    fireEvent.keyDown(within(dialog).getByLabelText('Option 1 of 2'), {
      key: 'ArrowDown',
      altKey: true,
    });
    await settle();
    expect(within(dialog).getByRole('status').textContent).toBe('“Bir” moved to position 2');
    const names = within(dialog)
      .getAllByRole('textbox')
      .map((box) => (box as HTMLInputElement).value);
    expect(names.slice(-2)).toEqual(['İki', 'Bir']);
  });

  test('a number starts as lira with no decimals; percent and a sample follow the choice', async () => {
    const server = serving([]);
    const world = await open({ over: server.over });
    const dialog = await chooseKind(world, 'Number');
    expect(within(dialog).getByText(/412,50/)).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'Percent' }));
    expect(within(dialog).getByText(/45/)).toBeDefined();
    await typeInto(nameBox(dialog), 'Oran');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(server.made[0]).toMatchObject({
      kind: 'number',
      number: { style: 'percent', decimals: 0 },
    });
  });
});

describe('when the server refuses a make', () => {
  const refusing = (code: ConstructorParameters<typeof ApiError>[1]): Partial<Api> => ({
    ...serving([]).over,
    createField: () => Promise.reject(new ApiError(409, code, 'Refused.')),
  });

  test('a name taken meanwhile is said under the name, and the dialog stays open', async () => {
    const world = await open({ over: refusing('FIELD_NAME_TAKEN') });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(within(dialog).getByText(/already has a “Not” field/)).toBeDefined();
  });

  test('the limit reached meanwhile is said above the buttons', async () => {
    const world = await open({ over: refusing('FIELDS_LIMIT') });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(
      within(dialog).getByText('A project holds at most 8 fields. Delete one first.'),
    ).toBeDefined();
  });

  test.each([
    ['FIELD_OPTION_NAME_TAKEN', 'Another option of this field already has one of these names.'],
    ['FIELD_OPTIONS_LIMIT', 'A field holds at most 50 options.'],
    [
      'FIELD_OPTIONS_CHANGED',
      'The project’s fields changed meanwhile and were read again. Check them and try again.',
    ],
  ] as const)('%s is said above the buttons in its own words', async (code, words) => {
    const world = await open({ over: refusing(code) });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(within(dialog).getByText(words)).toBeDefined();
  });

  test('a refusal of the person’s right says it in the Projects words, not a generic one', async () => {
    const world = await open({ over: refusing('FORBIDDEN') });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(within(dialog).getByText(/The field was not saved\./)).toBeDefined();
  });
});

describe('deleting a field', () => {
  const holding = (n: number, place: number): SnapshotItem =>
    item(n, { values: { [String(place)]: 0 } });

  const askDelete = async (world: World, fieldName: string): Promise<HTMLElement> => {
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const popover = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    await person().click(within(popover).getByRole('button', { name: `Options for ${fieldName}` }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete field…' }));
    return await world.view.findByRole('dialog', { name: `Delete “${fieldName}”?` });
  };

  test('says how many items lose a value, counted over every item, and deletes when confirmed', async () => {
    const server = serving([STAGE_FIELD, NOTE_FIELD], [holding(1, 1), holding(2, 1), item(3)]);
    const world = await open({ over: server.over });
    const confirm = await askDelete(world, 'Işık');
    expect(
      within(confirm).getByText(
        'The field and its values on 2 items will be deleted. This cannot be undone.',
      ),
    ).toBeDefined();
    await person().click(within(confirm).getByRole('button', { name: 'Delete field' }));
    await settle();
    expect(server.deletedFields).toEqual([NOTE_FIELD.id]);
    expect(await world.view.findByText('“Işık” deleted')).toBeDefined();
  });

  test('says so when no item has a value in it', async () => {
    const server = serving([STAGE_FIELD], [holding(1, 1)]);
    const world = await open({ over: server.over });
    const confirm = await askDelete(world, 'Aşama');
    expect(
      within(confirm).getByText(
        'No item has a value in this field yet. The field will be deleted, and this cannot be undone.',
      ),
    ).toBeDefined();
  });

  test('is asked from the edit dialog too, which closes for the confirmation', async () => {
    const world = await open({ over: serving([STAGE_FIELD, NOTE_FIELD]).over });
    const dialog = await openEditDialog(world, 'Işık');
    await person().click(within(dialog).getByRole('button', { name: 'Delete field…' }));
    expect(await world.view.findByRole('dialog', { name: 'Delete “Işık”?' })).toBeDefined();
    expect(world.view.queryByRole('dialog', { name: 'Edit field' })).toBeNull();
  });

  test('a delete the server refuses is said in a toast and the field stays', async () => {
    const server = serving([NOTE_FIELD]);
    const world = await open({
      over: {
        ...server.over,
        deleteField: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'Refused.')),
      },
    });
    const confirm = await askDelete(world, 'Işık');
    await person().click(within(confirm).getByRole('button', { name: 'Delete field' }));
    await settle();
    expect(await world.view.findByText(/The field was not deleted\./)).toBeDefined();
  });
});

describe('changing a field', () => {
  test('a used option asks before it goes, and saving sends only the option’s removal', async () => {
    const used = item(1, { values: { '0': 1 } });
    const calls: string[] = [];
    const server = serving([{ ...STAGE_FIELD }], [used]);
    const world = await open({
      over: {
        ...server.over,
        deleteFieldOption: (_workspace, _project, _field, option) => {
          calls.push(option);
          return Promise.resolve();
        },
      },
    });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const popover = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    await person().click(within(popover).getByRole('button', { name: 'Options for Aşama' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Edit field…' }));
    const dialog = await world.view.findByRole('dialog', { name: 'Edit field' });
    await person().click(within(dialog).getByRole('button', { name: 'Remove “Sözleşme”' }));
    expect(
      within(dialog).getByText(/“Sözleşme” is chosen on 1 item\. Saving removes it from there/),
    ).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'Remove option' }));
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(calls).toEqual([optionId(2)]);
  });
});

const openEditDialog = async (world: World, fieldName: string): Promise<HTMLElement> => {
  await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
  const popover = await world.view.findByRole('dialog', { name: 'The List’s columns' });
  await person().click(within(popover).getByRole('button', { name: `Options for ${fieldName}` }));
  await person().click(await world.view.findByRole('menuitem', { name: 'Edit field…' }));
  return await world.view.findByRole('dialog', { name: 'Edit field' });
};

describe('a field’s dialog left with something typed in it (#2483)', () => {
  const leaveIt = async (dialog: HTMLElement): Promise<void> => {
    fireEvent.keyDown(nameBox(dialog), { key: 'Escape' });
    await settle();
    expect(dialog.isConnected).toBe(false);
  };
  const nameIn = (dialog: HTMLElement): string => (nameBox(dialog) as HTMLInputElement).value;

  test('a new one opens again as it was, for its kind alone, and Cancel lets it go', async () => {
    const server = serving([]);
    const world = await open({ over: server.over });
    const dialog = await chooseKind(world, 'Select');
    await typeInto(nameBox(dialog), 'Bölge');
    await typeInto(within(dialog).getByRole('textbox', { name: 'Option 1 of 2' }), 'Doğu');
    await leaveIt(dialog);
    const other = await chooseKind(world, 'Text');
    expect(nameIn(other)).toBe('');
    await leaveIt(other);
    const again = await chooseKind(world, 'Select');
    expect(nameIn(again)).toBe('Bölge');
    expect(within(again).getByDisplayValue('Doğu')).toBeDefined();
    expect(within(again).getByText('The draft you closed is back')).toBeDefined();
    await person().click(within(again).getByRole('button', { name: 'Cancel' }));
    expect(nameIn(await chooseKind(world, 'Select'))).toBe('');
  });

  test('Clear empties a new one that came back, and what is typed then has options of its own', async () => {
    const server = serving([]);
    const world = await open({ over: server.over });
    const dialog = await chooseKind(world, 'Select');
    await typeInto(nameBox(dialog), 'Bölge');
    await leaveIt(dialog);
    const again = await chooseKind(world, 'Select');
    await person().click(within(again).getByRole('button', { name: 'Clear' }));
    expect(nameIn(again)).toBe('');
    expect(within(again).queryByText('The draft you closed is back')).toBeNull();
    await leaveIt(again);
    expect(nameIn(await chooseKind(world, 'Select'))).toBe('');
  });

  test('options named while the field is being made begin the next one, under ids of their own', async () => {
    const asked: CreateProjectFieldRequest[] = [];
    let answer: () => void = () => undefined;
    const server = serving([]);
    const world = await open({
      over: {
        ...server.over,
        createField: (workspace, project, input) => {
          asked.push(input);
          const made = must(server.over.createField)(workspace, project, input);
          return new Promise((resolve) => {
            answer = (): void => {
              resolve(made);
            };
          });
        },
      },
    });
    const optionsOf = (
      request: CreateProjectFieldRequest | undefined,
    ): readonly Pick<ProjectFieldOption, 'id' | 'name'>[] =>
      request !== undefined && 'options' in request ? (request.options ?? []) : [];
    const dialog = await chooseKind(world, 'Select');
    await typeInto(nameBox(dialog), 'Bölge');
    await typeInto(within(dialog).getByRole('textbox', { name: 'Option 1 of 2' }), 'Doğu');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await typeInto(within(dialog).getByRole('textbox', { name: 'Option 2 of 2' }), 'Batı');
    await leaveIt(dialog);
    answer();
    await settle();

    const next = await chooseKind(world, 'Select');
    expect(nameIn(next)).toBe('');
    expect(within(next).getByDisplayValue('Batı')).toBeDefined();
    await typeInto(nameBox(next), 'Yön');
    await person().click(within(next).getByRole('button', { name: 'Add field' }));
    const [first, second] = asked;
    expect(asked).toHaveLength(2);
    expect(second?.id).not.toBe(first?.id);
    const taken = new Set(optionsOf(first).map((option) => option.id));
    expect(optionsOf(second).map((option) => option.name)).toContain('Batı');
    expect(optionsOf(second).filter((option) => taken.has(option.id))).toEqual([]);
    answer();
    await settle();
  });

  test('an edit of a name says that somebody else changed the name, and sends nothing until it is pressed again', async () => {
    const fields: ProjectField[] = [STAGE_FIELD];
    const server = serving(fields);
    const sent: unknown[] = [];
    const world = await open({
      over: {
        ...server.over,
        updateField: (_workspace, _project, _field, change) => {
          sent.push(change);
          return Promise.resolve({ ...must(fields[0]), ...change } as ProjectField);
        },
      },
    });
    const dialog = await openEditDialog(world, 'Aşama');
    await typeInto(nameBox(dialog), 'Evre');
    fields[0] = { ...STAGE_FIELD, name: 'Safha' };
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toEqual([]);
    expect(within(dialog).getByText(/Changed meanwhile: Name\./)).toBeDefined();
    expect(nameIn(dialog)).toBe('Evre');
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toEqual([{ name: 'Evre' }]);
  });

  test('an edit says what somebody else renamed before it sends, keeps their option, and sends nothing left alone', async () => {
    const fields: ProjectField[] = [STAGE_FIELD];
    const server = serving(fields);
    const sent: unknown[] = [];
    const world = await open({
      over: {
        ...server.over,
        updateField: (_workspace, _project, _field, change) => {
          sent.push(change);
          return Promise.resolve({ ...must(fields[0]), ...change } as ProjectField);
        },
        updateFieldOption: (_workspace, _project, _field, option, change) => {
          sent.push([option, change]);
          return Promise.resolve({ id: option, name: 'Teklif 2', tone: 'blue' });
        },
      },
    });
    const first = await openEditDialog(world, 'Aşama');
    await typeInto(within(first).getByDisplayValue('Teklif'), 'Teklif 2');
    await leaveIt(first);

    const dialog = await openEditDialog(world, 'Aşama');
    expect(within(dialog).getByDisplayValue('Teklif 2')).toBeDefined();
    // Renamed and added to by somebody else, which this page was not told: only the name is not the person's.
    fields[0] = {
      ...STAGE_FIELD,
      name: 'Safha',
      options: [...STAGE_FIELD.options, { id: optionId(7), name: 'Onların', tone: 'red' }],
    };
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toEqual([]);
    expect(within(dialog).getByText(/Changed meanwhile: Options\. Saving adds/)).toBeDefined();
    expect(nameIn(dialog)).toBe('Safha');
    expect(within(dialog).getByDisplayValue('Onların')).toBeDefined();
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(sent).toEqual([[optionId(1), { name: 'Teklif 2' }]]);
    expect(dialog.isConnected).toBe(false);
  });

  test('a save closed while it runs closes no dialog opened since', async () => {
    let answer: () => void = () => undefined;
    const server = serving([]);
    const world = await open({
      over: {
        ...server.over,
        createField: (_workspace, _project, input) =>
          new Promise((resolve) => {
            answer = (): void => {
              resolve({
                answer: { id: input.id, name: input.name, kind: 'text' },
                made: true,
              });
            };
          }),
      },
    });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await leaveIt(dialog);
    const other = await chooseKind(world, 'Date');
    answer();
    await settle();
    expect(other.isConnected).toBe(true);
  });
});

describe('a save that goes half way', () => {
  /** A server that keeps the options and numbers an item's option by its place, as the snapshot does; the first rename is refused. */
  const keeping = (): {
    readonly over: Partial<Api>;
    readonly calls: string[];
    /** Holds every read of the project from now on, until the returned function lets them through. */
    readonly holdReads: () => () => void;
  } => {
    const calls: string[] = [];
    let gate: Promise<void> = Promise.resolve();
    let options = [
      { id: optionId(1), name: 'Teklif', tone: 'blue' },
      { id: optionId(2), name: 'Sözleşme', tone: 'green' },
      { id: optionId(3), name: 'Teslim', tone: 'amber' },
    ] as ProjectFieldOption[];
    let refused = false;
    return {
      calls,
      holdReads: (): (() => void) => {
        let release: () => void = () => undefined;
        gate = new Promise<void>((resolve) => {
          release = resolve;
        });
        return release;
      },
      over: {
        projectSnapshot: () =>
          gate.then(() =>
            Promise.resolve<ProjectSnapshot>({
              projectId: PROJECT_ID,
              items: [
                item(1, { values: { '0': options.findIndex((each) => each.id === optionId(3)) } }),
              ],
              links: [],
              linkedItems: [],
              fields: [{ id: fieldId(1), name: 'Aşama', kind: 'select', options: [...options] }],
            }),
          ),
        projectFields: () =>
          Promise.resolve({
            projectId: PROJECT_ID,
            fields: [{ id: fieldId(1), name: 'Aşama', kind: 'select', options: [...options] }],
          }),
        deleteFieldOption: (_workspace, _project, _field, option): Promise<void> => {
          calls.push(`delete ${option}`);
          options = options.filter((each) => each.id !== option);
          return Promise.resolve();
        },
        updateFieldOption: (
          _workspace,
          _project,
          _field,
          option,
          change,
        ): Promise<ProjectFieldOption> => {
          calls.push(`update ${option}`);
          if (!refused) {
            refused = true;
            return Promise.reject(new ApiError(500, 'INTERNAL', 'Down.'));
          }
          const was = options.find((each) => each.id === option);
          if (was === undefined)
            return Promise.reject(new ApiError(404, 'FIELD_OPTION_NOT_FOUND', 'Gone.'));
          const next = { ...was, ...change };
          options = options.map((each) => (each.id === option ? next : each));
          return Promise.resolve(next);
        },
      },
    };
  };

  const renameLastAndDropFirst = async (dialog: HTMLElement): Promise<void> => {
    await person().click(within(dialog).getByRole('button', { name: 'Remove “Teklif”' }));
    const last = within(dialog).getByDisplayValue('Teslim');
    await typeInto(last, 'Teslimat');
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
  };

  test('the use of an option is counted on the field as the re-read left it, so a used one still asks', async () => {
    const server = keeping();
    const world = await open({ over: server.over });
    const dialog = await openEditDialog(world, 'Aşama');
    await renameLastAndDropFirst(dialog);
    expect(server.calls).toEqual([`delete ${optionId(1)}`, `update ${optionId(3)}`]);
    // The first option is gone, so “Teslim” is now the second: the dialog's own list would count the item on “Sözleşme”.
    await person().click(within(dialog).getByRole('button', { name: 'Remove “Teslimat”' }));
    expect(within(dialog).getByText(/“Teslimat” is chosen on 1 item/)).toBeDefined();
  });

  test('is not saved again before the re-read is in: the screen and the retry start from what the server holds', async () => {
    const server = keeping();
    const world = await open({ over: server.over });
    const dialog = await openEditDialog(world, 'Aşama');
    const release = server.holdReads();
    await person().click(within(dialog).getByRole('button', { name: 'Remove “Teklif”' }));
    await typeInto(within(dialog).getByDisplayValue('Teslim'), 'Teslimat');
    const save = within(dialog).getByRole('button', { name: 'Save' });
    await person().click(save);
    await settle();
    // The refusal is not said yet, for the project is still being read again: a second press goes nowhere.
    await person().click(within(dialog).getByRole('button', { name: /Saving|Save/ }));
    await settle();
    expect(server.calls).toEqual([`delete ${optionId(1)}`, `update ${optionId(3)}`]);
    release();
    await settle();
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(server.calls).toEqual([
      `delete ${optionId(1)}`,
      `update ${optionId(3)}`,
      `update ${optionId(3)}`,
    ]);
  });

  test('saved again, it sends only what is left: the removal made is not made twice', async () => {
    const server = keeping();
    const world = await open({ over: server.over });
    const dialog = await openEditDialog(world, 'Aşama');
    await renameLastAndDropFirst(dialog);
    await person().click(within(dialog).getByRole('button', { name: 'Save' }));
    await settle();
    expect(server.calls).toEqual([
      `delete ${optionId(1)}`,
      `update ${optionId(3)}`,
      `update ${optionId(3)}`,
    ]);
    // What its own first half changed was no news to it.
    expect(within(dialog).queryByText(/Changed meanwhile/)).toBeNull();
    expect(world.view.queryByRole('dialog', { name: 'Edit field' })).toBeNull();
  });
});

describe('a make whose answer was lost', () => {
  test('is tried again under the same id, and the field it already made is not the name that blocks it', async () => {
    const fields: ProjectField[] = [];
    const ids: string[] = [];
    let lost = true;
    const world = await open({
      over: {
        projectSnapshot: () =>
          Promise.resolve<ProjectSnapshot>({
            projectId: PROJECT_ID,
            items: [...ITEMS],
            links: [],
            linkedItems: [],
            fields: [...fields],
          }),
        createField: (_workspace, _project, input): Promise<Made<ProjectField>> => {
          ids.push(input.id);
          if (!fields.some((field) => field.id === input.id))
            fields.push({ id: input.id, name: input.name, kind: 'text' });
          if (lost) {
            lost = false;
            return Promise.reject(new ApiError(500, 'INTERNAL', 'Down.'));
          }
          return Promise.resolve({
            answer: must(fields.find((field) => field.id === input.id)),
            made: false,
          });
        },
      },
    });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(fields).toHaveLength(1);
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(within(dialog).queryByText(/already has a/)).toBeNull();
    expect(ids).toHaveLength(2);
    expect(ids[1]).toBe(ids[0] ?? '');
    expect(world.view.queryByRole('dialog', { name: 'New field' })).toBeNull();
    expect(world.view.getByText('“Not” had been made already')).toBeDefined();
    expect(world.view.getByText('It is as you first asked.')).toBeDefined();
    expect((nameBox(await chooseKind(world, 'Text')) as HTMLInputElement).value).toBe('');
  });

  /** A server that makes the field each time it is not there yet, and whose first answer is lost. */
  const losing = (fields: ProjectField[]): Partial<Api> => {
    const { over } = serving(fields);
    let lost = false;
    return {
      ...over,
      createField: async (workspace, project, input): Promise<Made<ProjectField>> => {
        const there = fields.find((field) => field.id === input.id);
        if (there !== undefined) return { answer: there, made: false };
        const answer = await must(over.createField)(workspace, project, input);
        if (lost) return answer;
        lost = true;
        throw new ApiError(500, 'INTERNAL', 'Down.');
      },
    };
  };

  test('and what was written since is the next one’s: the field keeps its first name, and the draft the new one', async () => {
    const fields: ProjectField[] = [];
    const world = await open({ over: losing(fields) });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    await typeInto(nameBox(dialog), 'Açıklama');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(fields.map((field) => field.name)).toEqual(['Not']);
    expect(world.view.getByText('“Not” had been made already')).toBeDefined();
    expect(world.view.getByText(/What you changed since is kept in New field/)).toBeDefined();
    const next = await chooseKind(world, 'Text');
    expect((nameBox(next) as HTMLInputElement).value).toBe('Açıklama');
    await person().click(within(next).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(fields.map((field) => field.name)).toEqual(['Not', 'Açıklama']);
  });

  test('and an option named since is kept with it, under ids of their own', async () => {
    const fields: ProjectField[] = [];
    const world = await open({ over: losing(fields) });
    const dialog = await chooseKind(world, 'Select');
    await typeInto(nameBox(dialog), 'Bölge');
    await typeInto(within(dialog).getByRole('textbox', { name: 'Option 1 of 2' }), 'Doğu');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    await typeInto(within(dialog).getByRole('textbox', { name: 'Option 2 of 2' }), 'Batı');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await settle();
    expect(world.view.getByText(/What you changed since is kept in New field/)).toBeDefined();
    const next = await chooseKind(world, 'Select');
    expect((nameBox(next) as HTMLInputElement).value).toBe('');
    expect(within(next).getByDisplayValue('Batı')).toBeDefined();
  });

  test('a refusal that comes after the dialog was closed is said in a toast', async () => {
    let refuse: (error: Error) => void = () => undefined;
    const world = await open({
      over: {
        ...serving([]).over,
        createField: () =>
          new Promise<Made<ProjectField>>((_resolve, reject) => {
            refuse = reject;
          }),
      },
    });
    const dialog = await chooseKind(world, 'Text');
    await typeInto(nameBox(dialog), 'Not');
    await person().click(within(dialog).getByRole('button', { name: 'Add field' }));
    await person().click(within(dialog).getByRole('button', { name: 'Cancel' }));
    refuse(new ApiError(409, 'FIELDS_LIMIT', 'Full.'));
    await settle();
    expect(
      await world.view.findByText('A project holds at most 8 fields. Delete one first.'),
    ).toBeDefined();
  });
});

describe('a refusal that comes late', () => {
  test('is said in a toast even while another dialog is open, for it is not that one to say', async () => {
    let refuse: (error: Error) => void = () => undefined;
    const world = await open({
      over: {
        ...serving([]).over,
        createField: () =>
          new Promise<Made<ProjectField>>((_resolve, reject) => {
            refuse = reject;
          }),
      },
    });
    const first = await chooseKind(world, 'Text');
    await typeInto(nameBox(first), 'Not');
    await person().click(within(first).getByRole('button', { name: 'Add field' }));
    await person().click(within(first).getByRole('button', { name: 'Cancel' }));
    const second = await chooseKind(world, 'Checkbox');
    refuse(new ApiError(409, 'FIELDS_LIMIT', 'Full.'));
    await settle();
    expect(
      (await world.view.findAllByText('A project holds at most 8 fields. Delete one first.'))
        .length,
    ).toBeGreaterThan(0);
    expect(
      within(second).queryByText('A project holds at most 8 fields. Delete one first.'),
    ).toBeNull();
  });
});

describe('the delete confirmation', () => {
  test('gives the focus to the "+" when it is cancelled, for what opened it has gone from the page', async () => {
    const world = await open({ over: serving([STAGE_FIELD, NOTE_FIELD]).over });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const popover = await world.view.findByRole('dialog', { name: 'The List’s columns' });
    await person().click(within(popover).getByRole('button', { name: 'Options for Işık' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete field…' }));
    const confirm = await world.view.findByRole('dialog', { name: 'Delete “Işık”?' });
    await person().click(within(confirm).getByRole('button', { name: 'Cancel' }));
    await settle();
    expectFocusOn(must(addButton(world)));
  });
});
