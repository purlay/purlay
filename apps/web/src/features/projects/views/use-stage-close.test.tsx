/**
 * The rest of a stage moved to the next one as it closes: the items stand there in the order they had, whatever order their
 * changes would reach the server in and also past one it refuses; Undo puts them back in their places, never over somebody
 * else's move.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  DOING,
  DONE,
  OTHER_PROJECT_ID,
  PROJECT_ID,
  STAGE,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  settle,
  stageOf,
  tallViewports,
  type World,
  wholeLine,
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

/** The first stage and the items under it as they stood, with the next stage. */
const PLAN_AS_IT_STOOD = ['Plan', 'Sıra 1', 'Sıra 2', 'Sıra 3', 'Sıra 4', 'Sıra 5', 'Hazırlık'];

/** What the server answers a move that would take a branch too deep. */
const TOO_DEEP = new ApiError(409, 'DEPTH_LIMIT', 'Too deep.');

/** What the server answers a move under an item it does not have, or will not have the moved one under. */
const PARENT_GONE = new ApiError(400, 'VALIDATION_FAILED', 'Refused.', {
  parentId: 'Choose an item of the same project.',
});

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
      refuse: (itemId) => itemId === id(21) && TOO_DEEP,
    });
    await moveRestAndClose(world);
    expect(statusesOf(world, PLAN)).toEqual([]);
    expect(world.view.queryByText('Closed Plan')).toBeNull();
    expect(world.view.getByText('Moved 3 items to Hazırlık')).toBeDefined();
    expect(
      world.view.getByText(wholeLine('Not changed: IZM-21 (it would be too deep there)')),
    ).toBeDefined();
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
    expect(
      world.view.getByText(wholeLine('Not put back: IZM-21 (it changed meanwhile)')),
    ).toBeDefined();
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

  /** Leaves the List while the second item is on its way, then lets the run end. */
  const leftMidRun = async (go: (world: World) => Promise<void>): Promise<World> => {
    let arrive: () => void = () => undefined;
    const held = new Promise<void>((resolve) => {
      arrive = resolve;
    });
    const world = await open({
      items: FIVE,
      arrives: (itemId) => (itemId === id(21) ? held : Promise.resolve()),
    });
    await moveRestAndClose(world);
    expect(world.updated).toHaveLength(2);
    await go(world);
    arrive();
    await settle();
    expect(statusesOf(world, PLAN)).toEqual([DONE]);
    return world;
  };

  const toBoard = async (world: World): Promise<void> => {
    await person().click(within(world.main()).getByRole('link', { name: 'Board' }));
    await settle();
  };

  const toProject = async (world: World, projectId: string): Promise<void> => {
    const { history } = world.view.world;
    history.push(`/w/acme/projects/p/${projectId}`);
    // The address is told as the browser tells it, by going back to it.
    history.push('/w/acme/projects');
    act(() => {
      history.back();
    });
    await settle();
  };

  const toAnotherProject = (world: World): Promise<void> => toProject(world, OTHER_PROJECT_ID);

  test('Undo puts every item back in its place though the List was left for the Board mid-run', async () => {
    const world = await leftMidRun(toBoard);
    await undo(world);
    expect(world.view.queryAllByText(/^Not put back/)).toHaveLength(0);
    await person().click(within(world.main()).getByRole('link', { name: 'List' }));
    await settle();
    expect(drawn(world).slice(0, 7)).toEqual(PLAN_AS_IT_STOOD);
    await leave(world);
  });

  test('Undo puts every item back in its place though the project was left for another mid-run', async () => {
    const world = await leftMidRun(toAnotherProject);
    expect(world.view.queryAllByText('Sıra 9')).toHaveLength(0);
    await undo(world);
    expect(world.view.queryAllByText(/^Not put back/)).toHaveLength(0);
    await toProject(world, PROJECT_ID);
    expect(drawn(world).slice(0, 7)).toEqual(PLAN_AS_IT_STOOD);
    await leave(world);
  });

  test('Undo from another project leaves an item somebody moved on meanwhile where they put it, and says so', async () => {
    const world = await leftMidRun(toAnotherProject);
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(21) ? { ...each, parentId: LATER } : each)),
    );
    const sentBefore = world.updated.length;
    await undo(world);
    expect(world.updated.slice(sentBefore).map((each) => each.itemId)).toEqual([
      PLAN,
      id(20),
      id(23),
      id(24),
    ]);
    expect(
      world.view.getByText(wholeLine('Not put back: IZM-21 (it changed meanwhile)')),
    ).toBeDefined();
    await leave(world);
  });

  test('Undo puts an item first where nothing it followed is there any more', async () => {
    const world = await open({ items: FIVE });
    await moveRestAndClose(world);
    // The first item, moved on by somebody since, stays with them; the second followed it alone.
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(20) ? { ...each, parentId: LATER } : each)),
    );
    await undo(world);
    const rows = drawn(world);
    expect(rows.slice(0, rows.indexOf('Hazırlık'))).toEqual([
      'Plan',
      'Sıra 2',
      'Sıra 3',
      'Sıra 4',
      'Sıra 5',
    ]);
    await leave(world);
  });

  test('a lost connection is asked over once, then said once: nobody knows of the items, and the stage stays open', async () => {
    const world = await open({
      items: FIVE,
      refuse: () => new ApiError(0, 'NETWORK', 'No answer.'),
    });
    const before = drawn(world);
    await moveRestAndClose(world);
    expect(world.manyRequests).toEqual([4, 4]);
    expect(statusesOf(world, PLAN)).toEqual([]);
    expect(world.view.getByText('The connection was lost')).toBeDefined();
    expect(
      world.view.getByText(
        wholeLine(
          'Unknown: IZM-20, IZM-21, IZM-23, and 1 more. Check your connection and try again.',
        ),
      ),
    ).toBeDefined();
    expect(world.view.queryAllByRole('alert')).toHaveLength(1);
    expect(drawn(world)).toEqual(before);
    await leave(world);
  });

  test('Undo is stopped by a lost connection too, and says what is left', async () => {
    let lost = false;
    const world = await open({
      items: FIVE,
      refuse: (itemId) =>
        lost && itemId !== PLAN ? new ApiError(0, 'NETWORK', 'No answer.') : false,
    });
    await moveRestAndClose(world);
    lost = true;
    const sentBefore = world.updated.length;
    await undo(world);
    expect(world.updated[sentBefore]?.itemId).toBe(PLAN);
    expect(world.manyRequests).toEqual([4, 4, 4]);
    expect(world.view.getByText('The connection was lost')).toBeDefined();
    expect(
      world.view.getByText(
        wholeLine(
          'Unknown: IZM-20, IZM-21, IZM-23, and 1 more. Check your connection and try again.',
        ),
      ),
    ).toBeDefined();
    expect(world.view.queryAllByRole('alert')).toHaveLength(1);
    await leave(world);
  });

  test('a next stage deleted meanwhile stops the run, said once', async () => {
    // Deleted once the project is on the screen: the next read of it has no such stage.
    let deleted = false;
    const world = await open({
      items: FIVE,
      refuse: (_itemId, request) => request.parentId === NEXT && PARENT_GONE,
      over: {
        projectSnapshot: () =>
          Promise.resolve({
            projectId: PROJECT_ID,
            items: deleted ? FIVE.filter((each) => each.id !== NEXT) : FIVE,
            links: [],
            linkedItems: [],
          }),
      },
    });
    deleted = true;
    await moveRestAndClose(world);
    expect(world.manyRequests).toEqual([4]);
    expect(world.view.getByText('Nothing was changed')).toBeDefined();
    expect(
      world.view.getByText(
        wholeLine('Remaining: IZM-20, IZM-21, IZM-23, and 1 more. That place is no longer there.'),
      ),
    ).toBeDefined();
    expect(world.view.queryAllByRole('alert')).toHaveLength(1);
    await leave(world);
  });

  test('an item the next stage refuses does not stop the others while the stage is there', async () => {
    const world = await open({
      items: FIVE,
      refuse: (itemId) => itemId === id(21) && PARENT_GONE,
    });
    await moveRestAndClose(world);
    expect(world.view.getByText('Moved 3 items to Hazırlık')).toBeDefined();
    expect(
      world.view.getByText(wholeLine('Not changed: IZM-21 (it can’t go there)')),
    ).toBeDefined();
    await leave(world);
  });

  test('Undo that the server refuses to open the stage for moves nothing back, names what is left, and is there to try again', async () => {
    let shut = false;
    const world = await open({
      items: FIVE,
      refuse: (itemId) => shut && itemId === PLAN && new ApiError(403, 'FORBIDDEN', 'No.'),
    });
    const before = drawn(world);
    await moveRestAndClose(world);
    shut = true;
    const sentBefore = world.updated.length;
    await undo(world);
    expect(world.updated.slice(sentBefore).map((each) => each.itemId)).toEqual([PLAN]);
    const said = world.view.getByText(wholeLine(/^Not put back: IZM-1 /)).textContent;
    expect(said).toBe(
      'Not put back: IZM-1 (only the project’s lead or an admin may). Remaining: IZM-20, IZM-21, IZM-23, and 1 more. They can go back once what they were under is open again.',
    );
    shut = false;
    await person().click(world.view.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(world.view.getByText('Undone: Closed Plan')).toBeDefined();
    expect(drawn(world)).toEqual(before);
    await leave(world);
  });

  test('Undo whose opening of the stage gets no answer says that nobody knows of it, and is there to try again', async () => {
    let lost = false;
    const world = await open({
      items: FIVE,
      refuse: () => lost && new ApiError(0, 'NETWORK', 'No answer.'),
    });
    await moveRestAndClose(world);
    lost = true;
    await undo(world);
    expect(
      world.view.getByText(wholeLine(/^Unknown: IZM-1\. Remaining: .*They can go back once/)),
    ).toBeDefined();
    lost = false;
    await person().click(world.view.getByRole('button', { name: 'Retry' }));
    await settle();
    expect(drawn(world).slice(0, 7)).toEqual(PLAN_AS_IT_STOOD);
    await leave(world);
  });
});

describe('Undo of a stage somebody has changed since', () => {
  /** The stage opened again by somebody else, as in progress. */
  const openedElsewhere = (world: World): Promise<void> =>
    world.elsewhere((items) =>
      items.map((each) =>
        each.id === PLAN
          ? {
              ...each,
              statusId: DOING,
              state: 'open' as const,
              updatedAt: '2026-12-01T08:00:00.000Z',
            }
          : each,
      ),
    );

  test('leaves the stage as they put it, says so, and puts back the items it can', async () => {
    const world = await open({ items: FIVE });
    await moveRestAndClose(world);
    await openedElsewhere(world);
    const sentBefore = world.updated.length;
    await undo(world);
    expect(world.updated.slice(sentBefore).map((each) => each.itemId)).toEqual([
      id(20),
      id(21),
      id(23),
      id(24),
    ]);
    // Of the closing only the rest came back: that is what is said.
    const said = must(world.view.getByText('Undone: Moved 4 items to Hazırlık').closest('div'));
    expect(said.textContent).toContain('Not put back: IZM-1 (it changed meanwhile)');
    expect(drawn(world).slice(0, 7)).toEqual(PLAN_AS_IT_STOOD);
    await leave(world);
  });

  test('leaves it and says so where the stage alone was closed', async () => {
    const world = await open({
      items: FIVE.filter((each) => each.parentId !== PLAN || each.state === 'done'),
    });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    await person().click(
      within(await world.view.findByRole('dialog')).getByRole('button', { name: 'Close stage' }),
    );
    await settle();
    await openedElsewhere(world);
    await undo(world);
    expect(statusesOf(world, PLAN)).toEqual([DONE]);
    expect(world.view.getByText('Nothing was put back')).toBeDefined();
    expect(
      world.view.getByText(wholeLine('Not put back: IZM-1 (it changed meanwhile)')),
    ).toBeDefined();
    await leave(world);
  });

  test('a stage closed alone that the server will not open again is said to stay closed', async () => {
    let shut = false;
    const world = await open({
      items: FIVE.filter((each) => each.parentId !== PLAN || each.state === 'done'),
      refuse: (itemId) => shut && itemId === PLAN && new ApiError(403, 'FORBIDDEN', 'No.'),
    });
    await person().click(
      within(stageOf(world, 'Plan')).getByRole('button', { name: 'Close stage' }),
    );
    await person().click(
      within(await world.view.findByRole('dialog')).getByRole('button', { name: 'Close stage' }),
    );
    await settle();
    shut = true;
    await undo(world);
    expect(statusesOf(world, PLAN)).toHaveLength(2);
    expect(world.view.getByText(/^IZM-1 was not put back: /)).toBeDefined();
    expect(world.view.queryByText(/^Undone/)).toBeNull();
    await leave(world);
  });

  test('says of a stage deleted since that it is no longer there', async () => {
    const world = await open({ items: FIVE });
    await moveRestAndClose(world);
    await world.elsewhere((items) => items.filter((each) => each.id !== PLAN));
    await undo(world);
    expect(statusesOf(world, PLAN)).toEqual([DONE]);
    expect(
      world.view.getByText(wholeLine(/^Not put back: IZM-1 \(it is no longer there\)/)),
    ).toBeDefined();
    await leave(world);
  });
});
