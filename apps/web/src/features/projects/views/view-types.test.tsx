/**
 * Views made visible (views gap V0–V1, D-389): "+ View" is a labelled button whose menu lists the view types — the built ones
 * make a view at once, the ones not built yet are there, disabled, with the reason — and New view… opens the form. A
 * project with no saved view says how one is made under the bar. A view's menu shows what the person may not do, disabled,
 * with why, rather than leaving them to wonder where it went.
 */
import { describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type {
  CreateSavedViewRequest,
  ProjectViewsReceived,
  SavedViewReceived,
} from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import { spokenWords } from '../../../testing/spoken-words';
import {
  PROJECT_ID,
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

const AYSE = id(611);
const view = (n: number, over: Partial<SavedViewReceived> = {}): SavedViewReceived => ({
  id: id(500 + n),
  projectId: PROJECT_ID,
  name: `View ${String(n)}`,
  kind: 'list',
  visibility: 'personal',
  definition: { v: 1 },
  createdBy: IDS.me,
  position: n,
  createdAt: '2026-12-04T10:00:00.000Z',
  updatedAt: '2026-12-04T10:00:00.000Z',
  ...over,
});
const answer = (views: readonly SavedViewReceived[]): ProjectViewsReceived => ({
  views: [...views],
  defaults: { project: null, mine: null },
});
const barOf = (world: World): HTMLElement =>
  within(world.main()).getByRole('navigation', { name: 'Views' });
const addButton = (world: World): HTMLElement =>
  within(barOf(world)).getByRole('button', { name: 'Add view' });
/** A menu item's name: its words, not the second line under them. */
const nameOf = (item: Element | null): string | null => (item === null ? null : spokenWords(item));
const openAddMenu = async (world: World): Promise<HTMLElement> => {
  await person().click(addButton(world));
  return await world.view.findByRole('menu', { name: 'Add view' });
};

describe('+ View (views gap V0)', () => {
  test('is a labelled button, its word shown beside its icon', async () => {
    const world = await open();
    expect(addButton(world).textContent).toBe('View');
    await leave(world);
  });

  test('opens a menu of the view types: List, Board, Timeline and Calendar to make, and New view…', async () => {
    const world = await open();
    const menu = await openAddMenu(world);
    const items = within(menu).getAllByRole('menuitem');
    expect(items.map(nameOf)).toEqual(['List', 'Board', 'Timeline', 'Calendar', 'New view…']);
    for (const built of [/Board/, /Timeline/, /Calendar/])
      expect(
        within(menu).getByRole('menuitem', { name: built }).getAttribute('aria-disabled'),
      ).toBeNull();
    await leave(world);
  });

  test('Board makes a personal Board view at once, opens it and puts its name in rename; the next one takes the next number', async () => {
    const made: CreateSavedViewRequest[] = [];
    const world = await open({
      over: {
        projectViews: () => Promise.resolve(answer([view(8, { name: 'My board', kind: 'board' })])),
        createSavedView: (_w, _p, input) => {
          made.push(input);
          return Promise.resolve(view(9, { ...input, id: input.id }));
        },
      },
    });
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: /Board/ }));
    await settle();
    expect(made).toMatchObject([
      { name: 'My board 2', kind: 'board', visibility: 'personal', definition: { v: 1 } },
    ]);
    expect(world.here()).toContain(`view=${made[0]?.id ?? ''}`);
    expect(within(barOf(world)).getByRole('textbox', { name: 'Rename' })).toBeDefined();
    // Who sees it is said, with the way to share it.
    expect(await world.view.findByText('“My board 2” created. Only you see it.')).toBeDefined();
    expect(world.view.getAllByRole('button', { name: 'Share' }).length).toBeGreaterThan(0);
    await leave(world);
  });

  test('Timeline makes a personal Timeline view at once, named My timeline (D-398)', async () => {
    const made: CreateSavedViewRequest[] = [];
    const world = await open({
      over: {
        createSavedView: (_w, _p, input) => {
          made.push(input);
          return Promise.resolve(view(9, { ...input, id: input.id }));
        },
      },
    });
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: /Timeline/ }));
    await settle();
    expect(made).toMatchObject([
      { name: 'My timeline', kind: 'timeline', visibility: 'personal', definition: { v: 1 } },
    ]);
    expect(world.here()).toContain(`view=${made[0]?.id ?? ''}`);
    await leave(world);
  });

  test('Calendar makes a personal Calendar view at once, named My calendar (D-406)', async () => {
    const made: CreateSavedViewRequest[] = [];
    const world = await open({
      over: {
        createSavedView: (_w, _p, input) => {
          made.push(input);
          return Promise.resolve(view(9, { ...input, id: input.id }));
        },
      },
    });
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: /Calendar/ }));
    await settle();
    expect(made).toMatchObject([
      { name: 'My calendar', kind: 'calendar', visibility: 'personal', definition: { v: 1 } },
    ]);
    expect(world.here()).toContain(`view=${made[0]?.id ?? ''}`);
    await leave(world);
  });

  test('a view made from the menu and renamed at once is said made under its new name, with Share', async () => {
    const world = await open({
      over: {
        createSavedView: (_w, _p, input) => Promise.resolve(view(9, { ...input, id: input.id })),
        updateSavedView: (_w, _p, _id, input) =>
          Promise.resolve(view(9, { name: input.name ?? 'My board', kind: 'board' })),
      },
    });
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: /Board/ }));
    await settle();
    const field = within(barOf(world)).getByRole('textbox', { name: 'Rename' });
    await person().clear(field);
    await person().type(field, 'Haftalık pano{Enter}');
    await settle();
    expect(await world.view.findByText('“Haftalık pano” created. Only you see it.')).toBeDefined();
    // The first toast sinks away (150 ms) once dismissed: past that, it is gone.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(world.view.queryByText('“My board” created. Only you see it.')).toBeNull();
    await leave(world);
  });

  test('a view made from the menu and shared from its toast is not said made again when renamed later', async () => {
    const renamed: string[] = [];
    const world = await open({
      over: {
        createSavedView: (_w, _p, input) => Promise.resolve(view(9, { ...input, id: input.id })),
        shareSavedView: (_w, _p, viewId) =>
          Promise.resolve(
            answer([
              view(9, { id: viewId, name: 'My board', kind: 'board', visibility: 'shared' }),
            ]),
          ),
        updateSavedView: (_w, _p, viewId, input) => {
          renamed.push(input.name ?? '');
          return Promise.resolve(
            view(9, {
              id: viewId,
              name: input.name ?? 'My board',
              kind: 'board',
              visibility: 'shared',
            }),
          );
        },
      },
    });
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: /Board/ }));
    await settle();
    // Leave the rename as it is, then share from the toast.
    await person().keyboard('{Escape}');
    // The toast's Share, drawn after the project's own Share button in the head.
    await person().click(must(world.view.getAllByRole('button', { name: 'Share' }).at(-1)));
    await settle();
    act(() => {
      within(barOf(world))
        .getByRole('link', { name: /^My board/ })
        .focus();
    });
    await person().keyboard('{F2}');
    const field = within(barOf(world)).getByRole('textbox', { name: 'Rename' });
    await person().clear(field);
    await person().type(field, 'Ekip panosu{Enter}');
    await settle();
    expect(renamed).toEqual(['Ekip panosu']);
    // Past the time a toast for the rename would take to show.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(world.view.queryByText('“Ekip panosu” created. Only you see it.')).toBeNull();
    await leave(world);
  });

  test('a personal view alone in its part offers no Move at all: there is nowhere to move it', async () => {
    const mine = view(4, { name: 'Benim' });
    const world = await open({
      path: `?view=${mine.id}`,
      over: { projectViews: () => Promise.resolve(answer([mine])) },
    });
    await person().click(within(barOf(world)).getByRole('button', { name: 'Benim: view options' }));
    const options = await world.view.findByRole('menu', { name: 'Benim: view options' });
    expect(within(options).queryByRole('menuitem', { name: /Move/ })).toBeNull();
    await leave(world);
  });

  test('a view the server will not make is said with its limit, and nothing is opened or put in rename', async () => {
    const world = await open({
      over: {
        createSavedView: () => Promise.reject(new ApiError(409, 'SAVED_VIEWS_LIMIT', 'full')),
      },
    });
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: /Board/ }));
    await settle();
    expect(
      await world.view.findByText(
        /You have as many views of your own on this project as you can keep/,
      ),
    ).toBeDefined();
    expect(world.here()).not.toContain('view=');
    expect(within(barOf(world)).queryByRole('textbox', { name: 'Rename' })).toBeNull();
    await leave(world);
  });

  test('a share from the made view’s toast that the server refuses says why, and the view stays the person’s', async () => {
    // The server holds the view once made, as it does: a read after the refusal finds it, still the person's own.
    let held: SavedViewReceived[] = [];
    const world = await open({
      over: {
        projectViews: () => Promise.resolve(answer(held)),
        createSavedView: (_w, _p, input) => {
          held = [view(9, { ...input, id: input.id })];
          return Promise.resolve(must(held[0]));
        },
        shareSavedView: () => Promise.reject(new ApiError(409, 'SAVED_VIEWS_LIMIT', 'full')),
      },
    });
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: /Board/ }));
    await settle();
    await person().keyboard('{Escape}');
    // The toast's Share, drawn after the project's own Share button in the head.
    await person().click(must(world.view.getAllByRole('button', { name: 'Share' }).at(-1)));
    await settle();
    expect(
      await world.view.findByText(/This project shares as many views as it can hold/),
    ).toBeDefined();
    expect(
      within(barOf(world))
        .getByRole('link', { name: /^My board/ })
        .getAttribute('data-part'),
    ).toBe('personal');
    await leave(world);
  });

  test('New view… opens the New view form, anchored to + View', async () => {
    const world = await open();
    const menu = await openAddMenu(world);
    await person().click(within(menu).getByRole('menuitem', { name: 'New view…' }));
    await settle();
    expect(await world.view.findByRole('dialog', { name: 'New view' })).toBeDefined();
    await leave(world);
  });

  test('a guest has no + View', async () => {
    const world = await open({ guest: true });
    expect(within(barOf(world)).queryByRole('button', { name: 'Add view' })).toBeNull();
    await leave(world);
  });
});

describe('a view deleted from its menu (views gap V1)', () => {
  test('gives the focus to the tab beside it, never to the page', async () => {
    const mine = view(4, { name: 'Benim' });
    const world = await open({
      path: `?view=${mine.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([mine])),
        deleteSavedView: () => Promise.resolve(),
      },
    });
    await person().click(within(barOf(world)).getByRole('button', { name: 'Benim: view options' }));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete view' }));
    await settle();
    await new Promise((resolve) => setTimeout(resolve, 200));
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Calendar');
    await leave(world);
  });
});

describe('the hint under the bar while a project has only its standard views (views gap V0)', () => {
  const HINT = 'Make a view of your own with + View. Only you see it until you share it.';

  test('says how a view is made to someone who may make one', async () => {
    const world = await open();
    expect(within(world.main()).getByText(HINT)).toBeDefined();
    await leave(world);
  });

  test('goes once the project has a saved view, and is never shown to a guest', async () => {
    const saved = await open({ over: { projectViews: () => Promise.resolve(answer([view(1)])) } });
    expect(within(saved.main()).queryByText(HINT)).toBeNull();
    await leave(saved);
    const guest = await open({ guest: true });
    expect(within(guest.main()).queryByText(HINT)).toBeNull();
    await leave(guest);
  });

  test('stands while the project and its views are read, for a member, so the toolbar does not drop when they land; never for a guest (D-441)', async () => {
    const waiting = { project: (): Promise<never> => new Promise<never>(() => undefined) };
    const member = await open({ over: waiting });
    expect(within(member.main()).getByText(HINT)).toBeDefined();
    await leave(member);
    const guest = await open({ guest: true, over: waiting });
    expect(within(guest.main()).queryByText(HINT)).toBeNull();
    await leave(guest);
    // Its views read but not the project: a project with a view of its own takes the line away once they land.
    let land: (views: ReturnType<typeof answer>) => void = () => undefined;
    const saved = await open({
      over: { projectViews: () => new Promise((resolve) => (land = resolve)) },
    });
    expect(within(saved.main()).getByText(HINT)).toBeDefined();
    await act(async () => {
      land(answer([view(1)]));
      await Promise.resolve();
    });
    await settle();
    expect(within(saved.main()).queryByText(HINT)).toBeNull();
    await leave(saved);
  });

  test('stays while a view is changed, so the controls do not move, and the first-use note is not shown beside it', async () => {
    window.localStorage.removeItem('purlay.projects.viewsHintSeen');
    const world = await open({ path: '?sort=due' });
    expect(within(world.main()).getByText(HINT)).toBeDefined();
    expect(world.view.queryByText('Make a view of your own')).toBeNull();
    await leave(world);
  });
});

describe('a view’s menu says what the person may not do, and why (views gap V1)', () => {
  const SHARED_BY_AYSE = view(3, { name: 'Haftalık', visibility: 'shared', createdBy: AYSE });
  const menuOf = async (world: World, name: string): Promise<HTMLElement> => {
    await person().click(
      within(barOf(world)).getByRole('button', { name: `${name}: view options` }),
    );
    return await world.view.findByRole('menu', { name: `${name}: view options` });
  };
  const reasonOf = (item: HTMLElement): string | null =>
    document.getElementById(item.getAttribute('aria-describedby') ?? '')?.textContent ?? null;

  test('a member on a view another person shared: rename, move and delete disabled, each with the reason', async () => {
    const world = await open({
      role: 'member',
      path: `?view=${SHARED_BY_AYSE.id}`,
      over: { projectViews: () => Promise.resolve(answer([SHARED_BY_AYSE])) },
    });
    const menu = await menuOf(world, 'Haftalık');
    const rename = within(menu).getByRole('menuitem', { name: /Rename/ });
    expect(rename.getAttribute('aria-disabled')).toBe('true');
    expect(reasonOf(rename)).toBe(
      'Only the person who shared it, the project lead or an admin can change it',
    );
    const remove = within(menu).getByRole('menuitem', { name: /Delete view/ });
    expect(remove.getAttribute('aria-disabled')).toBe('true');
    expect(reasonOf(remove)).toBe(
      'Only the person who shared it, the project lead or an admin can change it',
    );
    const move = within(menu).getByRole('menuitem', { name: /Move/ });
    expect(move.getAttribute('aria-disabled')).toBe('true');
    expect(reasonOf(move)).toBe('The project lead or an admin orders shared views');
    // What a member may do stays as it was.
    expect(within(menu).getByRole('menuitem', { name: 'Duplicate' })).toBeDefined();
    await leave(world);
  });

  test('a member is told the project’s default is the lead’s to set', async () => {
    const world = await open({ role: 'member' });
    const menu = await menuOf(world, 'List');
    const projectDefault = within(menu).getByRole('menuitem', { name: /Set as project default/ });
    expect(projectDefault.getAttribute('aria-disabled')).toBe('true');
    expect(reasonOf(projectDefault)).toBe('The project lead or an admin sets it');
    await leave(world);
  });

  test('the maker of a view sees every action enabled, and a guest sees none of them', async () => {
    const mine = view(4, { name: 'Benim' });
    const maker = await open({
      role: 'member',
      path: `?view=${mine.id}`,
      over: { projectViews: () => Promise.resolve(answer([mine])) },
    });
    const menu = await menuOf(maker, 'Benim');
    for (const item of within(menu).getAllByRole('menuitem'))
      // Move left and right are disabled at a part's ends only: one view of its own is at both.
      if (item.getAttribute('aria-disabled') === 'true' && !item.textContent.startsWith('Move'))
        throw new Error(`${item.textContent} is disabled for its maker`);
    await leave(maker);
    const guest = await open({
      guest: true,
      path: `?view=${SHARED_BY_AYSE.id}`,
      over: { projectViews: () => Promise.resolve(answer([SHARED_BY_AYSE])) },
    });
    const read = await menuOf(guest, 'Haftalık');
    expect(within(read).queryByRole('menuitem', { name: /Rename/ })).toBeNull();
    expect(within(read).queryByRole('menuitem', { name: /Delete view/ })).toBeNull();
    await leave(guest);
  });
});
