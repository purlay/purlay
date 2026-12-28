/**
 * What the person's own screen shows after a change or a delete of many items and after its Undo, with no focus taken and no
 * reload: the rows, the groups' heads and their counts, the open panel, and the screens gone back to since (My work, the
 * overview's counts). What was refused is as it was on every one of them.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import { IDS } from '../../../testing/fixtures';
import {
  DONE,
  PROJECT_ID,
  STAGE,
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
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const MINE = ['Boya', 'Zemin', 'Tabela'] as const;
/** The one the server refuses to finish. */
const REFUSED = id(12);

const LIST = `/w/acme/projects/p/${PROJECT_ID}?group=status&item=${id(10)}`;

interface Own {
  readonly world: World;
  /** How often each was asked for. */
  readonly reads: { overview: number; panel: number };
}

/** Three items of the person's under a stage, grouped by status with the first one's panel open; My work was looked at before. */
const openOwn = async (): Promise<Own> => {
  const reads = { overview: 0, panel: 0 };
  const now: { world?: World } = {};
  const items = [
    item(1, { typeId: STAGE, title: 'Plan' }),
    ...MINE.map((title, at) =>
      item(10 + at, { parentId: id(1), depth: 2, title, assigneeId: IDS.me }),
    ),
  ];
  const world = await open({
    path: `?group=status&item=${id(10)}`,
    items,
    refuse: (itemId, request) => itemId === REFUSED && request.status === DONE,
    over: {
      myWork: (_workspace, query) => {
        const mine = (now.world?.items() ?? items).filter(
          (each) =>
            each.assigneeId === IDS.me && (query.state === undefined || each.state === query.state),
        );
        return Promise.resolve({
          data: mine.map(recordOf),
          nextCursor: null,
          placements: {},
        });
      },
      projectOverview: () => {
        reads.overview += 1;
        return Promise.resolve({ rows: [], noProjectCount: 0, myOpenCount: 1 });
      },
      workItem: (_workspace, itemId) => {
        reads.panel += 1;
        const held = (now.world?.items() ?? items).find((each) => each.id === itemId);
        return Promise.resolve(recordOf(must(held)));
      },
    },
  });
  now.world = world;
  return { world, reads };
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

/** What My work lists, still to do and under Done lately. */
const inMyWork = async (
  world: World,
): Promise<{ readonly open: readonly string[]; readonly done: readonly string[] }> => {
  await goTo(world, '/w/acme/projects/mine');
  await waitFor(() => {
    expect(world.main().querySelector('[data-item-row]')).not.toBeNull();
  });
  const rows = [...world.main().querySelectorAll('[data-item-row]')];
  const isOpen = (title: string): boolean => rows.some((row) => row.textContent.includes(title));
  const shown = world.main().textContent;
  return {
    open: MINE.filter(isOpen),
    // Done lately's lines are the only others that name an item.
    done: MINE.filter((title) => !isOpen(title) && shown.includes(title)),
  };
};

const ALL_OPEN = { open: [...MINE], done: [] };

const headsOf = (world: World): readonly string[] =>
  [...world.main().querySelectorAll('[data-group-row]')].map(
    (row) => row.getAttribute('aria-label') ?? '',
  );

const panelOf = (world: World): HTMLElement =>
  must(world.view.container.querySelector<HTMLElement>('[data-item-panel]'));

const chooseAll = async (world: World): Promise<void> => {
  for (const title of MINE)
    await person().click(
      within(rowOf(world, title)).getByRole('checkbox', { name: `Select ${title}` }),
    );
  await settle();
};

const bar = (world: World): HTMLElement =>
  world.view.getByRole('toolbar', { name: 'Selected items' });

const undo = async (world: World): Promise<void> => {
  await person().click(world.view.getByRole('button', { name: 'Undo' }));
  await settle();
};

/** Finishes the three from the bar, which the server refuses for one. */
const finishAll = async (world: World): Promise<void> => {
  await chooseAll(world);
  await person().click(within(bar(world)).getByRole('button', { name: 'Status' }));
  await person().click(await world.view.findByRole('menuitemradio', { name: /^Done/ }));
  await settle();
};

describe('the person’s own screen', () => {
  test('My work, looked at before, shows a change of many and its Undo when it is gone back to', async () => {
    const { world } = await openOwn();
    expect(await inMyWork(world)).toEqual(ALL_OPEN);
    await goTo(world, LIST);
    await finishAll(world);
    // The refused one alone is still to do.
    expect(await inMyWork(world)).toEqual({ open: ['Tabela'], done: ['Boya', 'Zemin'] });
    // Undo pressed on My work itself.
    await undo(world);
    expect(await inMyWork(world)).toEqual(ALL_OPEN);
    await leave(world);
  });

  test('a change of many and its Undo are on the rows, the heads, the open panel and the overview at once', async () => {
    const { world, reads } = await openOwn();
    const before = headsOf(world);
    const asked = { ...reads };
    await finishAll(world);
    expect(headsOf(world).find((head) => head.startsWith('To do'))).toContain('1 item');
    expect(headsOf(world).find((head) => head.startsWith('Done'))).toContain('2 items');
    expect(rowOf(world, 'Tabela').textContent).toContain('To do');
    expect(within(panelOf(world)).getByRole('button', { name: /^Status/ }).textContent).toContain(
      'Done',
    );
    expect(reads.overview).toBeGreaterThan(asked.overview);
    expect(reads.panel).toBeGreaterThan(asked.panel);

    const again = { ...reads };
    await undo(world);
    expect(reads.overview).toBeGreaterThan(again.overview);
    expect(reads.panel).toBeGreaterThan(again.panel);
    expect(headsOf(world)).toEqual(before);
    expect(within(panelOf(world)).getByRole('button', { name: /^Status/ }).textContent).toContain(
      'To do',
    );
    await leave(world);
  });

  test('a delete of many and its Undo are on the rows, the heads, the overview and My work at once', async () => {
    const { world, reads } = await openOwn();
    expect(await inMyWork(world)).toEqual(ALL_OPEN);
    await goTo(world, LIST);
    const before = headsOf(world);
    for (const title of ['Boya', 'Zemin'])
      await person().click(
        within(rowOf(world, title)).getByRole('checkbox', { name: `Select ${title}` }),
      );
    const asked = { ...reads };
    await person().click(within(bar(world)).getByRole('button', { name: 'Delete' }));
    await settle();
    expect(headsOf(world).find((head) => head.startsWith('To do'))).toContain('1 item');
    expect(reads.overview).toBeGreaterThan(asked.overview);
    expect(await inMyWork(world)).toEqual({ open: ['Tabela'], done: [] });

    await undo(world);
    expect(await inMyWork(world)).toEqual(ALL_OPEN);
    await goTo(world, `/w/acme/projects/p/${PROJECT_ID}?group=status`);
    expect(headsOf(world)).toEqual(before);
    await leave(world);
  });
});
