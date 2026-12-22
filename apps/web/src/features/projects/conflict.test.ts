import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { conflictOf, courseOf, fieldsAsked, fieldsChanged, holdsAll } from './conflict';

const seen: SnapshotItem = {
  id: '0199155c-7201-7b7f-8c11-2a4d3f9e1b70',
  number: 14,
  rank: 'V',
  parentId: null,
  depth: 1,
  typeId: '0199155c-7202-7b7f-8c11-2a4d3f9e1b70',
  title: 'Tadilat firması seçimi',
  state: 'open',
  priority: 'high',
  statusId: '0199155c-7203-7b7f-8c11-2a4d3f9e1b70',
  assigneeId: '0199155c-7204-7b7f-8c11-2a4d3f9e1b70',
  startsOn: '2026-11-04',
  dueOn: '2026-11-18',
  estimateMinutes: 360,
  remainingMinutes: 90,
  completedAt: null,
  updatedAt: '2026-11-30T10:00:00.000Z',
  updatedBy: null,
  createdBy: null,
  commentCount: 4,
};

const DONE = '0199155c-7209-7b7f-8c11-2a4d3f9e1b70';

describe('what another person changed', () => {
  test('names each field whose value differs from the one shown, a status once with its category', () => {
    expect(
      fieldsChanged(seen, {
        ...seen,
        title: 'Tadilat firması seçildi',
        statusId: DONE,
        state: 'done',
        dueOn: null,
        estimateMinutes: 90,
        priority: 'urgent',
        updatedAt: '2026-11-30T10:05:00.000Z',
        commentCount: 5,
      }),
    ).toEqual(['title', 'statusId', 'dueOn', 'estimateMinutes', 'priority']);
  });

  test('a write that changed nothing shown names nothing', () => {
    expect(fieldsChanged(seen, { ...seen, updatedAt: '2026-11-30T10:05:00.000Z' })).toEqual([]);
  });
});

describe('what a change asks for', () => {
  test('names each field a request sets, by the field it shows in', () => {
    expect(
      fieldsAsked({
        title: 'x',
        status: DONE,
        assigneeId: null,
        dueOn: null,
        startsOn: '2026-11-05',
        estimateMinutes: 30,
        priority: 'low',
        parentId: null,
        expectedUpdatedAt: seen.updatedAt,
      }),
    ).toEqual([
      'title',
      'statusId',
      'assigneeId',
      'parentId',
      'startsOn',
      'dueOn',
      'estimateMinutes',
      'priority',
    ]);
  });
});

describe('a conflict', () => {
  test('a title both changed is theirs and the person’s: Use mine is offered for it', () => {
    expect(
      conflictOf(seen, { ...seen, title: 'Ayşe’s title', dueOn: '2026-11-20' }, { title: 'Mine' }),
    ).toEqual({ theirs: ['title', 'dueOn'], both: ['title'] });
  });

  test('a field only the other person changed is theirs alone: the person’s change does not touch it', () => {
    expect(conflictOf(seen, { ...seen, dueOn: '2026-11-20' }, { title: 'Mine' })).toEqual({
      theirs: ['dueOn'],
      both: [],
    });
  });
});

describe('what follows a refused stale change (spec §7)', () => {
  const ME = '0199155c-7210-7b7f-8c11-2a4d3f9e1b70';
  const JONAS = '0199155c-7211-7b7f-8c11-2a4d3f9e1b70';

  test('an item that already holds what was asked is saved: two people chose the same', () => {
    const current = { ...seen, priority: 'low' as const, updatedBy: JONAS };
    expect(holdsAll(current, { priority: 'low' })).toBe(true);
    expect(courseOf(current, { priority: 'low' }, ['priority'], ME)).toBe('held');
  });

  test('a status is held only with its category', () => {
    const current = { ...seen, statusId: DONE, state: 'done' as const };
    expect(holdsAll(current, { statusId: DONE, state: 'done' })).toBe(true);
    expect(holdsAll({ ...current, state: 'open' }, { statusId: DONE, state: 'done' })).toBe(false);
  });

  test('another person’s value in the field the change sets is the person’s to decide', () => {
    const current = { ...seen, priority: 'urgent' as const, updatedBy: JONAS };
    expect(courseOf(current, { priority: 'low' }, ['priority'], ME)).toBe('ask');
  });

  test('the viewer’s own write in that field is never somebody else’s: sent again', () => {
    const current = { ...seen, priority: 'urgent' as const, updatedBy: ME };
    expect(courseOf(current, { priority: 'low' }, ['priority'], ME)).toBe('resend');
  });

  test('another person’s write of other fields only is sent again over, as it always was', () => {
    const current = { ...seen, dueOn: '2026-11-20', updatedBy: JONAS };
    expect(courseOf(current, { priority: 'low' }, [], ME)).toBe('resend');
  });

  test('a writer nobody knows is another person', () => {
    const current = { ...seen, priority: 'urgent' as const, updatedBy: null };
    expect(courseOf(current, { priority: 'low' }, ['priority'], ME)).toBe('ask');
  });
});

describe('the labels an item wears (D-439)', () => {
  test('are changed when they differ in what they hold or in their order, not when only the list is another', () => {
    expect(fieldsChanged({ ...seen, labelRefs: [0, 1] }, { ...seen, labelRefs: [1, 0] })).toEqual([
      'labelRefs',
    ]);
    expect(fieldsChanged({ ...seen, labelRefs: [0, 1] }, { ...seen, labelRefs: [0, 1] })).toEqual(
      [],
    );
    expect(fieldsChanged(seen, { ...seen, labelRefs: [] })).toEqual([]);
    expect(fieldsChanged(seen, { ...seen, labelRefs: [2] })).toEqual(['labelRefs']);
  });

  test('are what a change of `labelIds` asks for, and both the person’s and theirs when both changed them', () => {
    expect(fieldsAsked({ labelIds: [] })).toEqual(['labelRefs']);
    expect(
      conflictOf({ ...seen, labelRefs: [0] }, { ...seen, labelRefs: [1] }, { labelIds: [] }),
    ).toEqual({ theirs: ['labelRefs'], both: ['labelRefs'] });
  });
});

describe('a project’s own fields, each a field of its own (D-457)', () => {
  const SEGMENT = '0199155c-7301-7b7f-8c11-2a4d3f9e1b70';
  const AMOUNT = '0199155c-7302-7b7f-8c11-2a4d3f9e1b70';
  const fielded = { ...seen, values: { '0': 1, '1': 96_000 } };

  test('another person’s value of one field is named by its place, never every value at once', () => {
    expect(fieldsChanged(fielded, { ...fielded, values: { '0': 2, '1': 96_000 } })).toEqual([
      'values.0',
    ]);
    expect(fieldsChanged(fielded, { ...fielded, values: { '1': 96_000 } })).toEqual(['values.0']);
  });

  test('a change asks only for the fields it shows', () => {
    expect(fieldsAsked({ fieldValues: { [AMOUNT]: 412_500 } }, { values: { '1': 412_500 } })).toEqual(
      ['values.1'],
    );
  });

  test('their change of one field while the person changed another is sent again, not asked', () => {
    const current = { ...fielded, values: { '0': 2, '1': 96_000 }, updatedBy: SEGMENT };
    const wanted = { values: { '1': 412_500 } };
    const { both } = conflictOf(fielded, current, { fieldValues: { [AMOUNT]: 412_500 } }, wanted);
    expect(both).toEqual([]);
    expect(courseOf(current, wanted, both, AMOUNT)).toBe('resend');
  });

  test('their change of the same field is the person’s to decide; their same value is held', () => {
    const current = { ...fielded, values: { '0': 1, '1': 50_000 }, updatedBy: SEGMENT };
    const wanted = { values: { '1': 412_500 } };
    const { both } = conflictOf(fielded, current, { fieldValues: { [AMOUNT]: 412_500 } }, wanted);
    expect(both).toEqual(['values.1']);
    expect(courseOf(current, wanted, both, AMOUNT)).toBe('ask');
    expect(holdsAll({ ...current, values: { '1': 412_500 } }, wanted)).toBe(true);
  });

  test('a value cleared is held by an item that holds none there', () => {
    expect(holdsAll({ ...seen, values: { '0': 1 } }, { values: { '1': null } })).toBe(true);
    expect(holdsAll(fielded, { values: { '1': null } })).toBe(false);
  });
});
