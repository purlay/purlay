/**
 * Filter… in a column's menu (#2273, D-542): it opens the filter card on that column's condition, one of the List's own and a
 * project's field alike, joins the condition already there or the ones that hold in every group, gives the focus back to the head,
 * and is not offered where no condition can be on the column.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { ProjectField, ProjectLabel } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import { valueButton, valuesOf } from '../testing/filter-card';
import {
  ITEMS,
  PROJECT,
  clearToasts,
  id,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { STANDARD_ORDER } from './list-columns';
import { filterAddress } from './more-filters';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const BUDGET: ProjectField = {
  id: id(960),
  name: 'Bütçe',
  kind: 'number',
  number: { style: 'plain', decimals: 0 },
};
const LABEL: ProjectLabel = { id: id(980), name: 'Acil', tone: 'red' };

/** The address of a filter: two groups with "or" between them. */
const EITHER = new URLSearchParams(
  Object.entries(
    filterAddress({ any: [{ due: { kind: 'none' } }, { priorities: ['high'] }] }),
  ).flatMap(([name, value]) => (value === null ? [] : [[name, value]])),
).toString();

const headAt = (world: World, key: string): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-head-col="${key}"]`));
const menuOf = async (world: World, key: string): Promise<HTMLElement> => {
  headAt(world, key).focus();
  fireEvent.keyDown(headAt(world, key), { key: 'F10', shiftKey: true });
  await settle();
  return world.view.getByRole('menu');
};
const offers = async (world: World, key: string): Promise<boolean> => {
  const menu = await menuOf(world, key);
  const offered = within(menu).queryByRole('menuitem', { name: 'Filter…' }) !== null;
  await person().keyboard('{Escape}');
  await settle();
  return offered;
};
const filterFrom = async (world: World, key: string): Promise<HTMLElement> => {
  const menu = await menuOf(world, key);
  await person().click(within(menu).getByRole('menuitem', { name: 'Filter…' }));
  await settle();
  return await world.view.findByRole('dialog', { name: 'Filter' });
};
const filterButton = (world: World): HTMLElement =>
  must(world.main().querySelector<HTMLElement>('[data-filter-button]'));

describe('Filter… in a column’s menu', () => {
  test('opens the card on the column’s condition, its values open and Filter pressed; Escape goes back to the head', async () => {
    const world = await open();
    const card = await filterFrom(world, 'priority');
    const values = await valuesOf(world, 'Priority');
    expect(filterButton(world).getAttribute('aria-expanded')).toBe('true');
    await person().click(within(values).getByRole('checkbox', { name: 'High' }));
    await settle();
    expect(world.here()).toContain('priority=high');
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(valueButton(card, 'Priority'));
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('dialog', { name: 'Filter' })).toBeNull();
    expect(filterButton(world).getAttribute('aria-expanded')).not.toBe('true');
    expectFocusOn(headAt(world, 'priority'));
    await leave(world);
  });

  test('a filter that keeps nothing takes the heads with it: the focus goes to Filter, never to the page', async () => {
    const world = await open();
    await filterFrom(world, 'priority');
    const values = await valuesOf(world, 'Priority');
    await person().click(within(values).getByRole('checkbox', { name: 'Urgent' }));
    await settle();
    expect(world.main().querySelector('[data-head-col]')).toBeNull();
    await person().keyboard('{Escape}');
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(filterButton(world));
    await leave(world);
  });

  test('opens on a project’s own field', async () => {
    const world = await open({
      over: {
        projectSnapshot: () =>
          Promise.resolve({ projectId: PROJECT.id, items: [...ITEMS], fields: [BUDGET] }),
      },
    });
    await filterFrom(world, `f:${BUDGET.id}`);
    const values = await valuesOf(world, 'Bütçe');
    expect(within(values).getByRole('textbox', { name: 'Bütçe: at least' })).toBeDefined();
    await leave(world);
  });

  test('opens the condition the filter holds already, never a second one', async () => {
    const world = await open({ path: '?priority=high' });
    const card = await filterFrom(world, 'priority');
    const values = await valuesOf(world, 'Priority');
    expect(
      within(values).getByRole('checkbox', { name: 'High' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(card.querySelectorAll('[data-filter-value]')).toHaveLength(1);
    await leave(world);
  });

  test('beside “or” groups asks in every group, and the address keeps the groups', async () => {
    const world = await open({ path: `?${EITHER}` });
    const card = await filterFrom(world, 'assignee');
    const every = within(card).getByRole('group', { name: 'In every group' });
    const values = await valuesOf(world, 'Assignee');
    await person().click(within(values).getByRole('checkbox', { name: 'Nobody' }));
    await settle();
    expect(valueButton(every, 'Assignee').textContent).toBe('Nobody');
    expect(world.here()).toContain('assignee=none');
    expect(world.here()).toContain('or=');
    expect(within(card).getByRole('group', { name: 'Group 2 of 2' })).toBeDefined();
    await leave(world);
  });

  test('is offered by every column a condition can be on, and by no other', async () => {
    const world = await open({
      path: `?cols=${STANDARD_ORDER.join(',')}`,
    });
    const offering: string[] = [];
    for (const head of world.main().querySelectorAll<HTMLElement>('[data-head-col]')) {
      const key = must(head.dataset['headCol']);
      if (await offers(world, key)) offering.push(key);
    }
    expect(offering.toSorted()).toEqual([
      'assignee',
      'createdBy',
      'due',
      'estimate',
      'priority',
      'start',
      'status',
    ]);
    await leave(world);
  });

  test('is offered by Labels only where the project has labels', async () => {
    const bare = await open({ path: '?cols=status,labels' });
    expect(await offers(bare, 'labels')).toBe(false);
    await leave(bare);
    const labelled = await open({
      path: '?cols=status,labels',
      over: {
        projectSnapshot: () =>
          Promise.resolve({ projectId: PROJECT.id, items: [...ITEMS], labels: [LABEL] }),
      },
    });
    expect(await offers(labelled, 'labels')).toBe(true);
    await leave(labelled);
  });
});
