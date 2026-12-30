/**
 * Which writes carry on what is known of an item just made (D-530): each way the page has of writing one, through the client every
 * screen sends by. One the server took against the time known does; one sent with no guard, or over another's time, does not.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import type { UpdateWorkItemRequest, WorkItemSet } from '@purlay/types';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { IDS, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { SessionGate } from '../session/session';
import { followOwnWrites, timesMade } from './own-writes';
import { offerUndo, type TakeBack } from './parts/last-changes';
import { useProjectsApi } from './projects-api';
import { id, item, must, recordOf, settle } from './testing/project-world';

installDom();
beforeEach(() => {
  personLeft();
});
afterEach(() => {
  personLeft();
});

const MADE = recordOf(item(41));
const LATER = '2026-12-09T09:00:00.000Z';

/** Offers the Undo of making `MADE`, whose times are followed; `used` presses it. */
const made = (): { readonly times: ReadonlyMap<string, string>; readonly used: () => void } => {
  const times = timesMade([MADE]);
  const takeBack: TakeBack = () => Promise.resolve('undone');
  const used = offerUndo(IDS.workspace, {
    by: takeBack,
    run: async () => {
      await takeBack();
    },
    gone: () => undefined,
    failed: () => undefined,
  });
  followOwnWrites(times, takeBack);
  return { times, used };
};

/** The client the screens hold, over a server that takes every write at `LATER`. */
const client = async (outcome: 'changed' | 'unchanged' = 'changed'): Promise<ProjectsApi> => {
  let held: ProjectsApi | null = null;
  const Holder = (): null => {
    held = useProjectsApi();
    return null;
  };
  const view = await renderApp(
    <SessionGate>
      <Holder />
    </SessionGate>,
    {
      api: {
        ...aSignedInApi(),
        updateWorkItem: () =>
          Promise.resolve({ ...MADE, updatedAt: LATER, previousUpdatedBy: IDS.me }),
        changeWorkItems: (_workspace, { changes }) =>
          Promise.resolve({
            results: changes.map(({ itemId }) => ({ itemId, outcome, updatedAt: LATER })),
          }),
      },
    },
  );
  await settle();
  view.unmount();
  return must(held as ProjectsApi | null);
};

const GUARD = { expectedUpdatedAt: MADE.createdAt };

describe('what is known of an item just made', () => {
  const singles: readonly (readonly [string, UpdateWorkItemRequest])[] = [
    ['a field', { priority: 'high' }],
    ['its words', { title: 'Yeni', body: 'Söz' }],
    ['its labels', { labelIds: [id(500)] }],
    ['a value of the project’s own field', { fieldValues: { [id(501)]: 3 } }],
    ['another parent', { parentId: id(1) }],
  ];
  test.each(singles)('%s written against the time known carries it on', async (_what, request) => {
    const api = await client();
    const { times } = made();
    await api.updateWorkItem(IDS.workspace, MADE.id, { ...request, ...GUARD });
    expect(times.get(MADE.id)).toBe(LATER);
  });

  test.each([
    ...singles,
    ['an order alone', { after: null }],
    ['another project', { projectId: id(710) }],
  ] as const)('%s written with no guard proves nothing', async (_what, request) => {
    const api = await client();
    const { times } = made();
    await api.updateWorkItem(IDS.workspace, MADE.id, request);
    expect(times.get(MADE.id)).toBe(MADE.createdAt);
  });

  test('one written over somebody else’s write proves nothing either', async () => {
    const api = await client();
    const { times } = made();
    await api.updateWorkItem(IDS.workspace, MADE.id, {
      title: 'Yeni',
      expectedUpdatedAt: '2026-12-08T09:00:00.000Z',
    });
    expect(times.get(MADE.id)).toBe(MADE.createdAt);
  });

  test('a change of many carries on those it changed under a guard, and no other', async () => {
    const set: WorkItemSet = { priority: 'high' };
    for (const [outcome, guard, at] of [
      ['changed', GUARD, LATER],
      ['changed', {}, MADE.createdAt],
      ['unchanged', GUARD, MADE.createdAt],
    ] as const) {
      const api = await client(outcome);
      const { times } = made();
      await api.changeWorkItems(IDS.workspace, { changes: [{ itemId: MADE.id, set, ...guard }] });
      expect(times.get(MADE.id)).toBe(at);
      personLeft();
    }
  });

  test('nothing more is heard once the Undo is used, or the person has left', async () => {
    const api = await client();
    const one = made();
    one.used();
    await api.updateWorkItem(IDS.workspace, MADE.id, { title: 'Yeni', ...GUARD });
    expect(one.times.get(MADE.id)).toBe(MADE.createdAt);
    const other = made();
    personLeft();
    await api.updateWorkItem(IDS.workspace, MADE.id, { title: 'Yeni', ...GUARD });
    expect(other.times.get(MADE.id)).toBe(MADE.createdAt);
  });
});
