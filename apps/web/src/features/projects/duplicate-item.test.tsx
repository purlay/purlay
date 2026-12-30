/** An item duplicated from its menu (D-526): what is asked for and said, for whom it is there, and once however often it is sent. */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import type {
  DuplicateWorkItemRequest,
  MadeFromItemTemplate,
  SnapshotItem,
  WorkItem,
} from '@purlay/types';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { ApiError } from '../../data/errors';
import { serverTime } from '../../data/server-time';
import { systemClock } from '../../system-clock';
import { IDS, WHEN } from '../../testing/fixtures';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  ITEMS,
  PROJECT,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';

installDom();
tallViewports();
afterEach(async () => {
  await clearToasts();
});

const SOURCE = 'Tadilat firması seçimi';
const [ALONE, WITH_SUB_ITEMS] = ['Duplicate', 'Duplicate with sub-items'];

const menuOf = async (world: World, title: string): Promise<HTMLElement> => {
  fireEvent.contextMenu(rowOf(world, title));
  return await world.view.findByRole('menu');
};
const press = async (world: World, title: string, name: string): Promise<void> => {
  await person().click(within(await menuOf(world, title)).getByRole('menuitem', { name }));
  await settle();
};
/** The two entries, where a menu has them. */
const offered = (menu: HTMLElement): readonly string[] =>
  within(menu)
    .getAllByRole('menuitem')
    .map(({ textContent }) => textContent)
    .filter((name) => name.startsWith(ALONE));

/** The menu of the stage Plan, which is its group's heading in the List, in the panel it is open in. */
const stageMenuOf = async (world: World): Promise<HTMLElement> => {
  const panel = await waitFor(() => {
    const drawn = world.view.container.querySelector<HTMLElement>('[data-item-panel]');
    if (drawn === null) throw new Error('no panel');
    return drawn;
  });
  await person().click(within(panel).getByRole('button', { name: 'More' }));
  return await world.view.findByRole('menu');
};

/** The item as an answer of the server says it. */
const wholeOf = (row: SnapshotItem, itemId: string, number: number): WorkItem => ({
  id: itemId,
  title: row.title,
  body: '',
  bodyFormat: 'markdown',
  state: 'open',
  priority: row.priority,
  assigneeId: row.assigneeId,
  createdBy: IDS.me,
  createdAt: WHEN,
  updatedAt: WHEN,
  updatedBy: null,
  projectId: PROJECT.id,
  typeId: row.typeId,
  statusId: row.statusId,
  parentId: row.parentId,
  number,
  depth: row.depth,
  rank: 'V',
  startsOn: null,
  dueOn: null,
  estimateMinutes: null,
  remainingMinutes: null,
  completedAt: null,
  commentCount: 0,
});

type Ask = readonly [string, DuplicateWorkItemRequest];

/** Answers a copy numbered 41 and up, with one under it where asked, once `answers` lets it. */
const server = (
  answers: (ask: number) => Promise<void> = () => Promise.resolve(),
  left: MadeFromItemTemplate['left'] = [],
): {
  readonly asked: Ask[];
  readonly over: {
    readonly duplicateWorkItem: (
      workspaceId: string,
      itemId: string,
      input: DuplicateWorkItemRequest,
    ) => Promise<MadeFromItemTemplate>;
  };
} => {
  const asked: Ask[] = [];
  return {
    asked,
    over: {
      duplicateWorkItem: async (_workspace, itemId, input): Promise<MadeFromItemTemplate> => {
        asked.push([itemId, input]);
        await answers(asked.length);
        const source = ITEMS.find((each) => each.id === itemId) ?? item(1);
        const copy = wholeOf(source, input.id, 41);
        const under = { ...wholeOf(source, id(700), 42), parentId: input.id };
        return { items: input.subItems ? [copy, under] : [copy], left };
      },
    },
  };
};

describe('Duplicate', () => {
  test('makes a copy, alone or with what is under it, and says which item it was made from', async () => {
    const { asked, over } = server();
    const world = await open({ over });
    const key = `${PROJECT.key}-${String(ITEMS.find(({ title }) => title === SOURCE)?.number)}`;
    await press(world, SOURCE, ALONE);
    expect(world.view.getByText(`${PROJECT.key}-41 made from ${key}`)).toBeDefined();
    await clearToasts();
    await press(world, SOURCE, WITH_SUB_ITEMS);
    expect(world.view.getByText(`${PROJECT.key}-41 and 1 sub-item made from ${key}`)).toBeDefined();
    expect(asked.map(([itemId, { subItems }]) => [itemId, subItems])).toEqual([
      [id(4), false],
      [id(4), true],
    ]);
    // Two copies, under an id each.
    expect(new Set(asked.map(([, input]) => input.id)).size).toBe(2);
    await leave(world);
  });

  test('says what was gone of the item and is left out', async () => {
    const { over } = server(undefined, [{ kind: 'person', count: 1 }]);
    const world = await open({ over });
    await press(world, SOURCE, ALONE);
    expect(world.view.getByText(/Left out, .* 1 person/u)).toBeDefined();
    await leave(world);
  });

  test('pressed again after an answer that was lost asks for the same copy; while one waits, for nothing', async () => {
    let answer: (() => void) | undefined;
    const { asked, over } = server(async (ask) => {
      if (ask === 1) throw new ApiError(0, 'NETWORK', 'lost');
      if (ask === 2)
        await new Promise<void>((resolve) => {
          answer = resolve;
        });
    });
    const world = await open({ over });
    await press(world, SOURCE, ALONE);
    expect(world.view.getByText(/^Not duplicated\./u)).toBeDefined();
    await press(world, SOURCE, ALONE);
    await press(world, SOURCE, ALONE);
    expect(asked).toHaveLength(2);
    expect(asked[1]).toEqual(asked[0] ?? ['', { id: '', subItems: false }]);
    answer?.();
    await waitFor(() => {
      expect(world.view.getByText(/-41 made from/u)).toBeDefined();
    });
    // That one is made: the next is another.
    await press(world, SOURCE, ALONE);
    expect(asked).toHaveLength(3);
    expect(asked[2]?.[1].id).not.toBe(asked[0]?.[1].id ?? '');
    await leave(world);
  });

  test('an id taken by a copy that is in the trash by now is let go: another is made, with one press', async () => {
    const { asked, over } = server((ask) =>
      ask === 3
        ? Promise.resolve()
        : Promise.reject(
            ask === 1
              ? new ApiError(0, 'NETWORK', 'lost')
              : new ApiError(409, 'WORK_ITEM_ID_REUSED', 'reused'),
          ),
    );
    const world = await open({ over });
    await press(world, SOURCE, ALONE);
    await press(world, SOURCE, ALONE);
    const ids = asked.map(([, { id: asId }]) => asId);
    expect(ids).toHaveLength(3);
    expect(ids[1]).toBe(must(ids[0]));
    expect(ids[2]).not.toBe(must(ids[0]));
    expect(world.view.getByText(/-41 made from/u)).toBeDefined();
    await leave(world);
  });

  test('is asked for by the server’s time, not by a computer’s clock that is ahead', async () => {
    const ahead = 6 * 60_000;
    const real = systemClock.now();
    const now = spyOn(systemClock, 'now').mockImplementation(
      () => new Date(real.getTime() + ahead),
    );
    try {
      serverTime.answered(systemClock.now(), real.toUTCString());
      const { asked, over } = server();
      const world = await open({ over });
      await press(world, SOURCE, ALONE);
      const made = Number.parseInt(must(asked[0])[1].id.replaceAll('-', '').slice(0, 12), 16);
      expect(made).toBeLessThanOrEqual(real.getTime() + 1_000);
      await leave(world);
    } finally {
      now.mockRestore();
      serverTime.answered(systemClock.now(), systemClock.now().toUTCString());
    }
  });

  test('is there for a member, but not on a stage unless they lead the project, nor for a guest', async () => {
    const path = `?item=${id(1)}`;
    const member = await open({ role: 'member', over: server().over });
    expect(offered(await menuOf(member, SOURCE))).toEqual([ALONE, WITH_SUB_ITEMS]);
    await leave(member);
    const onStage = await open({ role: 'member', path, over: server().over });
    expect(offered(await stageMenuOf(onStage))).toEqual([]);
    await leave(onStage);
    const lead = await open({
      role: 'member',
      path,
      project: { ...PROJECT, leadId: IDS.me },
      over: server().over,
    });
    expect(offered(await stageMenuOf(lead))).toEqual([ALONE, WITH_SUB_ITEMS]);
    await leave(lead);
    const guest = await open({ guest: true, over: server().over });
    expect(offered(await menuOf(guest, SOURCE))).toEqual([]);
    await leave(guest);
  });
});
