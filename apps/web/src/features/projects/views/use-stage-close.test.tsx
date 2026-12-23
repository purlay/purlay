/**
 * The rest of a stage moved to the next one as it closes: the items stand there in the order they had, whatever order their
 * changes would reach the server in and also past one it refuses; Undo puts them back in their places, never over somebody
 * else's move.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  DONE,
  PROJECT_ID,
  STAGE,
  clearToasts,
  id,
  item,
  leave,
  open,
  settle,
  stageOf,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

beforeEach(() => {
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

const [PLAN, NEXT, LATER] = [id(1), id(2), id(3)];

/** Three stages, and five items under the first: the third done, and read in another order than they stand in. */
const FIVE = [
  item(1, { typeId: STAGE, title: 'Plan', rank: 'B' }),
  item(2, { typeId: STAGE, title: 'Hazırlık', rank: 'D' }),
  item(3, { typeId: STAGE, title: 'Açılış', rank: 'F' }),
  item(9, { parentId: NEXT, depth: 2, rank: 'V', title: 'Sıra 9' }),
  item(24, { parentId: PLAN, depth: 2, rank: 'K', title: 'Sıra 5' }),
  item(21, { parentId: PLAN, depth: 2, rank: 'D', title: 'Sıra 2' }),
  item(23, { parentId: PLAN, depth: 2, rank: 'H', title: 'Sıra 4' }),
  item(20, { parentId: PLAN, depth: 2, rank: 'B', title: 'Sıra 1' }),
  item(22, {
    parentId: PLAN,
    depth: 2,
    rank: 'F',
    title: 'Sıra 3',
    state: 'done',
    statusId: DONE,
  }),
];

/** The first item's change is long on its way: sent beside the others, it would reach the server after them. */
const firstIsLate = async (itemId: string): Promise<void> => {
  if (itemId !== id(20)) return;
  for (let turn = 0; turn < 3; turn += 1)
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
};

const moveRestAndClose = async (world: World): Promise<void> => {
  await person().click(within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }));
  await person().click(
    within(await world.view.findByRole('dialog')).getByRole('button', {
      name: 'Move them to “Hazırlık” and close',
    }),
  );
  await settle();
};

/** The stages and the items as the List draws them, from the top. */
const drawn = (world: World): string[] =>
  [...world.main().querySelectorAll('[data-item-row], [data-stage-row]')].flatMap(
    (row) => /Sıra \d|Plan|Hazırlık|Açılış/.exec(row.textContent)?.[0] ?? [],
  );

const undo = async (world: World): Promise<void> => {
  await person().click(world.view.getByRole('button', { name: 'Undo' }));
  await settle();
};

const statusesOf = (world: World, stageId: string): (string | undefined)[] =>
  world.updated.filter((each) => each.itemId === stageId).map((each) => each.request.status);

describe('a stage closed with its rest moved to the next', () => {
  test('puts them there in the order they stood in, though the first change is slow', async () => {
    const world = await open({ items: FIVE, arrives: firstIsLate });
    await moveRestAndClose(world);
    expect(statusesOf(world, PLAN)).toEqual([DONE]);
    expect(world.view.getByText('Closed Plan')).toBeDefined();
    const rows = drawn(world);
    expect(rows.slice(rows.indexOf('Hazırlık'))).toEqual([
      'Hazırlık',
      'Sıra 9',
      'Sıra 1',
      'Sıra 2',
      'Sıra 4',
      'Sıra 5',
      'Açılış',
    ]);
    await leave(world);
  });

  test('is said in one toast, the count in it, and never first as a move alone', async () => {
    const world = await open({ items: FIVE });
    // Every text a toast has shown as its first line, in turn.
    const said: string[] = [];
    const watch = new MutationObserver(() => {
      const line = world.view.queryByText(/^(Moved \d+ items to Hazırlık|Closed Plan)$/, {
        ignore: '.block',
      });
      const words = line?.firstChild?.textContent ?? '';
      if (words !== '' && said.at(-1) !== words) said.push(words);
    });
    watch.observe(document.body, { childList: true, subtree: true, characterData: true });
    await moveRestAndClose(world);
    watch.disconnect();
    expect(said).toEqual(['Closed Plan']);
    expect(world.view.getByText('Moved 4 items to Hazırlık')).toBeDefined();
    expect(world.view.getAllByRole('button', { name: 'Undo' })).toHaveLength(1);
    await leave(world);
  });

  test('says the move on its own, with its Undo, where the server refuses the close after it', async () => {
    const world = await open({ items: FIVE, refuse: (itemId) => itemId === PLAN });
    const before = drawn(world);
    await moveRestAndClose(world);
    expect(world.view.queryAllByText('Closed Plan')).toHaveLength(0);
    expect(world.view.getByText('Moved 4 items to Hazırlık')).toBeDefined();
    await undo(world);
    expect(drawn(world)).toEqual(before);
    await leave(world);
  });

  test('moves the others in order past one the server refuses, names that one and leaves the stage open', async () => {
    const world = await open({
      items: FIVE,
      arrives: firstIsLate,
      refuse: (itemId) => itemId === id(21),
    });
    await moveRestAndClose(world);
    expect(statusesOf(world, PLAN)).toEqual([]);
    expect(world.view.queryByText('Closed Plan')).toBeNull();
    expect(world.view.getByText('Moved 3 items to Hazırlık')).toBeDefined();
    expect(world.view.getByText('Not changed: IZM-21')).toBeDefined();
    expect(drawn(world)).toEqual([
      'Plan',
      'Sıra 2',
      'Sıra 3',
      'Hazırlık',
      'Sıra 9',
      'Sıra 1',
      'Sıra 4',
      'Sıra 5',
      'Açılış',
    ]);
    await leave(world);
  });

  test('Undo opens the stage again and puts each back in its place', async () => {
    const world = await open({ items: FIVE, arrives: firstIsLate });
    const before = drawn(world);
    await moveRestAndClose(world);
    await undo(world);
    expect(statusesOf(world, PLAN)).toHaveLength(2);
    expect(drawn(world)).toEqual(before);
    await leave(world);
  });

  test('Undo leaves an item somebody moved on since where they put it, and says so', async () => {
    const world = await open({ items: FIVE });
    await moveRestAndClose(world);
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(21) ? { ...each, parentId: LATER } : each)),
    );
    const sentBefore = world.updated.length;
    await undo(world);
    expect(world.updated.slice(sentBefore).map((each) => each.itemId)).not.toContain(id(21));
    expect(world.view.getByText('Not put back: IZM-21')).toBeDefined();
    // Sıra 2 is under Açılış, which is folded.
    expect(drawn(world)).toEqual([
      'Plan',
      'Sıra 1',
      'Sıra 3',
      'Sıra 4',
      'Sıra 5',
      'Hazırlık',
      'Sıra 9',
      'Açılış',
    ]);
    await leave(world);
  });

  test('Undo that the server refuses to open the stage for moves nothing back', async () => {
    let shut = false;
    const world = await open({ items: FIVE, refuse: (itemId) => shut && itemId === PLAN });
    await moveRestAndClose(world);
    shut = true;
    const sentBefore = world.updated.length;
    await undo(world);
    expect(world.updated.slice(sentBefore).map((each) => each.itemId)).toEqual([PLAN]);
    await leave(world);
  });
});
