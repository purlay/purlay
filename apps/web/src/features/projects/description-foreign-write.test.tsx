/**
 * A description saved while a change of the person's is still on its way, and somebody else writes the description between: their
 * words are never written over unseen, in a project or in none (#2486). The server here guards as the API does: a change naming
 * an `updatedAt` the item no longer has is refused, one naming none lands whatever was written since.
 */
import { afterAll, describe, expect, mock, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { ChangedWorkItem, MeResponse, UpdateWorkItemRequest, WorkItem } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { PlainRichSurface } from '../../testing/plain-rich-surface';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';
import {
  ITEMS,
  PROJECT,
  PROJECT_ID,
  id,
  leave,
  recordOf,
  settle,
  tallViewports,
} from './testing/project-world';

installDom();
tallViewports();

const realEditor = await import('../content/editing/rich-editor');
await mock.module('../content/editing/rich-editor', () => ({
  ...realEditor,
  RichEditor: PlainRichSurface,
}));
afterAll(async () => {
  await mock.module('../content/editing/rich-editor', () => realEditor);
});

const ROW = ITEMS.find((each) => each.id === id(6));

/** One item as the server holds it, and the description's and priority's changes to it. */
const aServer = (
  start: WorkItem,
): {
  readonly read: () => WorkItem;
  readonly update: (request: UpdateWorkItemRequest) => Promise<ChangedWorkItem>;
  /** Somebody else's write of the description. */
  readonly theirs: (body: string) => void;
  /** Lets the priority's change, held on its way, reach the server. */
  readonly arrive: () => void;
} => {
  let item = start;
  let writes = 0;
  const written = (change: Partial<WorkItem>): WorkItem => {
    writes += 1;
    item = { ...item, ...change, updatedAt: `2026-12-23T10:00:0${String(writes)}.000Z` };
    return item;
  };
  let arrive: () => void = () => undefined;
  const onItsWay = new Promise<void>((resolve) => {
    arrive = resolve;
  });
  return {
    read: () => item,
    update: async ({ expectedUpdatedAt, ...change }): Promise<ChangedWorkItem> => {
      if (change.priority !== undefined) await onItsWay;
      if (expectedUpdatedAt !== undefined && expectedUpdatedAt !== item.updatedAt)
        throw new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
      return { ...written(change), previousUpdatedBy: null };
    },
    theirs: (body): void => {
      written({ body });
    },
    arrive: (): void => {
      arrive();
    },
  };
};

const session = (): MeResponse => ({ ...aSession(), modules: ['chat', 'projects'] });

const run = async (inProject: boolean): Promise<string> => {
  if (ROW === undefined) throw new Error('no row');
  const record: WorkItem = {
    ...recordOf(ROW),
    body: 'eski',
    bodyFormat: 'markdown',
    ...(inProject
      ? {}
      : {
          projectId: null,
          typeId: null,
          statusId: null,
          number: null,
          rank: null,
          parentId: null,
        }),
  };
  const server = aServer(record);
  const api: Partial<Api> = {
    me: () => Promise.resolve(session()),
    project: () => Promise.resolve(PROJECT),
    projects: () => Promise.resolve({ data: [], nextCursor: null }),
    projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 1, myOpenCount: 0 }),
    projectSnapshot: () => Promise.resolve({ projectId: PROJECT_ID, items: [ROW] }),
    workItems: () => Promise.resolve({ data: [server.read()], nextCursor: null }),
    workItem: () => Promise.resolve(server.read()),
    updateWorkItem: (_workspace, _itemId, request) => server.update(request),
    itemComments: () => Promise.resolve({ data: [], nextCursor: null }),
    itemMentions: () => Promise.resolve({ data: [], nextCursor: null }),
    recordMentions: () => Promise.resolve({ data: [], nextCursor: null }),
    itemFollow: () => Promise.resolve({ following: false }),
  };
  await Promise.all([
    import('./no-project-screen'),
    import('./project-screen'),
    import('./opened-item'),
    import('./item-route'),
    // The panel is a part of its own, looked for once below: on a busy machine it had not come by then (as in #2079).
    import('./item-panel'),
  ]);
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Close" />
    </>,
    {
      path: `/w/acme/projects/${inProject ? `p/${PROJECT_ID}` : 'none'}?item=${record.id}`,
      api: aSignedInApi(api),
    },
  );
  await settle();
  const panel = view.container.querySelector<HTMLElement>('[data-item-panel]');
  if (panel === null) throw new Error('no panel');
  await person().click(within(panel).getByRole('button', { name: /No priority/ }));
  await person().click(await view.findByRole('menuitemradio', { name: 'High' }));
  await settle();
  const standIn = panel.querySelector<HTMLElement>('[data-description-stand-in]');
  if (standIn !== null) fireEvent.focus(standIn);
  const field = await waitFor(() => {
    const found = panel.querySelector<HTMLTextAreaElement>('textarea[aria-label="Description"]');
    if (found === null) throw new Error('the description’s editor has not come');
    return found;
  });
  await person().type(field, ' benim');
  server.theirs('onların sözü');
  await person().click(within(panel).getByRole('textbox', { name: 'Title' }));
  await settle();
  server.arrive();
  await settle();
  await settle();
  const said = document.body.textContent;
  await leave({ view });
  expect(said).toContain('Use mine');
  return server.read().body;
};

describe('a description written behind a change still on its way, theirs landing between (#2486)', () => {
  test('in no project, their words stand and the person is asked', async () => {
    expect(await run(false)).toBe('onların sözü');
  });

  test('in a project, their words stand and the person is asked', async () => {
    expect(await run(true)).toBe('onların sözü');
  });
});
