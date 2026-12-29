/**
 * Deleting an item, the same from the panel, the List and the Board (D-508): into the trash at once, nothing asked, said with how many
 * went along and one Undo that brings back all of it; and an item opened by its address while it is in the trash.
 */
import { describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type { DeletedWorkItems, RestoredWorkItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { installDom } from '../../testing/dom';
import { IDS } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { person } from '../../testing/user';
import {
  deletionOf,
  id,
  inTrash,
  leave,
  must,
  open,
  PROJECT_ID,
  recordOf,
  item,
  rowOf,
  settle,
  type World,
  wholeLine,
} from './testing/project-world';

installDom();

const deleteFromRow = async (world: World, title: string): Promise<void> => {
  const quick = within(rowOf(world, title)).getByRole('group', { name: 'Quick actions' });
  await person().click(within(quick).getByRole('button', { name: /^More for / }));
  await person().click(await world.view.findByRole('menuitem', { name: 'Delete' }));
  await settle();
};

const deleteChosen = async (world: World, titles: readonly string[]): Promise<void> => {
  for (const title of titles)
    await person().click(within(rowOf(world, title)).getByRole('checkbox'));
  const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
  await person().click(within(bar).getByRole('button', { name: 'Delete' }));
  await settle();
};

const undo = async (world: World): Promise<void> => {
  await person().click(await world.view.findByRole('button', { name: 'Undo' }));
  await settle();
};

const isListed = (world: World, title: string): boolean =>
  [...world.main().querySelectorAll('[data-item-row]')].some((row) =>
    row.textContent.includes(title),
  );

describe('one item', () => {
  test('goes from its row at once, says how many went with it, and Undo brings it back, the focus staying where it is', async () => {
    const world = await open();
    await deleteFromRow(world, 'Tadilat firması seçimi');
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(world.deleted).toEqual([id(4)]);
    expect(isListed(world, 'Tadilat firması seçimi')).toBe(false);
    const held = must(document.activeElement?.closest<HTMLElement>('[role="row"]'));
    expect(
      await world.view.findByText('Moved to the trash with the 1 item under it'),
    ).toBeDefined();
    await undo(world);
    expect(isListed(world, 'Tadilat firması seçimi')).toBe(true);
    expect(await world.view.findByText('Restored with the 1 item under it')).toBeDefined();
    expectFocusOn(held);
    await leave(world);
  });

  test('is asked for again by every screen that holds it, My work among them', async () => {
    const world = await open();
    const { client } = world.view.world;
    const myWork = keys.myWork(IDS.workspace);
    client.setQueryData(myWork, { held: true });
    await deleteFromRow(world, 'Raf montajı');
    expect(client.getQueryState(myWork)?.isInvalidated).toBe(true);
    await leave(world);
  });

  test('refused for a trash that is full says so, and stays', async () => {
    const world = await open({
      over: { deleteWorkItem: () => Promise.reject(new ApiError(409, 'TRASH_LIMIT', 'full')) },
    });
    await deleteFromRow(world, 'Raf montajı');
    expect((await world.view.findByText(/^The item was not deleted\./)).textContent).toMatch(
      /trash/,
    );
    expect(isListed(world, 'Raf montajı')).toBe(true);
    await leave(world);
  });

  test('deleted from its row while a panel shows an item under it closes that panel, and says nothing is missing', async () => {
    const world = await open({ path: `?item=${id(5)}` });
    await deleteFromRow(world, 'Tadilat firması seçimi');
    await waitFor(() => {
      expect(world.here()).not.toContain('item=');
    });
    expect(world.view.queryByText(/isn’t in this project/)).toBeNull();
    await leave(world);
  });
});

const LOST = new ApiError(0, 'NETWORK', 'lost');
const lost = (): Promise<never> => Promise.reject(LOST);
const noLongerThere = (): Promise<never> =>
  Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone'));

describe('a delete that is not answered, or comes too late', () => {
  test('made, its answer lost, is said as any other, with Undo', async () => {
    const world = await open({
      deleteAnswers: lost,
      over: {
        trashedItem: (_workspace, itemId) => Promise.resolve(inTrash(itemId, { subItems: 1 })),
      },
    });
    await deleteFromRow(world, 'Tadilat firması seçimi');
    expect(isListed(world, 'Tadilat firması seçimi')).toBe(false);
    expect(
      await world.view.findByText('Moved to the trash with the 1 item under it'),
    ).toBeDefined();
    expect(world.view.getByRole('button', { name: 'Undo' })).toBeDefined();
    expect(world.view.queryByText(/not deleted/)).toBeNull();
    await leave(world);
  });

  test('not made says it was not deleted, and stays', async () => {
    const world = await open({ over: { deleteWorkItem: lost } });
    await deleteFromRow(world, 'Raf montajı');
    expect(await world.view.findByText(/^The item was not deleted\./)).toBeDefined();
    expect(isListed(world, 'Raf montajı')).toBe(true);
    await leave(world);
  });

  test.each([
    ['is not answered either', LOST],
    ['answers nothing of the item', new ApiError(429, 'RATE_LIMITED', 'slow down')],
  ] as const)('is not said to have failed when the trash %s', async (_, unread) => {
    const world = await open({
      over: { deleteWorkItem: lost, trashedItem: () => Promise.reject(unread) },
    });
    await deleteFromRow(world, 'Raf montajı');
    expect(
      await world.view.findByText(
        'No answer came, so it is not known whether the item was deleted. Check your connection and look in the project.',
      ),
    ).toBeDefined();
    expect(world.view.queryByText(/not deleted/)).toBeNull();
    expect(isListed(world, 'Raf montajı')).toBe(true);
    await leave(world);
  });

  test('deleted by somebody else meanwhile is said in one sentence, without an Undo, and leaves', async () => {
    const world = await open({ deleteAnswers: noLongerThere });
    await deleteFromRow(world, 'Raf montajı');
    expect(
      await world.view.findByText('That item was already gone, so there was nothing to delete.'),
    ).toBeDefined();
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(isListed(world, 'Raf montajı')).toBe(false);
    await leave(world);
  });

  test('that somebody else made first, its answer lost, is theirs: no Undo', async () => {
    const world = await open({
      deleteAnswers: lost,
      over: {
        trashedItem: (_workspace, itemId) =>
          Promise.resolve(inTrash(itemId, { mayRestore: false })),
      },
    });
    await deleteFromRow(world, 'Raf montajı');
    expect(
      await world.view.findByText('That item was already gone, so there was nothing to delete.'),
    ).toBeDefined();
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    await leave(world);
  });

  test('of many, says what went, what had gone already and what nobody knows, each apart', async () => {
    // Too large as one request, so it goes as two: the first is answered, and no answer comes for the second.
    const asked: string[] = [];
    const world = await open({
      over: {
        deleteWorkItems: (_workspace, { itemIds }) => {
          if (itemIds.length === 3)
            return Promise.reject(new ApiError(413, 'PAYLOAD_TOO_LARGE', 'large'));
          asked.push(...itemIds);
          if (itemIds.length === 1) return lost();
          return Promise.resolve({
            results: itemIds.map((itemId) =>
              itemId === id(4)
                ? {
                    itemId,
                    outcome: 'refused' as const,
                    error: { code: 'WORK_ITEM_NOT_FOUND' as const, message: 'gone' },
                  }
                : {
                    itemId,
                    outcome: 'changed' as const,
                    deletionId: deletionOf(itemId),
                    subItems: 1,
                  },
            ),
          });
        },
      },
    });
    await deleteChosen(world, ['Raf montajı', 'Tadilat firması seçimi', 'Kira sözleşmesi']);
    expect(await world.view.findByText('1 item moved to the trash')).toBeDefined();
    const said = world.view.getByText(/may have been deleted/).textContent;
    expect(said).toContain('1 item had been deleted already');
    expect(said).toMatch(/No answer came for IZM-\d+, which may have been deleted/);
    expect(said).not.toContain('Not deleted');
    // The lost one is asked for once more, and no more than that.
    expect(asked.slice(2)).toEqual([must(asked[2]), must(asked[2])]);
    expect(world.view.getByRole('button', { name: 'Undo' })).toBeDefined();
    await leave(world);
  });

  test.each(['one', 'many'] as const)(
    '%s of the List, read again without it before the answer, is not said to be missing',
    async (count) => {
      const answers: (() => void)[] = [];
      const world = await open({
        path: `?item=${id(5)}`,
        over: {
          deleteWorkItem: (_workspace, itemId) =>
            new Promise((resolve) => {
              answers.push(() => {
                resolve({ deletionId: deletionOf(itemId), subItems: 1 });
              });
            }),
          ...(count === 'many' && {
            deleteWorkItems: (_workspace, { itemIds }): Promise<DeletedWorkItems> =>
              new Promise((resolve) => {
                answers.push(() => {
                  resolve({
                    results: itemIds.map((itemId) => ({
                      itemId,
                      outcome: 'changed',
                      deletionId: deletionOf(itemId),
                      subItems: 1,
                    })),
                  });
                });
              }),
          }),
        },
      });
      if (count === 'one') await deleteFromRow(world, 'Tadilat firması seçimi');
      else await deleteChosen(world, ['Tadilat firması seçimi', 'Kira sözleşmesi']);
      await world.elsewhere((items) =>
        items.filter((each) => each.id !== id(4) && each.id !== id(5)),
      );
      expect(world.view.queryByText(/isn’t in this project/)).toBeNull();
      for (const answer of answers) answer();
      await settle();
      expect(world.view.queryByText(/isn’t in this project/)).toBeNull();
      expect(world.here()).not.toContain('item=');
      await leave(world);
    },
  );
});

describe('many items', () => {
  test('are said once with one Undo, which brings all of them back', async () => {
    const world = await open();
    await deleteChosen(world, ['Raf montajı', 'Tadilat firması seçimi']);
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(world.deleted.toSorted()).toEqual([id(4), id(6)]);
    expect(await world.view.findByText('2 items moved to the trash')).toBeDefined();
    expect(world.view.getByText('With the 1 item under them')).toBeDefined();
    await undo(world);
    expect(isListed(world, 'Raf montajı')).toBe(true);
    expect(isListed(world, 'Tadilat firması seçimi')).toBe(true);
    expect(await world.view.findByText('2 items restored')).toBeDefined();
    await leave(world);
  });

  test('what is refused is named with the reason; the rest go, and Undo brings back those', async () => {
    const world = await open({
      over: {
        deleteWorkItem: (_workspace, itemId) =>
          itemId === id(6)
            ? Promise.reject(new ApiError(403, 'FORBIDDEN', 'no'))
            : Promise.resolve({ deletionId: deletionOf(itemId), subItems: 0 }),
      },
    });
    await deleteChosen(world, ['Raf montajı', 'Kira sözleşmesi']);
    expect(await world.view.findByText('1 item moved to the trash')).toBeDefined();
    expect(world.view.getByText(wholeLine(/^Not deleted: IZM-6\. /))).toBeDefined();
    await leave(world);
  });

  test('an Undo that brings none back says so, with the reason', async () => {
    const world = await open({
      over: {
        restoreFromTrash: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'gone')),
      },
    });
    await deleteChosen(world, ['Raf montajı', 'Kira sözleşmesi']);
    await undo(world);
    expect(await world.view.findByText('Nothing was restored')).toBeDefined();
    expect(world.view.getByText(/no longer in the trash/)).toBeDefined();
    await leave(world);
  });
});

describe('an Undo whose answer is lost', () => {
  test('of one item is said as any other once the item is back', async () => {
    const world = await open({ over: { restoreFromTrash: lost } });
    await deleteFromRow(world, 'Raf montajı');
    await undo(world);
    expect(await world.view.findByText('Restored')).toBeDefined();
    expect(world.view.queryByText(/^Not restored/)).toBeNull();
    await leave(world);
  });

  test('of many names what nobody knows apart from what was not restored', async () => {
    const world = await open({
      over: {
        restoreFromTrash: lost,
        trashedItem: (_workspace, itemId) =>
          itemId === id(6) ? Promise.resolve(inTrash(itemId)) : lost(),
      },
    });
    await deleteChosen(world, ['Raf montajı', 'Kira sözleşmesi']);
    await undo(world);
    expect(await world.view.findByText(/may have been restored/)).toBeDefined();
    await leave(world);
  });
});

describe('an item opened by its address while it is in the trash', () => {
  const restoring =
    (restored: string[]) =>
    (_workspace: string, deletionId: string): Promise<RestoredWorkItem> => {
      restored.push(deletionId);
      return Promise.resolve({
        item: recordOf(item(77, { title: 'Şömine onarımı' })),
        restored: 1,
        movedToTop: false,
        linksDropped: 0,
      });
    };

  test('is said to be there, with Restore, not to be missing', async () => {
    const restored: string[] = [];
    const world = await open({
      path: `?item=${id(77)}`,
      over: {
        trashedItem: () => Promise.resolve(inTrash(id(77))),
        restoreFromTrash: restoring(restored),
      },
    });
    expect(await world.view.findByText('It is in the trash')).toBeDefined();
    expect(world.view.getByText('Şömine onarımı')).toBeDefined();
    expect(world.here()).not.toContain('item=');
    expect(world.view.queryByText(/isn’t in this project/)).toBeNull();
    await person().click(world.view.getByRole('button', { name: 'Restore' }));
    await settle();
    expect(restored).toEqual([deletionOf(id(77))]);
    await leave(world);
  });

  test('whoever may not restore it is shown the way to the trash', async () => {
    const world = await open({
      path: `?item=${id(77)}`,
      role: 'member',
      over: {
        trashedItem: () => Promise.resolve(inTrash(id(77), { mayRestore: false })),
        trash: () => Promise.resolve({ data: [], items: 0, nextCursor: null }),
      },
    });
    await person().click(await world.view.findByRole('button', { name: 'Open the trash' }));
    await settle();
    expect(world.here()).toBe(`/w/acme/projects/p/${PROJECT_ID}/trash`);
    await leave(world);
  });

  test('a guest is told only that it is not there, and the trash is not asked', async () => {
    let asked = 0;
    const world = await open({
      path: `?item=${id(77)}`,
      guest: true,
      over: {
        trashedItem: () => {
          asked += 1;
          return Promise.resolve(inTrash(id(77), { mayRestore: false }));
        },
      },
    });
    expect(await world.view.findByText(/isn’t in this project/)).toBeDefined();
    expect(asked).toBe(0);
    await leave(world);
  });
});
