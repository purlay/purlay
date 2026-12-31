/**
 * What the Board draws again (D-369): a card whose own state changed and no other, however many stand in its column, since each
 * drawing of them all held the page for half a second. Counted by what a card's drawing asks once (`cardValuesOf`) and by the
 * columns' heads, so a part of the Board moved to a file of its own cannot quietly cost more (#2333).
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import {
  DOING,
  DONE,
  clearToasts,
  id,
  item,
  leave,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import * as heads from './board-column-head';
import * as values from './card-values';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const CARRIED = 'Kira sözleşmesi';
const COLUMN_PX = 300;

const ITEMS = [
  item(1, { rank: 'a', title: CARRIED }),
  item(2, { rank: 'b', title: 'Raf montajı' }),
  item(3, { rank: 'c', title: 'Tabela tasarımı' }),
  item(4, { rank: 'd', title: 'Kasa kurulumu', statusId: DOING }),
  item(5, { rank: 'e', title: 'Stok sayımı', statusId: DONE, state: 'done' }),
];

const cardOf = (world: World, itemId: string): HTMLElement => {
  const card = world.main().querySelector<HTMLElement>(`[data-item-id="${itemId}"]`);
  if (card === null) throw new Error(`no card ${itemId}`);
  return card;
};

/** The items whose cards are drawn while `run` runs, and the columns, one entry a drawing. */
const drawingsBy = async (
  run: () => void,
): Promise<{ readonly cards: readonly string[]; readonly columns: readonly string[] }> => {
  const cards: string[] = [];
  const columns: string[] = [];
  const realValues = values.cardValuesOf;
  const realHead = heads.ColumnHead;
  const onCard = spyOn(values, 'cardValuesOf').mockImplementation((...asked) => {
    cards.push(asked[3].id);
    return realValues(...asked);
  });
  const onColumn = spyOn(heads, 'ColumnHead').mockImplementation((props) => {
    columns.push(props.lane.name);
    return realHead(props);
  });
  try {
    run();
    await settle();
  } finally {
    onCard.mockRestore();
    onColumn.mockRestore();
  }
  return { cards, columns };
};

/** The wells side by side, as happy-dom lays out nothing: a drop lands by the pointer's x (D-418). */
const layOut = (world: World): void => {
  const wells = world.main().querySelectorAll<HTMLElement>('section[data-board-column]');
  wells.forEach((well, at) => {
    Object.defineProperty(well, 'getBoundingClientRect', {
      configurable: true,
      value: () => new DOMRect(at * COLUMN_PX, 0, COLUMN_PX - 20, 800),
    });
  });
};

const pointer = (type: 'pointermove' | 'pointerup', x: number): void => {
  act(() => {
    window.dispatchEvent(new MouseEvent(type, { clientX: x, clientY: 100 }));
  });
};

const COLUMNS = ['To do', 'In progress', 'Done'];

describe('what the Board draws again', () => {
  test('a pickup draws the card carried and no other; over the next columns no card at all, and each column once a move', async () => {
    const world = await open({ path: '?view=board', items: ITEMS });
    layOut(world);
    fireEvent.pointerDown(cardOf(world, id(1)), {
      button: 0,
      pointerType: 'mouse',
      clientX: 40,
      clientY: 40,
    });
    await settle();
    const carriedTo = (x: number): ReturnType<typeof drawingsBy> =>
      drawingsBy(() => {
        pointer('pointermove', x);
      });
    expect(await carriedTo(60)).toEqual({ cards: [id(1)], columns: COLUMNS });
    expect(await carriedTo(COLUMN_PX + 50)).toEqual({ cards: [], columns: COLUMNS });
    expect(await carriedTo(2 * COLUMN_PX + 50)).toEqual({ cards: [], columns: COLUMNS });
    pointer('pointerup', 2 * COLUMN_PX + 50);
    await settle();
    await leave(world);
  });

  // The project's items change with it, which every card reads: more than the card itself, but no more than this.
  test('a status changed draws the cards twice over and the columns three times, from its asking to its answer', async () => {
    const world = await open({ path: '?view=board', items: ITEMS });
    act(() => {
      cardOf(world, id(1)).focus();
    });
    await settle();
    const { cards, columns } = await drawingsBy(() => {
      fireEvent.keyDown(cardOf(world, id(1)), { key: '2' });
    });
    expect(world.updated.map(({ itemId }) => itemId)).toEqual([id(1)]);
    expect(cards.length).toBeGreaterThan(0);
    // Each card twice, and the one moved once more as it settles.
    expect(cards.length).toBeLessThanOrEqual(2 * ITEMS.length + 1);
    expect(columns.length).toBeLessThanOrEqual(3 * COLUMNS.length);
    await leave(world);
  });

  test('a card that leaves takes nothing from those under it: each stays the element it was, the focus on it with it', async () => {
    const world = await open({ path: '?view=board', items: ITEMS });
    const below = cardOf(world, id(2));
    await world.elsewhere((items) =>
      items.map((each) => (each.id === id(1) ? { ...each, statusId: DOING } : each)),
    );
    expect(cardOf(world, id(1)).closest('[data-board-column]')).not.toBe(
      below.closest('[data-board-column]'),
    );
    expect(cardOf(world, id(2))).toBe(below);
    await leave(world);
  });
});
