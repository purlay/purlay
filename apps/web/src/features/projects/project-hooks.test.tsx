/**
 * The hooks a project screen reads its items and changes them through (D-366, design §6.25): the snapshot is read once and read
 * again when the window comes back into focus (the browser revalidates it with its `ETag`, so an unchanged project costs a
 * `304`), and a refused change is put back at once, with no move played under reduced motion.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { focusManager } from '@tanstack/react-query';
import type { ProjectSnapshot } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { IDS, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { useOptimisticChanges } from './optimistic-change';
import { useProjectSnapshot, projectSnapshotKey } from './project-store';

installDom();

const PROJECT = '0199155c-8100-7b7f-8c11-2a4d3f9e1b71';
const ITEM = '0199155c-9001-7b7f-8c11-2a4d3f9e1b70';

const snapshot: ProjectSnapshot = {
  projectId: PROJECT,
  items: [
    {
      id: ITEM,
      number: 1,
      rank: 'V',
      priority: 'none',
      commentCount: 0,
      parentId: null,
      depth: 1,
      typeId: '0199155c-9100-7b7f-8c11-2a4d3f9e1b70',
      title: 'İş 1',
      state: 'open',
      statusId: '0199155c-9200-7b7f-8c11-2a4d3f9e1b70',
      assigneeId: null,
      startsOn: null,
      dueOn: null,
      estimateMinutes: null,
      remainingMinutes: null,
      completedAt: null,
      updatedAt: '2026-11-30T09:00:00.000Z',
      updatedBy: null,
      createdBy: null,
    },
  ],
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 5; turn += 1)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

afterEach(() => {
  Reflect.deleteProperty(window, 'matchMedia');
  focusManager.setFocused(undefined);
});

describe('a project’s items in a screen', () => {
  test('are read once, and read again when the window comes back into focus', async () => {
    let reads = 0;
    const Probe = (): React.JSX.Element => {
      const { data } = useProjectSnapshot(PROJECT);
      return <p>{data?.items[0]?.title ?? 'loading'}</p>;
    };
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
          <Probe />
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          projectSnapshot: () => {
            reads += 1;
            return Promise.resolve(snapshot);
          },
        }),
      },
    );
    await settle();
    expect(view.getByText('İş 1')).toBeDefined();
    expect(reads).toBe(1);
    await act(async () => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();
    expect(reads).toBe(2);
  });

  test('are read again when the window itself takes the focus back, the tab never hidden: another window was in front (G0c CO-P9)', async () => {
    let reads = 0;
    const Probe = (): React.JSX.Element => {
      const { data } = useProjectSnapshot(PROJECT);
      return <p>{data?.items[0]?.title ?? 'loading'}</p>;
    };
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
          <Probe />
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          projectSnapshot: () => {
            reads += 1;
            return Promise.resolve(snapshot);
          },
        }),
      },
    );
    await settle();
    expect(reads).toBe(1);
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
    await settle();
    expect(reads).toBe(2);
    view.unmount();
  });

  test('a refused change is put back at once, and no move is played under reduced motion', async () => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: () => ({
        matches: true,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }),
    });
    const movedBack: string[] = [];
    let change: ReturnType<typeof useOptimisticChanges> | null = null;
    const Probe = (): null => {
      change = useOptimisticChanges(PROJECT, (itemId) => movedBack.push(itemId));
      return null;
    };
    const view = await renderApp(
      <SessionGate>
        <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
          <Probe />
        </WorkspaceScopeProvider>
      </SessionGate>,
      {
        api: aSignedInApi({
          updateWorkItem: () => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no')),
        }),
      },
    );
    await settle();
    view.world.client.setQueryData(projectSnapshotKey(IDS.workspace, PROJECT), snapshot);
    await act(async () => {
      if (change === null) throw new Error('no hook');
      const outcome = await change.change(ITEM, { title: 'Değişti' }, { title: 'Değişti' });
      expect(outcome.kind).toBe('refused');
    });
    expect(
      view.world.client.getQueryData<ProjectSnapshot>(projectSnapshotKey(IDS.workspace, PROJECT))
        ?.items[0]?.title,
    ).toBe('İş 1');
    expect(movedBack).toEqual([]);
  });
});
