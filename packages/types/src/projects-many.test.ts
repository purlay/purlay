import { describe, expect, test } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import './formats';
import { MAX_FRAME_BYTES } from './events';
import { LABELS_PER_ITEM_MAX } from './projects';
import { FIELD_TEXT_MAX } from './projects-fields';
import {
  ChangeWorkItemsRequest,
  DeleteWorkItemsRequest,
  RestoreWorkItemsRequest,
  WORK_ITEMS_PER_REQUEST_MAX,
  WORK_ITEMS_PER_WRITE,
  WORK_ITEM_CHANGES_BODY_MAX_BYTES,
  writeCostOfItems,
} from './projects-many';

const idOf = (n: number): string => `0192d7a8-0000-7000-8000-${String(n).padStart(12, '0')}`;
const ID = idOf(1);
const ids = (count: number): string[] => Array.from({ length: count }, (_, at) => idOf(at));
const bytesOf = (body: unknown): number => new TextEncoder().encode(JSON.stringify(body)).length;
const change = (set: unknown): unknown => ({ changes: [{ itemId: ID, set }] });

describe('many work items in one request, on the wire (D-511)', () => {
  test('one to five hundred items, and a deletion names each once', () => {
    const { length: most } = ids(WORK_ITEMS_PER_REQUEST_MAX);
    expect(most).toBe(500);
    for (const [count, passes] of [
      [0, false],
      [1, true],
      [most, true],
      [most + 1, false],
    ] as const) {
      const named = ids(count);
      const set = { priority: 'high' };
      const changes = named.map((itemId) => ({ itemId, set }));
      const deletions = named.map((itemId) => ({ itemId, deletionId: ID }));
      expect(Value.Check(ChangeWorkItemsRequest, { changes })).toBe(passes);
      expect(Value.Check(DeleteWorkItemsRequest, { itemIds: named })).toBe(passes);
      expect(Value.Check(RestoreWorkItemsRequest, { deletions })).toBe(passes);
    }
    expect(Value.Check(DeleteWorkItemsRequest, { itemIds: [ID, ID] })).toBe(false);
  });

  test('a change sets at least one thing, and never what is one item’s own', () => {
    for (const set of [
      { state: 'done' },
      { assigneeId: null, dueOn: null, startsOn: null, parentId: null, after: null, labelIds: [] },
      { fieldValues: { [ID]: 'Öğle' } },
      { estimateMinutes: 5 },
      { estimateMinutes: null },
    ])
      expect(Value.Check(ChangeWorkItemsRequest, change(set))).toBe(true);
    for (const set of [
      {},
      { fieldValues: {} },

      { fieldValues: { name: 'a' } },
      { title: 'Başka' },
      { description: 'Başka' },
      { projectId: null },
      { typeId: ID },
      { estimateMinutes: -5 },
      { estimateMinutes: 1.5 },
      { override: { reason: 'öyle' } },
    ])
      expect(Value.Check(ChangeWorkItemsRequest, change(set))).toBe(false);
  });

  test('a write is paid for each twenty-five items begun, at least one and never more than the most costs', () => {
    expect(WORK_ITEMS_PER_WRITE).toBe(25);
    expect([0, 1, 25, 26, 500, 501, 1_000_000].map(writeCostOfItems)).toEqual([
      1, 1, 1, 2, 20, 20, 20,
    ]);
  });

  test('the most deletions and restorations fit a message’s body; the most changes, a line of text and ten labels each, their own', () => {
    const named = ids(WORK_ITEMS_PER_REQUEST_MAX);
    const deletions = named.map((itemId) => ({ itemId, deletionId: ID }));
    expect(bytesOf({ itemIds: named })).toBeLessThan(MAX_FRAME_BYTES);
    expect(bytesOf({ deletions })).toBeLessThan(MAX_FRAME_BYTES);
    const changes = named.map((itemId) => ({
      itemId,
      expectedUpdatedAt: '2026-12-28T12:00:00.000Z',
      set: {
        status: ID,
        priority: 'urgent',
        assigneeId: ID,
        startsOn: '2026-12-28',
        dueOn: '2026-12-29',
        labelIds: ids(10),
        fieldValues: { [ID]: 'x'.repeat(100) },
      },
    }));
    expect(LABELS_PER_ITEM_MAX).toBe(10);
    expect(FIELD_TEXT_MAX).toBeGreaterThan(100);
    expect(Value.Check(ChangeWorkItemsRequest, { changes })).toBe(true);
    expect(bytesOf({ changes })).toBeLessThan(WORK_ITEM_CHANGES_BODY_MAX_BYTES);
  });
});
