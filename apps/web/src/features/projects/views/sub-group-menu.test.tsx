/**
 * The choice of a second grouping (D-542, #2286) on the project's screen: in the Group menu and in a phone's options, by the
 * pointer and the keys; what the button says, what is said politely; what another first grouping does to it; kept in the
 * address and in a saved view.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type {
  ProjectField,
  ProjectSnapshot,
  SavedViewReceived,
  UpdateSavedViewRequest,
} from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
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

installDom();
tallViewports();

const FOLDS = `purlay.projects.folds.${IDS.me}.${PROJECT_ID}`;
beforeEach(() => {
  localStorage.removeItem(`${FOLDS}.status`);
});
afterEach(async () => {
  await clearToasts();
});

const CLIENT = '0199155c-8100-7b7f-8c11-2a4d3f9e1c01';
const LONG = 'Kuzey Yamacı Pompa İstasyonu Yüklenicisi';
const FIELDS: readonly ProjectField[] = [
  { id: CLIENT, name: LONG, kind: 'select', options: [] },
  { id: '0199155c-8100-7b7f-8c11-2a4d3f9e1c02', name: 'Not', kind: 'text' },
];
const withFields = {
  projectSnapshot: (): Promise<ProjectSnapshot> =>
    Promise.resolve({
      projectId: PROJECT_ID,
      items: [...ITEMS],
      links: [],
      linkedItems: [],
      fields: [...FIELDS],
    }),
};

const groupButton = (world: World): HTMLElement =>
  within(world.main()).getByRole('button', { name: /^Group\b/ });
const words = (items: Iterable<Element>): string[] => [...items].map((each) => each.textContent);

/** The Group menu open, and its Sub-group's own menu. */
const subMenu = async (world: World): Promise<HTMLElement> => {
  await person().click(groupButton(world));
  await person().click(await world.view.findByRole('menuitem', { name: 'Sub-group' }));
  return await world.view.findByRole('menu', { name: 'Sub-group' });
};
const chooseSub = async (world: World, name: string): Promise<void> => {
  await person().click(within(await subMenu(world)).getByRole('menuitemradio', { name }));
  await settle();
};
const chooseGroup = async (world: World, name: string): Promise<void> => {
  await person().click(groupButton(world));
  await person().click(await world.view.findByRole('menuitemradio', { name }));
  await settle();
};
/** What a screen reader says after an element's name. */
const describedBy = (element: HTMLElement): string =>
  (element.getAttribute('aria-describedby') ?? '')
    .split(' ')
    .map((named) => document.getElementById(named)?.textContent ?? '')
    .join(' ');
const levels = (world: World): string[] =>
  [...world.main().querySelectorAll('[data-group-row]')].map(
    (row) => row.getAttribute('aria-level') ?? '',
  );
const said = async (world: World, line: string): Promise<void> => {
  await waitFor(() => {
    expect(words(world.main().querySelectorAll('[role="status"]')).join(' ')).toContain(line);
  });
};
const asked = (world: World): URLSearchParams => new URL(world.here(), 'http://x').searchParams;

describe('Sub-group in the Group menu', () => {
  test('stands after the groupings, says what is chosen, and offers None and every other grouping, the first checked nowhere', async () => {
    const world = await open({ path: '?group=status', over: withFields });
    await person().click(groupButton(world));
    const item = await world.view.findByRole('menuitem', { name: 'Sub-group' });
    expect(item.getAttribute('aria-haspopup')).toBe('menu');
    expect(world.view.getByText('None', { selector: '[aria-hidden]' })).toBeDefined();
    await person().click(item);
    const menu = await world.view.findByRole('menu', { name: 'Sub-group' });
    const choices = within(menu).getAllByRole('menuitemradio');
    expect(choices.map((each) => each.getAttribute('aria-checked'))).toEqual([
      'true',
      ...choices.slice(1).map(() => 'false'),
    ]);
    expect(choices.map((each) => each.textContent.replace(/An item.*$/, ''))).toEqual([
      'None',
      'Stage',
      'Assignee',
      'Priority',
      'Due date',
      'Label',
      LONG,
    ]);
    await leave(world);
  });

  test('chosen, each group is cut by it, the address keeps it, the button says one more, and it is said politely', async () => {
    const world = await open({ path: '?group=status' });
    const button = groupButton(world);
    await chooseSub(world, 'Assignee');
    // The same button, so whatever stands on it stays: the focus, a menu.
    expect(groupButton(world)).toBe(button);
    expect(asked(world).get('group')).toBe('status');
    expect(asked(world).get('subgroup')).toBe('assignee');
    expect(levels(world).slice(0, 2)).toEqual(['1', '2']);
    // What is drawn is short; its tip, and what a screen reader hears after its name, say which.
    expect(groupButton(world).textContent).toBe('GroupStatus+1');
    expect(describedBy(groupButton(world))).toContain('Group: Status, then Assignee');
    await said(world, 'Grouped by Status, then Assignee. 3 groups');
    expectFocusOn(groupButton(world));

    await chooseSub(world, 'None');
    expect(asked(world).has('subgroup')).toBe(false);
    expect(new Set(levels(world))).toEqual(new Set(['1']));
    expect(groupButton(world).textContent).toBe('GroupStatus');
    await said(world, 'Grouped by Status. 3 groups');
    await leave(world);
  });

  test('Stage cuts a group too, each part headed by its stage', async () => {
    const world = await open({ path: '?group=status' });
    await chooseSub(world, 'Stage');
    expect(asked(world).toString()).toBe('group=status&subgroup=stage');
    expect(levels(world).slice(0, 2)).toEqual(['1', '2']);
    await leave(world);
  });

  test('a field of the project cuts a group, and chosen as the first is no sub-group any more', async () => {
    const world = await open({ path: '?group=status', over: withFields });
    await chooseSub(world, LONG);
    expect(asked(world).get('subgroup')).toBe(`f:${CLIENT}`);
    expect(describedBy(groupButton(world))).toContain(`Group: Status, then ${LONG}`);
    await chooseGroup(world, LONG);
    expect(asked(world).get('group')).toBe(`f:${CLIENT}`);
    expect(asked(world).has('subgroup')).toBe(false);
    await leave(world);
  });

  test('by the keys: the arrow opens it and goes back, Enter chooses', async () => {
    const world = await open({ path: '?group=status' });
    await person().click(groupButton(world));
    const item = await world.view.findByRole('menuitem', { name: 'Sub-group' });
    item.focus();
    await person().keyboard('{ArrowRight}');
    const menu = await world.view.findByRole('menu', { name: 'Sub-group' });
    await waitFor(() => {
      expectFocusOn(within(menu).getByRole('menuitemradio', { name: 'None' }));
    });
    await person().keyboard('{ArrowLeft}');
    await waitFor(() => {
      expect(world.view.queryByRole('menu', { name: 'Sub-group' })).toBeNull();
    });
    expectFocusOn(item);
    await person().keyboard('{ArrowRight}{ArrowDown}{ArrowDown}{Enter}');
    await settle();
    expect(asked(world).get('subgroup')).toBe('assignee');
    await leave(world);
  });

  test('is not there where nothing groups the List', async () => {
    const world = await open({ path: '' });
    expect(groupButton(world).textContent).not.toContain('+1');
    await person().click(groupButton(world));
    await world.view.findByRole('menu');
    expect(world.view.queryByRole('menuitem', { name: 'Sub-group' })).toBeNull();
    await leave(world);
  });

  test('is on a Board always, its columns being the first: without a date or those columns, said on the button and politely', async () => {
    const world = await open({ path: '?view=board' });
    const menu = await subMenu(world);
    const offered = words(within(menu).getAllByRole('menuitemradio'));
    expect(offered).toContain('Assignee');
    expect(offered).not.toContain('Status');
    expect(offered).not.toContain('Due date');
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Assignee' }));
    await settle();
    expect(asked(world).toString()).toBe('view=board&subgroup=assignee');
    expect(groupButton(world).textContent).toContain('+1');
    await world.view.findByText(/^Grouped by Status, then Assignee/);
    await leave(world);
  });

  test('another first grouping keeps it; its own as the first, or none, lets it go for good', async () => {
    const world = await open({ path: '?group=status&subgroup=assignee' });
    await chooseGroup(world, 'Priority');
    expect(asked(world).toString()).toBe('group=priority&subgroup=assignee');
    await chooseGroup(world, 'Assignee');
    expect(asked(world).toString()).toBe('group=assignee');
    await chooseGroup(world, 'Status');
    expect(asked(world).toString()).toBe('group=status');
    await chooseSub(world, 'Priority');
    await chooseGroup(world, 'Stage');
    expect(asked(world).toString()).toBe('');
    await leave(world);
  });
});

describe('a phone’s options', () => {
  test('offer it as the desk does, and the button says both levels', async () => {
    const world = await open({ path: '?group=status&subgroup=assignee' });
    const button = within(world.main()).getByRole('button', { name: 'Display options' });
    expect(describedBy(button)).toContain('Group Status, then Assignee');
    await person().click(button);
    await person().click(await world.view.findByRole('menuitem', { name: 'Sub-group' }));
    const menu = await world.view.findByRole('menu', { name: 'Sub-group' });
    await person().click(within(menu).getByRole('menuitemradio', { name: 'Priority' }));
    await settle();
    expect(asked(world).get('subgroup')).toBe('priority');
    await leave(world);
  });
});

describe('a saved view of two levels', () => {
  const twoLevels: SavedViewReceived = {
    id: id(501),
    projectId: PROJECT_ID,
    name: 'Kim ne yapıyor',
    kind: 'list',
    visibility: 'personal',
    definition: { v: 1, group: 'status', subgroup: 'assignee' },
    createdBy: IDS.me,
    position: 1,
    createdAt: '2026-12-04T10:00:00.000Z',
    updatedAt: '2026-12-04T10:00:00.000Z',
  };

  test('opens whole; a change is saved over it, and Reset brings its own level back', async () => {
    const saves: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${twoLevels.id}`,
      over: {
        projectViews: () =>
          Promise.resolve({ views: [twoLevels], defaults: { project: null, mine: null } }),
        updateSavedView: (_w, _p, _v, input) => {
          saves.push(input);
          return Promise.resolve({
            ...twoLevels,
            definition: input.definition ?? twoLevels.definition,
          });
        },
      },
    });
    const main = within(world.main());
    expect(levels(world).slice(0, 2)).toEqual(['1', '2']);
    expect(main.queryByText('Modified')).toBeNull();

    await chooseSub(world, 'None');
    expect(asked(world).get('subgroup')).toBe('');
    expect(new Set(levels(world))).toEqual(new Set(['1']));
    await person().click(must(main.getAllByRole('button', { name: 'Reset' })[0]));
    await settle();
    expect(asked(world).has('subgroup')).toBe(false);
    expect(levels(world).slice(0, 2)).toEqual(['1', '2']);

    await chooseSub(world, 'Priority');
    await person().click(must(main.getAllByRole('button', { name: 'Save view' })[0]));
    await waitFor(() => {
      expect(saves).toHaveLength(1);
    });
    expect(saves[0]?.definition).toMatchObject({ v: 1, group: 'status', subgroup: 'priority' });
    await leave(world);
  });
});
