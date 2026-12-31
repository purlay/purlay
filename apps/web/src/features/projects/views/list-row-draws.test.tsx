/**
 * Which rows of the List are drawn again (D-366, D-369): a change of one item draws that item's row and no other, since at 5 000
 * items the window's every row drawn for each change is what made a status change slow. Counted by the labels a row's cells read
 * once in every drawing of it, and by the cells it draws.
 */
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { fireEvent } from '@testing-library/react';
import * as types from '@purlay/types';
import { installDom } from '../../../testing/dom';
import {
  ITEMS,
  PROJECT_ID,
  clearToasts,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import * as cells from './list-cells';

installDom();
tallViewports();

beforeEach(() => {
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

const RAF = 'Raf montajı';
const idOf = (title: string): string => must(ITEMS.find((item) => item.title === title)).id;

/** The items whose rows are drawn while `act` runs, one entry a drawing, and the columns of the cells drawn, likewise. */
const drawingsBy = async (
  act: () => Promise<void> | void,
): Promise<{ readonly rows: readonly string[]; readonly cells: readonly string[] }> => {
  const rows: string[] = [];
  const columns: string[] = [];
  const realLabels = types.labelsWorn;
  const realCell = cells.drawCell;
  const reads = spyOn(types, 'labelsWorn').mockImplementation((item, labels) => {
    if ('id' in item && typeof item.id === 'string') rows.push(item.id);
    return realLabels(item, labels);
  });
  const draws = spyOn(cells, 'drawCell').mockImplementation((column, cell) => {
    columns.push(column);
    return realCell(column, cell);
  });
  try {
    await act();
    await settle();
  } finally {
    reads.mockRestore();
    draws.mockRestore();
  }
  return { rows, cells: columns };
};

/** The items whose rows are drawn while `act` runs, each once. */
const drawnBy = async (act: () => Promise<void> | void): Promise<ReadonlySet<string>> =>
  new Set((await drawingsBy(act)).rows);

const rename = (world: World, title: string, to: string): Promise<void> =>
  world.elsewhere((items) =>
    items.map((item) => (item.title === title ? { ...item, title: to } : item)),
  );

describe('the rows drawn again', () => {
  test('an item changed draws its own row and no other', async () => {
    const world = await open();
    const drawn = await drawnBy(() => rename(world, RAF, 'Raf montajı bitti'));
    expect([...drawn]).toEqual([idOf(RAF)]);
    expect(rowOf(world, 'Raf montajı bitti')).toBeDefined();
    await leave(world);
  });

  test('an item changed draws its row once, and each of its cells once', async () => {
    const world = await open();
    const { rows, cells: drawn } = await drawingsBy(() => rename(world, RAF, 'Raf montajı bitti'));
    expect(rows).toEqual([idOf(RAF)]);
    expect(drawn.length).toBeGreaterThan(0);
    expect(drawn.length).toBe(new Set(drawn).size);
    await leave(world);
  });

  test('a row chosen draws that row and no other', async () => {
    const world = await open();
    const box = must(rowOf(world, RAF).querySelector('[role="checkbox"]'));
    const drawn = await drawnBy(() => {
      fireEvent.click(box);
    });
    expect([...drawn]).toEqual([idOf(RAF)]);
    await leave(world);
  });

  test('in a List of two levels too: a change draws its own row, and a sub-group folded or opened no row that stays', async () => {
    const world = await open({ path: '?group=status&subgroup=assignee' });
    expect([...(await drawnBy(() => rename(world, RAF, 'Raf montajı bitti')))]).toEqual([
      idOf(RAF),
    ]);
    const heading = (): HTMLElement =>
      must(world.main().querySelector<HTMLElement>('[data-group-row][aria-level="2"]'));
    const drawnRows = (): number => world.main().querySelectorAll('[data-item-row]').length;
    const all = drawnRows();
    const press = (): void => {
      fireEvent.click(heading());
    };
    expect([...(await drawnBy(press))]).toEqual([]);
    const under = all - drawnRows();
    expect(under).toBeGreaterThan(0);
    expect((await drawnBy(press)).size).toBe(under);
    await leave(world);
  });

  test('the List drawn again with nothing changed draws no row', async () => {
    const world = await open();
    const drawn = await drawnBy(() => world.elsewhere((items) => [...items]));
    expect([...drawn]).toEqual([]);
    await leave(world);
  });
});
