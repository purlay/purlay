/** The client of a project's items that repeat (D-521): its paths, methods and bodies, and the repeat an item says it belongs to. */
import { describe, expect, test } from 'bun:test';
import { aRepeat } from '../../features/projects/testing/item-repeats-server';
import { ITEMS, recordOf } from '../../features/projects/testing/project-world';
import { IDS, WHEN } from '../../testing/fixtures';
import { createHttp } from '../http';
import { createProjectsApi } from './projects';
import { createItemRepeatsApi, knownRule } from './projects-item-repeats';

const PROJECT = IDS.deploys;
const repeat = aRepeat();
const AT = `/api/workspaces/${IDS.workspace}/projects/${PROJECT}/item-repeats`;

const harness = (answer: unknown): { http: ReturnType<typeof createHttp>; calls: unknown[] } => {
  const calls: unknown[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push([
      `${String(init.method)} ${url}`,
      typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    ]);
    return Promise.resolve(new Response(JSON.stringify(answer), { status: 200 }));
  }) as unknown as typeof fetch;
  return { http: createHttp(fetchFn), calls };
};

describe('the endpoints of items that repeat', () => {
  test('one is read whole, set, changed over what was read, and deleted', async () => {
    const { http, calls } = harness(repeat);
    const api = createItemRepeatsApi(http);
    expect(await api.itemRepeat(IDS.workspace, PROJECT, repeat.id)).toEqual(repeat);
    const input = { id: repeat.id, fromItemId: IDS.api, rule: repeat.rule, endsOn: null };
    expect(await api.createItemRepeat(IDS.workspace, PROJECT, input)).toEqual(repeat);
    const change = { paused: true, expectedUpdatedAt: WHEN };
    expect(await api.updateItemRepeat(IDS.workspace, PROJECT, repeat.id, change)).toEqual(repeat);
    await api.deleteItemRepeat(IDS.workspace, PROJECT, repeat.id);
    expect(calls).toEqual([
      [`GET ${AT}/${repeat.id}`, undefined],
      [`POST ${AT}`, input],
      [`PATCH ${AT}/${repeat.id}`, change],
      [`DELETE ${AT}/${repeat.id}`, undefined],
    ]);
  });

  test('the project’s are read together, though one keeps a rhythm of a later release', async () => {
    const { definition, madeOn, ...listed } = repeat;
    expect([definition.v, madeOn]).toBeDefined();
    const answer = {
      projectId: PROJECT,
      repeats: [listed, { ...listed, id: IDS.api, rule: { unit: 'moon' } }],
    };
    const { http, calls } = harness(answer);
    const read = await createItemRepeatsApi(http).itemRepeats(IDS.workspace, PROJECT);
    expect(read.repeats.map(({ rule }) => knownRule(rule))).toEqual([repeat.rule, null]);
    expect(calls).toEqual([[`GET ${AT}`, undefined]]);
  });

  test('an item is read whatever its repeat’s rule, which is known or is not', async () => {
    const [first] = ITEMS;
    if (first === undefined) throw new Error('expected an item');
    const read = async (rule: unknown): Promise<unknown> => {
      const of = {
        id: repeat.id,
        projectId: PROJECT,
        occursOn: '2026-12-28',
        nextOn: null,
        pausedAt: null,
        setBy: null,
        rule,
      };
      const { http } = harness({ ...recordOf(first), repeat: of });
      const item = await createProjectsApi(http).workItem(IDS.workspace, first.id);
      return item.repeat === undefined ? undefined : knownRule(item.repeat.rule);
    };
    expect(await read({ unit: 'day', every: 2 })).toEqual({ unit: 'day', every: 2 });
    expect(await read({ unit: 'last-weekday', of: 'month' })).toBeNull();
  });
});
