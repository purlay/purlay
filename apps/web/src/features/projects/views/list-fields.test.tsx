/**
 * The List's Fields menu and its who-and-when columns (notion-gap #1, #2): the columns a view shows are its own, Created by,
 * Last edited by and Last edited hidden until someone shows them; a choice is the view's state in the address, Modified says
 * it, and the menu's reset gives the default back.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const cellsOf = (row: HTMLElement): number =>
  row.querySelectorAll(':scope > div > [role="gridcell"]').length;

describe('the List’s Fields', () => {
  test('the who and when columns are hidden at first; Fields shows one, the address keeps it, and reset hides it again', async () => {
    const world = await open();
    const row = (): HTMLElement => rowOf(world, 'Raf montajı');
    const before = cellsOf(row());
    expect(within(row()).queryByText('Dogancan')).toBeNull();

    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    const createdBy = await world.view.findByRole('menuitemcheckbox', { name: 'Created by' });
    expect(createdBy.getAttribute('aria-checked')).toBe('false');
    expect(
      world.view.getByRole('menuitemcheckbox', { name: 'Status' }).getAttribute('aria-checked'),
    ).toBe('true');
    await person().click(createdBy);
    await settle();
    // The menu stays open, so several are set in one visit; the row draws the column, the address names the choice.
    expect(
      world.view.getByRole('menuitemcheckbox', { name: 'Created by' }).getAttribute('aria-checked'),
    ).toBe('true');
    expect(cellsOf(row())).toBe(before + 1);
    expect(within(row()).getByText('Dogancan')).toBeDefined();
    expect(world.here()).toContain('fields=edited%2CeditedBy');

    // Priority off too: one column fewer.
    await person().click(world.view.getByRole('menuitemcheckbox', { name: 'Priority' }));
    await settle();
    expect(cellsOf(row())).toBe(before);

    await person().click(world.view.getByRole('menuitem', { name: 'Show the default fields' }));
    await settle();
    expect(cellsOf(row())).toBe(before);
    expect(within(row()).queryByText('Dogancan')).toBeNull();
    expect(world.here()).not.toContain('fields=');
    await leave(world);
  });

  test('a link that hides the status column draws no status, in the head or the row', async () => {
    const world = await open({ path: '?fields=status' });
    expect(
      within(rowOf(world, 'Raf montajı')).queryByRole('button', { name: /^Status of/ }),
    ).toBeNull();
    // Every other column shows, the who and when ones too, as the link names only status hidden.
    expect(within(rowOf(world, 'Raf montajı')).getByText('Dogancan')).toBeDefined();
    await leave(world);
  });

  test('a grouped List says beside each heading what its work comes to: late, estimate and share done', async () => {
    const world = await open({ path: '?group=assignee' });
    const headings = [...world.main().querySelectorAll<HTMLElement>('[role="row"][aria-level="1"]')]
      .map((row) => row.textContent)
      .filter((words) => words.includes('done'));
    expect(headings.length).toBeGreaterThan(0);
    expect(headings.some((words) => /\d+ late/.test(words))).toBe(true);
    expect(headings.every((words) => /\d+% done/.test(words))).toBe(true);
    await leave(world);
  });

  test('grouped by status, a heading says no share done: every item in it is one or the other', async () => {
    const world = await open({ path: '?group=status' });
    expect(world.main().textContent).not.toMatch(/\d+% done/);
    await leave(world);
  });

  test('Escape closes Fields even when the first-use hint opens beside it: the hint first, then the menu', async () => {
    window.localStorage.removeItem('purlay.projects.viewsHintSeen');
    // A view someone else shared: a project with only its standard views says it under the bar instead (D-389).
    const shared = {
      id: id(501),
      projectId: PROJECT_ID,
      name: 'Haftalık',
      kind: 'list' as const,
      visibility: 'shared' as const,
      definition: { v: 1 as const },
      createdBy: id(611),
      position: 0,
      createdAt: '2026-12-04T10:00:00.000Z',
      updatedAt: '2026-12-04T10:00:00.000Z',
    };
    const world = await open({
      over: {
        projectViews: () =>
          Promise.resolve({ views: [shared], defaults: { project: null, mine: null } }),
      },
    });
    await person().click(within(world.main()).getByRole('button', { name: /^Fields/ }));
    await person().click(await world.view.findByRole('menuitemcheckbox', { name: 'Created by' }));
    await world.view.findByText('Make a view of your own');
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByText('Make a view of your own')).toBeNull();
    await person().keyboard('{Escape}');
    await settle();
    expect(world.view.queryByRole('menu')).toBeNull();
    await leave(world);
  });
});
