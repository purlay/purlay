/** A read of the definitions asked again after a refusal is on its way like any other: a change heard then is not lost (D-514). */
import { expect, jest, test } from 'bun:test';
import { QueryObserver } from '@tanstack/react-query';
import type { ProjectField, ProjectSnapshot } from '@purlay/types';
import { createQueryClient } from '../../app/query-client';
import { ApiError } from '../../data/errors';
import { projectChanged } from '../../data/project-cache';
import { backToRealClock } from '../../testing/real-clock';
import { keepSnapshotDefinitions, projectSnapshotKey, putFieldInSnapshot } from './project-store';

const WS = '0199155c-9400-7b7f-8c11-2a4d3f9e1b01';
const PROJECT = '0199155c-9400-7b7f-8c11-2a4d3f9e1b02';
const KEY = projectSnapshotKey(WS, PROJECT);
const A: ProjectField = { id: 'a', name: 'A', kind: 'text' };
const B: ProjectField = { id: 'b', name: 'B', kind: 'text' };
const flush = async (): Promise<void> => {
  for (let turn = 0; turn < 60; turn += 1) await Promise.resolve();
};

test.each(['frame', 'own write', 'control: first asking on its way'] as const)(
  'a change (%s) while a retried read is on its way is not lost',
  async (how) => {
    jest.useFakeTimers();
    try {
      const client = createQueryClient({ retries: 0, random: () => 0 });
      client.mount();
      const asked: { answer: (f: ProjectField[]) => void; fail: (e: unknown) => void }[] = [];
      keepSnapshotDefinitions(
        client,
        {
          projectFields: () =>
            new Promise((resolve, fail) => {
              asked.push({
                answer: (fields) => {
                  resolve({ projectId: PROJECT, fields });
                },
                fail,
              });
            }),
        },
        () => 0,
      );
      client.setQueryData(KEY, {
        projectId: PROJECT,
        fields: [],
        items: [],
        links: [],
        linkedItems: [],
      });
      new QueryObserver<ProjectSnapshot>(client, {
        queryKey: KEY,
        queryFn: async (): Promise<ProjectSnapshot> => await new Promise(() => undefined),
        staleTime: Number.POSITIVE_INFINITY,
      }).subscribe(() => undefined);
      projectChanged(client, WS, PROJECT, 'fields');
      await flush();
      if (!how.startsWith('control')) {
        asked[0]?.fail(new ApiError(503, 'DATABASE_UNAVAILABLE', 'busy'));
        await flush();
        jest.advanceTimersByTime(2_000);
        await flush();
        expect(asked).toHaveLength(2);
      }
      const old = asked.at(-1);
      // The server has read [A] for `old`; now B is made, and this client is told (or made it itself).
      if (how === 'own write') putFieldInSnapshot(client, WS, PROJECT, B);
      else projectChanged(client, WS, PROJECT, 'fields');
      await flush();
      const count = asked.length;
      old?.answer([A]);
      await flush();
      if (asked.length > count || asked.at(-1) !== old) asked.at(-1)?.answer([A, B]);
      await flush();
      jest.advanceTimersByTime(120_000);
      await flush();
      const names = client.getQueryData<ProjectSnapshot>(KEY)?.fields?.map((f) => f.name);
      expect(names).toEqual(['A', 'B']);
      client.unmount();
      client.clear();
    } finally {
      backToRealClock();
    }
  },
);
