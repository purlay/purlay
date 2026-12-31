/** What the Board hands its parts (#2333), each asked through the screen: its menus, its marks' tip, the palette, a long column. */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, renderHook, within } from '@testing-library/react';
import { en } from '../../../i18n/catalogue/en';
import { I18nProvider } from '../../../i18n/i18n-provider';
import { installDom } from '../../../testing/dom';
import { memoryStorage } from '../../../testing/fakes';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { WINDOW_ALL_BELOW, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { paletteGroups, publishedNow } from '../palette-actions';
import {
  DONE,
  PROJECT,
  STAGE,
  blocksLink,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { useBoardHandle } from './use-board-handle';
import type { BoardColumns } from './use-board-columns';
import type { ProjectWork, WorkActions } from './project-views';
import { viewSlot } from './view-handle';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const ITEMS = [
  item(1, { rank: 'a', title: 'Kira sözleşmesi' }),
  item(2, { rank: 'b', title: 'Raf montajı' }),
];

const cardOf = (world: World, itemId: string): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-item-id="${itemId}"]`) ?? undefined);

const board = (options: Parameters<typeof open>[0] = {}): Promise<World> =>
  open({ path: '?view=board', items: ITEMS, ...options });

const rightClick = (world: World, itemId: string): void => {
  fireEvent.contextMenu(cardOf(world, itemId), { clientX: 120, clientY: 80, button: 2 });
};

const chooseFromMenu = async (world: World, name: string): Promise<void> => {
  await person().click(await world.view.findByRole('menuitem', { name }));
  await settle();
};

describe('the Board’s parts', () => {
  test('a card’s menu copies the link to that card', async () => {
    const world = await board();
    rightClick(world, id(2));
    // One card's copies stand under one entry (D-529).
    await chooseFromMenu(world, 'Copy');
    await chooseFromMenu(world, 'Copy link');
    expect(await navigator.clipboard.readText()).toContain(id(2));
    await leave(world);
  });

  test('a card’s menu moves that card to the stage chosen', async () => {
    const world = await board({
      items: [...ITEMS, item(3, { typeId: STAGE, rank: 'c', title: 'Açılış' })],
    });
    rightClick(world, id(2));
    await chooseFromMenu(world, 'Move to stage…');
    const places = await world.view.findByRole('listbox');
    await person().click(within(places).getByRole('option', { name: /Açılış/ }));
    await settle();
    expect(world.updated.map(({ itemId, request }) => [itemId, request.parentId])).toEqual([
      [id(2), id(3)],
    ]);
    await leave(world);
  });

  test('the chosen cards’ menu copies the key of each', async () => {
    const world = await board();
    for (const each of ITEMS) fireEvent.click(cardOf(world, each.id), { metaKey: true });
    await settle();
    rightClick(world, id(1));
    await chooseFromMenu(world, 'Copy IDs');
    expect(await navigator.clipboard.readText()).toBe(`${PROJECT.key}-1\n${PROJECT.key}-2`);
    await leave(world);
  });

  test('a card gone from under its open menu: the menu goes with it, and the focus to the card beside', async () => {
    const world = await board();
    rightClick(world, id(1));
    await world.view.findByRole('menu');
    await world.elsewhere((items) => items.filter((each) => each.id !== id(1)));
    await settle();
    expect(world.view.queryByRole('menu')).toBeNull();
    expectFocusOn(cardOf(world, id(2)));
    await leave(world);
  });

  test('the pointer on a card’s Blocked chip is told what blocks it', async () => {
    const world = await board({ links: [blocksLink(1, id(1), id(2))] });
    const chip = must(
      cardOf(world, id(2)).querySelector<HTMLElement>('[data-chip="blocked"]') ?? undefined,
    );
    fireEvent.pointerOver(chip, { pointerType: 'mouse' });
    expect(world.main().querySelector('[data-blocked-tooltip]')?.textContent).toContain(
      'Kira sözleşmesi',
    );
    await leave(world);
  });

  test('the palette finishes the card in focus, which stands in its new column', async () => {
    const world = await board();
    const group = must(paletteGroups(publishedNow(), { from: cardOf(world, id(1)), query: '' })[0]);
    const done = must(group.steps['set-status']?.items().find((choice) => choice.label === 'Done'));
    await act(async () => {
      await done.run();
    });
    await settle();
    expect(world.updated.map(({ itemId, request }) => [itemId, request.status])).toEqual([
      [id(1), DONE],
    ]);
    expect(cardOf(world, id(1)).closest('[data-board-column]')?.getAttribute('aria-label')).toMatch(
      /^Done/,
    );
    await leave(world);
  });

  test('a card of a column drawn in a window is shown and focused as its row there', async () => {
    const long = Array.from({ length: WINDOW_ALL_BELOW }, (_none, at) => item(at + 1));
    const asked: string[] = [];
    const window = {
      showRow: (at: number) => asked.push(`show ${String(at)}`),
      focusRow: (at: number) => asked.push(`focus ${String(at)}`),
    } as unknown as WindowedRowsHandle;
    const work = { items: long } as unknown as ProjectWork;
    const slot = viewSlot();
    const ports = {
      storage: memoryStorage(),
      languages: ['en'],
      load: (): Promise<typeof en> => Promise.resolve(en),
      target: { setAttribute: (): void => undefined },
    };
    const wrapper = ({ children }: { readonly children: React.ReactNode }): React.JSX.Element => (
      <I18nProvider ports={ports}>{children}</I18nProvider>
    );
    const drawnHandle = (): void => {
      useBoardHandle({
        work,
        latestWork: { current: work },
        actions: { view: slot } as unknown as WorkActions,
        columns: {
          drawnIds: [],
          cardsIn: () => long,
          laneOf: () => 'todo',
          shows: () => true,
          collapsed: new Set<string>(),
        } as unknown as BoardColumns,
        bands: null,
        elements: {
          board: { current: null },
          columns: { current: new Map() },
          cards: { current: new Map() },
          heads: { current: new Map() },
          windows: { current: new Map([['todo', window]]) },
        },
        focus: { setFocused: (itemId) => asked.push(itemId), reach: () => undefined },
      });
    };
    const { unmount } = renderHook(drawnHandle, { wrapper });
    await settle();
    slot.current?.showItem?.(id(150), null);
    slot.current?.focusItem(id(7));
    expect(asked).toEqual(['show 149', 'focus 6']);
    unmount();
  });
});
