import { describe, expect, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { mineOf } from './conflict';

const seen: SnapshotItem = {
  id: '0199155c-7201-7b7f-8c11-2a4d3f9e1b70',
  number: 14,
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
  commentCount: 4,
};

describe('Use mine', () => {
  test('sends back the values the person was looking at, for the fields another person changed', () => {
    expect(mineOf(seen, ['dueOn', 'assigneeId'])).toEqual({
      shown: { dueOn: '2026-11-18', assigneeId: seen.assigneeId },
      request: { dueOn: '2026-11-18', assigneeId: seen.assigneeId },
    });
  });

  test('a status goes back as the status, its category with it', () => {
    expect(mineOf(seen, ['statusId', 'state'])).toEqual({
      shown: { statusId: seen.statusId, state: 'open' },
      request: { status: seen.statusId },
    });
  });

  test('a cleared value goes back cleared, not left out', () => {
    expect(mineOf({ ...seen, dueOn: null }, ['dueOn'])).toEqual({
      shown: { dueOn: null },
      request: { dueOn: null },
    });
  });

  test('fields no request can set offer nothing to send back', () => {
    expect(mineOf(seen, ['startsOn', 'estimateMinutes', 'remainingMinutes'])).toBeNull();
  });
});
