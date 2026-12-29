/** The client of a project's item templates (D-516): its paths, methods and bodies, and its answers through the schema check of `http.ts`. */
import { describe, expect, test } from 'bun:test';
import type { ItemTemplate, ItemTemplates, MadeFromItemTemplate } from '@purlay/types';
import { IDS, WHEN } from '../../testing/fixtures';
import { createHttp } from '../http';
import { createItemTemplatesApi } from './projects-item-templates';

const PROJECT = IDS.deploys;
const summary = {
  id: IDS.api,
  name: 'Sürüm',
  contains: false,
  itemsUnder: 0,
  createdBy: IDS.me,
  createdAt: WHEN,
  updatedAt: WHEN,
};
const whole: ItemTemplate = {
  ...summary,
  left: [],
  definition: {
    v: 1,
    contains: false,
    items: [
      {
        key: 'n1',
        title: 'Sürüm çıkar',
        typeId: IDS.api,
        priority: 'high',
        body: '',
        bodyFormat: 'markdown',
        labelIds: [],
        fieldValues: {},
      },
    ],
  },
};
const list: ItemTemplates = { projectId: PROJECT, templates: [summary] };
const made: MadeFromItemTemplate = { items: [], left: [] };
const AT = `/api/workspaces/${IDS.workspace}/projects/${PROJECT}/item-templates`;

const harness = (
  answer: unknown,
): { api: ReturnType<typeof createItemTemplatesApi>; calls: unknown[] } => {
  const calls: unknown[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push([
      `${String(init.method)} ${url}`,
      typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    ]);
    return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
  }) as unknown as typeof fetch;
  return { api: createItemTemplatesApi(createHttp(fetchFn)), calls };
};

describe('the endpoints of item templates', () => {
  test('the list and one whole are read from the project', async () => {
    const lists = harness(list);
    expect(await lists.api.itemTemplates(IDS.workspace, PROJECT)).toEqual(list);
    expect(lists.calls).toEqual([[`GET ${AT}`, undefined]]);
    const one = harness(whole);
    expect(await one.api.itemTemplate(IDS.workspace, PROJECT, IDS.api)).toEqual(whole);
    expect(one.calls).toEqual([[`GET ${AT}/${IDS.api}`, undefined]]);
  });

  test('one is changed over what was read, all are put in order, and one is deleted', async () => {
    const written = harness(whole);
    const change = { name: 'Sürüm 2', expectedUpdatedAt: WHEN };
    expect(await written.api.updateItemTemplate(IDS.workspace, PROJECT, IDS.api, change)).toEqual(
      whole,
    );
    expect(written.calls).toEqual([[`PATCH ${AT}/${IDS.api}`, change]]);
    const ordered = harness(list);
    const order = { ids: [IDS.api] };
    expect(await ordered.api.reorderItemTemplates(IDS.workspace, PROJECT, order)).toEqual(list);
    expect(ordered.calls).toEqual([[`PUT ${AT}/order`, order]]);
    const deleted = harness(null);
    await deleted.api.deleteItemTemplate(IDS.workspace, PROJECT, IDS.api);
    expect(deleted.calls).toEqual([[`DELETE ${AT}/${IDS.api}`, undefined]]);
  });

  test('one is kept from an item, and its items are made, each under the id the client gives', async () => {
    const kept = harness(whole);
    const from = { id: IDS.api, name: 'Sürüm', fromItemId: IDS.me };
    expect(await kept.api.createItemTemplate(IDS.workspace, PROJECT, from)).toEqual(whole);
    expect(kept.calls).toEqual([[`POST ${AT}`, from]]);
    const used = harness(made);
    const use = { id: IDS.me, title: 'Sürüm 0.21' };
    expect(await used.api.makeFromItemTemplate(IDS.workspace, PROJECT, IDS.api, use)).toEqual(made);
    expect(used.calls).toEqual([[`POST ${AT}/${IDS.api}/items`, use]]);
  });
});
