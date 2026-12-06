/**
 * The views bar on a project's screen (plan G1.V, views spec §2–§4, D-377): the standard views, then the project's shared views
 * and the person's own; the address that names a view; a view's own state and its changes; the defaults; what a guest may do.
 */
import { describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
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
import { expectFocusOn } from '../../../testing/focus';
import { IDS } from '../../../testing/fixtures';
import { person } from '../../../testing/user';
import {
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

describe('the views bar (G1.V)', () => {
  test('List and Board are links in a bar above the tasks; the current one is the page, and choosing writes the address', async () => {
    const world = await open();
    expect(tabsOf(world)).toEqual(['List', 'Board']);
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
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Due soon, shared', 'Benim işlerim']);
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
    await person().click(main.getByRole('button', { name: /^Sort/ }));
    await person().click(world.view.getByRole('menuitemradio', { name: 'Due' }));
    await settle();
    expect(world.here()).toContain('sort=due');
    expect(currentOf(world)).toBe('Benim işlerim, Modified');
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
    expect(saves).toEqual([{ definition: { v: 1 }, expectedUpdatedAt: MINE.updatedAt }]);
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
    await person().click(within(barOf(world)).getByRole('button', { name: 'Add view' }));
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

  test('a view the server fails to make is not said made: the form stays, its button offers Try again', async () => {
    const world = await open({
      over: { createSavedView: () => Promise.reject(new Error('down')) },
    });
    await person().click(within(barOf(world)).getByRole('button', { name: 'Add view' }));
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
    await person().click(within(barOf(world)).getByRole('button', { name: 'Add view' }));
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

  /** A world whose server records every view delete, with whether it was sent to outlive the page. */
  const deleting = async (
    refuse = false,
  ): Promise<{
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
    await person().click(
      within(barOf(world)).getByRole('button', { name: 'Benim işlerim: view options' }),
    );
    await person().click(world.view.getByRole('menuitem', { name: 'Delete view' }));
    await settle();
    return { world, deleted, reads: () => read };
  };

  test('a deleted view leaves the bar at once, and Undo brings it back as it was: nothing was deleted or made again (G9.6 V2)', async () => {
    const { world, deleted } = await deleting();
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Due soon, shared']);
    expect(world.here()).not.toContain('view=');
    expect(deleted).toEqual([]);
    await person().click(await world.view.findByRole('button', { name: 'Undo' }));
    await settle();
    // Read again from the server, which still holds it: its maker, its place and every default that named it.
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Due soon, shared', 'Benim işlerim']);
    expect(deleted).toEqual([]);
    await leave(world);
    expect(deleted).toEqual([]);
  });

  test('a delete not undone is sent when its toast goes, once (G9.6 V2)', async () => {
    const { world, deleted } = await deleting();
    expect(deleted).toEqual([]);
    await clearToasts();
    expect(deleted).toEqual([{ id: MINE.id, keepalive: false }]);
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Due soon, shared']);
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

  test('a view read again while its delete waits stays out of the bar (G9.6 V2)', async () => {
    const { world, reads } = await deleting();
    const before = reads();
    await act(async () => {
      await world.view.world.client.invalidateQueries();
    });
    await settle();
    expect(reads()).toBeGreaterThan(before);
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Due soon, shared']);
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
    const { world, deleted } = await deleting(true);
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
    const { world, deleted } = await deleting(true);
    await clearToasts();
    expect(deleted).toHaveLength(1);
    expect(tabsOf(world)).toEqual(['List', 'Board', 'Due soon, shared', 'Benim işlerim']);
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
    expect(tabsOf(world).slice(2)).toEqual(['Due soon, shared', 'Third', 'Second']);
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
    await person().click(within(barOf(world)).getByRole('button', { name: 'Add view' }));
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
    expect(tabsOf(world).slice(2)).toEqual(['Second']);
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
    expect(tabsOf(world)).toEqual(['List', 'Board']);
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
    expect(tabsOf(world).slice(2)).toEqual(['Second', 'Benim işlerim']);
    await person().click(options());
    await person().click(world.view.getByRole('menuitem', { name: 'Share with the project' }));
    await settle();
    expect(asked).toEqual([
      `default {"scope":"me","viewId":"${MINE.id}"}`,
      `order personal ${second.id},${MINE.id}`,
      `share ${MINE.id} true`,
    ]);
    expect(tabsOf(world).slice(2)).toEqual(['Benim işlerim, shared', 'Second']);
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
    expect(tabsOf(world).slice(2)).toEqual(['Second', 'Benim işlerim']);
    act(() => {
      answers[0]?.refuse(new Error('offline'));
    });
    await waitFor(() => {
      expect(tabsOf(world).slice(2)).toEqual(['Benim işlerim', 'Second']);
    });
    await leave(world);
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
    const reading = await open();
    expect(reading.view.queryByText('Make a view of your own')).toBeNull();
    await leave(reading);
    const first = await open({ path: '?sort=due' });
    await first.view.findByText('Make a view of your own');
    await person().click(first.view.getByRole('button', { name: 'Got it' }));
    await settle();
    expect(first.view.queryByText('Make a view of your own')).toBeNull();
    await leave(first);
    const again = await open({ path: '?sort=due' });
    expect(again.view.queryByText('Make a view of your own')).toBeNull();
    await leave(again);
  });
});
