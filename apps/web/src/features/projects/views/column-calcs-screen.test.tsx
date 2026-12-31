/**
 * The List's calculations on the screen (D-457 F8, D-542): a built-in column's foot offers what its kind makes, keeps the
 * choice in the view and goes back with Reset; each group's head says the chosen ones over its own items; a choice draws no
 * item's row again.
 */
import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import { within } from '@testing-library/react';
import type { ProjectField, ProjectSnapshot, SnapshotItem } from '@purlay/types';
import type { Api } from '../../../data/api';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  DOING,
  DONE,
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { numberShown } from '../fields/field-text';
import * as cells from './list-cells';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

/** Kira sözleşmesi (done) 1 h, Tadilat firması seçimi (doing) 2 h, the two other items of work none. */
const ESTIMATED: readonly SnapshotItem[] = ITEMS.map((each) =>
  each.id === id(3)
    ? { ...each, estimateMinutes: 60 }
    : each.id === id(4)
      ? { ...each, estimateMinutes: 120 }
      : each,
);

const AMOUNT: ProjectField = {
  id: id(960),
  name: 'Bedel',
  kind: 'number',
  number: { style: 'currency', currency: 'TRY', decimals: 0 },
};

const over = (
  items: readonly SnapshotItem[],
  fields: readonly ProjectField[] = [],
): Partial<Api> => ({
  projectSnapshot: (): Promise<ProjectSnapshot> =>
    Promise.resolve<ProjectSnapshot>({
      projectId: PROJECT_ID,
      items: [...items],
      links: [],
      linkedItems: [],
      fields: [...fields],
    }),
});

const totalOf = (world: World, column: string): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-list-totals] [data-total="${column}"]`));
const buttonOf = (world: World, column: string): HTMLElement =>
  within(totalOf(world, column)).getByRole('button');

/** Opens a column's menu and answers each choice as it is drawn, its number at its end. */
const menuOf = async (
  world: World,
  column: string,
  name: string,
): Promise<{ readonly menu: HTMLElement; readonly choices: readonly (string | null)[] }> => {
  await person().click(buttonOf(world, column));
  const menu = await world.view.findByRole('menu', { name: `Calculate ${name}` });
  return {
    menu,
    choices: within(menu)
      .getAllByRole('menuitemradio')
      .map((each) => each.textContent),
  };
};

const choose = async (menu: HTMLElement, name: RegExp): Promise<void> => {
  await person().click(within(menu).getByRole('menuitemradio', { name }));
  await settle();
};

const headOf = (world: World, group: string): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-group-row="${group}"]`));

describe('a built-in column’s calculation', () => {
  test('the estimate says its sum as before and offers every calculation with its number; the choice is the view’s', async () => {
    const world = await open({ over: over(ESTIMATED) });
    expect(totalOf(world, 'estimate').textContent).toBe('3h');
    const { menu, choices } = await menuOf(world, 'estimate', 'Estimate');
    // An item with no estimate is no zero: the average and the least are of the two held.
    expect(choices).toEqual([
      'None',
      'Sum3h',
      'Average1h 30m',
      'Min1h',
      'Max2h',
      'Filled2',
      'Empty2',
    ]);
    expect(
      within(menu).getByRole('menuitemradio', { name: 'Sum' }).getAttribute('aria-checked'),
    ).toBe('true');
    await choose(menu, /^Average$/);
    expect(decodeURIComponent(world.here())).toContain('calc=estimate.average');
    expect(totalOf(world, 'estimate').textContent).toBe('Average1h 30m');
    expect(buttonOf(world, 'estimate').getAttribute('aria-label')).toBe('Estimate: Average 1h 30m');
    expect(world.view.getByText('Estimate: Average')).toBeDefined();

    // Reset takes the view back, and its sum with it.
    await person().click(must(within(world.main()).getAllByRole('button', { name: 'Reset' })[0]));
    await settle();
    expect(totalOf(world, 'estimate').textContent).toBe('3h');
    await leave(world);
  });

  test('Status keeps its own words as a choice beside none, filled and empty; an unfilled column hints', async () => {
    const world = await open({ over: over(ESTIMATED) });
    expect(totalOf(world, 'status').textContent).toBe('25% done');
    const { menu, choices } = await menuOf(world, 'status', 'Status');
    expect(choices).toEqual(['Share done25% done', 'None', 'Filled4', 'Empty0']);
    await choose(menu, /^Empty$/);
    expect(totalOf(world, 'status').textContent).toBe('Empty0');
    await choose((await menuOf(world, 'status', 'Status')).menu, /^Share done$/);
    expect(totalOf(world, 'status').textContent).toBe('25% done');
    expect(decodeURIComponent(world.here())).not.toContain('calc=status');
    expect(buttonOf(world, 'priority').getAttribute('aria-label')).toBe('Priority: None');
    await leave(world);
  });

  test('a search changes the numbers', async () => {
    const world = await open({ over: over(ESTIMATED), path: '?calc=estimate.filled' });
    expect(totalOf(world, 'estimate').textContent).toBe('Filled2');
    await person().type(
      within(world.main()).getByRole('searchbox', { name: 'Search items' }),
      'Kira',
    );
    await settle();
    expect(totalOf(world, 'estimate').textContent).toBe('Filled1');
    await leave(world);
  });
});

describe('a group’s head', () => {
  const fields = [AMOUNT];
  const held = ESTIMATED.map((each) =>
    each.id === id(3) ? { ...each, values: { '0': 500 } } : each,
  );

  test('says the chosen calculations after its words of today, each over its own items, seen and heard', async () => {
    const world = await open({
      over: over(held, fields),
      path: '?group=status&calc=estimate.average',
    });
    // Done holds Kira alone, Doing holds Tadilat alone, which has no amount.
    const done = headOf(world, DONE);
    expect(done.textContent).toContain('Estimate Average 1h');
    // The amount as its field writes it, its no-break space and all.
    const amount = numberShown(500, AMOUNT.number, 'en');
    expect(done.textContent).toContain(`Bedel ${amount}`);
    expect(done.getAttribute('aria-label')).toEndWith(`Estimate Average 1h, Bedel ${amount}`);
    const doing = headOf(world, DOING);
    expect(doing.textContent).toContain('Estimate Average 2h');
    expect(doing.textContent).toContain('Bedel –');
    expect(doing.getAttribute('aria-label')).toEndWith('Bedel no value');
    await leave(world);
  });

  test('says nothing more where the view chooses nothing', async () => {
    const world = await open({ over: over(ESTIMATED), path: '?group=status' });
    expect(headOf(world, DONE).getAttribute('aria-label')).toBe('Done, 1 item, 1h estimated');
    await leave(world);
  });

  test('a calculation chosen draws the headings and no item’s row or cell', async () => {
    const world = await open({ over: over(held, fields), path: '?group=status' });
    const { menu } = await menuOf(world, 'priority', 'Priority');
    const drawn: string[] = [];
    const real = cells.drawCell;
    const spy = spyOn(cells, 'drawCell').mockImplementation((column, cell) => {
      drawn.push(column);
      return real(column, cell);
    });
    try {
      await choose(menu, /^Filled$/);
    } finally {
      spy.mockRestore();
    }
    expect(headOf(world, DONE).textContent).toContain('Priority Filled 1');
    expect(drawn).toEqual([]);
    await leave(world);
  });
});
