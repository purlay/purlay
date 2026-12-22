import { describe, expect, test } from 'bun:test';
import type { ProjectField, SnapshotItem } from '@purlay/types';
import {
  createRequestOf,
  draftOf,
  editStepsOf,
  emptyDraft,
  keptOptions,
  movedOption,
  nameProblemOf,
  optionProblemsOf,
  optionUsage,
  placedOption,
  placeOfField,
  valuesInField,
  type DraftOption,
} from './field-rules';

const FIELD_ID = '0197a2c0-0000-7000-8000-000000000001';
const idOf = (n: number): string =>
  `0197a2c0-0000-7000-8000-0000000001${String(n).padStart(2, '0')}`;
const option = (n: number, name: string, tone: DraftOption['tone'] = 'blue'): DraftOption => ({
  id: idOf(n),
  name,
  tone,
});

const stage: ProjectField = {
  id: FIELD_ID,
  name: 'Aşama',
  kind: 'select',
  options: [option(1, 'Teklif'), option(2, 'Sözleşme', 'green'), option(3, 'Teslim', 'amber')],
};
const originalOf = (field: ProjectField): ReadonlySet<string> =>
  new Set('options' in field ? field.options.map((each) => each.id) : []);

describe('a field’s name (D-457)', () => {
  test('is refused when empty, however much space or invisible text it holds', () => {
    expect(nameProblemOf('', [])).toEqual({ kind: 'empty' });
    expect(nameProblemOf('  \u200B ', [])).toEqual({ kind: 'empty' });
  });

  test('is refused when another field holds it by the one folding of names: case, İ, I and ı are one letter', () => {
    expect(nameProblemOf('ışık', ['IŞIK'])).toEqual({ kind: 'taken', by: 'IŞIK' });
    expect(nameProblemOf('İSTANBUL', ['istanbul'])).toEqual({ kind: 'taken', by: 'istanbul' });
    expect(nameProblemOf('istanbul', ['Istanbul'])).toEqual({ kind: 'taken', by: 'Istanbul' });
    expect(nameProblemOf('  Ek\u200Bip ', ['Ekip'])).toEqual({ kind: 'taken', by: 'Ekip' });
  });

  test('is kept when no other field holds it', () => {
    expect(nameProblemOf('Bütçe', ['Aşama', 'Bütçesi'])).toBeNull();
  });

  test('is refused when it folds longer than the tables keep', () => {
    // NFKC spells U+FDFA out as eighteen characters: forty of them fold to 720.
    expect(nameProblemOf('\uFDFA'.repeat(40), [])).toEqual({ kind: 'unfit' });
  });
});

describe('a choice’s options (D-457)', () => {
  const original = originalOf(stage);

  test('a repeated name is refused on the later option, by the same folding', () => {
    const options = [option(1, 'Teklif'), option(2, 'TEKLİF'), option(3, 'Teslim')];
    expect(optionProblemsOf(options, original)).toEqual([null, 'repeated', null]);
  });

  test('an option that had a name may not be emptied: that would delete it unasked', () => {
    expect(optionProblemsOf([option(1, ' ')], original)).toEqual(['empty']);
  });

  test('a new option never named is no problem and is dropped on save', () => {
    const options = [option(1, 'Teklif'), option(9, '')];
    expect(optionProblemsOf(options, original)).toEqual([null, null]);
    expect(keptOptions(options, original).map((each) => each.id)).toEqual([idOf(1)]);
  });

  test('a new option named is kept', () => {
    expect(keptOptions([option(9, 'Yeni')], original)).toHaveLength(1);
  });
});

describe('the options’ order by the keys (Alt+↑, Alt+↓)', () => {
  const options = [option(1, 'a'), option(2, 'b'), option(3, 'c')];

  test('one place up or down', () => {
    expect(movedOption(options, 1, -1).map((each) => each.name)).toEqual(['b', 'a', 'c']);
    expect(movedOption(options, 1, 1).map((each) => each.name)).toEqual(['a', 'c', 'b']);
  });

  test('the first does not move up and the last does not move down: the list is the same one', () => {
    expect(movedOption(options, 0, -1)).toBe(options);
    expect(movedOption(options, 2, 1)).toBe(options);
  });
});

describe('the options’ order by dragging', () => {
  const options = [option(1, 'a'), option(2, 'b'), option(3, 'c')];

  test('the dragged option takes the place of the one it is dropped on, either way', () => {
    expect(placedOption(options, idOf(1), idOf(3)).map((each) => each.name)).toEqual([
      'b',
      'c',
      'a',
    ]);
    expect(placedOption(options, idOf(3), idOf(1)).map((each) => each.name)).toEqual([
      'c',
      'a',
      'b',
    ]);
  });

  test('a drop on itself, or of or on an option not in the list, leaves the same list', () => {
    expect(placedOption(options, idOf(2), idOf(2))).toBe(options);
    expect(placedOption(options, idOf(9), idOf(1))).toBe(options);
    expect(placedOption(options, idOf(1), idOf(9))).toBe(options);
  });
});

describe('making a field', () => {
  let made = 0;
  const makeId = (): string => idOf(++made);

  test('a choice starts with two options to name, each with its own id', () => {
    const draft = emptyDraft('select', makeId);
    expect(draft.options).toHaveLength(2);
    expect(draft.options[0]?.id).not.toBe(draft.options[1]?.id);
  });

  test('a number starts as a currency in lira with no decimals; the other kinds carry neither', () => {
    expect(emptyDraft('number', makeId).number).toEqual({
      style: 'currency',
      currency: 'TRY',
      decimals: 0,
    });
    expect(emptyDraft('text', makeId).options).toEqual([]);
  });

  test('the request carries the name as the server keeps it, a number’s look, and only the options named', () => {
    const select = { ...emptyDraft('select', makeId), name: '  Aşama ' };
    const first = select.options[0]!;
    const named = {
      ...select,
      options: [{ ...first, name: ' Teklif ' }, ...select.options.slice(1)],
    };
    expect(createRequestOf(FIELD_ID, named, new Set())).toEqual({
      id: FIELD_ID,
      name: 'Aşama',
      kind: 'select',
      options: [{ id: first.id, name: 'Teklif', tone: 'blue' }],
    });
    expect(
      createRequestOf(FIELD_ID, { ...emptyDraft('number', makeId), name: 'Bedel' }, new Set()),
    ).toEqual({
      id: FIELD_ID,
      name: 'Bedel',
      kind: 'number',
      number: { style: 'currency', currency: 'TRY', decimals: 0 },
    });
    expect(
      createRequestOf(FIELD_ID, { ...emptyDraft('text', makeId), name: 'Not' }, new Set()),
    ).toEqual({
      id: FIELD_ID,
      name: 'Not',
      kind: 'text',
    });
  });
});

describe('editing a field sends only what changed, in an order the server takes', () => {
  const original = originalOf(stage);

  test('an untouched dialog sends nothing', () => {
    expect(editStepsOf(stage, draftOf(stage), original)).toEqual([]);
  });

  test('a rename, a recolour and a removal: the removal first, so its name is free again', () => {
    const draft = draftOf(stage);
    const steps = editStepsOf(
      stage,
      {
        ...draft,
        name: 'Safha',
        options: [
          { ...option(1, 'Teklif'), tone: 'red' },
          { ...option(3, 'Teslim', 'amber'), name: 'Kapanış' },
        ],
      },
      original,
    );
    expect(steps).toEqual([
      { step: 'deleteOption', optionId: idOf(2) },
      { step: 'updateField', change: { name: 'Safha' } },
      { step: 'updateOption', optionId: idOf(1), change: { tone: 'red' } },
      { step: 'updateOption', optionId: idOf(3), change: { name: 'Kapanış' } },
    ]);
  });

  test('a new option is created after the others and the order is sent only when it differs', () => {
    const draft = draftOf(stage);
    const added = option(9, 'Yeni', 'violet');
    expect(editStepsOf(stage, { ...draft, options: [...draft.options, added] }, original)).toEqual([
      { step: 'createOption', option: { id: idOf(9), name: 'Yeni', tone: 'violet' } },
    ]);
    const first = draft.options[0]!;
    expect(editStepsOf(stage, { ...draft, options: [added, ...draft.options] }, original)).toEqual([
      { step: 'createOption', option: { id: idOf(9), name: 'Yeni', tone: 'violet' } },
      { step: 'reorderOptions', ids: [idOf(9), first.id, idOf(2), idOf(3)] },
    ]);
  });

  test('moving an option alone sends the whole order', () => {
    const draft = draftOf(stage);
    expect(
      editStepsOf(stage, { ...draft, options: movedOption(draft.options, 2, -1) }, original),
    ).toEqual([{ step: 'reorderOptions', ids: [idOf(1), idOf(3), idOf(2)] }]);
  });

  test('an option removed and one made in the same save need no order when the rest stays in place', () => {
    const draft = draftOf(stage);
    const steps = editStepsOf(
      stage,
      { ...draft, options: [option(1, 'Teklif'), option(3, 'Teslim', 'amber'), option(9, 'Yeni')] },
      original,
    );
    expect(steps.map((each) => each.step)).toEqual(['deleteOption', 'createOption']);
  });

  test('an option somebody else removed while the dialog was open is not made again under its id', () => {
    const draft = draftOf(stage);
    const meanwhile: ProjectField = {
      ...stage,
      options: ('options' in stage ? stage.options : []).filter((each) => each.id !== idOf(2)),
    };
    // The person still sees it, and renames another option: nothing brings “Sözleşme” back.
    const renamed = draft.options.map((each) =>
      each.id === idOf(1) ? { ...each, name: 'Teklif 2' } : each,
    );
    expect(editStepsOf(meanwhile, { ...draft, options: renamed }, original)).toEqual([
      { step: 'updateOption', optionId: idOf(1), change: { name: 'Teklif 2' } },
    ]);
  });

  test('an option this dialog made before a save was refused, then took out again, is removed on the next save', () => {
    const draft = draftOf(stage);
    const madeBefore: ProjectField = {
      ...stage,
      options: [...('options' in stage ? stage.options : []), option(8, 'Yarım')],
    };
    const made = new Set([idOf(8)]);
    expect(editStepsOf(madeBefore, draft, original, made)).toEqual([
      { step: 'deleteOption', optionId: idOf(8) },
    ]);
    // Without that knowledge it is somebody else's, and stays.
    expect(editStepsOf(madeBefore, draft, original)).toEqual([]);
  });

  test('an option somebody made while the dialog was open is kept, never removed by this save', () => {
    const draft = draftOf(stage);
    const meanwhile: ProjectField = {
      ...stage,
      options: [...('options' in stage ? stage.options : []), option(7, 'Sonradan')],
    };
    const steps = editStepsOf(
      meanwhile,
      { ...draft, options: draft.options.slice(0, 2) },
      original,
    );
    expect(steps).toEqual([{ step: 'deleteOption', optionId: idOf(3) }]);
    expect(editStepsOf(meanwhile, draft, original)).toEqual([]);
  });

  test('a number’s new look is sent and a look it already has is not', () => {
    const price: ProjectField = {
      id: FIELD_ID,
      name: 'Bedel',
      kind: 'number',
      number: { style: 'currency', currency: 'TRY', decimals: 0 },
    };
    const draft = draftOf(price);
    expect(editStepsOf(price, draft, new Set())).toEqual([]);
    expect(
      editStepsOf(
        price,
        { ...draft, number: { style: 'currency', currency: 'EUR', decimals: 0 } },
        new Set(),
      ),
    ).toEqual([
      {
        step: 'updateField',
        change: { number: { style: 'currency', currency: 'EUR', decimals: 0 } },
      },
    ]);
  });
});

describe('what a delete takes from the items', () => {
  const items = [
    { id: 'a', values: { '0': 0, '1': 'x' } },
    { id: 'b', values: { '0': [0, 2] } },
    { id: 'c', values: { '1': 'y' } },
    { id: 'd' },
  ] as unknown as readonly SnapshotItem[];
  const fields: readonly ProjectField[] = [stage, { id: idOf(50), name: 'Not', kind: 'text' }];

  test('a field’s values are counted by its place among the project’s fields', () => {
    expect(placeOfField(fields, idOf(50))).toBe(1);
    expect(placeOfField(fields, 'none')).toBe(-1);
    expect(valuesInField(items, 0)).toBe(2);
    expect(valuesInField(items, 1)).toBe(2);
    expect(valuesInField(items, 5)).toBe(0);
  });

  test('an option is counted wherever a select holds it or a multi-select ticks it', () => {
    expect(optionUsage(items, 0, stage)).toEqual({ [idOf(1)]: 2, [idOf(3)]: 1 });
    expect(optionUsage(items, 1, fields[1]!)).toEqual({});
  });
});
