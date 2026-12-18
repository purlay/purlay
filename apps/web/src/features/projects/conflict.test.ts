import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { conflictOf, fieldsAsked, fieldsChanged } from './conflict';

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
