import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import {
  ITEM_TEMPLATE_DAYS_MAX,
  ITEM_TEMPLATE_DEFINITION_MAX_BYTES,
  ITEM_TEMPLATE_ITEMS_UNDER_MAX,
  ItemTemplateDefinition,
  itemTemplateDefinitionBytes,
  itemTemplateDefinitionFault,
  startsAfter,
  templateDayOffset,
  type ItemTemplateDefinitionFault,
  type ItemTemplateNode,
} from './projects-item-templates';

const ID = '01890a5d-ac96-774b-bcce-b302099a8057';

const node = (key: string, over: Partial<ItemTemplateNode> = {}): ItemTemplateNode => ({
  key,
  title: 'Sürüm çıkar',
  typeId: ID,
  priority: 'none',
  body: '',
  bodyFormat: 'markdown',
  labelIds: [],
  fieldValues: {},
  ...over,
});
const definition = (
  items: readonly ItemTemplateNode[],
  over: Partial<ItemTemplateDefinition> = {},
): ItemTemplateDefinition => ({ v: 1, contains: false, items: [...items], ...over });
const under = (count: number): ItemTemplateNode[] =>
  Array.from({ length: count }, (_, at) => node(`u${String(at)}`, { parentKey: 'a' }));
/** An id of the project's own fields, one for each `at`. */
const fieldId = (at: number): string => `01890a5d-ac96-774b-bcce-b3020000000${String(at)}`;

describe('an item template’s definition (D-516)', () => {
  test('takes an item with everything a template keeps, and one with nothing but what an item always has', () => {
    const whole = definition(
      [
        node('a', {
          statusId: ID,
          priority: 'high',
          estimateMinutes: 90,
          body: '- [ ] Notları yaz\n- [ ] Etiketi bas',
          labelIds: [ID],
          // A text, a number, a day ten days on, a tick, and two options, by their fields' ids.
          fieldValues: {
            [fieldId(0)]: 'İzmir',
            [fieldId(1)]: 12.5,
            [fieldId(2)]: 10,
            [fieldId(3)]: true,
            [fieldId(4)]: [ID],
          },
          assigneeId: ID,
          startOffsetDays: 0,
          dueOffsetDays: 10,
        }),
        node('b', { parentKey: 'a' }),
        node('c', { parentKey: 'b' }),
      ],
      { contains: true },
    );
    for (const taken of [whole, definition([node('a')])]) {
      expect(Value.Check(ItemTemplateDefinition, taken)).toBe(true);
      expect(itemTemplateDefinitionFault(taken)).toBeNull();
    }
  });

  test.each<[string, unknown]>([
    ['another version', { ...definition([node('a')]), v: 2 }],
    ['a clause it does not know', { ...definition([node('a')]), repeat: 'weekly' }],
    ['no item at all', definition([])],
    ['more items than one use makes', definition([node('a'), ...under(51)])],
    ['a comment on an item', definition([{ ...node('a'), comments: [] } as ItemTemplateNode])],
    ['an empty title', definition([node('a', { title: '' })])],
    ['a day before the one it is used on', definition([node('a', { dueOffsetDays: -1 })])],
    ['half a day', definition([node('a', { startOffsetDays: 0.5 })])],
    ['a day past every calendar', definition([node('a', { dueOffsetDays: 36_501 })])],
    ['a value with no field', definition([node('a', { fieldValues: { colour: 'red' } })])],
    [
      'a value cleared, where none is none',
      definition([node('a', { fieldValues: { [ID]: null } as never })]),
    ],
    ['a key with a space', definition([node('a b')])],
  ])('refuses %s', (_, refused) => {
    expect(Value.Check(ItemTemplateDefinition, refused)).toBe(false);
  });

  test('takes as many items and days as it says, and no more', () => {
    const most = definition([
      node('a', { dueOffsetDays: ITEM_TEMPLATE_DAYS_MAX }),
      ...under(ITEM_TEMPLATE_ITEMS_UNDER_MAX),
    ]);
    expect(most.items).toHaveLength(51);
    expect(Value.Check(ItemTemplateDefinition, most)).toBe(true);
    expect(itemTemplateDefinitionFault(most)).toBeNull();
  });

  test.each<[ItemTemplateDefinitionFault, readonly ItemTemplateNode[]]>([
    ['key-repeated', [node('a'), node('a', { parentKey: 'a' })]],
    ['first-under-another', [node('a', { parentKey: 'b' }), node('b')]],
    ['parent-unknown', [node('a'), node('b')]],
    ['parent-unknown', [node('a'), node('b', { parentKey: 'c' }), node('c', { parentKey: 'b' })]],
    ['parent-unknown', [node('a'), node('b', { parentKey: 'b' })]],
    [
      'too-deep',
      [
        node('a'),
        node('b', { parentKey: 'a' }),
        node('c', { parentKey: 'b' }),
        node('d', { parentKey: 'c' }),
      ],
    ],
    ['start-after-due', [node('a', { startOffsetDays: 3, dueOffsetDays: 2 })]],
    [
      'too-many-values',
      [
        node('a', {
          fieldValues: Object.fromEntries(
            Array.from({ length: 9 }, (_, at) => [fieldId(at), true as const]),
          ),
        }),
      ],
    ],
  ])('says %s of a definition whose shape is right', (fault, items) => {
    expect(Value.Check(ItemTemplateDefinition, definition(items))).toBe(true);
    expect(itemTemplateDefinitionFault(definition(items))).toBe(fault);
  });

  test('is held to its size in octets, not in letters', () => {
    // Every letter of the filling is two octets.
    const filled = (letters: number): ItemTemplateDefinition =>
      definition([
        node('a', { body: 'ş'.repeat(10_000) }),
        node('b', { parentKey: 'a', body: 'ş'.repeat(10_000) }),
        node('c', { parentKey: 'a', body: 'ş'.repeat(letters) }),
      ]);
    const room = ITEM_TEMPLATE_DEFINITION_MAX_BYTES - itemTemplateDefinitionBytes(filled(0));
    const most = filled(Math.floor(room / 2));
    expect(ITEM_TEMPLATE_DEFINITION_MAX_BYTES - itemTemplateDefinitionBytes(most)).toBeLessThan(2);
    expect(itemTemplateDefinitionFault(most)).toBeNull();
    const more = filled(Math.floor(room / 2) + 1);
    expect(Value.Check(ItemTemplateDefinition, more)).toBe(true);
    expect(itemTemplateDefinitionFault(more)).toBe('too-large');
  });
});

describe('a day as a template keeps it', () => {
  test('is counted from the first day; one before it, past the furthest, or none is not kept', () => {
    expect(templateDayOffset('2026-12-30', '2026-12-30')).toBe(0);
    expect(templateDayOffset('2026-12-30', '2027-01-02')).toBe(3);
    expect(templateDayOffset('2026-12-30', '2026-12-29')).toBeUndefined();
    // The furthest day named is a hundred years on.
    expect(templateDayOffset('1900-01-01', '1999-12-08')).toBe(ITEM_TEMPLATE_DAYS_MAX);
    expect(templateDayOffset('1900-01-01', '1999-12-09')).toBeUndefined();
    expect(templateDayOffset('2026-12-30', null)).toBeUndefined();
  });
});

describe('a start after its due day', () => {
  test('is one only where both are given and the start is later, days and offsets alike', () => {
    expect(startsAfter('2027-01-02', '2027-01-01')).toBe(true);
    expect(startsAfter('2027-01-01', '2027-01-01')).toBe(false);
    expect(startsAfter(2, 1)).toBe(true);
    expect(startsAfter(0, 0)).toBe(false);
    expect(startsAfter(null, '2027-01-01')).toBe(false);
    expect(startsAfter(3, undefined)).toBe(false);
  });
});
