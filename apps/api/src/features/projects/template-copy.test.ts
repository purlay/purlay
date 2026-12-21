import { describe, expect, test } from 'bun:test';
import { shippedTemplate } from './shipped-templates';
import { rowsFromTemplate, type CopiedDefinition } from './template-copy';

/** Ids in the order they are asked for, so a test can say which row got which. */
const counting = (): (() => string) => {
  let made = 0;
  return () => `id-${String(++made)}`;
};

const simpleList = (): CopiedDefinition => {
  const template = shippedTemplate('simple-list');
  if (template === undefined) throw new Error('Simple list is not shipped');
  return template.definition;
};

/** Two stages and a task in the first, in the shape a saved template has: plain words, offsets from the start. */
const STAGED: CopiedDefinition = {
  types: [
    { key: 'stage', name: 'Stage', glyph: 'stage', contains: true },
    { key: 'task', name: { en: 'Task', tr: 'Görev' }, glyph: 'task', contains: false },
  ],
  statuses: [
    { key: 'done', name: 'Done', category: 'done' },
    { key: 'todo', name: 'To do', category: 'open' },
  ],
  items: [
    { key: 'plan', typeKey: 'stage', title: { en: 'Plan', tr: 'Planlama' }, dueOffsetDays: 14 },
    { key: 'trial', typeKey: 'stage', title: 'Trial', dueOffsetDays: 70 },
    {
      key: 'brief',
      typeKey: 'task',
      title: 'Write the brief',
      body: 'One page.',
      parentKey: 'plan',
    },
  ],
};

/** STAGED with fields of four kinds (version 3, D-457 point 14): words in both forms, a number's look, options with and without a tone. */
const FIELDED: CopiedDefinition = {
  ...STAGED,
  fields: [
    { key: 'customer', name: { en: 'Customer', tr: 'Müşteri' }, kind: 'text' },
    {
      key: 'amount',
      name: 'Tutar',
      kind: 'number',
      number: { style: 'currency', currency: 'TRY', decimals: 2 },
    },
    {
      key: 'region',
      name: { en: 'Region', tr: 'İl' },
      kind: 'multi_select',
      options: [
        { name: 'IĞDIR', tone: 'amber' },
        { name: 'İzmir' },
        { name: 'Kırşehir', tone: 'teal' },
      ],
    },
    { key: 'legal', name: 'Hukuk onayı', kind: 'checkbox' },
  ],
};

describe('a template copied into a project', () => {
  test('Simple list in Turkish is Görev, Yapılacak and Bitti, in their order, with no items', () => {
    expect(rowsFromTemplate(simpleList(), null, 'tr', counting())).toEqual({
      types: [{ id: 'id-1', name: 'Görev', position: 0, glyph: 'task', contains: false }],
      statuses: [
        {
          id: 'id-2',
          name: 'Yapılacak',
          position: 0,
          category: 'open',
          tone: 'neutral',
          glyph: 'dashed',
        },
        { id: 'id-3', name: 'Bitti', position: 1, category: 'done', tone: 'green', glyph: 'check' },
      ],
      items: [],
      links: [],
      fields: [],
      options: [],
    });
  });

  test('Simple list in English is Task, To do and Done', () => {
    const rows = rowsFromTemplate(simpleList(), null, 'en', counting());
    expect(rows.types.map((type) => type.name)).toEqual(['Task']);
    expect(rows.statuses.map((status) => status.name)).toEqual(['To do', 'Done']);
  });

  test('offsets become the start plus that many days, across a month and a leap day', () => {
    const rows = rowsFromTemplate(STAGED, '2028-02-20', 'en', counting());
    expect(rows.items.map((item) => [item.title, item.dueOn])).toEqual([
      ['Plan', '2028-03-05'],
      ['Trial', '2028-04-30'],
      ['Write the brief', null],
    ]);
  });

  test('with no start, no item carries a date', () => {
    const rows = rowsFromTemplate(STAGED, null, 'tr', counting());
    expect(rows.items.map((item) => item.dueOn)).toEqual([null, null, null]);
    expect(rows.items[0]?.title).toBe('Planlama');
  });

  test('an item takes its type, its parent and the first open status by the new ids, and keeps its body', () => {
    const rows = rowsFromTemplate(STAGED, '2026-12-01', 'tr', counting());
    expect(rows.types.map((type) => [type.id, type.name])).toEqual([
      ['id-1', 'Stage'],
      ['id-2', 'Görev'],
    ]);
    expect(rows.items).toEqual([
      {
        id: 'id-5',
        typeId: 'id-1',
        statusId: 'id-4',
        parentId: null,
        depth: 1,
        rank: 'Kf',
        title: 'Planlama',
        body: '',
        startsOn: null,
        dueOn: '2026-12-15',
        estimateMinutes: null,
      },
      {
        id: 'id-6',
        typeId: 'id-1',
        statusId: 'id-4',
        parentId: null,
        depth: 1,
        rank: 'fK',
        title: 'Trial',
        body: '',
        startsOn: null,
        dueOn: '2027-02-09',
        estimateMinutes: null,
      },
      {
        id: 'id-7',
        typeId: 'id-2',
        statusId: 'id-4',
        parentId: 'id-5',
        depth: 2,
        rank: 'V',
        title: 'Write the brief',
        body: 'One page.',
        startsOn: null,
        dueOn: null,
        estimateMinutes: null,
      },
    ]);
  });

  test('each sibling set is ranked in the order the template lists it, sets apart (design §6.28)', () => {
    const rows = rowsFromTemplate(
      {
        ...STAGED,
        items: [
          ...STAGED.items,
          { key: 'scope', typeKey: 'task', title: 'Scope', parentKey: 'plan' },
          { key: 'pilot', typeKey: 'task', title: 'Pilot', parentKey: 'trial' },
        ],
      },
      null,
      'en',
      counting(),
    );
    expect(rows.items.map((item) => [item.title, item.rank])).toEqual([
      ['Plan', 'Kf'],
      ['Trial', 'fK'],
      ['Write the brief', 'Kf'],
      ['Scope', 'fK'],
      ['Pilot', 'V'],
    ]);
  });

  test('a definition that names a key it does not hold is a mistake in the definition, said as one', () => {
    const broken: CopiedDefinition = {
      ...STAGED,
      items: [{ key: 'lost', typeKey: 'milestone', title: 'Lost' }],
    };
    expect(() => rowsFromTemplate(broken, null, 'en', counting())).toThrow(
      'the template has no type milestone',
    );
    const orphan: CopiedDefinition = {
      ...STAGED,
      items: [{ key: 'lost', typeKey: 'task', title: 'Lost', parentKey: 'nowhere' }],
    };
    expect(() => rowsFromTemplate(orphan, null, 'en', counting())).toThrow(
      'the template has no item nowhere',
    );
    const closed: CopiedDefinition = {
      ...STAGED,
      statuses: [{ key: 'done', name: 'Done', category: 'done' }],
    };
    expect(() => rowsFromTemplate(closed, null, 'en', counting())).toThrow(
      'the template has no open status',
    );
  });

  test('version 2: three levels with their depths, a start and a due day from the start, and an estimate', () => {
    const deep: CopiedDefinition = {
      ...STAGED,
      items: [
        { key: 'plan', typeKey: 'stage', title: 'Plan', startOffsetDays: 0, dueOffsetDays: 14 },
        { key: 'brief', typeKey: 'task', title: 'Brief', parentKey: 'plan', estimateMinutes: 120 },
        {
          key: 'page',
          typeKey: 'task',
          title: 'Page',
          parentKey: 'brief',
          startOffsetDays: 2,
          dueOffsetDays: 3,
          estimateMinutes: 45,
        },
      ],
    };
    const rows = rowsFromTemplate(deep, '2026-11-29', 'en', counting());
    expect(
      rows.items.map((item) => [
        item.title,
        item.depth,
        item.parentId,
        item.startsOn,
        item.dueOn,
        item.estimateMinutes,
      ]),
    ).toEqual([
      ['Plan', 1, null, '2026-11-29', '2026-12-13', null],
      ['Brief', 2, 'id-5', null, null, 120],
      ['Page', 3, 'id-6', '2026-12-01', '2026-12-02', 45],
    ]);
    // A parent named after its child is still placed first: depths come from the parents, not the order.
    const reversed = rowsFromTemplate(
      { ...deep, items: [...deep.items].reverse() },
      null,
      'en',
      counting(),
    );
    expect(reversed.items.map((item) => [item.title, item.depth])).toEqual([
      ['Page', 3],
      ['Brief', 2],
      ['Plan', 1],
    ]);
  });

  test('links are copied between the new ids: a blocking one as it reads, a related pair the smaller id first (design §6.2)', () => {
    const linked: CopiedDefinition = {
      ...STAGED,
      links: [
        { kind: 'blocks', fromKey: 'trial', toKey: 'plan' },
        { kind: 'relates', fromKey: 'brief', toKey: 'trial' },
      ],
    };
    // Two types, two statuses, then Plan, Trial and Brief (id-5 to id-7), then the links.
    const rows = rowsFromTemplate(linked, null, 'en', counting());
    expect(rows.links).toEqual([
      { id: 'id-8', kind: 'blocks', sourceId: 'id-6', targetId: 'id-5' },
      // Brief is id-7 and Trial id-6: the pair is stored Trial first.
      { id: 'id-9', kind: 'relates', sourceId: 'id-6', targetId: 'id-7' },
    ]);
    expect(rowsFromTemplate(STAGED, null, 'en', counting()).links).toEqual([]);
  });

  test('version 3: the fields and their options in the template’s order, a number’s look and the tones kept, a tone not given neutral (D-457)', () => {
    // Two types, two statuses, three items (id-1 to id-7), then each field and its options in turn.
    expect(rowsFromTemplate(FIELDED, null, 'en', counting())).toMatchObject({
      fields: [
        { id: 'id-8', name: 'Customer', nameKey: 'customer', kind: 'text', position: 0 },
        {
          id: 'id-9',
          name: 'Tutar',
          nameKey: 'tutar',
          kind: 'number',
          number: { style: 'currency', currency: 'TRY', decimals: 2 },
          position: 1,
        },
        { id: 'id-10', name: 'Region', nameKey: 'region', kind: 'multi_select', position: 2 },
        { id: 'id-14', name: 'Hukuk onayı', nameKey: 'hukuk onayi', kind: 'checkbox', position: 3 },
      ],
      options: [
        {
          id: 'id-11',
          fieldId: 'id-10',
          kind: 'multi_select',
          name: 'IĞDIR',
          tone: 'amber',
          position: 0,
        },
        {
          id: 'id-12',
          fieldId: 'id-10',
          kind: 'multi_select',
          name: 'İzmir',
          tone: 'neutral',
          position: 1,
        },
        {
          id: 'id-13',
          fieldId: 'id-10',
          kind: 'multi_select',
          name: 'Kırşehir',
          tone: 'teal',
          position: 2,
        },
      ],
    });
    const rows = rowsFromTemplate(FIELDED, null, 'en', counting());
    // Only a number carries a look.
    expect(rows.fields.map((field) => field.number)).toEqual([
      undefined,
      { style: 'currency', currency: 'TRY', decimals: 2 },
      undefined,
      undefined,
    ]);
    // A copy is a project's shape, never a value: nothing else is made.
    expect(Object.keys(rows)).toEqual(['types', 'statuses', 'items', 'links', 'fields', 'options']);
  });

  test('a definition without fields still copies, and makes none', () => {
    const rows = rowsFromTemplate(STAGED, null, 'en', counting());
    expect(rows.items).toHaveLength(3);
    expect({ fields: rows.fields, options: rows.options }).toEqual({ fields: [], options: [] });
  });

  test('Turkish names are kept trimmed and keyed as the API keys them: İ, I and ı one letter (D-457 point 1)', () => {
    const rows = rowsFromTemplate(FIELDED, null, 'tr', counting());
    expect(rows.fields.map((field) => [field.name, field.nameKey])).toEqual([
      ['Müşteri', 'müşteri'],
      ['Tutar', 'tutar'],
      ['İl', 'il'],
      ['Hukuk onayı', 'hukuk onayi'],
    ]);
    expect(rows.options.map((option) => [option.name, option.nameKey])).toEqual([
      ['IĞDIR', 'iğdir'],
      ['İzmir', 'izmir'],
      ['Kırşehir', 'kirşehir'],
    ]);
    // A name's edges, a space or an invisible character, are not kept, as the API keeps none.
    const padded = rowsFromTemplate(
      { ...STAGED, fields: [{ key: 'note', name: ' Not\u200B ', kind: 'text' }] },
      null,
      'tr',
      counting(),
    );
    expect(padded.fields.map((field) => [field.name, field.nameKey])).toEqual([['Not', 'not']]);
  });

  test('a link naming a key it does not hold is a mistake in the definition, said as one', () => {
    const lost: CopiedDefinition = {
      ...STAGED,
      links: [{ kind: 'blocks', fromKey: 'plan', toKey: 'nowhere' }],
    };
    expect(() => rowsFromTemplate(lost, null, 'en', counting())).toThrow(
      'the template has no item nowhere',
    );
  });
});
