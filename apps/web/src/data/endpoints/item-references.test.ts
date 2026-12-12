/**
 * The resolve a reference chip asks (D-391, `API.md`): the workspace's path, the ids comma separated, the answer checked
 * against `ReferencedItems`, so a server that sends anything else fails here and not in a chip.
 */
import { describe, expect, test } from 'bun:test';
import type { ReferencedItem } from '@purlay/types';
import { ApiError } from '../errors';
import { createHttp } from '../http';
import { createItemReferencesApi, type ItemReferencesApi } from './item-references';

const WORKSPACE = '0199155c-8100-7b7f-8c11-2a4d3f9e1b70';
const A = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const B = '0199155c-8100-7b7f-8c11-2a4d3f9e1b72';

const item: ReferencedItem = {
  id: A,
  key: 'WEB-12',
  title: 'Giriş düzeltmesi',
  state: 'open',
  statusName: 'In progress',
  statusTone: 'blue',
  statusGlyph: 'half',
  assigneeId: null,
  dueOn: '2026-12-31',
  projectId: WORKSPACE,
  projectName: 'Web',
  archived: false,
};

const harness = (
  answer: unknown,
  status = 200,
): { readonly api: ItemReferencesApi; readonly urls: string[] } => {
  const urls: string[] = [];
  const fetchFn = ((url: string) => {
    urls.push(url);
    return Promise.resolve(new Response(JSON.stringify(answer), { status }));
  }) as unknown as typeof fetch;
  return { api: createItemReferencesApi(createHttp(fetchFn)), urls };
};

describe('the item references endpoint', () => {
  test('asks the workspace’s resolve for the ids, comma separated, and answers its items', async () => {
    const { api, urls } = harness({ data: [item] });
    expect(await api.referencedItems(WORKSPACE, [A, B])).toEqual([item]);
    expect(urls).toEqual([
      `/api/workspaces/${WORKSPACE}/work-item-references?ids=${encodeURIComponent(`${A},${B}`)}`,
    ]);
  });

  test('an answer that is not the contract’s shape is refused, not drawn', async () => {
    const { api } = harness({ data: [{ ...item, statusGlyph: 'star' }] });
    const failure = await api.referencedItems(WORKSPACE, [A]).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
  });

  test('a closed route is its own error, the code a chip reads to draw the label alone', async () => {
    const { api } = harness({ error: { code: 'ROUTE_NOT_FOUND', message: 'Not found.' } }, 404);
    const failure = await api.referencedItems(WORKSPACE, [A]).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
    expect((failure as ApiError).code).toBe('ROUTE_NOT_FOUND');
  });

  test('asks the picker’s search for the words typed, Turkish letters and all, and answers its items (D-393)', async () => {
    const { api, urls } = harness({ data: [item] });
    expect(await api.referenceCandidates(WORKSPACE, 'ödeme #1')).toEqual([item]);
    expect(urls).toEqual([
      `/api/workspaces/${WORKSPACE}/work-item-reference-candidates?q=%C3%B6deme+%231`,
    ]);
  });

  test('asks projects for an item’s mentions from a cursor and checks the answer, excerpt included (D-395)', async () => {
    const line = {
      source: 'comment' as const,
      item: { id: A, key: 'WEB-3', title: 'Kaynak' },
      commentId: B,
      referencedBy: null,
      referencedAt: '2026-12-10T10:00:00.000Z',
      excerpt: 'bkz. WEB-12',
    };
    const { api, urls } = harness({ data: [line], nextCursor: 'c1' });
    expect(await api.itemMentions(WORKSPACE, A, { cursor: 'abc', limit: 5 })).toEqual({
      data: [line],
      nextCursor: 'c1',
    });
    expect(urls).toEqual([
      `/api/workspaces/${WORKSPACE}/work-items/${A}/mentions?cursor=abc&limit=5`,
    ]);
    const old = harness({ data: [{ ...line, excerpt: undefined }], nextCursor: null });
    const failure = await old.api.itemMentions(WORKSPACE, A).catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(ApiError);
  });

  test('asks chat for the messages that refer to the item, before a message id (D-391)', async () => {
    const message = {
      messageId: B,
      parentId: null,
      channelId: A,
      channelName: 'web',
      sender: null,
      sentAt: '2026-12-10T10:00:00.000Z',
      content: 'bkz. WEB-12',
    };
    const { api, urls } = harness({ data: [message], nextCursor: null });
    expect(await api.recordMentions(WORKSPACE, A, { before: B, limit: 5 })).toEqual({
      data: [message],
      nextCursor: null,
    });
    expect(urls).toEqual([
      `/api/workspaces/${WORKSPACE}/record-mentions?module=projects&type=work_item&id=${A}&before=${B}&limit=5`,
    ]);
  });
});
