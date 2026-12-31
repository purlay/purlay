/**
 * The views bar on a project's screen (plan G1.V, views spec §2–§4, D-377): the standard views, then the project's shared views
 * and the person's own; the address that names a view; a view's own state and its changes; the defaults; what a guest may do.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, renderHook, waitFor, within } from '@testing-library/react';
import {
  PERSONAL_VIEWS_PER_PERSON_MAX,
  SHARED_VIEWS_PER_PROJECT_MAX,
  type CreateSavedViewRequest,
  type ProjectViewsReceived,
  type SavedViewReceived,
  type UpdateSavedViewRequest,
} from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { settleHeldWrites } from '../../../data/held-writes';
import { installDom } from '../../../testing/dom';
import { holdMenuFade } from '../../../testing/menu-fade';
import { expectFocusOn } from '../../../testing/focus';
import { IDS, NO_PROFILE, WHEN, aUser } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import { personLeft } from '../../../lib/page-person';
import {
  MEMBERS,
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
import { useWorkToast } from '../parts/work-toast';
import { tabMenuPlacement } from './view-tab-menu';
import { STANDARD_ORDER } from './list-columns';

installDom();
tallViewports();
// A view begun and not made waits for the page's life: the next test starts with nobody's.
afterEach(personLeft);

/** Puts a property on an object for one test and returns what puts the original back, as it was defined. */
const stub = (target: object, key: string, definition: PropertyDescriptor): (() => void) => {
  const real = Object.getOwnPropertyDescriptor(target, key);
  Object.defineProperty(target, key, { configurable: true, ...definition });
  return (): void => {
    if (real === undefined) Reflect.deleteProperty(target, key);
    else Object.defineProperty(target, key, real);
  };
};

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
const DUE_SOON = view(1, {
  name: 'Due soon',
  visibility: 'shared',
  createdBy: AYSE,
  definition: { v: 1, sort: 'due', only: 'overdue' },
});
const MINE = view(2, { name: 'Benim işlerim', definition: { v: 1, only: 'mine' } });
/** The default hidden set of a List view saved before the column model: Start, Estimate and Labels kept out of it (D-433, D-439). */
const OLD_LIST_HIDDEN = ['createdBy', 'edited', 'editedBy', 'estimate', 'labels', 'start'];
/** What this build writes for a List view's columns at their standard order: always written (D-433). */
const STANDARD_COLUMNS = { order: [...STANDARD_ORDER] };

const answer = (
  views: readonly SavedViewReceived[],
  defaults: ProjectViewsReceived['defaults'] = { project: null, mine: null },
): ProjectViewsReceived => ({ views: [...views], defaults });

const barOf = (world: World): HTMLElement =>
  within(world.main()).getByRole('navigation', { name: 'Views' });
const tabsOf = (world: World): string[] =>
  within(barOf(world))
    .getAllByRole('link')
    .map((link) => link.getAttribute('aria-label') ?? '');
const currentOf = (world: World): string | null =>
  barOf(world).querySelector('[aria-current="page"]')?.getAttribute('aria-label') ?? null;
/** + View's menu, then New view…: the form (D-389). */
const openNewViewForm = async (world: World): Promise<void> => {
  await person().click(within(barOf(world)).getByRole('button', { name: 'Add view' }));
  const menu = await world.view.findByRole('menu', { name: 'Add view' });
  await person().click(within(menu).getByRole('menuitem', { name: 'New view…' }));
  await settle();
};

describe('the views bar (G1.V)', () => {
  test('List and Board are links in a bar above the tasks; the current one is the page, and choosing writes the address', async () => {
    const world = await open();
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Timeline', 'Calendar']);
    expect(currentOf(world)).toBe('List');
    // Today's tablist is gone: the views are pages, each a link that opens in a new tab as a link does.
    expect(within(world.main()).queryByRole('tab')).toBeNull();
    await person().click(within(barOf(world)).getByRole('link', { name: 'Board' }));
    await settle();
    expect(world.here()).toContain('view=board');
    expect(currentOf(world)).toBe('Board');
    await leave(world);
  });

  test('the bar is one Tab stop: the current view takes it, and the arrows, Home and End move along it', async () => {
    const world = await open({ over: { projectViews: () => Promise.resolve(answer([DUE_SOON])) } });
    const bar = barOf(world);
    const stops = [...bar.querySelectorAll<HTMLElement>('a, button')].filter(
      (each) => each.tabIndex === 0,
    );
    expect(stops.map((each) => each.getAttribute('aria-label'))).toEqual(['List']);
    act(() => {
      stops[0]?.focus();
    });
    await person().keyboard('{ArrowRight}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('List: view options');
    await person().keyboard('{End}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('Add view');
    await person().keyboard('{Home}');
    expect(document.activeElement?.getAttribute('aria-label')).toBe('List');
    await leave(world);
  });

  describe('the frame after a view is chosen comes late', () => {
    /** Holds every frame asked for until `draw`, as a page slow to paint does. */
    const holdFrames = (): { readonly draw: () => void; readonly release: () => void } => {
      const held: FrameRequestCallback[] = [];
      const restore = stub(window, 'requestAnimationFrame', {
        value: (callback: FrameRequestCallback): number => held.push(callback),
      });
      const draw = (): void => {
        act(() => {
          for (const callback of held.splice(0)) callback(performance.now());
        });
      };
      return {
        draw,
        release: (): void => {
          restore();
          draw();
        },
      };
    };
    const linkOf = (world: World, name: string): HTMLElement =>
      within(barOf(world)).getByRole('link', { name });

    test('a person who has gone on by a key keeps the focus where they are', async () => {
      const world = await open();
      act(() => {
        linkOf(world, 'Board').focus();
      });
      const frames = holdFrames();
      await person().keyboard('{Enter}');
      await person().tab();
      const reached = must(document.activeElement);
      expect(barOf(world).contains(reached)).toBe(false);
      frames.draw();
      expect(document.activeElement === reached).toBe(true);
      frames.release();
      await leave(world);
    });

    test('a person who has done nothing since has it on the tab, though the browser took it from the pressed link', async () => {
      const world = await open();
      const frames = holdFrames();
      await person().click(linkOf(world, 'Board'));
      // Safari gives a pressed link no focus.
      act(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      frames.draw();
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Board');
      frames.release();
      await leave(world);
    });

    test('a key that moves nothing meanwhile does not leave the focus on the page’s body', async () => {
      const world = await open();
      const frames = holdFrames();
      await person().click(linkOf(world, 'Board'));
      act(() => {
        if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      });
      await person().keyboard('{ArrowDown}');
      frames.draw();
      expect(document.activeElement?.getAttribute('aria-label')).toBe('Board');
      frames.release();
      await leave(world);
    });

    test('a rename left for another control leaves the focus there', async () => {
      const world = await open({ over: { projectViews: () => Promise.resolve(answer([MINE])) } });
      act(() => {
        linkOf(world, 'Benim işlerim').focus();
      });
      await person().keyboard('{F2}');
      const field = within(barOf(world)).getByRole('textbox');
      expect(document.activeElement === field).toBe(true);
      const frames = holdFrames();
      const elsewhere = within(world.main()).getByRole('button', { name: 'New item' });
      act(() => {
        elsewhere.focus();
      });
      frames.draw();
      expect(document.activeElement === elsewhere).toBe(true);
      frames.release();
      await leave(world);
    });
  });

  test('a key held with Alt, Ctrl, Meta or Shift is the browser’s: the bar neither moves nor keeps it', async () => {
    const world = await open({ over: { projectViews: () => Promise.resolve(answer([DUE_SOON])) } });
    const list = within(barOf(world)).getByRole('link', { name: 'List' });
    act(() => {
      list.focus();
    });
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey'] as const) {
      for (const key of ['ArrowRight', 'ArrowLeft', 'Home', 'End', ' ', 'F2']) {
        const press = new KeyboardEvent('keydown', {
          key,
          [modifier]: true,
          bubbles: true,
          cancelable: true,
        });
        act(() => {
          list.dispatchEvent(press);
        });
        // Alt+Left is the browser's Back, Cmd+Arrow and Ctrl+Home/End move the page: the bar lets them through.
        expect({ modifier, key, kept: press.defaultPrevented }).toEqual({
          modifier,
          key,
          kept: false,
        });
        expectFocusOn(list);
      }
    }
    await leave(world);
  });

  test('the standard views first, then the project’s shared views, then the person’s own; a shared one says so', async () => {
    const world = await open({
      over: { projectViews: () => Promise.resolve(answer([DUE_SOON, MINE])) },
    });
    expect(tabsOf(world)).toEqual([
      'List',
      'Board',
      'Timeline',
      'Calendar',
      'Due soon, shared',
      'Benim işlerim',
    ]);
    await leave(world);
  });

  test('a saved view opens as it was saved, not modified; a change marks it, Reset puts it back, Save keeps it', async () => {
    const saves: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${MINE.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE])),
        updateSavedView: (_w, _p, _v, input) => {
          saves.push(input);
          return Promise.resolve({ ...MINE, definition: input.definition ?? MINE.definition });
        },
      },
    });
    const main = within(world.main());
    expect(currentOf(world)).toBe('Benim işlerim');
    expect(main.getByRole('button', { name: /^Filter/ }).textContent).toContain('Assigned to me');
    expect(main.queryByText('Modified')).toBeNull();
    // A sort from a column head marks the view as any change does (D-432).
    await person().click(
      within(main.getByRole('treegrid')).getByRole('columnheader', { name: 'Due' }),
    );
    await settle();
    expect(world.here()).toContain('sort=due');
    expect(currentOf(world)).toBe('Benim işlerim, Modified');
    // The split's icon-only half is square at a desk's 28, and on a phone the 40 square of the buttons beside it (#1711).
    for (const more of main.getAllByRole('button', { name: 'More ways to save' }))
      expect(more.className).toMatch(/(?=.*\bw-7\b)(?=.*max-phone:w-10)(?=.*max-phone:h-10)/);
    await person().click(must(main.getAllByRole('button', { name: 'Reset' })[0]));
    await settle();
    expect(world.here()).not.toContain('sort=');
    expect(currentOf(world)).toBe('Benim işlerim');
    // Clearing what the view holds is written as an explicit empty value, and saved as the view without it.
    await person().click(main.getByRole('button', { name: /^Filter/ }));
    await person().click(world.view.getByRole('menuitemradio', { name: 'Assigned to me' }));
    await settle();
    expect(world.here()).toContain('only=');
    await person().click(must(main.getAllByRole('button', { name: 'Save view' })[0]));
    await settle();
    // Saved before the model, the view keeps Estimate out of sight, and Save writes that down with its columns (D-433).
    expect(saves).toEqual([
      {
        definition: { v: 1, fields: { hidden: OLD_LIST_HIDDEN }, columns: STANDARD_COLUMNS },
        expectedUpdatedAt: MINE.updatedAt,
      },
    ]);
    await leave(world);
  });

  test('Save view is an action button: it works, shows Saved in green while the bar holds, then the bar and the changes go', async () => {
    const world = await open({
      path: `?view=${MINE.id}&sort=due`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE])),
        updateSavedView: (_w, _p, _v, input) =>
          Promise.resolve({ ...MINE, definition: input.definition ?? MINE.definition }),
      },
    });
    const main = within(world.main());
    const save = must(main.getAllByRole('button', { name: 'Save view' })[0]);
    await person().click(save);
    await waitFor(() => {
      expect(save.dataset['phase']).toBe('done');
    });
    // The bar stays for the green to be seen, and the change is not yet put away.
    expect(save.isConnected).toBe(true);
    expect(world.here()).toContain('sort=due');
    await waitFor(
      () => {
        expect(main.queryByRole('button', { name: 'Save view' })).toBeNull();
      },
      { timeout: 2_000 },
    );
    expect(world.here()).not.toContain('sort=');
    expect(currentOf(world)).toBe('Benim işlerim');
    await leave(world);
  });

  test('a Save view that fails says Try again on the button, keeps the changes and tries again on a press', async () => {
    let refuse = true;
    const saves: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${MINE.id}&sort=due`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE])),
        updateSavedView: (_w, _p, _v, input) => {
          saves.push(input);
          return refuse
            ? Promise.reject(new ApiError(500, 'INTERNAL', 'no'))
            : Promise.resolve({ ...MINE, definition: input.definition ?? MINE.definition });
        },
      },
    });
    const main = within(world.main());
    const save = must(main.getAllByRole('button', { name: 'Save view' })[0]);
    await person().click(save);
    await waitFor(() => {
      expect(save.dataset['phase']).toBe('failed');
    });
    expect(world.here()).toContain('sort=due');
    expect(currentOf(world)).toBe('Benim işlerim, Modified');
    refuse = false;
    await person().click(save);
    await waitFor(() => {
      expect(save.dataset['phase']).toBe('done');
    });
    expect(saves).toHaveLength(2);
    await leave(world);
  });

  test('a second press of Save view while the first is being saved sends nothing', async () => {
    const saves: UpdateSavedViewRequest[] = [];
    let take = (): void => undefined;
    const world = await open({
      path: `?view=${MINE.id}&sort=due`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE])),
        updateSavedView: (_w, _p, _v, input) => {
          saves.push(input);
          return new Promise((resolve) => {
            take = (): void => {
              resolve({ ...MINE, definition: input.definition ?? MINE.definition });
            };
          });
        },
      },
    });
    const save = must(within(world.main()).getAllByRole('button', { name: 'Save view' })[0]);
    // Both in one moment, before the button draws that it works, as a double click or a held Enter.
    act(() => {
      save.click();
      save.click();
    });
    await settle();
    expect(saves).toHaveLength(1);
    await act(async () => {
      take();
      await settle();
    });
    await leave(world);
  });

  test('a standard view changed offers Reset and Save as new view…, never Save', async () => {
    const world = await open({ path: '?sort=due' });
    const main = within(world.main());
    expect(currentOf(world)).toBe('List, Modified');
    expect(main.getAllByRole('button', { name: 'Save as new view…' }).length).toBeGreaterThan(0);
    expect(main.queryByRole('button', { name: 'Save view' })).toBeNull();
    await leave(world);
  });

  test('a view of a newer definition opens as its kind and is never saved over', async () => {
    const newer = view(3, { name: 'From tomorrow', definition: { v: 2, zoom: 'week' } });
    const world = await open({
      path: `?view=${newer.id}&sort=due`,
      over: { projectViews: () => Promise.resolve(answer([newer])) },
    });
    expect(currentOf(world)).toBe('From tomorrow, Modified');
    expect(within(world.main()).queryByRole('button', { name: 'Save view' })).toBeNull();
    await leave(world);
  });

  test('a version 1 view with a clause a later build added beside its hidden columns opens as its kind and is never saved over (D-464)', async () => {
    // What an older build meets once a later one writes `lanes`, and what this build meets of the next clause.
    const later = view(6, {
      name: 'Stand-up',
      kind: 'board',
      definition: { v: 1, lanes: { hidden: ['nobody'], empty: 'hidden' }, swimlanes: 'priority' },
    });
    const world = await open({
      path: `?view=${later.id}&sort=due`,
      over: { projectViews: () => Promise.resolve(answer([later])) },
    });
    expect(currentOf(world)).toBe('Stand-up, Modified');
    const main = within(world.main());
    expect(main.queryByRole('button', { name: 'Save view' })).toBeNull();
    expect(main.getAllByRole('button', { name: 'Save as new view…' }).length).toBeGreaterThan(0);
    await leave(world);
  });

  test('a view a later build saved with a chain of sorts and columns opens as the nearest view, and is saved only as new (D-431)', async () => {
    const later = view(4, {
      name: 'Triage',
      definition: {
        v: 1,
        group: 'label',
        sorts: [
          { key: 'due', dir: 'desc' },
          { key: 'title', dir: 'asc' },
        ],
        columns: { order: ['title', 'due', 'stickers'], widths: { title: 440 } },
      },
    });
    const world = await open({
      path: `?view=${later.id}&sort=title`,
      over: { projectViews: () => Promise.resolve(answer([later])) },
    });
    // What this build draws of it: its chain of sorts (D-432) and the grouping by labels (D-439); the column it has none for
    // stays stored, unsaved over.
    expect(currentOf(world)).toBe('Triage, Modified');
    const main = within(world.main());
    expect(main.queryByRole('button', { name: 'Save view' })).toBeNull();
    expect(main.getAllByRole('button', { name: 'Save as new view…' }).length).toBeGreaterThan(0);
    // The word Modified, the one that takes the focus, says why.
    const modified = main.getAllByText('Modified').find((word) => word.tabIndex === 0);
    if (modified === undefined) throw new Error('the Modified word is shown');
    await person().hover(modified);
    await world.view.findByText(
      'This view uses options this version can’t show. Save your changes as a new view.',
    );
    await leave(world);
  });

  test('a Board with an “or”, a relative day and a second level by a day opens without the level, says so, and is saved only as new (D-542)', async () => {
    const wide = view(6, {
      name: 'Bu hafta kim ne yapıyor',
      kind: 'board',
      definition: {
        v: 1,
        group: 'status',
        subgroup: 'due',
        filter: {
          hideFinished: true,
          due: { kind: 'range', range: 'this_week' },
          any: [{ makers: [null] }, { estimate: { none: true } }],
        },
      },
    });
    const world = await open({
      path: `?view=${wide.id}&sort=title`,
      over: { projectViews: () => Promise.resolve(answer([wide])) },
    });
    expect(currentOf(world)).toBe('Bu hafta kim ne yapıyor, Modified');
    const main = within(world.main());
    expect(main.queryByRole('button', { name: 'Save view' })).toBeNull();
    const modified = main.getAllByText('Modified').find((word) => word.tabIndex === 0);
    if (modified === undefined) throw new Error('the Modified word is shown');
    await person().hover(modified);
    await world.view.findByText(
      'This view uses options this version can’t show. Save your changes as a new view.',
    );
    expect(main.getAllByRole('button', { name: 'Save as new view…' }).length).toBeGreaterThan(0);
    await leave(world);
  });

  test('a view keeping a chain of sorts opens as itself, its heads marked, and a change to the chain is saved over it (D-432)', async () => {
    const chained = view(5, {
      name: 'Acil',
      definition: {
        v: 1,
        sorts: [
          { key: 'priority', dir: 'desc' },
          { key: 'due', dir: 'asc' },
        ],
      },
    });
    const saves: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${chained.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([chained])),
        updateSavedView: (_w, _p, _v, input) => {
          saves.push(input);
          return Promise.resolve({
            ...chained,
            definition: input.definition ?? chained.definition,
          });
        },
      },
    });
    expect(currentOf(world)).toBe('Acil');
    const main = within(world.main());
    const grid = within(main.getByRole('treegrid'));
    expect(
      grid
        .getByRole('columnheader', { name: 'Priority, sorted 1st, descending' })
        .getAttribute('aria-sort'),
    ).toBe('descending');
    expect(grid.getByRole('columnheader', { name: 'Due, sorted 2nd, ascending' })).toBeDefined();
    fireEvent.click(grid.getByRole('columnheader', { name: 'Due, sorted 2nd, ascending' }), {
      shiftKey: true,
    });
    await settle();
    expect(currentOf(world)).toBe('Acil, Modified');
    await person().click(must(main.getAllByRole('button', { name: 'Save view' })[0]));
    await settle();
    expect(saves.map((save) => save.definition)).toEqual([
      {
        v: 1,
        sorts: [
          { key: 'priority', dir: 'desc' },
          { key: 'due', dir: 'desc' },
        ],
        fields: { hidden: OLD_LIST_HIDDEN },
        columns: STANDARD_COLUMNS,
      },
    ]);
    await leave(world);
  });

  test('a List view keeping columns this build draws opens as itself, and a change to them is saved over it (D-433)', async () => {
    const sized = view(6, {
      name: 'Dar',
      updatedAt: '2026-12-18T09:00:00.000Z',
      definition: {
        v: 1,
        fields: { hidden: ['createdBy', 'edited', 'editedBy', 'labels'] },
        columns: {
          order: [
            'title',
            'due',
            'status',
            'assignee',
            'start',
            'priority',
            'estimate',
            'labels',
            'createdBy',
            'editedBy',
            'edited',
          ],
          widths: { due: 120 },
        },
      },
    });
    const saves: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${sized.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([sized])),
        updateSavedView: (_w, _p, _v, input) => {
          saves.push(input);
          return Promise.resolve({ ...sized, definition: input.definition ?? sized.definition });
        },
      },
    });
    expect(currentOf(world)).toBe('Dar');
    const main = within(world.main());
    // Saved after Start shipped and showing it, the view draws it where it put it.
    expect(
      within(main.getByRole('treegrid'))
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual(['', 'Item', 'Due', 'Status', 'Assignee', 'Start', 'Priority', 'Estimate']);
    expect(world.here()).not.toContain('cols=');
    await person().click(main.getByRole('button', { name: /^Fields/ }));
    await person().click(await world.view.findByRole('checkbox', { name: 'Start' }));
    await person().keyboard('{Escape}');
    await settle();
    expect(currentOf(world)).toBe('Dar, Modified');
    await person().click(must(main.getAllByRole('button', { name: 'Save view' })[0]));
    await settle();
    expect(saves.map((save) => save.definition)).toEqual([
      {
        // Start hidden again is the default set, which a definition leaves unsaid; Item, always first, is no part of the order.
        v: 1,
        columns: {
          order: [
            'due',
            'status',
            'assignee',
            'start',
            'priority',
            'estimate',
            'labels',
            'createdBy',
            'editedBy',
            'edited',
          ],
          widths: { due: 120 },
        },
      },
    ]);
    await leave(world);
  });

  test('a List view saved before the model, renamed, shared or copied since, still opens without Start and Estimate (D-433)', async () => {
    // A rename or a share moves updatedAt past the release, and a copy is a new row: none of it says what the view showed.
    const old = view(7, {
      name: 'Eski',
      createdAt: '2027-01-05T09:00:00.000Z',
      updatedAt: '2027-01-05T09:00:00.000Z',
      definition: { v: 1, fields: { hidden: ['priority'] } },
    });
    const world = await open({
      path: `?view=${old.id}`,
      over: { projectViews: () => Promise.resolve(answer([old])) },
    });
    expect(currentOf(world)).toBe('Eski');
    expect(
      within(within(world.main()).getByRole('treegrid'))
        .getAllByRole('columnheader')
        .map((head) => head.textContent),
    ).toEqual([
      '',
      'Item',
      'Status',
      'Assignee',
      'Due',
      'Created by',
      'Last edited by',
      'Last edited',
    ]);
    await leave(world);
  });

  test('with no view asked the project opens on the person’s default, then the project’s', async () => {
    const world = await open({
      over: {
        projectViews: () =>
          Promise.resolve(
            answer([DUE_SOON], { project: { viewId: DUE_SOON.id }, mine: { kind: 'board' } }),
          ),
      },
    });
    expect(currentOf(world)).toBe('Board');
    expect(world.here()).not.toContain('view=');
    // List is then a link of its own, so it does not bounce back to the default.
    expect(within(barOf(world)).getByRole('link', { name: 'List' }).getAttribute('href')).toContain(
      'view=list',
    );
    await leave(world);
  });

  test('a link to a view the person cannot open opens the default, said once', async () => {
    const world = await open({
      path: `?view=${id(599)}&sort=due`,
      over: { projectViews: () => Promise.resolve(answer([MINE])) },
    });
    await world.view.findByText(
      /That view isn’t available to you .* so the project opened on List\./,
    );
    expect(world.here()).not.toContain('view=');
    expect(world.here()).not.toContain('sort=');
    await leave(world);
  });

  test('an address naming a status the project no longer has leaves it out, says so, and reads as not modified', async () => {
    const world = await open({ path: `?view=list&status=${id(999)}` });
    await world.view.findByText(
      'A filter in the address named a status, a type or a person this project no longer has. It was left out.',
    );
    expect(world.here()).not.toContain('status=');
    expect(currentOf(world)).toBe('List');
    await leave(world);
  });

  test('the New view form closes by itself once its view is made', async () => {
    const world = await open({
      over: {
        createSavedView: (_w, _p, input) =>
          Promise.resolve(view(9, { id: input.id, name: input.name })),
      },
    });
    await openNewViewForm(world);
    const form = await world.view.findByRole('dialog');
    await person().type(within(form).getByRole('textbox'), 'Yeni görünüm');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await waitFor(
      () => {
        expect(world.view.queryByRole('dialog')).toBeNull();
      },
      { timeout: 3_000 },
    );
    await leave(world);
  });

  test('a view made with + starts from what is on screen and opens', async () => {
    const made: CreateSavedViewRequest[] = [];
    const world = await open({
      path: '?only=overdue',
      over: {
        createSavedView: (_w, _p, input) => {
          made.push(input);
          return Promise.resolve(view(9, { ...input, id: input.id }));
        },
      },
    });
    await openNewViewForm(world);
    const form = await world.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'Geciken işler');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(made).toMatchObject([
      {
        name: 'Geciken işler',
        kind: 'list',
        visibility: 'personal',
        definition: { v: 1, only: 'overdue' },
      },
    ]);
    await waitFor(() => {
      expect(world.here()).toContain(`view=${made[0]?.id ?? ''}`);
    });
    expect(world.here()).not.toContain('only=');
    await leave(world);
  });

  test('a view an earlier press had made is said to be the one that was made, and who sees it (#2483)', async () => {
    const ids: string[] = [];
    const world = await open({
      over: {
        // Read again after the lost answer, the bar holds it: its own name is not taken by another.
        projectViews: () =>
          Promise.resolve(
            answer(ids[0] === undefined ? [] : [view(9, { id: ids[0], name: 'Yeni ad' })]),
          ),
        createSavedView: (_w, _p, input) => {
          ids.push(input.id);
          return ids.length === 1
            ? Promise.reject(new Error('lost'))
            : Promise.resolve(view(9, { ...input, name: 'İlk ad', visibility: 'shared' }));
        },
      },
    });
    await openNewViewForm(world);
    const form = await world.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'Yeni ad');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(new Set(ids).size).toBe(1);
    expect(world.view.getByText('“İlk ad” had been made already')).toBeDefined();
    expect(world.view.getByText(/Everyone in this project sees it\./)).toBeDefined();
    await leave(world);
  });

  test('a view the server fails to make is not said made: the form stays, its button offers Try again', async () => {
    const world = await open({
      over: { createSavedView: () => Promise.reject(new Error('down')) },
    });
    await openNewViewForm(world);
    const form = await world.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'Geciken işler');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(world.view.queryAllByRole('dialog', { name: 'New view' }).length).toBe(1);
    expect(
      within(form).getByRole('button', { name: 'Create view' }).getAttribute('data-phase'),
    ).toBe('failed');
    // What a person hears and can do: the failure said politely, the button still named Create view and pressable again.
    expect(within(form).getByRole('status').textContent).toBe('Not created. Try again.');
    expect(
      within(form).getByRole('button', { name: 'Create view' }).getAttribute('aria-disabled'),
    ).toBeNull();
    expect(world.here()).not.toContain('view=');
    await leave(world);
  });

  test('a taken name is refused in the form, in words', async () => {
    const world = await open({ over: { projectViews: () => Promise.resolve(answer([MINE])) } });
    await openNewViewForm(world);
    const form = await world.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'BENİM İŞLERİM');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    expect(within(form).getByText('You already have a view with this name')).toBeDefined();
    await person().clear(within(form).getByRole('textbox', { name: /Name/ }));
    await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'Pano');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    expect(within(form).getByText('That is a standard view’s name')).toBeDefined();
    await leave(world);
  });

  test('a view too big to keep is refused before it is sent, in words: made new or saved over (spec §9.1)', async () => {
    // A workspace of 120 people, each of them asked in the filter: an address may ask them, a definition cannot keep them.
    const people = Array.from(
      { length: 120 },
      (_, at) => `0199155c-8100-7b7f-8c11-${String(at).padStart(12, '0')}`,
    );
    const crowd = people.join(',');
    const sent: string[] = [];
    const world = await open({
      path: `?view=${MINE.id}&assignee=${crowd}`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE])),
        members: () =>
          Promise.resolve([
            ...MEMBERS,
            ...people.map((each, at) => ({
              user: aUser(`kisi${String(at)}`, each),
              role: 'member' as const,
              joinedAt: WHEN,
              profile: NO_PROFILE,
            })),
          ]),
        createSavedView: () => {
          sent.push('create');
          return Promise.reject(new Error('never sent'));
        },
        updateSavedView: () => {
          sent.push('update');
          return Promise.reject(new Error('never sent'));
        },
      },
    });
    const main = within(world.main());
    await person().click(must(main.getAllByRole('button', { name: 'Save view' })[0]));
    await settle();
    expect(
      await world.view.findByText(
        'This view holds too many people in its filter to keep its columns. Remove some people or columns',
      ),
    ).toBeDefined();
    await openNewViewForm(world);
    const form = await world.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'Kalabalık');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(
      within(form).getByText(
        'This view holds too many people in its filter to keep its columns. Remove some people or columns',
      ),
    ).toBeDefined();
    expect(sent).toEqual([]);
    await leave(world);
  });

  test('a Board view too big to keep says so without naming columns, which a Board has none of', async () => {
    const people = Array.from(
      { length: 120 },
      (_, at) => `0199155c-8100-7b7f-8c11-${String(at).padStart(12, '0')}`,
    );
    const board = view(8, { name: 'Pano', kind: 'board' });
    const world = await open({
      path: `?view=${board.id}&assignee=${people.join(',')}`,
      over: {
        projectViews: () => Promise.resolve(answer([board])),
        members: () =>
          Promise.resolve([
            ...MEMBERS,
            ...people.map((each, at) => ({
              user: aUser(`kisi${String(at)}`, each),
              role: 'member' as const,
              joinedAt: WHEN,
              profile: NO_PROFILE,
            })),
          ]),
      },
    });
    await person().click(
      must(within(world.main()).getAllByRole('button', { name: 'Save view' })[0]),
    );
    await settle();
    expect(
      await world.view.findByText(
        'This view holds too many people in its filter to keep. Remove some people from it',
      ),
    ).toBeDefined();
    await leave(world);
  });

  /** A world whose server records every view delete, with whether it was sent to outlive the page. */
  const deleting = async ({
    refuse = false,
    before = (): void => undefined,
  }: {
    readonly refuse?: boolean;
    /** Run with the screen open, before the delete. */
    readonly before?: () => void;
  } = {}): Promise<{
    readonly world: World;
    readonly deleted: { readonly id: string; readonly keepalive: boolean }[];
    readonly reads: () => number;
  }> => {
    const deleted: { readonly id: string; readonly keepalive: boolean }[] = [];
    let read = 0;
    const world = await open({
      path: `?view=${MINE.id}`,
      over: {
        projectViews: () => {
          read += 1;
          return Promise.resolve(
            answer([DUE_SOON, MINE], { project: null, mine: { viewId: MINE.id } }),
          );
        },
        deleteSavedView: (_w, _p, viewId, sent) => {
          deleted.push({ id: viewId, keepalive: sent?.keepalive === true });
          return refuse ? Promise.reject(new ApiError(500, 'INTERNAL', 'no')) : Promise.resolve();
        },
        createSavedView: () => Promise.reject(new Error('Undo makes nothing')),
      },
    });
    act(before);
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Benim işlerim: view options' }),
    );
    await person().click(world.view.getByRole('menuitem', { name: 'Delete view' }));
    await settle();
    return { world, deleted, reads: () => read };
  };

  test('a deleted view leaves the bar at once, and Undo brings it back as it was: nothing was deleted or made again (G9.6 V2)', async () => {
    const { world, deleted } = await deleting();
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Timeline', 'Calendar', 'Due soon, shared']);
    expect(world.here()).not.toContain('view=');
    expect(deleted).toEqual([]);
    await person().click(await world.view.findByRole('button', { name: 'Undo' }));
    await settle();
    // Read again from the server, which still holds it: its maker, its place and every default that named it.
    expect(tabsOf(world)).toEqual([
      'List',
      'Board',
      'Timeline',
      'Calendar',
      'Due soon, shared',
      'Benim işlerim',
    ]);
    expect(deleted).toEqual([]);
    await leave(world);
    expect(deleted).toEqual([]);
  });

  test('a delete not undone is sent when its toast goes, once (G9.6 V2)', async () => {
    const { world, deleted } = await deleting();
    expect(deleted).toEqual([]);
    await clearToasts();
    expect(deleted).toEqual([{ id: MINE.id, keepalive: false }]);
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Timeline', 'Calendar', 'Due soon, shared']);
    await leave(world);
    expect(deleted).toHaveLength(1);
  });

  test('a delete waiting on its Undo is sent as the page is left, to outlive it (G9.6 V2)', async () => {
    const { world, deleted } = await deleting();
    act(() => {
      window.dispatchEvent(new Event('pagehide'));
    });
    await settle();
    expect(deleted).toEqual([{ id: MINE.id, keepalive: true }]);
    await leave(world);
    expect(deleted).toHaveLength(1);
  });

  test('a delete whose toast still waits for room is held, and sent as the page is left (D-494)', async () => {
    const root = document.documentElement;
    Object.defineProperty(root, 'clientWidth', { configurable: true, value: 360 });
    Object.defineProperty(root, 'clientHeight', { configurable: true, value: 150 });
    const { result } = renderHook(useWorkToast);
    try {
      let first = 0;
      const { world, deleted } = await deleting({
        before: () => {
          first = result.current.show({ message: 'Drawn' });
        },
      });
      expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
      expect(deleted).toEqual([]);
      act(() => {
        window.dispatchEvent(new Event('pagehide'));
      });
      await settle();
      expect(deleted).toEqual([{ id: MINE.id, keepalive: true }]);
      act(() => {
        result.current.dismiss(first);
      });
      await leave(world);
      expect(deleted).toHaveLength(1);
    } finally {
      Reflect.deleteProperty(root, 'clientWidth');
      Reflect.deleteProperty(root, 'clientHeight');
    }
  });

  test('a view read again while its delete waits stays out of the bar (G9.6 V2)', async () => {
    const { world, reads } = await deleting();
    const before = reads();
    await act(async () => {
      await world.view.world.client.invalidateQueries();
    });
    await settle();
    expect(reads()).toBeGreaterThan(before);
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Timeline', 'Calendar', 'Due soon, shared']);
    await leave(world);
  });

  test('a delete waiting on its Undo is sent as the person signs out, before it, and never again (G9.6 V2)', async () => {
    const { world, deleted } = await deleting();
    await act(async () => {
      await settleHeldWrites(world.view.world.client);
    });
    expect(deleted).toEqual([{ id: MINE.id, keepalive: false }]);
    // Its Undo is over: the toast is gone, and its end sends nothing more.
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    await clearToasts();
    await leave(world);
    expect(deleted).toHaveLength(1);
  });

  test('a delete refused as the person signs out is said to nobody; the view comes back for a sign-out refused too (G9.6 V2)', async () => {
    const { world, deleted } = await deleting({ refuse: true });
    await act(async () => {
      await settleHeldWrites(world.view.world.client);
    });
    await settle();
    expect(deleted).toHaveLength(1);
    // Offline, the sign-out fails too and the person stays: the bar shows the view the server still holds.
    expect(tabsOf(world)).toContain('Benim işlerim');
    expect(
      [...document.querySelectorAll('[aria-live="polite"] > div')]
        .map((each) => each.textContent)
        .join(' '),
    ).not.toContain('went wrong');
    await leave(world);
    expect(deleted).toHaveLength(1);
  });

  test('a delete the server refuses when it is sent brings the view back and says so (G9.6 V2)', async () => {
    const { world, deleted } = await deleting({ refuse: true });
    await clearToasts();
    expect(deleted).toHaveLength(1);
    expect(tabsOf(world)).toEqual([
      'List',
      'Board',
      'Timeline',
      'Calendar',
      'Due soon, shared',
      'Benim işlerim',
    ]);
    expect(
      [...document.querySelectorAll('[aria-live="polite"]')]
        .map((each) => each.textContent)
        .join(' '),
    ).not.toBe('');
    await leave(world);
  });

  /**
   * A world whose server holds the views as the real one does: a delete takes one away, an order must name each view of its
   * part, and a name is free only among the views it holds. Every request is recorded in the order it arrives.
   */
  const holding = async ({
    deleteAnswer = (): Promise<void> => Promise.resolve(),
  }: { readonly deleteAnswer?: () => Promise<void> } = {}): Promise<{
    readonly world: World;
    readonly asked: string[];
  }> => {
    const asked: string[] = [];
    const second = view(4, { name: 'Second' });
    const third = view(5, { name: 'Third' });
    let views: SavedViewReceived[] = [DUE_SOON, MINE, second, third];
    let mine: ProjectViewsReceived['defaults']['mine'] = null;
    const held = (): ProjectViewsReceived => answer(views, { project: null, mine });
    const world = await open({
      path: `?view=${MINE.id}`,
      over: {
        projectViews: () => Promise.resolve(held()),
        deleteSavedView: async (_w, _p, viewId) => {
          asked.push(`delete ${viewId}`);
          await deleteAnswer();
          views = views.filter((each) => each.id !== viewId);
          asked.push(`deleted ${viewId}`);
        },
        reorderSavedViews: (_w, _p, input) => {
          asked.push(`order ${input.ids.join(',')}`);
          const part = views.filter((each) => each.visibility === input.visibility);
          const same =
            part.length === input.ids.length && part.every((each) => input.ids.includes(each.id));
          if (!same) return Promise.reject(new ApiError(409, 'SAVED_VIEW_CHANGED', 'no'));
          const rank = (each: SavedViewReceived): number => input.ids.indexOf(each.id);
          const ordered = [...part].sort((a, b) => rank(a) - rank(b));
          views = [...views.filter((each) => each.visibility !== input.visibility), ...ordered];
          return Promise.resolve(held());
        },
        putViewDefault: (_w, _p, input) => {
          const chosen = 'viewId' in input ? input.viewId : null;
          asked.push(`default ${chosen ?? ''}`);
          mine = chosen === null ? null : { viewId: chosen };
          return Promise.resolve(held());
        },
        shareSavedView: (_w, _p, viewId, shared) => {
          asked.push(`share ${viewId}`);
          views = views.map((each) =>
            each.id === viewId ? { ...each, visibility: shared ? 'shared' : 'personal' } : each,
          );
          return Promise.resolve(held());
        },
        createSavedView: (_w, _p, input: CreateSavedViewRequest) => {
          asked.push(`create ${input.name}`);
          if (views.some((each) => each.name === input.name))
            return Promise.reject(new ApiError(409, 'SAVED_VIEW_NAME_TAKEN', 'no'));
          const made = view(9, { id: input.id, name: input.name });
          views = [...views, made];
          return Promise.resolve(made);
        },
      },
    });
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Benim işlerim: view options' }),
    );
    await person().click(world.view.getByRole('menuitem', { name: 'Delete view' }));
    await settle();
    return { world, asked };
  };
  /** Opens a view's tab, whose options are on it while it is the current one, then its options. */
  const optionsOf = async (world: World, name: string): Promise<void> => {
    await person().click(within(barOf(world)).getByRole('link', { name }));
    await settle();
    await person().click(
      within(barOf(world)).getByRole('button', { name: `${name}: view options` }),
    );
  };
  const undoOffered = (world: World): boolean =>
    world.view.queryByRole('button', { name: 'Undo' }) !== null;
  const said = (): string =>
    [...document.querySelectorAll('[aria-live="polite"] > div')]
      .map((each) => each.textContent)
      .join(' | ');

  test('a view moved while a delete waits sends the delete first, then the order the server can take (G9.6 V2)', async () => {
    const { world, asked } = await holding();
    await optionsOf(world, 'Second');
    await person().click(world.view.getByRole('menuitem', { name: 'Move right' }));
    await settle();
    expect(asked).toEqual([
      `delete ${MINE.id}`,
      `deleted ${MINE.id}`,
      `order ${id(505)},${id(504)}`,
    ]);
    expect(tabsOf(world).slice(4)).toEqual(['Due soon, shared', 'Third', 'Second']);
    // The delete is sent: its Undo is no longer offered, and nothing went wrong to say.
    expect(undoOffered(world)).toBe(false);
    expect(said()).not.toContain('changed');
    await leave(world);
    expect(asked.filter((each) => each.startsWith('delete '))).toHaveLength(1);
  });

  test('a default or a share set while a delete waits never brings the deleted view back (G9.6 V2)', async () => {
    const { world, asked } = await holding();
    await optionsOf(world, 'Second');
    await person().click(world.view.getByRole('menuitemcheckbox', { name: 'Set as my default' }));
    await settle();
    expect(tabsOf(world)).not.toContain('Benim işlerim');
    await optionsOf(world, 'Third');
    await person().click(world.view.getByRole('menuitem', { name: 'Share with the project' }));
    await settle();
    expect(tabsOf(world)).not.toContain('Benim işlerim');
    expect(asked).toEqual([
      `delete ${MINE.id}`,
      `deleted ${MINE.id}`,
      `default ${id(504)}`,
      `share ${id(505)}`,
    ]);
    await leave(world);
  });

  test('a view made under the name of one whose delete waits is made: the delete goes first (G9.6 V2)', async () => {
    const { world, asked } = await holding();
    await openNewViewForm(world);
    const form = await world.view.findByRole('dialog', { name: 'New view' });
    await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'Benim işlerim');
    await person().click(within(form).getByRole('button', { name: 'Create view' }));
    await settle();
    expect(asked).toEqual([`delete ${MINE.id}`, `deleted ${MINE.id}`, 'create Benim işlerim']);
    expect(within(form).queryByText('You already have a view with this name')).toBeNull();
    expect(tabsOf(world)).toContain('Benim işlerim');
    await leave(world);
  });

  test('a write waits on a delete already on its way, so the server holds what the bar shows (G9.6 V2)', async () => {
    const answers: (() => void)[] = [];
    const { world, asked } = await holding({
      deleteAnswer: () =>
        new Promise((resolve) => {
          answers.push(resolve);
        }),
    });
    // The toast goes: the delete is sent, and its answer is not in yet.
    await clearToasts();
    expect(asked).toEqual([`delete ${MINE.id}`]);
    await optionsOf(world, 'Second');
    await person().click(world.view.getByRole('menuitem', { name: 'Move right' }));
    await settle();
    expect(asked).toEqual([`delete ${MINE.id}`]);
    act(() => {
      answers[0]?.();
    });
    await settle();
    expect(asked).toEqual([
      `delete ${MINE.id}`,
      `deleted ${MINE.id}`,
      `order ${id(505)},${id(504)}`,
    ]);
    expect(said()).not.toContain('changed');
    await leave(world);
  });

  test('an answer that comes back after another view was deleted keeps that view out of the bar (G9.6 V2)', async () => {
    const second = view(4, { name: 'Second' });
    const answers: ((held: ProjectViewsReceived) => void)[] = [];
    const world = await open({
      path: `?view=${second.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE, second])),
        putViewDefault: () =>
          new Promise((resolve) => {
            answers.push(resolve);
          }),
        deleteSavedView: () => Promise.resolve(),
      },
    });
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Second: view options' }),
    );
    await person().click(world.view.getByRole('menuitemcheckbox', { name: 'Set as my default' }));
    await settle();
    // The default is on its way; meanwhile another view is deleted, its delete held for its Undo.
    await optionsOf(world, 'Benim işlerim');
    await person().click(world.view.getByRole('menuitem', { name: 'Delete view' }));
    await settle();
    // The server answers the default from before the delete: the deleted view is still in its list.
    act(() => {
      answers[0]?.(answer([MINE, second], { project: null, mine: { viewId: second.id } }));
    });
    await settle();
    expect(tabsOf(world).slice(4)).toEqual(['Second']);
    await leave(world);
  });

  test('a write held up by a delete the server refuses is not sent; the view comes back, said once (G9.6 V2)', async () => {
    const { world, asked } = await holding({
      deleteAnswer: () => Promise.reject(new ApiError(500, 'INTERNAL', 'no')),
    });
    await optionsOf(world, 'Second');
    await person().click(world.view.getByRole('menuitem', { name: 'Move right' }));
    await settle();
    expect(asked).toEqual([`delete ${MINE.id}`]);
    expect(tabsOf(world)).toContain('Benim işlerim');
    // The refusal is said once, though it reached both the toast's end and the move it held up; the Undo toast sinks away.
    expect(
      said()
        .split(' | ')
        .filter((each) => each.includes('went wrong')),
    ).toHaveLength(1);
    expect(undoOffered(world)).toBe(false);
    await leave(world);
  });

  test('a guest reads the views and keeps none of their own: no +, no Save, no default, Reset only', async () => {
    const world = await open({
      guest: true,
      path: `?view=${DUE_SOON.id}&sort=title`,
      over: { projectViews: () => Promise.resolve(answer([DUE_SOON])) },
    });
    const bar = within(barOf(world));
    expect(bar.queryByRole('button', { name: 'Add view' })).toBeNull();
    const main = within(world.main());
    expect(main.getAllByRole('button', { name: 'Reset' }).length).toBeGreaterThan(0);
    expect(main.queryByRole('button', { name: 'Save view' })).toBeNull();
    expect(main.queryByRole('button', { name: 'Save as new view…' })).toBeNull();
    await person().click(bar.getByRole('button', { name: 'Due soon: view options' }));
    const menu = world.view.getByRole('menu');
    expect(within(menu).getByText('Shared with the project')).toBeDefined();
    expect(within(menu).queryByRole('menuitemcheckbox', { name: 'Set as my default' })).toBeNull();
    expect(within(menu).queryByRole('menuitem', { name: 'Duplicate' })).toBeNull();
    expect(within(menu).getByRole('menuitem', { name: 'Copy link' })).toBeDefined();
    await leave(world);
  });

  test('saved views that fail to load leave the standard views working, with Retry', async () => {
    let asked = 0;
    const world = await open({
      over: {
        projectViews: () => {
          asked += 1;
          return Promise.reject(new Error('down'));
        },
      },
    });
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Timeline', 'Calendar']);
    expect(within(barOf(world)).getByText('Your saved views couldn’t load.')).toBeDefined();
    expect(within(barOf(world)).queryByRole('button', { name: 'Add view' })).toBeNull();
    const before = asked;
    await person().click(within(barOf(world)).getByRole('button', { name: 'Retry' }));
    await settle();
    expect(asked).toBeGreaterThan(before);
    await leave(world);
  });

  test('F2 renames a view in its tab: an empty or taken name stays open and is said; Enter keeps a free one', async () => {
    const renames: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${MINE.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE, view(3, { name: 'Taken' })])),
        updateSavedView: (_w, _p, _v, input) => {
          renames.push(input);
          return Promise.resolve({ ...MINE, name: input.name ?? MINE.name });
        },
      },
    });
    act(() => {
      barOf(world).querySelector<HTMLElement>('[aria-current="page"]')?.focus();
    });
    await person().keyboard('{F2}');
    const field = within(barOf(world)).getByRole('textbox', { name: 'Rename' });
    await person().clear(field);
    await person().type(field, 'taken{Enter}');
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(within(barOf(world)).getByText('You already have a view with this name')).toBeDefined();
    await person().clear(field);
    await person().type(field, 'Geciken{Enter}');
    await settle();
    expect(renames).toEqual([{ name: 'Geciken', expectedUpdatedAt: MINE.updatedAt }]);
    await leave(world);
  });

  test('Escape in a tab’s rename keeps the name as it was and writes nothing; leaving the field keeps a changed name, and an unchanged one writes nothing', async () => {
    const renames: UpdateSavedViewRequest[] = [];
    const world = await open({
      path: `?view=${MINE.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE])),
        updateSavedView: (_w, _p, _v, input) => {
          renames.push(input);
          return Promise.resolve({ ...MINE, name: input.name ?? MINE.name });
        },
      },
    });
    const current = (): HTMLElement | null =>
      barOf(world).querySelector<HTMLElement>('[aria-current="page"]');
    act(() => {
      current()?.focus();
    });
    await person().keyboard('{F2}');
    await person().type(within(barOf(world)).getByRole('textbox', { name: 'Rename' }), 'x');
    await person().keyboard('{Escape}');
    await settle();
    expect(within(barOf(world)).queryByRole('textbox', { name: 'Rename' })).toBeNull();
    expect(tabsOf(world).at(-1)).toBe('Benim işlerim');
    expect(renames).toEqual([]);
    // Left as it was: the name stays and nothing is written.
    act(() => {
      current()?.focus();
    });
    await person().keyboard('{F2}');
    act(() => {
      within(barOf(world)).getByRole('textbox', { name: 'Rename' }).blur();
    });
    await settle();
    expect(renames).toEqual([]);
    // Changed and left: the new name is kept.
    act(() => {
      current()?.focus();
    });
    await person().keyboard('{F2}');
    await person().type(within(barOf(world)).getByRole('textbox', { name: 'Rename' }), 'ım');
    act(() => {
      within(barOf(world)).getByRole('textbox', { name: 'Rename' }).blur();
    });
    await settle();
    expect(renames).toEqual([{ name: 'Benim işlerimım', expectedUpdatedAt: MINE.updatedAt }]);
    await leave(world);
  });

  test('Space on a tab opens it; a held Ctrl keeps the click for the browser, and the current view’s own click opens nothing', async () => {
    const world = await open({ over: { projectViews: () => Promise.resolve(answer([MINE])) } });
    const board = within(barOf(world)).getByRole('link', { name: 'Board' });
    const list = within(barOf(world)).getByRole('link', { name: 'List' });
    // A Ctrl-click is the browser's (a new tab): the bar does not take it.
    expect(fireEvent.click(board, { ctrlKey: true })).toBe(true);
    expect(currentOf(world)).toBe('List');
    // Clicking the view that is open is taken and does nothing.
    expect(fireEvent.click(list)).toBe(false);
    expect(currentOf(world)).toBe('List');
    act(() => {
      board.focus();
    });
    await person().keyboard(' ');
    await settle();
    expect(currentOf(world)).toBe('Board');
    expect(world.here()).toContain('view=board');
    await leave(world);
  });

  test('a view’s menu opens from its tab, not from its chevron: its edge under the tab’s, a step below the bar', () => {
    const tab = { left: 368, bottom: 180 };
    const chevron = { left: 426, bottom: 174 };
    // Radix measures from the chevron; the offsets bring the menu back to the tab's left edge and under the bar's line.
    expect(tabMenuPlacement(tab, chevron)).toEqual({ alignOffset: -58, sideOffset: 10 });
    // Where the trigger is the tab's own corner (another view's menu, from a right-click), nothing moves but the step.
    expect(tabMenuPlacement(tab, { left: 368, bottom: 180 })).toEqual({
      alignOffset: 0,
      sideOffset: 4,
    });
  });

  test('a view’s defaults say what each does under its words, said after its name', async () => {
    const world = await open({ over: { projectViews: () => Promise.resolve(answer([])) } });
    await person().click(within(barOf(world)).getByRole('button', { name: 'List: view options' }));
    const said = (name: string): string | undefined => {
      const choice = world.view.getByRole('menuitemcheckbox', { name });
      return document.getElementById(choice.getAttribute('aria-describedby') ?? '')?.textContent;
    };
    await world.view.findByRole('menu', { name: 'List: view options' });
    expect(said('Set as my default')).toBe('Opens first for you');
    expect(said('Set as project default')).toBe('For anyone without their own default');
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('a right-click on a tab opens the view’s own menu, not the browser’s', async () => {
    const world = await open({
      path: `?view=${MINE.id}`,
      over: { projectViews: () => Promise.resolve(answer([MINE])) },
    });
    const mine = must(barOf(world).querySelector<HTMLElement>('[aria-current="page"]'));
    expect(fireEvent.contextMenu(mine)).toBe(false);
    expect(
      await world.view.findByRole('menu', { name: 'Benim işlerim: view options' }),
    ).toBeDefined();
    await person().keyboard('{Escape}');
    await leave(world);
  });

  test('Tab leaves a view’s menu: it closes, and the focus is back on its button', async () => {
    const world = await open({});
    const button = within(barOf(world)).getByRole('button', { name: 'List: view options' });
    await person().click(button);
    await world.view.findByRole('menu', { name: 'List: view options' });
    await person().tab();
    await waitFor(() => {
      expect(world.view.queryByRole('menu')).toBeNull();
    });
    expectFocusOn(button);
    await leave(world);
  });

  test('another view’s menu stays drawn until its closing fade has ended (#2624)', async () => {
    // The test DOM runs no animation: the stylesheet's one is named here and its end is said here.
    const motion = document.createElement('style');
    motion.textContent = '[role="menu"][data-state="closed"] { animation-name: pop-out; }';
    document.head.append(motion);
    try {
      const world = await open({});
      fireEvent.contextMenu(within(barOf(world)).getByRole('link', { name: 'Board' }));
      const menu = await world.view.findByRole('menu', { name: 'Board: view options' });
      await person().keyboard('{Escape}');
      expect(menu.isConnected).toBe(true);
      expect(menu.getAttribute('data-state')).toBe('closed');
      act(() => {
        menu.dispatchEvent(
          Object.assign(new Event('animationend', { bubbles: true }), { animationName: 'pop-out' }),
        );
      });
      expect(menu.isConnected).toBe(false);
      await leave(world);
    } finally {
      motion.remove();
    }
  });

  test('gone elsewhere while a view’s menu fades, the person keeps the focus: its tab does not take it (#2624)', async () => {
    const fade = holdMenuFade();
    const elsewhere = document.body.appendChild(document.createElement('button'));
    try {
      const world = await open({});
      fireEvent.contextMenu(within(barOf(world)).getByRole('link', { name: 'Board' }));
      await world.view.findByRole('menu', { name: 'Board: view options' });
      await person().keyboard('{Escape}');
      act(() => {
        elsewhere.focus();
      });
      fade.end();
      await settle();
      expect(world.view.queryByRole('menu')).toBeNull();
      expectFocusOn(elsewhere);
      await leave(world);
    } finally {
      fade.release();
      elsewhere.remove();
    }
  });

  describe('a view’s menu and what the server refuses', () => {
    const STRANGER = id(998);
    const SHARED_BY_STRANGER = view(5, {
      name: 'Haftalık',
      visibility: 'shared',
      createdBy: STRANGER,
    });
    const optionsOf = (world: World, name: string): HTMLElement =>
      within(barOf(world)).getByRole('button', { name: `${name}: view options` });

    test('a shared view of someone no longer on the project says only that it is shared; Copy link puts its address on the clipboard and says so', async () => {
      const world = await open({
        path: `?view=${SHARED_BY_STRANGER.id}`,
        over: { projectViews: () => Promise.resolve(answer([SHARED_BY_STRANGER])) },
      });
      await person().click(optionsOf(world, 'Haftalık'));
      const menu = await world.view.findByRole('menu', { name: 'Haftalık: view options' });
      expect(within(menu).getByText('Shared with the project')).toBeDefined();
      await person().click(within(menu).getByRole('menuitem', { name: 'Copy link' }));
      await world.view.findByText('Link to the view copied');
      expect(await navigator.clipboard.readText()).toContain(`view=${SHARED_BY_STRANGER.id}`);
      await leave(world);
    });

    test('a view somebody else on the project shared says who did', async () => {
      const theirs = view(8, { name: 'Onlarınki', visibility: 'shared', createdBy: IDS.alice });
      const world = await open({
        path: `?view=${theirs.id}`,
        over: { projectViews: () => Promise.resolve(answer([theirs])) },
      });
      await person().click(optionsOf(world, 'Onlarınki'));
      const menu = await world.view.findByRole('menu', { name: 'Onlarınki: view options' });
      expect(within(menu).getByText('Shared with the project by Ayşe Yılmaz')).toBeDefined();
      await person().keyboard('{Escape}');
      await leave(world);
    });

    test('Set as project default and Move left are sent for the view they were chosen on', async () => {
      const asked: string[] = [];
      const first = view(6, { name: 'Birinci', visibility: 'shared', createdBy: IDS.me });
      const next = view(7, {
        name: 'İkinci',
        visibility: 'shared',
        createdBy: IDS.me,
        position: 7,
      });
      const world = await open({
        path: `?view=${next.id}`,
        over: {
          projectViews: () => Promise.resolve(answer([first, next])),
          putViewDefault: (_w, _p, input) => {
            asked.push(`default ${JSON.stringify(input)}`);
            return Promise.resolve(
              answer([first, next], { project: { viewId: next.id }, mine: null }),
            );
          },
          reorderSavedViews: (_w, _p, input) => {
            asked.push(`order ${input.visibility} ${input.ids.join(',')}`);
            return Promise.resolve(answer([next, first]));
          },
        },
      });
      await person().click(optionsOf(world, 'İkinci'));
      await person().click(
        world.view.getByRole('menuitemcheckbox', { name: 'Set as project default' }),
      );
      await settle();
      await person().click(optionsOf(world, 'İkinci'));
      await person().click(world.view.getByRole('menuitem', { name: 'Move left' }));
      await settle();
      expect(asked).toEqual([
        `default {"scope":"project","viewId":"${next.id}"}`,
        `order shared ${next.id},${first.id}`,
      ]);
      await leave(world);
    });

    test('a save the server says someone else changed, or that the view is gone, is told in its own words', async () => {
      let refusal: ApiError = new ApiError(409, 'SAVED_VIEW_CHANGED', 'changed');
      const world = await open({
        path: `?view=${MINE.id}&sort=due`,
        over: {
          projectViews: () => Promise.resolve(answer([MINE])),
          updateSavedView: () => Promise.reject(refusal),
        },
      });
      const save = must(within(world.main()).getAllByRole('button', { name: 'Save view' })[0]);
      await person().click(save);
      await world.view.findByText(
        'Someone changed this view meanwhile. It now shows their version; save again to keep yours.',
      );
      await clearToasts();
      refusal = new ApiError(404, 'SAVED_VIEW_NOT_FOUND', 'gone');
      await person().click(save);
      await world.view.findByText('That view was deleted meanwhile.');
      await leave(world);
    });

    test('a name the server says is taken is refused in the form, for a personal view and for a shared one, in their own words', async () => {
      const world = await open({
        over: {
          createSavedView: () =>
            Promise.reject(new ApiError(409, 'SAVED_VIEW_NAME_TAKEN', 'taken')),
        },
      });
      await openNewViewForm(world);
      const form = await world.view.findByRole('dialog', { name: 'New view' });
      await person().type(within(form).getByRole('textbox', { name: /Name/ }), 'Pazartesi');
      await person().click(within(form).getByRole('button', { name: 'Create view' }));
      await settle();
      expect(within(form).getByText('You already have a view with this name')).toBeDefined();
      await person().click(must(within(form).getAllByRole('radio').at(-1)));
      await person().click(within(form).getByRole('button', { name: 'Create view' }));
      await settle();
      expect(
        within(form).getByText('This project already has a view with this name'),
      ).toBeDefined();
      await leave(world);
    });

    test('a standard view duplicated makes a personal copy of it, and the next copy takes the next number', async () => {
      const made: CreateSavedViewRequest[] = [];
      const world = await open({
        over: {
          projectViews: () => Promise.resolve(answer([view(8, { name: 'Board copy' })])),
          createSavedView: (_w, _p, input) => {
            made.push(input);
            return Promise.resolve(view(9, { ...input, id: input.id }));
          },
        },
      });
      act(() => {
        within(barOf(world)).getByRole('link', { name: 'Board' }).focus();
      });
      await person().keyboard('{Shift>}{F10}{/Shift}');
      await person().click(await world.view.findByRole('menuitem', { name: 'Duplicate' }));
      await settle();
      expect(made).toMatchObject([
        { name: 'Board copy 2', kind: 'board', visibility: 'personal', definition: { v: 1 } },
      ]);
      await leave(world);
    });

    test('Save as new view… on a changed standard view asks for the new view’s name', async () => {
      const world = await open({ path: '?sort=due' });
      await person().click(
        must(within(world.main()).getAllByRole('button', { name: 'Save as new view…' })[0]),
      );
      expect(await world.view.findByRole('dialog', { name: 'Save as new view' })).toBeDefined();
      await leave(world);
    });
  });

  test('a browser that keeps nothing shows the first-use hint every time and does not fail when Got it cannot be kept', async () => {
    const real = Object.getOwnPropertyDescriptor(window, 'localStorage');
    const refuse = (): never => {
      throw new Error('storage refused');
    };
    Object.defineProperty(window, 'localStorage', {
      configurable: true,
      value: { getItem: refuse, setItem: refuse, removeItem: refuse },
    });
    try {
      // A project with a view someone else shared: one with only its standard views says it under the bar instead (D-389).
      const world = await open({
        path: '?sort=due',
        over: { projectViews: () => Promise.resolve(answer([DUE_SOON])) },
      });
      await world.view.findByText('Make a view of your own');
      await person().click(world.view.getByRole('button', { name: 'Got it' }));
      await settle();
      expect(world.view.queryByText('Make a view of your own')).toBeNull();
      await leave(world);
    } finally {
      if (real !== undefined) Object.defineProperty(window, 'localStorage', real);
    }
  });

  test('Duplicate makes a personal copy, opens it and puts it in rename', async () => {
    const copies: { readonly from: string; readonly id: string; readonly name: string }[] = [];
    const world = await open({
      path: `?view=${DUE_SOON.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([DUE_SOON])),
        duplicateSavedView: (_w, _p, from, input) => {
          copies.push({ from, id: input.id, name: input.name });
          return Promise.resolve(view(7, { id: input.id, name: input.name }));
        },
      },
    });
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Due soon: view options' }),
    );
    await person().click(world.view.getByRole('menuitem', { name: 'Duplicate' }));
    await settle();
    expect(copies).toMatchObject([{ from: DUE_SOON.id, name: 'Due soon copy' }]);
    expect(world.here()).toContain(`view=${copies[0]?.id ?? '?'}`);
    expect(within(barOf(world)).getByRole('textbox', { name: 'Rename' })).toBeDefined();
    await leave(world);
  });

  test('a full part says whose it is and its limit: a person’s own views, or the project’s shared ones', async () => {
    const full = (): Promise<never> =>
      Promise.reject(new ApiError(409, 'SAVED_VIEWS_LIMIT', 'full'));
    const world = await open({
      path: `?view=${DUE_SOON.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([DUE_SOON, MINE])),
        duplicateSavedView: full,
        shareSavedView: full,
      },
    });
    const said = (): string =>
      within(world.main())
        .getAllByRole('alert')
        .map((each) => each.textContent)
        .join(' ');
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Due soon: view options' }),
    );
    await person().click(world.view.getByRole('menuitem', { name: 'Duplicate' }));
    await settle();
    expect(said()).toContain(
      `You have as many views of your own on this project as you can keep (${String(PERSONAL_VIEWS_PER_PERSON_MAX)}).`,
    );
    expect(said()).not.toContain('This project has');
    await person().click(within(barOf(world)).getByRole('link', { name: 'Benim işlerim' }));
    await settle();
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Benim işlerim: view options' }),
    );
    await person().click(world.view.getByRole('menuitem', { name: 'Share with the project' }));
    await settle();
    expect(said()).toContain(
      `This project shares as many views as it can hold (${String(SHARED_VIEWS_PER_PROJECT_MAX)}).`,
    );
    await leave(world);
  });

  test('its maker shares a view, sets it as their default and moves it; the bar shows what the server answered', async () => {
    const asked: string[] = [];
    const second = view(4, { name: 'Second' });
    const world = await open({
      path: `?view=${MINE.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE, second])),
        shareSavedView: (_w, _p, viewId, shared) => {
          asked.push(`share ${viewId} ${String(shared)}`);
          return Promise.resolve(answer([{ ...MINE, visibility: 'shared' }, second]));
        },
        putViewDefault: (_w, _p, input) => {
          asked.push(`default ${JSON.stringify(input)}`);
          return Promise.resolve(
            answer([MINE, second], { project: null, mine: { viewId: MINE.id } }),
          );
        },
        reorderSavedViews: (_w, _p, input) => {
          asked.push(`order ${input.visibility} ${input.ids.join(',')}`);
          return Promise.resolve(answer([second, MINE]));
        },
      },
    });
    const options = (): HTMLElement =>
      within(barOf(world)).getByRole('button', { name: 'Benim işlerim: view options' });
    await person().click(options());
    await person().click(world.view.getByRole('menuitemcheckbox', { name: 'Set as my default' }));
    await settle();
    await person().click(options());
    expect(
      world.view
        .getByRole('menuitemcheckbox', { name: 'Set as my default' })
        .getAttribute('aria-checked'),
    ).toBe('true');
    await person().click(world.view.getByRole('menuitem', { name: 'Move right' }));
    await settle();
    expect(tabsOf(world).slice(4)).toEqual(['Second', 'Benim işlerim']);
    await person().click(options());
    await person().click(world.view.getByRole('menuitem', { name: 'Share with the project' }));
    await settle();
    expect(asked).toEqual([
      `default {"scope":"me","viewId":"${MINE.id}"}`,
      `order personal ${second.id},${MINE.id}`,
      `share ${MINE.id} true`,
    ]);
    expect(tabsOf(world).slice(4)).toEqual(['Benim işlerim, shared', 'Second']);
    await leave(world);
  });

  test('a moved view takes its place before the server answers, and goes back if the server refuses', async () => {
    const second = view(4, { name: 'Second' });
    const answers: { refuse: (failure: Error) => void }[] = [];
    const world = await open({
      path: `?view=${MINE.id}`,
      over: {
        projectViews: () => Promise.resolve(answer([MINE, second])),
        reorderSavedViews: () =>
          new Promise((_resolve, reject) => {
            answers.push({ refuse: reject });
          }),
      },
    });
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Benim işlerim: view options' }),
    );
    await person().click(world.view.getByRole('menuitem', { name: 'Move right' }));
    await settle();
    // A dropped or moved tab stays where it was put for the whole round trip, not back at its old place.
    expect(tabsOf(world).slice(4)).toEqual(['Second', 'Benim işlerim']);
    act(() => {
      answers[0]?.refuse(new Error('offline'));
    });
    await waitFor(() => {
      expect(tabsOf(world).slice(4)).toEqual(['Benim işlerim', 'Second']);
    });
    await leave(world);
  });

  describe('a bar narrower than its views', () => {
    // Every full tab is 100 wide, an icon-only one 30; the bar's own width is set by each test.
    const WIDTHS: Readonly<Record<string, number>> = {
      option: 20,
      divider: 10,
      more: 60,
      add: 20,
      cluster: 150,
      'cluster-tight': 100,
    };
    let barWidth = 2000;
    const watchers: (() => void)[] = [];
    let putBack: (() => void)[] = [];
    beforeEach(() => {
      barWidth = 2000;
      watchers.length = 0;
      class FakeObserver {
        constructor(callback: ResizeObserverCallback) {
          // Called as a browser calls it, with the entries and the observer: the floating menu's own observer reads them.
          watchers.push(() => {
            callback([], this);
          });
        }
        observe(): void {
          // Nothing is watched: a test calls the callbacks itself.
        }
        disconnect(): void {
          // Nothing to let go.
        }
        unobserve(): void {
          // Nothing to let go.
        }
      }
      putBack = [
        stub(HTMLElement.prototype, 'clientWidth', {
          get(this: Element) {
            return this.getAttribute('aria-label') === 'Views' ? barWidth : 0;
          },
        }),
        stub(Element.prototype, 'getBoundingClientRect', {
          value: function box(this: Element): DOMRect {
            if (this.hasAttribute('data-full')) return new DOMRect(0, 0, 100, 30);
            if (this.hasAttribute('data-compact')) return new DOMRect(0, 0, 30, 30);
            const measure = this.getAttribute('data-measure');
            return measure === null ? new DOMRect() : new DOMRect(0, 0, WIDTHS[measure] ?? 0, 30);
          },
        }),
        stub(globalThis, 'ResizeObserver', { value: FakeObserver }),
      ];
    });
    afterEach(() => {
      for (const restore of putBack) restore();
    });

    test('saved views that do not fit wait in “N more”, which opens them; the bar refits when its width changes', async () => {
      barWidth = 350;
      const world = await open({
        over: { projectViews: () => Promise.resolve(answer([DUE_SOON, MINE])) },
      });
      expect(tabsOf(world)).toEqual(['List', 'Board', 'Timeline', 'Calendar']);
      const more = within(barOf(world)).getByRole('button', { name: '2 more' });
      await person().click(more);
      const menu = await world.view.findByRole('menu');
      expect(within(menu).getByText('Shared with the project')).toBeDefined();
      expect(within(menu).getByText('Only you')).toBeDefined();
      await person().click(within(menu).getByRole('menuitem', { name: 'Benim işlerim' }));
      await settle();
      expect(world.here()).toContain(`view=${MINE.id}`);
      // The bar widens and its observer says so: every view has its place on the bar again.
      barWidth = 2000;
      act(() => {
        for (const refit of watchers) refit();
      });
      expect(within(barOf(world)).queryByRole('button', { name: /more$/ })).toBeNull();
      expect(tabsOf(world)).toEqual([
        'List',
        'Board',
        'Timeline',
        'Calendar',
        'Due soon, shared',
        'Benim işlerim',
      ]);
      await leave(world);
    });

    test('with less room the standard views that are not open show their icon alone, still named', async () => {
      barWidth = 250;
      const world = await open({ over: { projectViews: () => Promise.resolve(answer([MINE])) } });
      const board = within(barOf(world)).getByRole('link', { name: 'Board' });
      expect(board.textContent).toBe('');
      const list = within(barOf(world)).getByRole('link', { name: 'List' });
      expect(list.textContent).toBe('List');
      await leave(world);
    });
  });

  describe('dragging a tab', () => {
    const TAB_WIDTH = 100;
    let putBack: (() => void)[] = [];
    beforeEach(() => {
      putBack = [
        // Every tab is one hundred pixels wide, side by side in the order the bar draws them.
        stub(Element.prototype, 'getBoundingClientRect', {
          value: function box(this: Element): DOMRect {
            const bar = this.closest('nav');
            const at = bar === null ? -1 : [...bar.querySelectorAll('[data-tab]')].indexOf(this);
            return at === -1 ? new DOMRect() : new DOMRect(at * TAB_WIDTH, 0, TAB_WIDTH, 40);
          },
        }),
        stub(Element.prototype, 'setPointerCapture', { value: (): void => undefined }),
      ];
    });
    afterEach(() => {
      for (const restore of putBack) restore();
    });

    const second = view(4, { name: 'Second' });
    const tabOf = (world: World, name: string): HTMLElement =>
      must(barOf(world).querySelector<HTMLElement>(`[data-tab][aria-label^="${name}"]`));

    test('a tab carried past its neighbour hands the part’s new order up on drop, and the drop opens nothing', async () => {
      const orders: string[] = [];
      const world = await open({
        over: {
          projectViews: () => Promise.resolve(answer([MINE, second])),
          reorderSavedViews: (_w, _p, input) => {
            orders.push(`${input.visibility} ${input.ids.join(',')}`);
            return Promise.resolve(answer([second, MINE]));
          },
        },
      });
      const mine = tabOf(world, 'Benim işlerim');
      fireEvent.pointerDown(mine, { button: 0, pointerId: 1, clientX: 250 });
      // A wobble under the slop is still a click; past it the tab follows the pointer.
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 252 });
      expect(mine.style.transform).toBe('');
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 380 });
      expect(mine.style.transform).toBe('translateX(130px)');
      // The neighbour it passed makes way by one tab's width.
      expect(tabOf(world, 'Second').style.transform).toBe(`translateX(-${String(TAB_WIDTH)}px)`);
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 380 });
      // The click that ends a drag is swallowed: it opens nothing.
      fireEvent.click(mine);
      expect(currentOf(world)).toBe('List');
      await settle();
      expect(orders).toEqual([`personal ${second.id},${MINE.id}`]);
      expect(tabsOf(world).slice(4)).toEqual(['Second', 'Benim işlerim']);
      await leave(world);
    });

    test('a tab carried back before its neighbour makes it step aside the other way; Escape puts every tab back and writes nothing', async () => {
      const orders: string[] = [];
      const world = await open({
        over: {
          projectViews: () => Promise.resolve(answer([MINE, second])),
          reorderSavedViews: (_w, _p, input) => {
            orders.push(input.ids.join(','));
            return Promise.resolve(answer([MINE, second]));
          },
        },
      });
      const later = tabOf(world, 'Second');
      fireEvent.pointerDown(later, { button: 0, pointerId: 1, clientX: 350 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 200 });
      expect(tabOf(world, 'Benim işlerim').style.transform).toBe(
        `translateX(${String(TAB_WIDTH)}px)`,
      );
      fireEvent.keyDown(window, { key: 'Escape' });
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 200 });
      await settle();
      expect(tabOf(world, 'Benim işlerim').style.transform).toBe('');
      expect(later.style.transform).toBe('');
      expect(orders).toEqual([]);
      expect(tabsOf(world).slice(4)).toEqual(['Benim işlerim', 'Second']);
      await leave(world);
    });

    test('a drag put back by Escape opens nothing when the pointer is let go later', async () => {
      const world = await open({
        over: { projectViews: () => Promise.resolve(answer([MINE, second])) },
      });
      const mine = tabOf(world, 'Benim işlerim');
      fireEvent.pointerDown(mine, { button: 0, pointerId: 1, clientX: 250 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 380 });
      fireEvent.keyDown(window, { key: 'Escape' });
      expect(mine.style.transform).toBe('');
      // The hand lets go a moment after Escape, as a person does: the click the release makes is still the drag's.
      await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 380 });
      expect(fireEvent.click(mine)).toBe(false);
      expect(currentOf(world)).toBe('List');
      await leave(world);
    });

    test('another pointer, a cancel, the right button and the standard views never move the order', async () => {
      const orders: string[] = [];
      const world = await open({
        over: {
          projectViews: () => Promise.resolve(answer([MINE, second])),
          reorderSavedViews: (_w, _p, input) => {
            orders.push(input.ids.join(','));
            return Promise.resolve(answer([MINE, second]));
          },
        },
      });
      const mine = tabOf(world, 'Benim işlerim');
      // A wobble, then let go: a click, not a drag.
      fireEvent.pointerDown(mine, { button: 0, pointerId: 1, clientX: 250 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 253 });
      fireEvent.pointerUp(window, { pointerId: 1, clientX: 253 });
      // Another pointer's moves and release are not this drag's.
      fireEvent.pointerDown(mine, { button: 0, pointerId: 1, clientX: 250 });
      fireEvent.pointerMove(window, { pointerId: 2, clientX: 400 });
      expect(mine.style.transform).toBe('');
      fireEvent.pointerUp(window, { pointerId: 2, clientX: 400 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 400 });
      expect(mine.style.transform).toBe('translateX(150px)');
      // The browser taking the pointer back cancels the drag.
      fireEvent.pointerCancel(window, { pointerId: 1 });
      expect(mine.style.transform).toBe('');
      // The right button and the standard views never start one.
      fireEvent.pointerDown(mine, { button: 2, pointerId: 1, clientX: 250 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 400 });
      expect(mine.style.transform).toBe('');
      const list = within(barOf(world)).getByRole('link', { name: 'List' });
      fireEvent.pointerDown(list, { button: 0, pointerId: 1, clientX: 50 });
      fireEvent.pointerMove(window, { pointerId: 1, clientX: 400 });
      expect(list.style.transform).toBe('');
      expect(orders).toEqual([]);
      await leave(world);
    });
  });

  test('a default set while the project is open does not move the view on screen', async () => {
    const world = await open({
      over: {
        projectViews: () => Promise.resolve(answer([])),
        putViewDefault: () =>
          Promise.resolve(answer([], { project: null, mine: { kind: 'board' } })),
      },
    });
    act(() => {
      within(barOf(world)).getByRole('link', { name: 'Board' }).focus();
    });
    await person().keyboard('{Shift>}{F10}{/Shift}');
    const menu = await world.view.findByRole('menu', { name: 'Board: view options' });
    expect(within(menu).getByText('Standard view')).toBeDefined();
    await person().click(within(menu).getByRole('menuitemcheckbox', { name: 'Set as my default' }));
    await settle();
    expect(currentOf(world)).toBe('List');
    await leave(world);
  });

  test('the first-use hint stands beside + the first time a view is changed; Got it keeps it away', async () => {
    window.localStorage.removeItem('purlay.projects.viewsHintSeen');
    const shared = {
      over: {
        projectViews: (): Promise<ProjectViewsReceived> => Promise.resolve(answer([DUE_SOON])),
      },
    };
    const reading = await open(shared);
    expect(reading.view.queryByText('Make a view of your own')).toBeNull();
    await leave(reading);
    const first = await open({ ...shared, path: '?sort=due' });
    await first.view.findByText('Make a view of your own');
    await person().click(first.view.getByRole('button', { name: 'Got it' }));
    await settle();
    expect(first.view.queryByText('Make a view of your own')).toBeNull();
    await leave(first);
    const again = await open({ ...shared, path: '?sort=due' });
    expect(again.view.queryByText('Make a view of your own')).toBeNull();
    await leave(again);
  });
});
