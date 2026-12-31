/** The client of the list over every project (D-550) and of the workspace's saved views (D-547): paths, methods and bodies. */
import { describe, expect, test } from 'bun:test';
import type { WorkspaceView } from '@purlay/types';
import { IDS, WHEN } from '../../testing/fixtures';
import { createHttp } from '../http';
import { createAllItemsApi } from './projects-all-items';

const AT = `/api/workspaces/${IDS.workspace}`;
const VIEW: WorkspaceView = {
  id: IDS.deploys,
  name: 'Acil',
  kind: 'list',
  visibility: 'shared',
  createdBy: IDS.me,
  position: 1,
  definition: { v: 1 },
  createdAt: WHEN,
  updatedAt: WHEN,
};

const harness = (): { api: ReturnType<typeof createAllItemsApi>; calls: unknown[] } => {
  const calls: unknown[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    const method = String(init.method);
    calls.push([
      `${method} ${url}`,
      typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    ]);
    const isOneView = method === 'POST' || method === 'PATCH';
    const answer = url.includes('/all-items')
      ? { data: [], nextCursor: null, blocked: {} }
      : isOneView
        ? VIEW
        : { views: [VIEW] };
    return Promise.resolve(
      url.endsWith(VIEW.id) && method === 'DELETE'
        ? new Response(null, { status: 204 })
        : new Response(JSON.stringify(answer), { status: 200 }),
    );
  }) as unknown as typeof fetch;
  return { api: createAllItemsApi(createHttp(fetchFn)), calls };
};

describe('the endpoints of the list over every project', () => {
  test('a page is asked for by filter, order and cursor', async () => {
    const { api, calls } = harness();
    await api.allItems(IDS.workspace, { sort: 'due', after: 'next', limit: 100 });
    expect(calls).toEqual([[`GET ${AT}/all-items?sort=due&after=next&limit=100`, undefined]]);
  });

  test('the views are read, made, changed, ordered, shared, made personal and deleted', async () => {
    const { api, calls } = harness();
    const made = {
      id: VIEW.id,
      name: 'Acil',
      kind: 'list' as const,
      visibility: 'personal' as const,
      definition: { v: 1 as const },
    };
    const change = { name: 'Yeni', expectedUpdatedAt: WHEN };
    const order = { visibility: 'shared' as const, ids: [VIEW.id] };
    expect(await api.workspaceViews(IDS.workspace)).toEqual({ views: [VIEW] });
    expect(await api.createWorkspaceView(IDS.workspace, made)).toEqual(VIEW);
    await api.updateWorkspaceView(IDS.workspace, VIEW.id, change);
    await api.reorderWorkspaceViews(IDS.workspace, order);
    await api.shareWorkspaceView(IDS.workspace, VIEW.id, true);
    await api.shareWorkspaceView(IDS.workspace, VIEW.id, false);
    await api.deleteWorkspaceView(IDS.workspace, VIEW.id);
    const one = `${AT}/item-views/${VIEW.id}`;
    expect(calls).toEqual([
      [`GET ${AT}/item-views`, undefined],
      [`POST ${AT}/item-views`, made],
      [`PATCH ${one}`, change],
      [`PUT ${AT}/item-views/order`, order],
      [`PUT ${one}/shared`, undefined],
      [`DELETE ${one}/shared`, undefined],
      [`DELETE ${one}`, undefined],
    ]);
  });
});
