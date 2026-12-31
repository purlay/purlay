import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from './projects';
import {
  comparePlaces,
  fieldGroupKeyOf,
  fieldIdOfRef,
  fieldOfRef,
  fieldRules,
  fieldSortReader,
  fieldValuesAlike,
  fieldsMatcher,
  fittedClause,
  groupsByKind,
} from './projects-field-views';
import type { ProjectField } from './projects-fields';
import { filterClauses } from './projects-filter';
import {
  buildTree,
  compareBy,
  groupItems,
  groupReader,
  itemOrder,
  updateTree,
  type GroupingOptions,
  type ItemGroup,
  type SortContext,
  type TreeGrouping,
  type TreeSort,
} from './projects-tree';
import type { FieldClause, FieldRef } from './projects-views';

/** The items grouped as a List does it: one reader of the grouping, one order of the items. */
const groupedAs = (
  items: readonly SnapshotItem[],
  grouping: TreeGrouping,
  options: SortContext & Omit<GroupingOptions, 'byId'> & { readonly sort: TreeSort },
): ItemGroup[] =>
  groupItems(
    items,
    groupReader(grouping, { ...options, byId: new Map(items.map((one) => [one.id, one])) }),
    itemOrder(items, options.sort, options),
  );

const uuid = (n: number): string => `00000000-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ref = (n: number): FieldRef => `f:${uuid(n)}`;

const OPTION = { low: uuid(901), mid: uuid(902), high: uuid(903) };
const PERSON = {
  ayse: uuid(801),
  ilker: uuid(802),
  irmak: uuid(803),
  left: uuid(898),
  gone: uuid(899),
};

/** The project's eight fields, one of each kind but `url`, in its order: an item's values are keyed by these places. */
const FIELDS: readonly ProjectField[] = [
  { id: uuid(101), name: 'Müşteri', kind: 'text' },
  { id: uuid(102), name: 'Bedel', kind: 'number', number: { style: 'plain', decimals: 0 } },
  { id: uuid(103), name: 'Denetim', kind: 'date' },
  {
    id: uuid(104),
    name: 'Segment',
    kind: 'select',
    options: [
      { id: OPTION.low, name: 'Düşük', tone: 'neutral' },
      { id: OPTION.mid, name: 'Orta', tone: 'amber' },
      { id: OPTION.high, name: 'Yüksek', tone: 'red' },
    ],
  },
  {
    id: uuid(105),
    name: 'Birimler',
    kind: 'multi_select',
    options: [
      { id: OPTION.low, name: 'Satış', tone: 'blue' },
      { id: OPTION.mid, name: 'Hukuk', tone: 'green' },
      { id: OPTION.high, name: 'Depo', tone: 'violet' },
    ],
  },
  { id: uuid(106), name: 'Onaylayan', kind: 'person' },
  { id: uuid(107), name: 'Hukuk onayı', kind: 'checkbox' },
  { id: uuid(108), name: 'E-posta', kind: 'email' },
];
const TEXT = ref(101);
const NUMBER = ref(102);
const DATE = ref(103);
const SELECT = ref(104);
const MULTI = ref(105);
const PERSON_FIELD = ref(106);
const CHECKBOX = ref(107);
const EMAIL = ref(108);
const GONE = ref(199);

const NAMES = new Map([
  [PERSON.ayse, 'Ayşe'],
  [PERSON.ilker, 'İlker'],
  [PERSON.irmak, 'Irmak'],
]);
const turkish: SortContext = {
  compareTitles: new Intl.Collator('tr').compare,
  nameOf: (id) => NAMES.get(id),
  fields: FIELDS,
};

const item = (n: number, values?: SnapshotItem['values']): SnapshotItem => ({
  id: uuid(n),
  rank: 'V',
  number: n,
  priority: 'none',
  commentCount: 0,
  parentId: null,
  depth: 1,
  typeId: 'type-task',
  title: `Item ${String(n)}`,
  state: 'open',
  statusId: 'status-to-do',
  assigneeId: null,
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  updatedAt: '2026-11-30T09:00:00.000Z',
  updatedBy: null,
  createdBy: null,
  ...(values === undefined ? {} : { values }),
});

const numbersOf = (items: readonly SnapshotItem[]): number[] => items.map((one) => one.number);
const sorted = (items: readonly SnapshotItem[], sort: TreeSort): number[] =>
  numbersOf(items.toSorted(compareBy(sort, turkish)));

describe('a sort by a project’s field', () => {
  test('a text in Turkish order: ı before i, İ with i, I with ı; empty last both ways', () => {
    const items = [
      item(1, { '0': 'iğne' }),
      item(2),
      item(3, { '0': 'Irmak' }),
      item(4, { '0': 'İzmir' }),
      item(5, { '0': 'ılık' }),
      item(6, { '0': 'Çanta' }),
    ];
    // Ç, then ı and I (ılık before Irmak by their second letters), then i and İ: ç after c, ı before i, as Turkish reads them.
    expect(sorted(items, [{ key: TEXT, dir: 'asc' }])).toEqual([6, 5, 3, 1, 4, 2]);
    expect(sorted(items, [{ key: TEXT, dir: 'desc' }])).toEqual([4, 1, 3, 5, 6, 2]);
  });

  test('a number by value, a day by date, an e-mail by text; every empty value last in both directions', () => {
    const items = [item(1, { '1': 1250.5 }), item(2), item(3, { '1': -4 }), item(4, { '1': 0 })];
    expect(sorted(items, [{ key: NUMBER, dir: 'asc' }])).toEqual([3, 4, 1, 2]);
    expect(sorted(items, [{ key: NUMBER, dir: 'desc' }])).toEqual([1, 4, 3, 2]);
    const days = [item(1, { '2': '2026-12-31' }), item(2), item(3, { '2': '2026-01-02' })];
    expect(sorted(days, [{ key: DATE, dir: 'asc' }])).toEqual([3, 1, 2]);
    expect(sorted(days, [{ key: DATE, dir: 'desc' }])).toEqual([1, 3, 2]);
    const mails = [
      item(1),
      item(2, { '7': 'zeynep@ornek.com' }),
      item(3, { '7': 'ali@ornek.com' }),
    ];
    expect(sorted(mails, [{ key: EMAIL, dir: 'asc' }])).toEqual([3, 2, 1]);
    expect(sorted(mails, [{ key: EMAIL, dir: 'desc' }])).toEqual([2, 3, 1]);
  });

  test('a select in its options’ order, a place the options no longer hold read as empty', () => {
    const items = [
      item(1, { '3': 2 }),
      item(2, { '3': 0 }),
      item(3),
      item(4, { '3': 7 }),
      item(5, { '3': 1 }),
    ];
    expect(sorted(items, [{ key: SELECT, dir: 'asc' }])).toEqual([2, 5, 1, 3, 4]);
    expect(sorted(items, [{ key: SELECT, dir: 'desc' }])).toEqual([1, 5, 2, 3, 4]);
  });

  test('a multi-select by its options in the field’s order, one by one, a shorter list first', () => {
    const items = [
      item(1, { '4': [2, 0] }),
      item(2, { '4': [0] }),
      item(3),
      item(4, { '4': [1] }),
      item(5, { '4': [9] }),
    ];
    // 1 holds [0, 2] in the field's order: after [0], before [1]. 5's only option is gone: empty.
    expect(sorted(items, [{ key: MULTI, dir: 'asc' }])).toEqual([2, 1, 4, 3, 5]);
    expect(sorted(items, [{ key: MULTI, dir: 'desc' }])).toEqual([4, 1, 2, 3, 5]);
    expect(comparePlaces([0, 2], [0])).toBeGreaterThan(0);
    expect(comparePlaces([0], [0])).toBe(0);
  });

  test('a person by name in Turkish order, then each who has left, then nobody, both ways', () => {
    const items = [
      item(1),
      item(2, { '5': PERSON.ilker }),
      item(3, { '5': PERSON.left }),
      item(4, { '5': PERSON.gone }),
      item(5, { '5': PERSON.irmak }),
      item(6, { '5': PERSON.left }),
      item(7),
      item(8, { '5': PERSON.ayse }),
    ];
    expect(sorted(items, [{ key: PERSON_FIELD, dir: 'asc' }])).toEqual([8, 5, 2, 3, 6, 4, 1, 7]);
    expect(sorted(items, [{ key: PERSON_FIELD, dir: 'desc' }])).toEqual([2, 5, 8, 3, 6, 4, 1, 7]);
  });

  test('a person’s sort and grouping read one who has left alike: the sorted rows run group by group', () => {
    const items = [
      item(1),
      item(2, { '5': PERSON.gone }),
      item(3, { '5': PERSON.ayse }),
      item(4, { '5': PERSON.left }),
      item(5, { '5': PERSON.gone }),
    ];
    const sort: TreeSort = [{ key: PERSON_FIELD, dir: 'asc' }];
    const groups = groupedAs(items, PERSON_FIELD, {
      ...turkish,
      sort,
      order: [PERSON.ayse, PERSON.irmak, PERSON.ilker],
      isStage: () => false,
      today: '2026-12-30',
    });
    expect(groups.map((group) => group.key)).toEqual([PERSON.ayse, PERSON.left, PERSON.gone, null]);
    expect(sorted(items, sort)).toEqual(groups.flatMap((group) => numbersOf(group.items)));
  });

  test('a next key orders the items of one who has left among themselves', () => {
    const items = [
      item(1, { '1': 5, '5': PERSON.left }),
      item(2, { '1': 9, '5': PERSON.left }),
      item(3, { '1': 7 }),
    ];
    expect(
      sorted(items, [
        { key: PERSON_FIELD, dir: 'asc' },
        { key: NUMBER, dir: 'desc' },
      ]),
    ).toEqual([2, 1, 3]);
  });

  test('a checkbox is never empty: unticked before ticked ascending, after it descending', () => {
    const items = [item(1, { '6': true }), item(2), item(3, { '6': true })];
    expect(sorted(items, [{ key: CHECKBOX, dir: 'asc' }])).toEqual([2, 1, 3]);
    expect(sorted(items, [{ key: CHECKBOX, dir: 'desc' }])).toEqual([1, 3, 2]);
  });

  test('a field since deleted orders nothing: the next link, then the numbering decide', () => {
    const items = [item(3, { '1': 1 }), item(1, { '1': 2 }), item(2, { '1': 1 })];
    expect(sorted(items, [{ key: GONE, dir: 'asc' }])).toEqual([1, 2, 3]);
    expect(
      sorted(items, [
        { key: GONE, dir: 'asc' },
        { key: NUMBER, dir: 'desc' },
      ]),
    ).toEqual([1, 2, 3]);
    expect(
      numbersOf(
        items.toSorted(
          compareBy([{ key: NUMBER, dir: 'asc' }], { compareTitles: turkish.compareTitles }),
        ),
      ),
    ).toEqual([1, 2, 3]);
    expect(fieldSortReader(FIELDS, GONE)).toBeNull();
  });

  test('a multi-select’s places are sorted once an item, not once a comparison', () => {
    const reader = fieldSortReader(FIELDS, MULTI);
    if (reader?.by !== 'places') throw new Error('a multi-select is read by its places');
    const one = item(1, { '4': [2, 0] });
    const first = reader.read(one);
    expect(first).toEqual([0, 2]);
    expect(reader.read(one)).toBe(first);
  });

  test('a cell’s change under a sort by a field puts the row where its new value goes (the tree is not kept)', () => {
    const items = [item(1, { '1': 10 }), item(2, { '1': 20 }), item(3, { '1': 30 })];
    const sort: TreeSort = [{ key: NUMBER, dir: 'asc' }];
    const tree = buildTree(items, sort, turkish);
    const changed = item(1, { '1': 40 });
    const next = [changed, items[1] ?? changed, items[2] ?? changed];
    const after = updateTree({ items, tree }, next, sort, turkish, [
      { was: items[0] ?? changed, now: changed },
    ]);
    expect(numbersOf(after.roots)).toEqual([2, 3, 1]);
    // A change of nothing the sort reads keeps the tree's lists.
    const renamed = { ...changed, title: 'Başka' };
    const kept = updateTree(
      { items: next, tree: after },
      [renamed, ...next.slice(1)],
      sort,
      turkish,
    );
    expect(numbersOf(kept.roots)).toEqual([2, 3, 1]);
    expect(kept.roots[2]).toBe(renamed);
  });

  test('values alike: the same object, the same keys and values, a multi-select’s places in the same order', () => {
    expect(fieldValuesAlike(item(1), item(1))).toBe(true);
    expect(fieldValuesAlike(item(1, { '4': [0, 1] }), item(1, { '4': [0, 1] }))).toBe(true);
    expect(fieldValuesAlike(item(1, { '4': [0, 1] }), item(1, { '4': [1, 0] }))).toBe(false);
    expect(fieldValuesAlike(item(1, { '4': [0, 1] }), item(1, { '4': [0] }))).toBe(false);
    expect(fieldValuesAlike(item(1, { '0': 'a' }), item(1))).toBe(false);
    expect(fieldValuesAlike(item(1, { '0': 'a' }), item(1, { '1': 'a' }))).toBe(false);
  });
});

describe('a grouping by a project’s field', () => {
  const grouped = (
    items: readonly SnapshotItem[],
    grouping: FieldRef,
    order: readonly string[] = [],
  ): [string | null, number[]][] =>
    groupedAs(items, grouping, {
      ...turkish,
      sort: [],
      order,
      isStage: () => false,
      today: '2026-12-22',
    }).map((group) => [group.key, numbersOf(group.items)]);

  test('a select by its option’s id in the options’ order, the items with none last', () => {
    const items = [
      item(1, { '3': 2 }),
      item(2),
      item(3, { '3': 0 }),
      item(4, { '3': 2 }),
      item(5, { '3': 9 }),
    ];
    const order = [OPTION.low, OPTION.mid, OPTION.high];
    expect(grouped(items, SELECT, order)).toEqual([
      [OPTION.low, [3]],
      [OPTION.high, [1, 4]],
      [null, [2, 5]],
    ]);
  });

  test('a person by id, a checkbox by yes and no, nobody grouped by a kind it does not group by', () => {
    const people = [item(1, { '5': PERSON.ayse }), item(2), item(3, { '5': PERSON.ayse })];
    expect(grouped(people, PERSON_FIELD, [PERSON.ayse])).toEqual([
      [PERSON.ayse, [1, 3]],
      [null, [2]],
    ]);
    const boxes = [item(1, { '6': true }), item(2)];
    expect(grouped(boxes, CHECKBOX, ['yes', 'no'])).toEqual([
      ['yes', [1]],
      ['no', [2]],
    ]);
    expect(grouped([item(1, { '1': 3 })], NUMBER)).toEqual([[null, [1]]]);
    expect(grouped([item(1, { '1': 3 })], GONE)).toEqual([[null, [1]]]);
    expect(fieldGroupKeyOf(FIELDS, MULTI)(item(1, { '4': [0] }))).toBeNull();
  });

  test('only a select, a person and a checkbox are grouped by (the owner’s decision)', () => {
    expect(FIELDS.filter((field) => groupsByKind(field.kind)).map((field) => field.kind)).toEqual([
      'select',
      'person',
      'checkbox',
    ]);
  });

  test('a reference names its field by its id', () => {
    expect(fieldIdOfRef(SELECT)).toBe(uuid(104));
    expect(fieldOfRef(FIELDS, SELECT)?.name).toBe('Segment');
    expect(fieldOfRef(FIELDS, GONE)).toBeUndefined();
  });
});

describe('a filter on a project’s fields', () => {
  const TODAY = '2026-12-22';
  const kept = (clauses: readonly FieldClause[], items: readonly SnapshotItem[]): number[] => {
    const matches = fieldsMatcher(clauses, FIELDS, TODAY);
    return numbersOf(matches === null ? items : items.filter(matches));
  };
  const SELECTS = [
    item(1, { '3': 0 }),
    item(2, { '3': 1 }),
    item(3),
    item(4, { '3': 2 }),
    item(5, { '3': 8 }),
  ];

  test('a select’s options any of, “Boş” beside them, a place gone read as empty', () => {
    expect(kept([{ field: uuid(104), options: [OPTION.low, OPTION.high] }], SELECTS)).toEqual([
      1, 4,
    ]);
    expect(kept([{ field: uuid(104), options: [OPTION.mid, null] }], SELECTS)).toEqual([2, 3, 5]);
  });

  test('Empty and Filled read a choice as its cell does: a place the options no longer hold is empty', () => {
    expect(kept([{ field: uuid(104), empty: true }], SELECTS)).toEqual([3, 5]);
    expect(kept([{ field: uuid(104), empty: false }], SELECTS)).toEqual([1, 2, 4]);
    const items = [item(1, { '4': [0, 7] }), item(2, { '4': [7] }), item(3, { '4': [] }), item(4)];
    expect(kept([{ field: uuid(105), empty: true }], items)).toEqual([2, 3, 4]);
    expect(kept([{ field: uuid(105), empty: false }], items)).toEqual([1]);
  });

  test('a multi-select ticking any of the options, or none for “Boş”', () => {
    const items = [item(1, { '4': [0, 2] }), item(2, { '4': [1] }), item(3), item(4, { '4': [7] })];
    expect(kept([{ field: uuid(105), options: [OPTION.high] }], items)).toEqual([1]);
    expect(kept([{ field: uuid(105), options: [null] }], items)).toEqual([3, 4]);
  });

  test('a person any of, “Kimse” for none; a checkbox yes or no; a text filled or empty', () => {
    const items = [
      item(1, { '5': PERSON.ayse, '6': true, '0': 'Acme' }),
      item(2, { '5': PERSON.gone }),
      item(3),
    ];
    expect(kept([{ field: uuid(106), people: [PERSON.ayse, null] }], items)).toEqual([1, 3]);
    expect(kept([{ field: uuid(106), people: [PERSON.gone] }], items)).toEqual([2]);
    expect(kept([{ field: uuid(107), ticked: true }], items)).toEqual([1]);
    expect(kept([{ field: uuid(107), ticked: false }], items)).toEqual([2, 3]);
    expect(kept([{ field: uuid(101), empty: false }], items)).toEqual([1]);
    expect(kept([{ field: uuid(101), empty: true }], items)).toEqual([2, 3]);
  });

  test('a number within its bounds, both kept; an empty value is in no range', () => {
    const items = [item(1, { '1': 5 }), item(2, { '1': 10 }), item(3, { '1': 15 }), item(4)];
    expect(kept([{ field: uuid(102), atLeast: 10 }], items)).toEqual([2, 3]);
    expect(kept([{ field: uuid(102), atMost: 10 }], items)).toEqual([1, 2]);
    expect(kept([{ field: uuid(102), atLeast: 10, atMost: 10 }], items)).toEqual([2]);
  });

  test('a day by quick ranges on today, “Boş” beside them: the week runs Monday to Sunday', () => {
    const items = [
      item(1, { '2': '2026-12-21' }), // Monday of this week, before today
      item(2, { '2': '2026-12-27' }), // Sunday of this week
      item(3, { '2': '2026-12-28' }), // next Monday, still December
      item(4, { '2': '2027-01-02' }),
      item(5),
      item(6, { '2': '2026-11-30' }),
    ];
    expect(kept([{ field: uuid(103), dates: ['past'] }], items)).toEqual([1, 6]);
    expect(kept([{ field: uuid(103), dates: ['this_week'] }], items)).toEqual([1, 2]);
    expect(kept([{ field: uuid(103), dates: ['this_month'] }], items)).toEqual([1, 2, 3]);
    expect(kept([{ field: uuid(103), dates: ['this_week', null] }], items)).toEqual([1, 2, 5]);
  });

  test('today alone, and next week from its Monday to its Sunday, over the turn of the year (D-542)', () => {
    const days = ['2026-12-22', '2026-12-27', '2026-12-28', '2027-01-03', '2027-01-04'];
    const items = days.map((day, at) => item(at + 1, { '2': day }));
    expect(kept([{ field: uuid(103), dates: ['today'] }], items)).toEqual([1]);
    expect(kept([{ field: uuid(103), dates: ['next_week'] }], items)).toEqual([3, 4]);
  });

  test('sections at once; a clause on a deleted field or of another kind keeps every item; none at all is no matcher', () => {
    const items = [item(1, { '3': 0, '6': true }), item(2, { '3': 0 }), item(3, { '6': true })];
    expect(
      kept(
        [
          { field: uuid(104), options: [OPTION.low] },
          { field: uuid(107), ticked: true },
        ],
        items,
      ),
    ).toEqual([1]);
    expect(kept([{ field: uuid(199), ticked: true }], items)).toEqual([1, 2, 3]);
    expect(kept([{ field: uuid(104), ticked: true }], items)).toEqual([1, 2, 3]);
    expect(fieldsMatcher([], FIELDS, TODAY)).toBeNull();
    for (const wrong of [
      { field: uuid(101), options: [OPTION.low] },
      { field: uuid(101), people: [PERSON.ayse] },
      { field: uuid(101), dates: ['past'] },
      { field: uuid(101), atLeast: 1 },
    ] as const)
      expect(fieldsMatcher([wrong], FIELDS, TODAY)).toBeNull();
  });

  test('the badge counts every rule: each option, person and range, a choice, a bound', () => {
    const clauses: FieldClause[] = [
      { field: uuid(104), options: [OPTION.low, null] },
      { field: uuid(106), people: [PERSON.ayse] },
      { field: uuid(103), dates: ['past', 'this_week'] },
      { field: uuid(107), ticked: false },
      { field: uuid(101), empty: true },
      { field: uuid(102), atLeast: 1, atMost: 3 },
      { field: uuid(108), atMost: 3 },
    ];
    expect(fieldRules(clauses)).toBe(2 + 1 + 2 + 1 + 1 + 2 + 1);
    expect(filterClauses({ hideFinished: true, fields: clauses.slice(0, 1) })).toBe(3);
  });

  test('a clause fitted to its field as it is now: an option gone taken off, the wrong kind or a field gone left out', () => {
    const gone = uuid(950);
    expect(fittedClause({ field: uuid(104), options: [OPTION.low, gone, null] }, FIELDS)).toEqual({
      field: uuid(104),
      options: [OPTION.low, null],
    });
    const whole: FieldClause = { field: uuid(104), options: [OPTION.low] };
    expect(fittedClause(whole, FIELDS)).toBe(whole);
    expect(fittedClause({ field: uuid(104), options: [gone] }, FIELDS)).toBeNull();
    expect(fittedClause({ field: uuid(199), empty: true }, FIELDS)).toBeNull();
    const fits: FieldClause[] = [
      { field: uuid(106), people: [PERSON.gone] },
      { field: uuid(107), ticked: true },
      { field: uuid(103), empty: false },
      { field: uuid(103), dates: ['past'] },
      { field: uuid(102), atLeast: 1 },
    ];
    for (const clause of fits) expect(fittedClause(clause, FIELDS)).toBe(clause);
    const misfits: FieldClause[] = [
      { field: uuid(101), options: [OPTION.low] },
      { field: uuid(101), people: [PERSON.ayse] },
      { field: uuid(101), ticked: true },
      { field: uuid(101), dates: ['past'] },
      { field: uuid(101), atLeast: 1 },
    ];
    for (const clause of misfits) expect(fittedClause(clause, FIELDS)).toBeNull();
  });
});
