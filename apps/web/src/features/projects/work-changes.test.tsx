/**
 * What a project's screen says of a change, and how it is sent (design §6.34, G1.9): one person's changes to an item, from the
 * List and from the panel, go one after another against the item as their own last write left it, so their own edit is never
 * refused as somebody else's.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import type { ChangedWorkItem, SnapshotItem, UpdateWorkItemRequest, WorkItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { WHEN } from '../../testing/fixtures';
import { person } from '../../testing/user';
import {
  ITEMS,
  PROJECT,
  TODO,
  clearToasts,
  id,
  leave,
  open,
  recordOf,
  rowOf,
  settle,
  tallViewports,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

/** A server that holds `updatedAt` as the real one does: a change sent against an older one is refused as stale. */
const strictServer = (): {
  readonly over: {
    readonly updateWorkItem: (
      w: string,
      itemId: string,
      request: UpdateWorkItemRequest,
    ) => Promise<ChangedWorkItem>;
    readonly workItem: (w: string, itemId: string) => Promise<WorkItem>;
  };
  readonly stale: string[];
  readonly release: () => void;
} => {
  let rows: readonly SnapshotItem[] = ITEMS;
  let tick = 0;
  const stale: string[] = [];
  // The first answer waits for `release`: the second change is made while the first is still on its way.
  let held: (() => void) | null = null;
  let first = true;
  const rowNamed = (itemId: string): SnapshotItem => {
    const found = rows.find((each) => each.id === itemId);
    if (found === undefined) throw new Error(`no row ${itemId}`);
    return found;
  };
  return {
    stale,
    release: (): void => {
      held?.();
    },
    over: {
      updateWorkItem: async (_workspace, itemId, request): Promise<ChangedWorkItem> => {
        if (first) {
          first = false;
          await new Promise<void>((resolve) => {
            held = resolve;
          });
        }
        const was = rowNamed(itemId);
        if (
          request.expectedUpdatedAt !== undefined &&
          request.expectedUpdatedAt !== was.updatedAt
        ) {
          stale.push(itemId);
          throw new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
        }
        tick += 1;
        const status = PROJECT.statuses.find((each) => each.id === request.status);
        const now: SnapshotItem = {
          ...was,
          ...(status === undefined ? {} : { statusId: status.id, state: status.category }),
          updatedAt: new Date(Date.parse(WHEN) + tick * 1000).toISOString(),
        };
        rows = rows.map((each) => (each.id === itemId ? now : each));
        const answer: ChangedWorkItem = { ...recordOf(now), previousUpdatedBy: null };
        return answer;
      },
      workItem: (_workspace, itemId) => Promise.resolve(recordOf(rowNamed(itemId))),
    },
  };
};

describe('one person’s changes to one item', () => {
  test('a status changed in the List and again in the panel, the first still on its way, is never refused as stale', async () => {
    const server = strictServer();
    const world = await open({ path: `?item=${id(6)}`, over: server.over });
    await person().click(
      within(rowOf(world, 'Raf montajı')).getByRole('button', { name: /^Status of Raf montajı/ }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /In progress/ }));
    await settle();
    const panel = world.view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (panel === null) throw new Error('no panel');
    await person().click(within(panel).getByRole('button', { name: /^Status of Raf montajı/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    server.release();
    await settle();
    expect(server.stale).toEqual([]);
    expect(rowOf(world, 'Raf montajı').textContent).toContain('Done');
    await leave(world);
  });
});

describe('what a change says (design §6.34)', () => {
  test('a status changed in the panel says “Moved IZM-6 to Done” with Undo, which puts it back', async () => {
    const world = await open({ path: `?item=${id(6)}` });
    const panel = world.view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (panel === null) throw new Error('no panel');
    await person().click(within(panel).getByRole('button', { name: /^Status of Raf montajı/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    const undo = await world.view.findByRole('button', { name: 'Undo' });
    expect(undo.parentElement?.textContent).toContain('Moved IZM-6 to Done');
    await person().click(undo);
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { status: TODO } });
    await leave(world);
  });

  test('Follow and Unfollow each say what they do', async () => {
    let following = false;
    const world = await open({
      path: `?item=${id(6)}`,
      over: {
        itemFollow: () => Promise.resolve({ following }),
        setItemFollow: (_workspace, _item, to) => {
          following = to;
          return Promise.resolve({ following });
        },
      },
    });
    await person().click(world.view.getByRole('button', { name: 'Follow' }));
    await settle();
    expect(
      await world.view.findByText('You’ll be told about comments and when this item finishes'),
    ).toBeDefined();
    await person().click(world.view.getByRole('button', { name: 'Following' }));
    await settle();
    expect(await world.view.findByText('You won’t be told about this item any more')).toBeDefined();
    await leave(world);
  });

  test('a finish the server refuses is said in a toast as well as beside the row', async () => {
    const world = await open({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(409, 'CONTAINER_DONE', 'open below')),
      },
    });
    await person().click(
      within(rowOf(world, 'Tadilat firması seçimi')).getByRole('button', {
        name: /^Status of Tadilat firması seçimi/,
      }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    const toast = await waitFor(() => {
      const found = document.querySelector('[aria-live="polite"] [role="alert"]');
      if (found === null) throw new Error('no toast');
      return found;
    });
    // Away from its row it names the item first; the rest is the row's own words.
    expect(toast.textContent).toMatch(/^IZM-\d+: /);
    const words = toast.textContent.replace(/^IZM-\d+: /, '').slice(0, 20);
    expect(words.length).toBeGreaterThan(0);
    expect(rowOf(world, 'Tadilat firması seçimi').textContent).toContain(words);
    await leave(world);
  });
});

const REQUEST = '7f3a21c9-0b4e-4d2a-9c11-5e6f7a8b9c0d';
const failedWith = (code: 'INTERNAL' | 'NETWORK'): ApiError =>
  new ApiError(500, code, 'broke', {}, undefined, [], null, null, null, null, null, REQUEST);

describe('a failure names its request (design §6.34)', () => {
  test('a List that failed to load says the request’s id beside Retry, and selecting it copies the whole id', async () => {
    const world = await open({
      over: { projectSnapshot: () => Promise.reject(failedWith('INTERNAL')) },
    });
    const id = await world.view.findByRole('button', { name: /^Request ID 7f3a21c9/ });
    expect(id.textContent).toBe('Request ID 7f3a21c9');
    // A copy mark beside the words says what a press does, shown on hover and keyboard focus (addendum Q12).
    const mark = id.querySelector('[data-copy-mark]');
    expect(mark?.getAttribute('aria-hidden')).toBe('true');
    expect(mark?.getAttribute('class')).toContain('group-hover:opacity-100');
    expect(mark?.getAttribute('class')).toContain('group-focus-visible:opacity-100');
    await person().click(id);
    await settle();
    expect(await navigator.clipboard.readText()).toBe(REQUEST);
    expect(await world.view.findByText('Request ID copied')).toBeDefined();
    expect(world.view.getByRole('button', { name: 'Retry' })).toBeDefined();
    await leave(world);
  });

  test('a project that failed to load keeps the head’s place and the view switch, with the error and Retry in the view', async () => {
    const world = await open({ over: { project: () => Promise.reject(failedWith('INTERNAL')) } });
    // The sidebar's header says it too, with its own Retry (left menu v1 §5): the view's is the one in the page.
    await within(world.main()).findByRole('button', { name: 'Retry' });
    // The head keeps its crumb and leaves the title's place empty: no skeleton bars over an error (addendum Q11).
    const head = world.main().querySelector('[data-head-place]');
    expect(head).not.toBeNull();
    expect(within(world.main()).getByRole('link', { name: 'Projects' })).toBeDefined();
    expect(head?.querySelectorAll('.bg-surface-200')).toHaveLength(0);
    expect(head?.textContent.trim()).toBe('Projects');
    expect(within(world.main()).getByRole('link', { name: /List/ })).toBeDefined();
    expect(within(world.main()).getByRole('alert').textContent).toContain('Request ID 7f3a21c9');
    await leave(world);
  });

  test('an error toast says the request’s id under its words', async () => {
    const world = await open({
      path: `?item=${id(6)}`,
      over: {
        itemFollow: () => Promise.resolve({ following: false }),
        setItemFollow: () => Promise.reject(failedWith('INTERNAL')),
      },
    });
    await person().click(world.view.getByRole('button', { name: 'Follow' }));
    await settle();
    const toast = await world.view.findByText(/^Following was not changed\./);
    expect(toast.parentElement?.textContent).toContain('Request ID 7f3a21c9');
    await leave(world);
  });
});

describe('a change lost to the connection, in the panel', () => {
  test('is said in the panel while offline, and the words go when the connection comes back', async () => {
    const world = await open({
      path: `?item=${id(6)}`,
      over: {
        updateWorkItem: () =>
          Promise.reject(new ApiError(0, 'NETWORK', 'The request did not reach the server.')),
      },
    });
    const panel = world.view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (panel === null) throw new Error('no panel');
    await person().click(within(panel).getByRole('button', { name: /^Status of Raf montajı/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await settle();
    expect(panel.querySelector('[role="alert"]')?.textContent ?? 'none').not.toBe('none');
    act(() => {
      window.dispatchEvent(new Event('online'));
    });
    await settle();
    expect(panel.querySelector('[role="alert"]')?.textContent ?? 'none').toBe('none');
    await leave(world);
  });
});
