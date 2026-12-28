/**
 * An item moved to another project from its panel, on the project's whole screen (`docs/UX.md`, Projects): the item leaves this
 * project's List, so the panel closes, and the toast says where it went. Drawn with the screen, not the panel alone, as it is
 * the screen that closes a panel whose item is not in the project.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { SnapshotItem, WorkItem } from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { tr } from '../../i18n/catalogue/tr';
import { createTranslate } from '../../i18n/translate';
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
/** Asked as yes or no: a wait that expects no element prints the whole page each time one is still there. */
const isOpen = (): boolean => panelOf() !== null;

/** The project, at `path`, with another project to move its items to. */
const openProject = (path: string, over: Partial<Api> = {}): Promise<World> =>
  open({
    path,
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

/** The project with the lease's panel open, as an address opens it. */
const openLease = async (over: Partial<Api> = {}): Promise<World> => {
  const world = await openProject(`?item=${LEASE}`, over);
  await waitFor(() => {
    expect(isOpen()).toBe(true);
  });
  return world;
};

/** The lease opened from its row, so the history holds the List it was opened from. */
const openFromRow = async (world: World): Promise<void> => {
  await person().click(within(rowOf(world, 'Kira sözleşmesi')).getByText('Kira sözleşmesi'));
  await waitFor(() => {
    expect(isOpen()).toBe(true);
  });
};

const drawnPanel = (): HTMLElement => {
  const panel = panelOf();
  if (panel === null) throw new Error('no panel');
  return panel;
};

const closePanel = async (): Promise<void> => {
  await person().click(within(drawnPanel()).getByRole('button', { name: 'Close' }));
  const panel = panelOf();
  if (panel !== null) fireEvent.animationEnd(panel);
  await settle();
  expect(isOpen()).toBe(false);
};

const moveAway = async (world: World): Promise<void> => {
  await person().click(within(drawnPanel()).getByRole('button', { name: 'More' }));
  await person().click(world.view.getByRole('menuitem', { name: 'Move to project…' }));
  await person().click(world.view.getByRole('menuitem', { name: OTHER.name }));
};

/**
 * A move the server has made, and whose answer comes only when `arrive` is called. What follows is waited for, never settled:
 * inside `act` a frame passes with nothing drawn, and the focus, given two frames to land on a row, goes past it.
 */
const heldMove = (): {
  readonly over: Partial<Api>;
  readonly arrive: () => void;
  readonly sent: () => number;
} => {
  const answers: (() => void)[] = [];
  return {
    over: {
      updateWorkItem: () =>
        new Promise((resolve) => {
          answers.push(() => {
            resolve({ ...LANDED, previousUpdatedBy: null });
          });
        }),
      workItem: () => Promise.resolve(LANDED),
    },
    arrive: (): void => {
      for (const answer of answers) answer();
    },
    sent: () => answers.length,
  };
};

const withoutLease = (items: readonly SnapshotItem[]): readonly SnapshotItem[] =>
  items.filter((each) => each.id !== LEASE);

const MOVED = 'Moved to Depo taşınması, as Task in Done.';

/** The move said once and nothing else, the panel closed, and the focus on the row after the item's. */
const expectLeft = async (world: World): Promise<void> => {
  expect(await world.view.findAllByText(MOVED)).toHaveLength(1);
  expect(world.view.queryByText(MISSING)).toBeNull();
  expect(isOpen()).toBe(false);
  expect(world.here()).not.toContain('item=');
  await waitFor(() => {
    expect(rowOf(world, 'Tadilat firması seçimi').contains(document.activeElement)).toBe(true);
  });
};

describe('an item moved to another project from its panel', () => {
  test('is said as moved, with its type and status there, and never as missing; the panel closes and the row after it takes the focus', async () => {
    const world = await openLease();
    await moveAway(world);
    await expectLeft(world);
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
      expect(isOpen()).toBe(true);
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
    const move = heldMove();
    const world = await openLease(move.over);
    await moveAway(world);
    await person().keyboard('j');
    await waitFor(() => {
      expect(world.here()).toContain(`item=${id(4)}`);
    });
    move.arrive();
    expect(await world.view.findByText(MOVED)).toBeDefined();
    expect(isOpen()).toBe(true);
    expect(world.here()).toContain(`item=${id(4)}`);
    await leave(world);
  });

  test('leaves no address behind it that names it here: Back goes to where the person was before', async () => {
    const world = await openProject('');
    const { history } = world.view.world;
    await openFromRow(world);
    const depth = history.stack.length;
    await moveAway(world);
    await expectLeft(world);
    expect(history.stack).toHaveLength(depth);
    history.back();
    await settle();
    expect(world.here()).not.toContain('item=');
    expect(isOpen()).toBe(false);
    expect(world.view.queryByText(MISSING)).toBeNull();
    await leave(world);
  });

  test('stays in its panel while the move is on its way, though the project is read again without it', async () => {
    const move = heldMove();
    const world = await openLease(move.over);
    await moveAway(world);
    await world.elsewhere(withoutLease);
    expect(() => rowOf(world, 'Kira sözleşmesi')).toThrow('no row');
    expect(within(drawnPanel()).getByDisplayValue('Kira sözleşmesi')).toBeDefined();
    expect(world.view.queryByText(MISSING)).toBeNull();
    move.arrive();
    await expectLeft(world);
    await leave(world);
  });

  test('closes the panel opened again while the move was on its way, and is moved once', async () => {
    const move = heldMove();
    const world = await openProject('', move.over);
    await openFromRow(world);
    await moveAway(world);
    await closePanel();
    await openFromRow(world);
    await moveAway(world);
    expect(move.sent()).toBe(1);
    move.arrive();
    await expectLeft(world);
    await leave(world);
  });

  test('takes itself alone out of an address that changed while the move was on its way', async () => {
    const move = heldMove();
    const world = await openLease(move.over);
    await moveAway(world);
    await person().click(within(world.main()).getByRole('button', { name: /^Sort/ }));
    await person().click(world.view.getByRole('menuitemradio', { name: 'Due' }));
    expect(world.here()).toContain('sort=due');
    move.arrive();
    expect(await world.view.findByText(MOVED)).toBeDefined();
    expect(world.here()).toContain('sort=due');
    expect(world.here()).not.toContain('item=');
    await leave(world);
  });

  test('is followed to its new project from an address left in the history that names it here', async () => {
    const move = heldMove();
    let here: readonly SnapshotItem[] = ITEMS;
    const world = await openProject('', {
      ...move.over,
      projectSnapshot: (_workspace, projectId) =>
        Promise.resolve({
          projectId,
          items: projectId === OTHER_PROJECT_ID ? [LANDED_ROW] : [...here],
          links: [],
          linkedItems: [],
        }),
    });
    await openFromRow(world);
    await moveAway(world);
    await closePanel();
    here = withoutLease(ITEMS);
    move.arrive();
    expect(await world.view.findByText(MOVED)).toBeDefined();
    world.view.world.history.back();
    await waitFor(() => {
      expect(world.here()).toContain(OTHER_PROJECT_ID);
    });
    await waitFor(() => {
      expect(isOpen()).toBe(true);
    });
    expect(world.here()).toContain(`item=${LEASE}`);
    expect(world.view.queryByText(MISSING)).toBeNull();
    await leave(world);
  });

  test('can be asked again after a refusal', async () => {
    let asked = 0;
    const world = await openLease({
      updateWorkItem: () => {
        asked += 1;
        return asked === 1
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'broken'))
          : Promise.resolve({ ...LANDED, previousUpdatedBy: null });
      },
    });
    await moveAway(world);
    expect(await world.view.findByText(/The change was not saved/)).toBeDefined();
    expect(isOpen()).toBe(true);
    await moveAway(world);
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    await expectLeft(world);
    await leave(world);
  });
});

describe('an item deleted from its panel', () => {
  const deleteIt = async (world: World): Promise<void> => {
    await person().click(within(drawnPanel()).getByRole('button', { name: 'More' }));
    await person().click(world.view.getByRole('menuitem', { name: 'Delete' }));
    const asked = world.view.getByRole('dialog', { name: 'Delete this item?' });
    await person().click(within(asked).getByRole('button', { name: 'Delete' }));
  };

  test('gives the focus to the row after it, and leaves no address that names it: Back goes to where the person was before', async () => {
    const world = await openProject('');
    const { history } = world.view.world;
    await openFromRow(world);
    const depth = history.stack.length;
    await deleteIt(world);
    await waitFor(() => {
      expect(rowOf(world, 'Tadilat firması seçimi').contains(document.activeElement)).toBe(true);
    });
    expect(isOpen()).toBe(false);
    expect(history.stack).toHaveLength(depth);
    history.back();
    await settle();
    expect(world.here()).not.toContain('item=');
    expect(isOpen()).toBe(false);
    expect(world.view.queryByText(MISSING)).toBeNull();
    await leave(world);
  });

  test('leaves the panel on the item the person went on to before the delete was answered', async () => {
    const answer = Promise.withResolvers<undefined>();
    const world = await openLease({ deleteWorkItem: () => answer.promise });
    await deleteIt(world);
    await waitFor(() => {
      expect(world.view.queryByRole('dialog', { name: 'Delete this item?' }) === null).toBe(true);
    });
    await person().keyboard('j');
    await waitFor(() => {
      expect(world.here()).toContain(`item=${id(4)}`);
    });
    const isListed = (): boolean =>
      [...world.main().querySelectorAll('[data-item-row]')].some((row) =>
        row.textContent.includes('Kira sözleşmesi'),
      );
    expect(isListed()).toBe(true);
    answer.resolve(undefined);
    await waitFor(() => {
      expect(isListed()).toBe(false);
    });
    await settle();
    expect(isOpen()).toBe(true);
    expect(world.here()).toContain(`item=${id(4)}`);
    await leave(world);
  });

  test('is not said as missing when the project is read without it before the delete is answered', async () => {
    const answer = Promise.withResolvers<undefined>();
    const world = await openLease({ deleteWorkItem: () => answer.promise });
    await deleteIt(world);
    await world.elsewhere(withoutLease);
    expect(world.view.queryByText(MISSING)).toBeNull();
    expect(within(drawnPanel()).getByDisplayValue('Kira sözleşmesi')).toBeDefined();
    answer.resolve(undefined);
    await waitFor(() => {
      expect(isOpen()).toBe(false);
    });
    expect(world.view.queryByText(MISSING)).toBeNull();
    expect(world.here()).not.toContain('item=');
    await leave(world);
  });

  test('holds what goes with it too: an item under it is not missing while the delete is under way', async () => {
    const answer = Promise.withResolvers<undefined>();
    const world = await openProject(`?item=${id(4)}`, { deleteWorkItem: () => answer.promise });
    await waitFor(() => {
      expect(isOpen()).toBe(true);
    });
    await deleteIt(world);
    await person().click(within(drawnPanel()).getByText('Açılış daveti'));
    await waitFor(() => {
      expect(world.here()).toContain(`item=${id(5)}`);
    });
    await world.elsewhere((items) =>
      items.filter((each) => each.id !== id(4) && each.id !== id(5)),
    );
    expect(world.view.queryByText(MISSING)).toBeNull();
    expect(isOpen()).toBe(true);
    answer.resolve(undefined);
    await settle();
    await leave(world);
  });

  test('stays as it was when the delete is refused, and can be asked again', async () => {
    let asked = 0;
    const world = await openLease({
      deleteWorkItem: () => {
        asked += 1;
        return Promise.reject(new ApiError(403, 'FORBIDDEN', 'no'));
      },
    });
    await deleteIt(world);
    expect(await world.view.findByText(/^The item was not deleted\./)).toBeDefined();
    expect(within(drawnPanel()).getByDisplayValue('Kira sözleşmesi')).toBeDefined();
    expect(rowOf(world, 'Kira sözleşmesi')).toBeDefined();
    await deleteIt(world);
    await waitFor(() => {
      expect(asked).toBe(2);
    });
    await leave(world);
  });

  test('is asked once though asked again while it is under way', async () => {
    let asked = 0;
    const answer = Promise.withResolvers<undefined>();
    const world = await openLease({
      deleteWorkItem: () => {
        asked += 1;
        return answer.promise;
      },
    });
    await deleteIt(world);
    await waitFor(() => {
      expect(world.view.queryByRole('dialog', { name: 'Delete this item?' }) === null).toBe(true);
    });
    await deleteIt(world);
    expect(asked).toBe(1);
    answer.resolve(undefined);
    await waitFor(() => {
      expect(isOpen()).toBe(false);
    });
    await leave(world);
  });
});

/** A move whose answer never came: what the server then holds of the item is what `after` answers. */
const lostAnswer = (after: Api['workItem']): Partial<Api> => ({
  updateWorkItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'the answer was lost')),
  workItem: after,
});

describe('an item whose move got no answer', () => {
  test('is read again, and said as moved when the server moved it', async () => {
    const world = await openLease(lostAnswer(() => Promise.resolve(LANDED)));
    await moveAway(world);
    await expectLeft(world);
    expect(world.view.queryByText(/not saved/)).toBeNull();
    await leave(world);
  });

  test('is said as not saved when the server still holds it here', async () => {
    const world = await openLease(lostAnswer(() => Promise.resolve(recordOf(leaseRow()))));
    await moveAway(world);
    expect(await world.view.findByText(/^The change was not saved\./)).toBeDefined();
    expect(isOpen()).toBe(true);
    expect(world.view.queryByText(/^Moved/)).toBeNull();
    await leave(world);
  });

  test('is said as not known when it cannot be read either, never as saved or not saved', async () => {
    const world = await openLease(
      lostAnswer(() => Promise.reject(new ApiError(0, 'NETWORK', 'offline'))),
    );
    await moveAway(world);
    expect(
      await world.view.findByText(
        'No answer came, so it is not known whether the item moved to Depo taşınması. Check your connection and look there.',
      ),
    ).toBeDefined();
    expect(world.view.queryByText(/not saved|^Moved/)).toBeNull();
    expect(isOpen()).toBe(true);
    await leave(world);
  });

  test('is held in its panel until it has been read again', async () => {
    const read = Promise.withResolvers<WorkItem>();
    const world = await openLease(lostAnswer(() => read.promise));
    await moveAway(world);
    await world.elsewhere(withoutLease);
    expect(world.view.queryByText(MISSING)).toBeNull();
    expect(within(drawnPanel()).getByDisplayValue('Kira sözleşmesi')).toBeDefined();
    read.resolve(LANDED);
    await expectLeft(world);
    await leave(world);
  });
});

describe('the words of a move refused from the panel', () => {
  const refused = (): Promise<never> => Promise.reject(new ApiError(403, 'FORBIDDEN', 'no'));

  test('say a blocked item’s rule only of an item that is blocked', async () => {
    const world = await openLease({
      updateWorkItem: refused,
      projectSnapshot: (_workspace, projectId) =>
        Promise.resolve({
          projectId,
          // Only an open item is blocked, and the lease is finished.
          items: ITEMS.map((each) => (each.id === LEASE ? { ...each, state: 'open' } : each)),
          links: [{ id: id(900), kind: 'blocks', sourceId: id(4), targetId: LEASE }],
          linkedItems: [],
        }),
    });
    await moveAway(world);
    expect(await world.view.findByText(/can move an item that is blocked\.$/)).toBeDefined();
    await leave(world);
  });

  test('describe any other 403 as refusals are described elsewhere', async () => {
    const world = await openLease({ updateWorkItem: refused });
    await moveAway(world);
    expect(
      await world.view.findByText(
        'The change was not saved. You don’t have permission to do this here.',
      ),
    ).toBeDefined();
    expect(world.view.queryByText(/blocked/)).toBeNull();
    await leave(world);
  });
});

describe('a move to a project that cannot be read after it', () => {
  test('says in Turkish that it went to a project, not to a section', () => {
    const inTurkish = createTranslate('tr', tr);
    expect(inTurkish('projects.work.movedToProject', { key: 'IZM-3', place: 'Depo' })).toBe(
      'IZM-3, “Depo” projesine taşındı',
    );
  });
});

/** A delete asked from the panel whose answer is `failure`, and what the server then holds of the item (`after`). */
const unanswered = (
  after: Api['workItem'],
  failure = new ApiError(0, 'NETWORK', 'the answer was lost'),
): Partial<Api> => ({ deleteWorkItem: () => Promise.reject(failure), workItem: after });

const gone = (): Promise<never> =>
  Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Work item not found.'));
const offline = (): Promise<never> => Promise.reject(new ApiError(0, 'NETWORK', 'offline'));

describe('an item whose delete got no answer', () => {
  const deleteLease = async (over: Partial<Api>): Promise<World> => {
    const world = await openLease(over);
    await person().click(within(drawnPanel()).getByRole('button', { name: 'More' }));
    await person().click(world.view.getByRole('menuitem', { name: 'Delete' }));
    const asked = world.view.getByRole('dialog', { name: 'Delete this item?' });
    await person().click(within(asked).getByRole('button', { name: 'Delete' }));
    return world;
  };

  test('is deleted, and said nothing more of, when the server no longer holds it', async () => {
    const read = Promise.withResolvers<WorkItem>();
    const world = await deleteLease(unanswered(() => read.promise));
    await world.elsewhere(withoutLease);
    expect(world.view.queryByText(MISSING)).toBeNull();
    read.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Work item not found.'));
    await waitFor(() => {
      expect(isOpen()).toBe(false);
    });
    await settle();
    expect(world.view.queryByText(/not deleted|isn’t in this project/)).toBeNull();
    expect(world.here()).not.toContain('item=');
    await leave(world);
  });

  test('is said as not deleted when the server still holds it', async () => {
    const world = await deleteLease(unanswered(() => Promise.resolve(recordOf(leaseRow()))));
    expect(await world.view.findByText(/^The item was not deleted\./)).toBeDefined();
    expect(isOpen()).toBe(true);
    await leave(world);
  });

  test('is said as not known when it cannot be read either', async () => {
    const world = await deleteLease(unanswered(offline));
    expect(
      await world.view.findByText(
        'No answer came, so it is not known whether the item was deleted. Check your connection and look in the project.',
      ),
    ).toBeDefined();
    expect(world.view.queryByText(/not deleted/)).toBeNull();
    expect(isOpen()).toBe(true);
    await leave(world);
  });

  test('deleted by somebody else meanwhile is said in one sentence, its panel closed', async () => {
    const world = await deleteLease(
      unanswered(gone, new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Work item not found.')),
    );
    expect(
      await world.view.findByText('That item was already gone, so there was nothing to delete.'),
    ).toBeDefined();
    await settle();
    expect(isOpen()).toBe(false);
    expect(world.view.queryByText(/not deleted|isn’t in this project/)).toBeNull();
    await leave(world);
  });
});
