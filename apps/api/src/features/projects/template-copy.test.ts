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

describe('a template copied into a project', () => {
  test('Simple list in Turkish is Görev, Yapılacak and Bitti, in their order, with no items', () => {
    expect(rowsFromTemplate(simpleList(), null, 'tr', counting())).toEqual({
      types: [{ id: 'id-1', name: 'Görev', position: 0, glyph: 'task', contains: false }],
      statuses: [
        { id: 'id-2', name: 'Yapılacak', position: 0, category: 'open' },
        { id: 'id-3', name: 'Bitti', position: 1, category: 'done' },
      ],
      items: [],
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
        title: 'Planlama',
        body: '',
        dueOn: '2026-12-15',
      },
      {
        id: 'id-6',
        typeId: 'id-1',
        statusId: 'id-4',
        parentId: null,
        title: 'Trial',
        body: '',
        dueOn: '2027-02-09',
      },
      {
        id: 'id-7',
        typeId: 'id-2',
        statusId: 'id-4',
        parentId: 'id-5',
        title: 'Write the brief',
        body: 'One page.',
        dueOn: null,
      },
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
});
