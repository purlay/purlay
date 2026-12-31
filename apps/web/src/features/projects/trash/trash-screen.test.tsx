/**
 * The Trash page (D-508), over an API that answers as the server does: what is there and who may do what with it, each act said once
 * and its row's focus given on, the question before what cannot be undone, and every state the page can be in.
 */
import { describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { ProjectDetail, TrashEntry } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import type { Api } from '../../../data/api';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { ALICE, IDS, aSignedInApi, someMembers } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { meAs, type IdeasViewer } from '../testing/idea-screen-world';
import {
  clearToasts,
  item,
  leave,
  must,
  PROJECT,
  PROJECT_ID,
  recordOf,
  settle,
} from '../testing/project-world';

installDom();

const DAY = 86_400_000;
const deletion = (n: number): string => `019b0000-0000-7000-8000-${String(n).padStart(12, '0')}`;

/** A deletion made `daysAgo`, by Ayşe unless it says; the days it has left follow from that. */
const entry = (n: number, title: string, over: Partial<TrashEntry> = {}): TrashEntry => {
  const deletedAt = Date.now() - n * DAY;
  return {
    deletionId: deletion(n),
    itemId: item(n).id,
    number: n,
    typeId: null,
    title,
    subItems: 0,
    deletedAt: new Date(deletedAt).toISOString(),
    deletedBy: IDS.alice,
    purgeAt: new Date(deletedAt + 30 * DAY).toISOString(),
    mayRestore: true,
    mayPurge: true,
    ...over,
  };
};

const ENTRIES = [
  entry(1, 'Işık planı', { subItems: 2 }),
  entry(4, 'Çatı onarımı'),
  entry(9, 'İskele kirası', { deletedBy: null }),
];

interface Opened {
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly restored: string[];
  readonly purged: string[];
  readonly emptied: (readonly [string | null, string])[];
  /** What the server holds from here on, as if somebody else had changed it, and the window taken up again. */
  readonly elsewhere: (entries: readonly TrashEntry[]) => Promise<void>;
}

/** What the server does though its answer is lost. */
interface Server {
  readonly restore: (deletionId: string) => void;
  readonly end: (deletionIds: readonly string[]) => void;
}

const missing = (): ApiError => new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Not found.');
const lost = (): Promise<never> => Promise.reject(new ApiError(0, 'NETWORK', 'lost'));

const open = async ({
  entries = ENTRIES,
  over = {},
  project = PROJECT,
  viewer = 'owner',
  path = `p/${PROJECT_ID}/trash`,
}: {
  readonly entries?: readonly TrashEntry[];
  readonly over?: Partial<Api> | ((server: Server) => Partial<Api>);
  readonly project?: ProjectDetail;
  readonly viewer?: IdeasViewer;
  readonly path?: string;
} = {}): Promise<Opened> => {
  await clearToasts();
  await Promise.all([import('../no-project-screen'), import('./trash-screen')]);
  let held = entries;
  const inUse = new Set<string>();
  const restored: string[] = [];
  const purged: string[] = [];
  const emptied: (readonly [string | null, string])[] = [];
  const take = (deletionId: string): TrashEntry => {
    const found = held.find((each) => each.deletionId === deletionId);
    if (found === undefined) throw missing();
    held = held.filter((each) => each !== found);
    return found;
  };
  const view = await renderApp(<Outlet />, {
    path: `/w/acme/projects/${path}`,
    api: aSignedInApi({
      me: () => Promise.resolve(meAs(viewer)),
      members: () => Promise.resolve(someMembers()),
      project: () => Promise.resolve(project),
      projects: () => Promise.resolve({ data: [], nextCursor: null }),
      projectOverview: () => Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 0 }),
      trash: () =>
        Promise.resolve({
          data: [...held],
          items: held.reduce((sum, each) => sum + 1 + each.subItems, 0),
          nextCursor: null,
        }),
      restoreFromTrash: async (_workspace, deletionId) => {
        const found = await Promise.resolve(take(deletionId));
        restored.push(deletionId);
        return {
          item: { ...recordOf(item(found.number ?? 0)), title: found.title },
          restored: found.subItems + 1,
          movedToTop: false,
          linksDropped: 0,
        };
      },
      purgeFromTrash: async (_workspace, deletionId) => {
        await Promise.resolve(take(deletionId));
        purged.push(deletionId);
      },
      emptyTrash: (_workspace, projectId, through) => {
        emptied.push([projectId, through]);
        const items = held.reduce((sum, each) => sum + 1 + each.subItems, 0);
        held = [];
        return Promise.resolve({ items });
      },
      trashedItem: (_workspace, itemId) => {
        const found = held.find((each) => each.itemId === itemId);
        return found === undefined
          ? Promise.reject(missing())
          : Promise.resolve({ projectId: PROJECT_ID, entry: found });
      },
      workItem: (_workspace, itemId) =>
        inUse.has(itemId) ? Promise.resolve(recordOf(item(1))) : Promise.reject(missing()),
      ...(typeof over === 'function'
        ? over({
            restore: (deletionId) => {
              inUse.add(take(deletionId).itemId);
            },
            end: (deletionIds) => {
              for (const deletionId of deletionIds) take(deletionId);
            },
          })
        : over),
    }),
  });
  await settle();
  return {
    view,
    restored,
    purged,
    emptied,
    elsewhere: async (now): Promise<void> => {
      held = now;
      window.dispatchEvent(new Event('focus'));
      await settle();
    },
  };
};

const rowOf = (view: Opened['view'], title: string): HTMLElement =>
  must(within(view.getByRole('main')).getByTitle(title).closest('li'));
const restoreOf = (view: Opened['view'], title: string): HTMLElement =>
  view.getByRole('button', { name: `Restore “${title}”` });
const hereOf = (view: Opened['view']): string => view.world.history.stack.at(-1) ?? '';
const titleOf = (view: Opened['view']): HTMLElement => view.getByRole('heading', { name: 'Trash' });

describe('what the page says of each deletion', () => {
  test('its key, title, how many went with it, who deleted it and how long it has left, the last deleted first', async () => {
    const { view } = await open();
    const rows = within(view.getByRole('main')).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('[title]')?.textContent)).toEqual([
      'Işık planı',
      'Çatı onarımı',
      'İskele kirası',
    ]);
    const first = rowOf(view, 'Işık planı').textContent;
    expect(first).toContain('IZM-1');
    expect(first).toContain('and 2 items under it');
    expect(first).toContain(ALICE.displayName);
    expect(first).toContain('29 days left');
    expect(rowOf(view, 'Çatı onarımı').textContent).not.toContain('under it');
    expect(rowOf(view, 'İskele kirası').textContent).toContain('Deleted user');
    expect(view.getByText('5 items')).toBeDefined();
    await leave({ view });
  });

  test('one on its last day says so, never a day count of none', async () => {
    const { view } = await open({
      entries: [entry(1, 'Işık planı', { purgeAt: new Date().toISOString() })],
    });
    expect(rowOf(view, 'Işık planı').textContent).toContain('Goes for good today');
    expect(rowOf(view, 'Işık planı').textContent).not.toContain('0 days');
    await leave({ view });
  });

  test('the acts are only those the person has, with who can do the rest', async () => {
    const { view } = await open({
      viewer: 'member',
      entries: [
        entry(1, 'Işık planı', { mayPurge: false }),
        entry(4, 'Çatı onarımı', { mayPurge: false, mayRestore: false }),
      ],
    });
    expect(restoreOf(view, 'Işık planı')).toBeDefined();
    expect(within(rowOf(view, 'Çatı onarımı')).queryByRole('button')).toBeNull();
    expect(view.queryByRole('button', { name: /for good/ })).toBeNull();
    expect(view.queryByRole('button', { name: 'Empty the trash' })).toBeNull();
    expect(view.getByText(/restored by the project’s lead or an admin/)).toBeDefined();
    await leave({ view });
  });

  test('an archived project’s trash says why nothing in it can be done', async () => {
    const { view } = await open({
      project: { ...PROJECT, archivedAt: '2026-12-01T09:00:00.000Z' },
      entries: [entry(1, 'Işık planı', { mayPurge: false, mayRestore: false })],
    });
    expect(view.getByText(/This project is archived: nothing here can be restored/)).toBeDefined();
    expect(view.queryByText(/restored by the project’s lead/)).toBeNull();
    await leave({ view });
  });
});

describe('Restore', () => {
  test('puts it back at once, says what came with it, and gives the focus to the next row', async () => {
    const { view, restored } = await open();
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    expect(restored).toEqual([deletion(1)]);
    expect(await view.findByText('Restored with the 2 items under it')).toBeDefined();
    expect(view.getByRole('button', { name: 'Open' })).toBeDefined();
    expect(view.queryByRole('button', { name: 'Restore “Işık planı”' })).toBeNull();
    expectFocusOn(restoreOf(view, 'Çatı onarımı'));
    await leave({ view });
  });

  test('what was put back is opened from what is said of it', async () => {
    const { view } = await open();
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    await person().click(await view.findByRole('button', { name: 'Open' }));
    await settle();
    expect(hereOf(view)).toBe(`/w/acme/projects/p/${PROJECT_ID}?item=${item(1).id}`);
    await leave({ view });
  });

  test('the last row gives the focus to the one before it, and the only one to the title of the empty page', async () => {
    const { view } = await open({ entries: ENTRIES.slice(0, 2) });
    await person().click(restoreOf(view, 'Çatı onarımı'));
    await settle();
    expectFocusOn(restoreOf(view, 'Işık planı'));
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    expect(view.getByText('The trash is empty')).toBeDefined();
    expectFocusOn(titleOf(view));
    await leave({ view });
  });

  test('says where it landed when its parent no longer takes it, and which links were dropped', async () => {
    const { view } = await open({
      over: {
        restoreFromTrash: () =>
          Promise.resolve({
            item: recordOf(item(1)),
            restored: 1,
            movedToTop: true,
            linksDropped: 1,
          }),
      },
    });
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    const said = await view.findByText(/It is at the top of its project now/);
    expect(said.textContent).toContain('1 blocking link was removed');
    await leave({ view });
  });

  test.each([
    ['WORK_ITEM_NOT_FOUND', 404, /no longer in the trash: somebody restored it/],
    ['PROJECT_ARCHIVED', 409, /archive/],
  ] as const)('refused with %s says why, and the row stays', async (code, status, words) => {
    const { view } = await open({
      over: { restoreFromTrash: () => Promise.reject(new ApiError(status, code, 'no')) },
    });
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    const [said] = await view.findAllByText(/^Not restored\./);
    expect(said?.textContent).toMatch(words);
    expect(rowOf(view, 'Işık planı')).toBeDefined();
    await leave({ view });
  });
});

describe('Delete for good', () => {
  test('asks first, naming the item and what goes with it; given up, nothing goes and the button has the focus back', async () => {
    const { view, purged } = await open();
    const ask = view.getByRole('button', { name: 'Delete “Işık planı” for good' });
    await person().click(ask);
    const question = view.getByRole('dialog', { name: 'Delete this item for good?' });
    expect(question.textContent).toContain(
      '“Işık planı” and the 2 items under it are deleted for everyone. This cannot be undone.',
    );
    await person().click(within(question).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(purged).toEqual([]);
    expectFocusOn(ask);
    await leave({ view });
  });

  test('answered, it goes, is said, and the next row has the focus', async () => {
    const { view, purged } = await open();
    await person().click(view.getByRole('button', { name: 'Delete “Işık planı” for good' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Delete for good' }),
    );
    await settle();
    expect(purged).toEqual([deletion(1)]);
    expect(await view.findByText('Deleted for good')).toBeDefined();
    await waitFor(() => {
      expectFocusOn(view.getByRole('button', { name: 'Delete “Çatı onarımı” for good' }));
    });
    await leave({ view });
  });
});

describe('an answer that is lost', () => {
  const purge = async (view: Opened['view']): Promise<void> => {
    await person().click(view.getByRole('button', { name: 'Delete “Işık planı” for good' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Delete for good' }),
    );
    await settle();
  };

  test('of a restore that was made is said as any other', async () => {
    const { view } = await open({
      over: ({ restore }): Partial<Api> => ({
        restoreFromTrash: (_workspace, deletionId): Promise<never> => {
          restore(deletionId);
          return lost();
        },
      }),
    });
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    expect(await view.findByText('Restored with the 2 items under it')).toBeDefined();
    expect(view.queryByText(/^Not restored/)).toBeNull();
    expect(view.queryByRole('button', { name: 'Restore “Işık planı”' })).toBeNull();
    await leave({ view });
  });

  test('of a delete for good that was made is said as any other', async () => {
    const { view } = await open({
      over: ({ end }): Partial<Api> => ({
        purgeFromTrash: (_workspace, deletionId): Promise<never> => {
          end([deletionId]);
          return lost();
        },
      }),
    });
    await purge(view);
    expect(await view.findByText('Deleted for good')).toBeDefined();
    expect(view.queryByText(/^Not deleted/)).toBeNull();
    await leave({ view });
  });

  test('of a delete for good of what somebody restored meanwhile says that it is no longer there', async () => {
    const { view } = await open({
      over: ({ restore }): Partial<Api> => ({
        purgeFromTrash: (_workspace, deletionId): Promise<never> => {
          restore(deletionId);
          return lost();
        },
      }),
    });
    await purge(view);
    expect(await view.findByText(/^Not deleted\. It is no longer in the trash/)).toBeDefined();
    expect(view.queryByText('Deleted for good')).toBeNull();
    await leave({ view });
  });

  test('and that nothing can be read about is not said to have failed', async () => {
    const { view } = await open({
      over: { restoreFromTrash: lost, purgeFromTrash: lost, trashedItem: lost },
    });
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    expect(await view.findByText(/not known whether the item was restored/)).toBeDefined();
    await purge(view);
    expect(await view.findByText(/not known whether the item was deleted for good/)).toBeDefined();
    expect(view.queryByText(/^Not /)).toBeNull();
    expect(rowOf(view, 'Işık planı')).toBeDefined();
    await leave({ view });
  });

  test('with the item still in the trash is not said to have failed: the server may be at work on it yet (#2664)', async () => {
    const { view } = await open({ over: { restoreFromTrash: lost, purgeFromTrash: lost } });
    await person().click(restoreOf(view, 'Işık planı'));
    await settle();
    expect(await view.findByText(/not known whether the item was restored/)).toBeDefined();
    expect(view.queryByText(/^Not restored/)).toBeNull();
    await clearToasts();
    await purge(view);
    expect(await view.findByText(/not known whether the item was deleted for good/)).toBeDefined();
    expect(view.queryByText(/^Not deleted/)).toBeNull();
    expect(rowOf(view, 'Işık planı')).toBeDefined();
    await leave({ view });
  });

  test('of an emptying that went to its end says the trash is empty, with no number: somebody else may have taken a part (#2664)', async () => {
    const { view } = await open({
      over: ({ end }): Partial<Api> => ({
        emptyTrash: (): Promise<never> => {
          end(ENTRIES.map((each) => each.deletionId));
          return lost();
        },
      }),
    });
    await person().click(view.getByRole('button', { name: 'Empty the trash' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Empty the trash' }),
    );
    await settle();
    expect(view.getAllByText('The trash is empty').length).toBeGreaterThan(1);
    expect(view.queryByText(/were deleted for good/)).toBeNull();
    expect(view.queryByText(/not emptied/)).toBeNull();
    await leave({ view });
  });

  test('of an emptying, with the trash out of reach too, says that nobody knows', async () => {
    let reads = 0;
    const { view } = await open({
      over: {
        emptyTrash: lost,
        trash: () => {
          reads += 1;
          return reads === 1
            ? Promise.resolve({ data: [...ENTRIES], items: 5, nextCursor: null })
            : lost();
        },
      },
    });
    await person().click(view.getByRole('button', { name: 'Empty the trash' }));
    await person().click(
      within(view.getByRole('dialog')).getByRole('button', { name: 'Empty the trash' }),
    );
    await settle();
    expect(await view.findByText(/not known whether the trash was emptied/)).toBeDefined();
    expect(view.queryByText(/not emptied/)).toBeNull();
    await leave({ view });
  });
});

describe('what somebody else does meanwhile', () => {
  test('is seen on the way back to the window; the focus of a row they took goes to the one beside it', async () => {
    const { view, elsewhere } = await open();
    restoreOf(view, 'Çatı onarımı').focus();
    await elsewhere(ENTRIES.filter((each) => each.title !== 'Çatı onarımı'));
    expect(view.queryByText('Çatı onarımı')).toBeNull();
    expectFocusOn(restoreOf(view, 'İskele kirası'));
    await leave({ view });
  });
});

describe('the states of the page', () => {
  test('empty, it says what the trash is for and leads back to the project', async () => {
    const { view } = await open({ entries: [] });
    expect(view.getByText(/is found here, and can be restored/)).toBeDefined();
    expect(view.getByRole('link', { name: 'Back to the project' }).getAttribute('href')).toBe(
      `/w/acme/projects/p/${PROJECT_ID}`,
    );
    expect(view.queryByRole('button', { name: 'Empty the trash' })).toBeNull();
    await leave({ view });
  });

  test('a failed read says why and is asked again', async () => {
    let asked = 0;
    const { view } = await open({
      over: {
        trash: () => {
          asked += 1;
          return asked === 1
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve({ data: [...ENTRIES], items: 5, nextCursor: null });
        },
      },
    });
    expect(await view.findByText('The trash could not be loaded')).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(rowOf(view, 'Işık planı')).toBeDefined();
    await leave({ view });
  });

  test('more is read from where the last page ended', async () => {
    const asked: (string | undefined)[] = [];
    const { view } = await open({
      over: {
        trash: (_workspace, _project, before) => {
          asked.push(before);
          return Promise.resolve(
            before === undefined
              ? { data: ENTRIES.slice(0, 2), items: 5, nextCursor: deletion(4) }
              : { data: ENTRIES.slice(2), items: 5, nextCursor: null },
          );
        },
      },
    });
    fireEvent.click(view.getByRole('button', { name: 'Load more' }));
    await settle();
    expect(asked).toEqual([undefined, deletion(4)]);
    expect(rowOf(view, 'İskele kirası')).toBeDefined();
    expect(view.queryByRole('button', { name: 'Load more' })).toBeNull();
    await leave({ view });
  });

  test('a guest is told the trash is not theirs, and nothing is asked for', async () => {
    let asked = 0;
    const { view } = await open({
      viewer: 'guest',
      over: {
        trash: () => {
          asked += 1;
          return Promise.reject(new ApiError(403, 'FORBIDDEN', 'no'));
        },
      },
    });
    expect(view.getByText('Guests do not see the trash')).toBeDefined();
    expect(asked).toBe(0);
    await leave({ view });
  });

  test('the items with no project have their own: no key, their own words, and the way back to them', async () => {
    const { view } = await open({
      path: 'none/trash',
      entries: [entry(1, 'Işık planı', { number: null, mayRestore: false })],
    });
    expect(rowOf(view, 'Işık planı').textContent).not.toContain('IZM');
    expect(view.getByText('What somebody else deleted is restored by an admin.')).toBeDefined();
    const trail = view.getByRole('navigation', { name: 'Where it is' });
    expect(within(trail).getByRole('link', { name: 'No project' }).getAttribute('href')).toBe(
      '/w/acme/projects/none',
    );
    await leave({ view });
  });
});

describe('Empty the trash', () => {
  const ask = async (view: Opened['view']): Promise<HTMLElement> => {
    await person().click(view.getByRole('button', { name: 'Empty the trash' }));
    return view.getByRole('dialog', { name: 'Empty the trash?' });
  };

  test('asks with the number of items that go, and takes only what was seen', async () => {
    const { view, emptied } = await open();
    const question = await ask(view);
    expect(question.textContent).toContain(
      '5 items are deleted for good, for everyone. This cannot be undone.',
    );
    await person().click(within(question).getByRole('button', { name: 'Empty the trash' }));
    await settle();
    expect(emptied).toEqual([[PROJECT_ID, deletion(1)]]);
    expect(
      await view.findByText('The trash is empty: 5 items were deleted for good'),
    ).toBeDefined();
    await waitFor(() => {
      expectFocusOn(titleOf(view));
    });
    await leave({ view });
  });

  test('its answer lost with some of it left, says that nobody knows and leaves it to be emptied again (#2664)', async () => {
    const { view } = await open({
      over: { emptyTrash: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')) },
    });
    const question = await ask(view);
    await person().click(within(question).getByRole('button', { name: 'Empty the trash' }));
    await settle();
    expect(await view.findByText(/not known whether the trash was emptied/)).toBeDefined();
    expect(view.queryByText(/not emptied to the end/)).toBeNull();
    expect(view.getByRole('button', { name: 'Empty the trash' })).toBeDefined();
    await leave({ view });
  });
});

describe('an item’s own address, the item in the trash', () => {
  const opened = async (
    found: Partial<TrashEntry>,
    projectId: string | null = PROJECT_ID,
  ): Promise<Opened & { readonly here: () => string }> => {
    await import('../item-route');
    let there = false;
    const drawn = await open({
      path: `i/${item(1).id}`,
      over: {
        workItem: () =>
          there
            ? Promise.resolve(recordOf(item(1)))
            : Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'no')),
        trashedItem: () => Promise.resolve({ projectId, entry: entry(3, 'Şömine onarımı', found) }),
        restoreFromTrash: () => {
          there = true;
          return Promise.resolve({
            item: recordOf(item(1)),
            restored: 1,
            movedToTop: false,
            linksDropped: 0,
          });
        },
      },
    });
    return { ...drawn, here: () => hereOf(drawn.view) };
  };

  test('says so, with how long it has left; Restore opens it where it is', async () => {
    const { view, here } = await opened({});
    expect(await view.findByText('“Şömine onarımı” is in the trash')).toBeDefined();
    expect(view.getByText(/27 days left/)).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Restore' }));
    await waitFor(() => {
      expect(here()).toBe(`/w/acme/projects/p/${PROJECT_ID}?item=${item(1).id}`);
    });
    await leave({ view });
  });

  test('says who can bring it back where the person may not, with the way to the trash', async () => {
    const { view, here } = await opened({ mayRestore: false });
    expect(await view.findByText(/restored by the project’s lead or an admin/)).toBeDefined();
    expect(view.queryByRole('button', { name: 'Restore' })).toBeNull();
    await person().click(view.getByRole('button', { name: 'Open the trash' }));
    await settle();
    expect(here()).toBe(`/w/acme/projects/p/${PROJECT_ID}/trash`);
    await leave({ view });
  });

  test('of no project, only an admin brings it back, and the way is to the trash of those', async () => {
    const { view, here } = await opened({ mayRestore: false }, null);
    expect(
      await view.findByText('What somebody else deleted is restored by an admin.'),
    ).toBeDefined();
    await person().click(view.getByRole('button', { name: 'Open the trash' }));
    await settle();
    expect(here()).toBe('/w/acme/projects/none/trash');
    await leave({ view });
  });

  test('on its last day says it goes today, never a day count of none', async () => {
    const { view } = await opened({ purgeAt: new Date().toISOString() });
    expect(await view.findByText(/Goes for good today/)).toBeDefined();
    await leave({ view });
  });
});
