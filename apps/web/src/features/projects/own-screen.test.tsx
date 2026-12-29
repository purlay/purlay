/**
 * My work after a change of one item made on its project's screen, from its row or from its panel: a person who looked at My
 * work before finds the change there when they go back, with no focus taken and no reload.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import { IDS } from '../../testing/fixtures';
import {
  DONE,
  PROJECT_ID,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  recordOf,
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

const MINE = ['Boya', 'Zemin'] as const;
const LIST = `/w/acme/projects/p/${PROJECT_ID}?group=status&item=${id(10)}`;

/** Two items of the person's own, the first one's panel open. */
const openOwn = async (arrives?: (itemId: string) => Promise<void>): Promise<World> => {
  const now: { world?: World } = {};
  const items = MINE.map((title, at) => item(10 + at, { title, assigneeId: IDS.me }));
  /** The items the server took a finish of. */
  const finished = (itemId: string): boolean =>
    now.world?.items().find((each) => each.id === itemId)?.statusId === DONE;
  const world = await open({
    path: `?group=status&item=${id(10)}`,
    items,
    ...(arrives === undefined ? {} : { arrives }),
    over: {
      myWork: (_workspace, query) =>
        Promise.resolve({
          data: items
            .map((each) => (finished(each.id) ? { ...each, state: 'done' as const } : each))
            .filter((each) => query.state === undefined || each.state === query.state)
            .map(recordOf),
          nextCursor: null,
          placements: {},
        }),
    },
  });
  now.world = world;
  return world;
};

/** Another address, as a link opens it: nothing is loaded anew and the window's focus stays. */
const goTo = async (world: World, path: string): Promise<void> => {
  const { history } = world.view.world;
  history.push(path);
  history.push(`${path}#on`);
  act(() => {
    history.back();
  });
  await settle();
};

/** The person's items My work lists as still to do. */
const openInMyWork = async (world: World): Promise<readonly string[]> => {
  await goTo(world, '/w/acme/projects/mine');
  await waitFor(() => {
    if (world.main().querySelector('[data-item-row]') === null)
      throw new Error(`no row in: ${world.main().textContent}`);
  });
  const rows = [...world.main().querySelectorAll('[data-item-row]')];
  return MINE.filter((title) => rows.some((row) => row.textContent.includes(title)));
};

const finishFrom = async (world: World, place: HTMLElement): Promise<void> => {
  await person().click(within(place).getByRole('button', { name: /^Status of Boya/ }));
  await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
  await settle();
};

const panelOf = (world: World): HTMLElement =>
  must(world.view.container.querySelector<HTMLElement>('[data-item-panel]'));

describe('My work after one item is finished on its project’s screen', () => {
  test('a change in the panel reads the overview again and nothing else that is on screen', async () => {
    const world = await openOwn();
    const asked: unknown[] = [];
    const cache = world.view.world.client.getQueryCache();
    cache.subscribe((event) => {
      if (event.type !== 'updated' || event.action.type !== 'fetch') return;
      const query = cache.get(event.query.queryHash);
      // The panel's first reads are not the change's: only what was already answered is read again.
      if (query?.state.data !== undefined) asked.push(query.queryKey[2]);
    });
    await finishFrom(world, panelOf(world));
    expect(asked).toEqual(['overview']);
    await leave(world);
  });

  test('looked at before, it holds a change made in the row', async () => {
    const world = await openOwn();
    expect(await openInMyWork(world)).toEqual([...MINE]);
    await goTo(world, LIST);
    await finishFrom(world, rowOf(world, 'Boya'));
    expect(await openInMyWork(world)).toEqual(['Zemin']);
    await leave(world);
  });

  test('gone back to before the server has answered, it holds the change once it has', async () => {
    const answer = Promise.withResolvers<undefined>();
    const world = await openOwn(() => answer.promise);
    expect(await openInMyWork(world)).toEqual([...MINE]);
    await goTo(world, LIST);
    await finishFrom(world, rowOf(world, 'Boya'));
    expect(await openInMyWork(world)).toEqual([...MINE]);
    answer.resolve(undefined);
    await settle();
    expect(await openInMyWork(world)).toEqual(['Zemin']);
    await leave(world);
  });

  test('looked at before, it holds a change made in the panel', async () => {
    const world = await openOwn();
    expect(await openInMyWork(world)).toEqual([...MINE]);
    await goTo(world, LIST);
    await finishFrom(world, panelOf(world));
    expect(await openInMyWork(world)).toEqual(['Zemin']);
    await leave(world);
  });
});
