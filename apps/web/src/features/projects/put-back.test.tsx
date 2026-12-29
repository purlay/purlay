/**
 * The Undo of one item's change where a screen does not show it: a project the cache has let go of since, an item somebody put
 * back already, and one in no project, which has no key to be named by.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import type { ProjectSnapshot, SnapshotItem } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { IDS, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { SessionGate } from '../session/session';
import { WorkspaceScopeProvider } from '../shell/workspace';
import { WorkToaster } from './parts/work-toast';
import { projectSnapshotKey } from './project-store';
import { usePutBack, type PutBack } from './put-back';
import { PROJECT, clearToasts, id, item, must, settle } from './testing/project-world';

installDom();

afterEach(async () => {
  await clearToasts();
});

const WAS = item(1, { title: 'Eski' });
const UNDO = {
  item: WAS,
  left: { title: 'Benim' },
  back: { shown: { title: 'Eski' }, request: { title: 'Eski' } },
} as const;

/** Undo asked of a project whose items the cache holds as `held`, or has let go of. */
const aWorld = async ({
  held,
  key = PROJECT.key,
}: {
  readonly held: readonly SnapshotItem[] | null;
  readonly key?: string;
}): Promise<{
  readonly undo: () => Promise<void>;
  readonly sent: unknown[][];
  readonly said: () => string;
}> => {
  const sent: unknown[][] = [];
  const hook: { putBack: PutBack | null } = { putBack: null };
  const Asker = (): React.JSX.Element => {
    hook.putBack = usePutBack(
      { ...PROJECT, key },
      {
        change: (...asked) => {
          sent.push(asked);
        },
      },
    );
    return <WorkToaster />;
  };
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={<p>missing</p>}>
        <Asker />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi() },
  );
  await settle();
  if (held !== null)
    view.world.client.setQueryData<ProjectSnapshot>(projectSnapshotKey(IDS.workspace, PROJECT.id), {
      projectId: PROJECT.id,
      items: [...held],
    });
  return {
    undo: async (): Promise<void> => {
      must(hook.putBack)(UNDO);
      await settle();
    },
    sent,
    said: () => view.container.textContent,
  };
};

describe('an Undo pressed long after its change', () => {
  test('is guarded by the item it was asked of, the project let go of by the cache or not', async () => {
    const now = item(1, { title: 'Benim', updatedAt: '2026-12-02T09:00:00.000Z' });
    const held = await aWorld({ held: [now] });
    await held.undo();
    expect(held.sent).toEqual([
      [now, { title: 'Eski' }, { title: 'Eski' }, undefined, undefined, now],
    ]);
    const letGo = await aWorld({ held: null });
    await letGo.undo();
    const left = { ...WAS, title: 'Benim' };
    expect(letGo.sent).toEqual([
      [left, { title: 'Eski' }, { title: 'Eski' }, undefined, undefined, left],
    ]);
  });

  test('put back already by somebody else, sends nothing and says nothing', async () => {
    const world = await aWorld({ held: [WAS] });
    await world.undo();
    expect(world.sent).toEqual([]);
    expect(world.said()).toBe('');
  });

  test('the only item of its project deleted since, is not sent: an emptied project is not one let go of', async () => {
    const world = await aWorld({ held: [] });
    await world.undo();
    expect(world.sent).toEqual([]);
    expect(world.said()).toContain('IZM-1 was not put back: it is no longer there');
  });

  test('an item in no project is named by its title', async () => {
    const world = await aWorld({ held: [item(2, { id: id(2) })], key: '' });
    await world.undo();
    expect(world.sent).toEqual([]);
    expect(world.said()).toContain('Eski was not put back: it is no longer there');
  });
});
