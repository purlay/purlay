/**
 * The person's own write of a field beside a read of the definitions already on its way (D-514): that read was asked before
 * the write, so its answer is not put over what the write answered, and the definitions are asked for anew.
 */
import { describe, expect, test } from 'bun:test';
import type { ProjectField, ProjectFields, ProjectSnapshot } from '@purlay/types';
import { createQueryClient } from '../../app/query-client';
import { keepDefinitions, projectChanged } from '../../data/project-cache';
import { projectSnapshotKey, putFieldInSnapshot, reloadSnapshot } from './project-store';

const WS = '0199155c-9400-7b7f-8c11-2a4d3f9e1b01';
const PROJECT = '0199155c-9400-7b7f-8c11-2a4d3f9e1b02';

const field = (name: string): ProjectField => ({ id: 'field', name, kind: 'text' });

const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 10; turn += 1) await new Promise((resolve) => setTimeout(resolve, 0));
};

interface Held {
  readonly client: ReturnType<typeof createQueryClient>;
  /** The reads of the definitions, in the order asked: each answered with a name when the test says. */
  readonly asked: readonly ((name: string) => void)[];
  readonly name: () => string | undefined;
}

const aProject = (): Held => {
  const client = createQueryClient({ retries: 0 });
  const key = projectSnapshotKey(WS, PROJECT);
  client.setQueryData<ProjectSnapshot>(key, {
    projectId: PROJECT,
    items: [],
    fields: [field('before')],
  });
  const asked: ((name: string) => void)[] = [];
  keepDefinitions(client, {
    read: () =>
      new Promise<ProjectFields>((resolve) => {
        asked.push((name) => {
          resolve({ projectId: PROJECT, fields: [field(name)] });
        });
      }),
    put: (_workspace, _project, fields) => {
      client.setQueryData<ProjectSnapshot>(key, (held) =>
        held === undefined ? held : { ...held, fields: [...fields] },
      );
    },
  });
  return {
    client,
    asked,
    name: () => client.getQueryData<ProjectSnapshot>(key)?.fields?.[0]?.name,
  };
};

describe('a field the person writes while its definitions are being read (D-514)', () => {
  test('is not written over by the answer asked for before, and is asked for anew', async () => {
    const project = aProject();
    projectChanged(project.client, WS, PROJECT, 'fields');
    await flush();
    putFieldInSnapshot(project.client, WS, PROJECT, field('mine'));
    await flush();
    project.asked[0]?.('before');
    await flush();
    expect(project.name()).toBe('mine');
    expect(project.asked).toHaveLength(2);
    project.asked[1]?.('mine, and theirs');
    await flush();
    expect(project.name()).toBe('mine, and theirs');
    project.client.clear();
  });

  test('a write that reads the items drops the definitions’ read on its way', async () => {
    const project = aProject();
    projectChanged(project.client, WS, PROJECT, 'fields');
    await flush();
    void reloadSnapshot(project.client, WS, PROJECT);
    await flush();
    project.asked[0]?.('before the delete');
    await flush();
    expect(project.name()).toBe('before');
    project.client.clear();
  });
});
