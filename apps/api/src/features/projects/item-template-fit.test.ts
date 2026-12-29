/** A template's definition read against its project as it stands (D-516): what is gone is left out and counted, by kind. */
import { describe, expect, test } from 'bun:test';
import type { ItemTemplateDefinition, ItemTemplateNode } from '@purlay/types';
import { fitTemplate, peopleNamedInTemplate, type TemplateGround } from './item-template-fit';

const id = (at: number): string => `0197a000-0000-7000-8000-${String(at).padStart(12, '0')}`;
const EPIC = id(1);
const TASK = id(2);
const BUG = id(3);
const OPEN = id(11);
const DONE = id(12);
const LABEL = id(21);
const WORDS = id(31);
const DAY = id(32);
const CHOICE = id(33);
const CHOICES = id(34);
const PERSON = id(35);
const RED = id(41);
const BLUE = id(42);
const ADA = id(51);
const GONE = id(99);

const ground: TemplateGround = {
  types: [
    { id: EPIC, contains: true },
    { id: TASK, contains: false },
    { id: BUG, contains: false },
  ],
  statuses: [
    { id: OPEN, category: 'open' },
    { id: DONE, category: 'done' },
  ],
  labels: new Set([LABEL]),
  fields: new Map([
    [WORDS, { kind: 'text', options: new Set<string>() }],
    [DAY, { kind: 'date', options: new Set<string>() }],
    [CHOICE, { kind: 'select', options: new Set([RED, BLUE]) }],
    [CHOICES, { kind: 'multi_select', options: new Set([RED, BLUE]) }],
    [PERSON, { kind: 'person', options: new Set<string>() }],
  ]),
  people: new Set([ADA]),
};

const node = (given: Partial<ItemTemplateNode> = {}): ItemTemplateNode => ({
  key: 'a',
  title: 'Sürüm çıkar',
  typeId: BUG,
  priority: 'none',
  body: '',
  bodyFormat: 'markdown',
  labelIds: [],
  fieldValues: {},
  ...given,
});

const definition = (
  items: readonly ItemTemplateNode[],
  contains = false,
): ItemTemplateDefinition => ({ v: 1, contains, items: [...items] });

describe('fitTemplate', () => {
  test('what the project still has is kept as it was given, and nothing is said to be left', () => {
    const whole = definition(
      [
        node({ typeId: EPIC, statusId: OPEN, assigneeId: ADA, labelIds: [LABEL] }),
        node({
          key: 'b',
          parentKey: 'a',
          startOffsetDays: 0,
          dueOffsetDays: 3,
          fieldValues: {
            [WORDS]: 'İğne ıhlamur',
            [DAY]: 0,
            [CHOICE]: RED,
            [CHOICES]: [RED, BLUE],
            [PERSON]: ADA,
          },
        }),
      ],
      true,
    );
    expect(fitTemplate(whole, ground)).toEqual({
      definition: whole,
      left: [],
      untyped: false,
      misfit: false,
    });
  });

  test('a type that is gone is the first of the same kind, and the item under another never holds others', () => {
    const fitted = fitTemplate(
      definition([node({ typeId: GONE }), node({ key: 'b', parentKey: 'a', typeId: EPIC })], true),
      ground,
    );
    expect(fitted.definition.items.map((item) => item.typeId)).toEqual([EPIC, TASK]);
    expect(fitted.left).toEqual([{ kind: 'type', count: 2 }]);
    expect(fitted.untyped).toBe(false);
  });

  test('a project with no type of the kind is said, and none of another kind is put there', () => {
    const plain = { ...ground, types: ground.types.filter((type) => !type.contains) };
    const fitted = fitTemplate(definition([node({ typeId: EPIC })], true), plain);
    expect(fitted.untyped).toBe(true);
    expect(fitted.definition.items[0]?.typeId).toBe(EPIC);
  });

  test('a status that is gone, or is done now, is left to the project', () => {
    for (const statusId of [GONE, DONE]) {
      const fitted = fitTemplate(definition([node({ statusId })]), ground);
      expect(fitted.definition.items[0]).toEqual(node());
      expect(fitted.left).toEqual([{ kind: 'status', count: 1 }]);
    }
  });

  test('labels, fields, options and people that are gone are dropped, each counted by its kind', () => {
    const fitted = fitTemplate(
      definition([
        node({
          assigneeId: GONE,
          labelIds: [GONE, LABEL],
          fieldValues: { [GONE]: 'x', [CHOICE]: GONE, [CHOICES]: [GONE, BLUE], [PERSON]: GONE },
        }),
      ]),
      ground,
    );
    expect(fitted.definition.items[0]).toEqual(
      node({ labelIds: [LABEL], fieldValues: { [CHOICES]: [BLUE] } }),
    );
    expect(fitted.left).toEqual([
      { kind: 'label', count: 1 },
      { kind: 'field', count: 1 },
      { kind: 'option', count: 2 },
      { kind: 'person', count: 2 },
    ]);
  });

  test('a multi-select left with no option is no value', () => {
    const fitted = fitTemplate(definition([node({ fieldValues: { [CHOICES]: [GONE] } })]), ground);
    expect(fitted.definition.items[0]?.fieldValues).toEqual({});
  });

  test('a value that is none of its field’s kind is a misfit: a day is a whole number of days, never a date', () => {
    for (const fieldValues of [
      { [DAY]: '2026-12-29' },
      { [DAY]: -1 },
      { [DAY]: 1.5 },
      { [DAY]: 36_501 },
      { [WORDS]: 4 },
    ])
      expect(fitTemplate(definition([node({ fieldValues })]), ground).misfit).toBe(true);
  });
});

test('the people a definition names are its assignees and its person fields’, each once, and no other value', () => {
  const named = definition([
    node({ assigneeId: ADA, fieldValues: { [PERSON]: GONE, [WORDS]: BLUE } }),
    node({ key: 'b', parentKey: 'a', fieldValues: { [PERSON]: ADA } }),
  ]);
  expect(peopleNamedInTemplate(named, ground.fields)).toEqual([ADA, GONE]);
});
