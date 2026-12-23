/**
 * Which rows of the List are drawn again (D-366, D-369): a change of one item draws that item's row and no other, since at 5 000
 * items the window's every row drawn for each change is what made a status change slow. Counted by the labels a row's cells read
 * once in every drawing of it.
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

/** The items whose rows are drawn while `act` runs, each once. */
const drawnBy = async (act: () => Promise<void> | void): Promise<ReadonlySet<string>> => {
  const drawn = new Set<string>();
  const real = types.labelsWorn;
  const reads = spyOn(types, 'labelsWorn').mockImplementation((item, labels) => {
    if ('id' in item && typeof item.id === 'string') drawn.add(item.id);
    return real(item, labels);
  });
  try {
    await act();
    await settle();
  } finally {
    reads.mockRestore();
  }
  return drawn;
};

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

  test('a row chosen draws that row and no other', async () => {
    const world = await open();
    const box = must(rowOf(world, RAF).querySelector('[role="checkbox"]'));
    const drawn = await drawnBy(() => {
      fireEvent.click(box);
    });
    expect([...drawn]).toEqual([idOf(RAF)]);
    await leave(world);
  });

  test('the List drawn again with nothing changed draws no row', async () => {
    const world = await open();
    const drawn = await drawnBy(() => world.elsewhere((items) => [...items]));
    expect([...drawn]).toEqual([]);
    await leave(world);
  });
});
