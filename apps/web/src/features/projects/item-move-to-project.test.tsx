/**
 * An item moved to another project from its panel, on the project's whole screen (`docs/UX.md`, Projects): the item leaves this
 * project's List, so the panel closes, and the toast says where it went. Drawn with the screen, not the panel alone, as it is
 * the screen that closes a panel whose item is not in the project.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type { SnapshotItem, WorkItem } from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  ITEMS,
  OTHER_PROJECT_ID,
  PROJECT,
  ROW,
  clearToasts,
  id,
  leave,
  open,
  recordOf,
  rowOf,
  settle,
  tallViewports,
  type World,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const OTHER = { ...ROW, projectId: OTHER_PROJECT_ID, name: 'Depo taşınması' };
const LEASE = id(3);
const MISSING = /isn’t in this project/;

const leaseRow = (): SnapshotItem => {
  const found = ITEMS.find((each) => each.id === LEASE);
  if (found === undefined) throw new Error('no item to move');
  return found;
};
/** The item in the project it is moved to, as that project's List holds it and as the server answers it. */
const LANDED_ROW: SnapshotItem = { ...leaseRow(), parentId: null, depth: 1, number: 1 };
const LANDED: WorkItem = { ...recordOf(LANDED_ROW), projectId: OTHER_PROJECT_ID };

const panelOf = (): HTMLElement | null => document.querySelector('[data-item-panel]');

/** The project with the lease's panel open, and another project to move it to. */
const openLease = async (over: Partial<Api> = {}): Promise<World> => {
  const world = await open({
    path: `?item=${LEASE}`,
    over: {
      projectOverview: () =>
        Promise.resolve({
          rows: [{ ...ROW, name: PROJECT.name }, OTHER],
          noProjectCount: 0,
          myOpenCount: 0,
        }),
      updateWorkItem: () => Promise.resolve({ ...LANDED, previousUpdatedBy: null }),
      ...over,
    },
  });
  await waitFor(() => {
    expect(panelOf()).not.toBeNull();
  });
  return world;
};

const moveAway = async (world: World): Promise<void> => {
  const panel = panelOf();
  if (panel === null) throw new Error('no panel');
  await person().click(within(panel).getByRole('button', { name: 'More' }));
  await person().click(world.view.getByRole('menuitem', { name: 'Move to project…' }));
  await person().click(world.view.getByRole('menuitem', { name: OTHER.name }));
  await settle();
};

describe('an item moved to another project from its panel', () => {
  test('is said as moved, with its type and status there, and never as missing; the panel closes and the row after it takes the focus', async () => {
    const world = await openLease();
    await moveAway(world);
    expect(await world.view.findByText('Moved to Depo taşınması, as Task in Done.')).toBeDefined();
    expect(world.view.queryByText(MISSING)).toBeNull();
    expect(panelOf()).toBeNull();
    expect(world.here()).not.toContain('item=');
    await waitFor(() => {
      expect(rowOf(world, 'Tadilat firması seçimi').contains(document.activeElement)).toBe(true);
    });
    await leave(world);
  });

  test('Open on the toast opens it in the project it went to, though that project was seen before the move and is still being read again', async () => {
    let readsThere = 0;
    const world = await openLease({
      projectSnapshot: (_workspace, projectId) =>
        projectId !== OTHER_PROJECT_ID
          ? Promise.resolve({ projectId, items: [...ITEMS], links: [], linkedItems: [] })
          : readsThere++ === 0
            ? Promise.resolve({ projectId, items: [], links: [], linkedItems: [] })
            : new Promise(() => undefined),
    });
    await person().click(world.view.getByRole('link', { name: /^Depo taşınması/ }));
    await waitFor(() => {
      expect(readsThere).toBe(1);
    });
    await settle();
    world.view.world.history.back();
    await waitFor(() => {
      expect(panelOf()).not.toBeNull();
    });
    await moveAway(world);
    const toasts = document.querySelector<HTMLElement>('[data-work-toasts]');
    if (toasts === null) throw new Error('no toasts');
    await person().click(await within(toasts).findByRole('button', { name: 'Open' }));
    await waitFor(() => {
      expect(world.here()).toContain(OTHER_PROJECT_ID);
    });
    await settle();
    expect(world.here()).toContain(`item=${LEASE}`);
    expect(panelOf()?.textContent).toContain('Kira sözleşmesi');
    expect(world.view.queryByText(MISSING)).toBeNull();
    await leave(world);
  });

  test('is still said as moved when the other project cannot be read after it, not as a change refused', async () => {
    const world = await openLease({
      project: (_workspace, projectId) =>
        projectId === OTHER_PROJECT_ID
          ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
          : Promise.resolve(PROJECT),
    });
    await moveAway(world);
    expect(await world.view.findByText('Moved IZM-3 to Depo taşınması')).toBeDefined();
    expect(world.view.queryByText(/The change was not saved/)).toBeNull();
    expect(world.view.queryByText(MISSING)).toBeNull();
    await leave(world);
  });

  test('leaves the panel on the item the person went on to while the move was on its way', async () => {
    let arrive: () => void = () => undefined;
    const world = await openLease({
      updateWorkItem: () =>
        new Promise((resolve) => {
          arrive = (): void => {
            resolve({ ...LANDED, previousUpdatedBy: null });
          };
        }),
    });
    await moveAway(world);
    await person().keyboard('j');
    await waitFor(() => {
      expect(world.here()).toContain(`item=${id(4)}`);
    });
    arrive();
    expect(await world.view.findByText('Moved to Depo taşınması, as Task in Done.')).toBeDefined();
    expect(panelOf()).not.toBeNull();
    expect(world.here()).toContain(`item=${id(4)}`);
    await leave(world);
  });
});
