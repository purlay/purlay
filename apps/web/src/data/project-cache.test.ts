/**
 * How much of a project a change of its fields reads again, and in what order the answers may land (D-514): the definitions
 * alone, never over a later answer, a save of the person's own or a read of the items on its way.
 */
import { describe, expect, test } from 'bun:test';
import { QueryObserver, type QueryClient } from '@tanstack/react-query';
import type { ProjectField, ProjectFields } from '@purlay/types';
import { createQueryClient } from '../app/query-client';
import { keys } from './keys';
import { keepDefinitions, projectChanged, savingItems } from './project-cache';

const WS = '0199155c-9400-7b7f-8c11-2a4d3f9e1b01';
const PROJECT = '0199155c-9400-7b7f-8c11-2a4d3f9e1b02';

const field = (name: string): ProjectField => ({ name }) as unknown as ProjectField;

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

interface Told {
  readonly client: QueryClient;
  readonly asked: readonly { readonly answer: (name: string) => void; readonly fail: () => void }[];
  readonly put: readonly string[];
  readonly answerItems: () => Promise<void>;
  readonly itemReads: () => number;
  readonly told: () => void;
  readonly stop: () => void;
}

const aProject = async (): Promise<Told> => {
  const client = createQueryClient({ retries: 0 });
  const items: (() => void)[] = [];
  let itemReads = 0;
  const stop = new QueryObserver(client, {
    queryKey: keys.projectSnapshot(WS, PROJECT),
    queryFn: (): Promise<object> => {
      itemReads += 1;
      return new Promise<object>((resolve) => {
        items.push(() => {
          resolve({ read: itemReads });
        });
      });
    },
  }).subscribe(() => undefined);
  const asked: { answer: (name: string) => void; fail: () => void }[] = [];
  const put: string[] = [];
  keepDefinitions(client, {
    read: () =>
      new Promise<ProjectFields>((resolve, reject) => {
        asked.push({
          answer: (name) => {
            resolve({ projectId: PROJECT, fields: [field(name)] });
          },
          fail: () => {
            reject(new Error('unanswered'));
          },
        });
      }),
    put: (_workspace, _project, fields) => {
      put.push(fields.map((each) => each.name).join());
    },
    random: () => 0,
  });
  const answerItems = async (): Promise<void> => {
    await flush();
    for (const answer of items.splice(0)) answer();
    await flush();
  };
  await answerItems();
  itemReads = 0;
  return {
    client,
    asked,
    put,
    answerItems,
    itemReads: (): number => itemReads,
    told: (): void => {
      projectChanged(client, WS, PROJECT, 'fields');
    },
    stop: (): void => {
      stop();
      client.clear();
    },
  };
};

describe('a change of a project’s fields (D-514)', () => {
  test('reads the definitions alone, and no item', async () => {
    const project = await aProject();
    project.told();
    await flush();
    project.asked[0]?.answer('Müşteri');
    await flush();
    expect(project.put).toEqual(['Müşteri']);
    expect(project.itemReads()).toBe(0);
    project.stop();
  });

  test('never puts an earlier answer over a later one', async () => {
    const project = await aProject();
    project.told();
    await flush();
    project.told();
    await flush();
    project.asked[1]?.answer('later');
    await flush();
    project.asked[0]?.answer('earlier');
    await flush();
    expect(project.put).toEqual(['later']);
    project.stop();
  });

  test('waits for the person’s own save, and is read once after it', async () => {
    const project = await aProject();
    const saved = savingItems(project.client, WS, PROJECT);
    project.told();
    project.told();
    await flush();
    expect(project.asked).toHaveLength(0);
    saved();
    await flush();
    expect(project.asked).toHaveLength(1);
    project.stop();
  });

  test('does not put an answer under a save begun since it was asked', async () => {
    const project = await aProject();
    project.told();
    await flush();
    const saved = savingItems(project.client, WS, PROJECT);
    project.asked[0]?.answer('held back');
    await flush();
    expect(project.put).toEqual([]);
    saved();
    await flush();
    project.asked[1]?.answer('after the save');
    await flush();
    expect(project.put).toEqual(['after the save']);
    project.stop();
  });

  test('follows a read of the items on its way with another, which brings the field', async () => {
    const project = await aProject();
    void project.client.invalidateQueries({ queryKey: keys.projectSnapshot(WS, PROJECT) });
    await flush();
    project.told();
    await project.answerItems();
    await project.answerItems();
    expect(project.itemReads()).toBe(2);
    expect(project.asked).toHaveLength(0);
    project.stop();
  });

  test('never puts an earlier answer over what a later read of the items brings', async () => {
    const project = await aProject();
    project.told();
    await flush();
    projectChanged(project.client, WS, PROJECT, 'values');
    await project.answerItems();
    project.asked[0]?.answer('earlier');
    await flush();
    expect(project.put).toEqual([]);
    project.stop();
  });

  test('reads the items where the definitions cannot be had alone', async () => {
    const project = await aProject();
    project.told();
    await flush();
    project.asked[0]?.fail();
    await flush();
    expect(project.itemReads()).toBe(1);
    project.stop();
  });

  test('a delete, which moves values, reads the items', async () => {
    const project = await aProject();
    projectChanged(project.client, WS, PROJECT, 'values');
    await flush();
    expect(project.itemReads()).toBe(1);
    expect(project.asked).toHaveLength(0);
    project.stop();
  });
});
