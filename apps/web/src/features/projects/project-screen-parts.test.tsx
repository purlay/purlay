/**
 * What a project's screen does beside its views: what it says where a search or a filter leaves nothing, what it says beside an
 * item and for how long, what it shows of an item just made, what a view asks it to change of itself, and what of it is not
 * drawn again for a change that leaves it as it was.
 */
import { afterEach, describe, expect, jest, spyOn, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { ChangedWorkItem } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { IDS, NO_PROFILE, WHEN, aUser } from '../../testing/fixtures';
import { person } from '../../testing/user';
import * as healthPill from './parts/health-pill';
import {
  DOING,
  ITEMS,
  MEMBERS,
  PROJECT,
  STAGE,
  TODO,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  recordOf,
  rowOf,
  settle,
  stageOf,
  tallViewports,
  type World,
} from './testing/project-world';
import * as fieldsPopover from './views/fields-popover';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const RAF = id(6);

const cardOf = (world: World, itemId: string): HTMLElement =>
  must(world.main().querySelector<HTMLElement>(`[data-item-id="${itemId}"]`));

/** The fake clock run on by `ms`, then the turns of what React and the answers queued on it, a millisecond each. */
const onTheClock = async (ms: number): Promise<void> => {
  for (const step of [ms, 1, 1, 1, 1, 1, 1, 1, 1, 1])
    await act(async () => {
      jest.advanceTimersByTime(step);
      await Promise.resolve();
    });
};

describe('a search or a filter that leaves nothing', () => {
  test('a search says what it looked for, and Clear search brings the items back', async () => {
    const world = await open();
    const field = within(world.main()).getByRole('searchbox', { name: 'Search items' });
    await person().type(field, ' yok ');
    await settle();
    expect(world.main().textContent).toContain('No items match “yok”.');
    expect(world.main().querySelectorAll('[data-item-row], [data-stage-row]')).toHaveLength(0);
    await person().click(within(world.main()).getByRole('button', { name: 'Clear search' }));
    await settle();
    expect((field as HTMLInputElement).value).toBe('');
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    await leave(world);
  });

  test('Blocked only, where nothing waits, says so; Show all items lets it go', async () => {
    const world = await open();
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    await person().click(await world.view.findByRole('menuitemcheckbox', { name: /Blocked only/ }));
    await settle();
    expect(world.main().textContent).toContain('Nothing in this project is blocked.');
    await person().click(within(world.main()).getByRole('button', { name: 'Show all items' }));
    await settle();
    expect(world.main().textContent).not.toContain('Nothing in this project is blocked.');
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    await leave(world);
  });

  test('More filters closed gives the focus back to the button whose menu asked for it', async () => {
    const world = await open();
    for (const name of ['Filter', 'Display options']) {
      const button = within(world.main()).getByRole('button', { name });
      await person().click(button);
      await person().click(await world.view.findByRole('menuitem', { name: 'More filters…' }));
      expect(await world.view.findByRole('dialog', { name: /filters/i })).toBeDefined();
      expect(world.view.getAllByRole('dialog')).toHaveLength(1);
      await person().keyboard('{Escape}');
      await settle();
      expect(world.view.queryByRole('dialog')).toBeNull();
      expectFocusOn(button);
    }
    await leave(world);
  });
});

describe('Group is one button on the List and on the Board', () => {
  /** The Board, come to from the List by its tab, with Group's menu open. */
  const groupOnBoard = async (): Promise<{ world: World; group: HTMLElement }> => {
    const world = await open();
    await person().click(within(world.main()).getByRole('link', { name: 'Board' }));
    await settle();
    const group = within(world.main()).getByRole('button', { name: 'Group Status' });
    await person().click(group);
    await world.view.findByRole('menuitemradio', { name: 'Status' });
    return { world, group };
  };
  const back = async (world: World): Promise<void> => {
    act(() => {
      world.view.world.history.back();
    });
    await settle();
  };

  test('Back from the Board to the List leaves the focus on it', async () => {
    const { world, group } = await groupOnBoard();
    await person().keyboard('{Escape}');
    await settle();
    expectFocusOn(group);
    await back(world);
    expect(group.textContent).toBe('GroupStage');
    expectFocusOn(group);
    await leave(world);
  });

  test('its menu stays open over Back, with the List’s choices', async () => {
    const { world } = await groupOnBoard();
    await back(world);
    expect(world.here()).not.toContain('view=board');
    expect(world.view.getByRole('menuitemradio', { name: 'Stage' })).toBeDefined();
    expect(world.view.getByRole('menuitem', { name: 'Fold every group' })).toBeDefined();
    await person().keyboard('{Escape}');
    await settle();
    await leave(world);
  });
});

describe('what is said beside an item', () => {
  test('on the Board, somebody else’s change is said beside the card for ten seconds, then goes', async () => {
    const world = await open({
      path: '?view=board',
      over: {
        updateWorkItem: (_workspace, itemId, request) =>
          Promise.resolve({
            ...recordOf(must(ITEMS.find((each) => each.id === itemId))),
            statusId: request.status ?? TODO,
            title: 'Raf montajı ve etiket',
            previousUpdatedBy: IDS.alice,
          } as ChangedWorkItem),
      },
    });
    const card = cardOf(world, RAF);
    jest.useFakeTimers();
    try {
      act(() => {
        card.focus();
      });
      await person({ advanceTimers: jest.advanceTimersByTime }).keyboard('2');
      await onTheClock(0);
      expect(cardOf(world, RAF).textContent).toContain('Changed by Ayşe Yılmaz meanwhile: title');
      await onTheClock(9_000);
      expect(cardOf(world, RAF).textContent).toContain('meanwhile');
      await onTheClock(1_000);
      expect(cardOf(world, RAF).textContent).not.toContain('meanwhile');
    } finally {
      act(() => {
        jest.runOnlyPendingTimers();
      });
      jest.useRealTimers();
    }
    await leave(world);
  });

  test('a change refused over a write of somebody the project cannot name says what changed, not who', async () => {
    const theirs = {
      ...must(ITEMS[5]),
      title: 'Raf montajı ve etiket',
      updatedBy: id(555),
      updatedAt: '2026-12-01T08:00:00.000Z',
    };
    let tries = 0;
    const world = await open({
      path: '?view=board',
      over: {
        updateWorkItem: () => {
          tries += 1;
          return tries === 1
            ? Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'stale'))
            : Promise.resolve({
                ...recordOf({ ...theirs, statusId: DOING }),
                previousUpdatedBy: null,
              } as ChangedWorkItem);
        },
        workItem: () => Promise.resolve(recordOf(theirs)),
      },
    });
    act(() => {
      cardOf(world, RAF).focus();
    });
    await person().keyboard('2');
    await settle();
    expect(tries).toBe(2);
    expect(cardOf(world, RAF).textContent).toContain('Changed elsewhere meanwhile: title');
    await leave(world);
  });
});

describe('an item just made', () => {
  test('is shown where it landed, the stage that held it folded opened to it', async () => {
    const world = await open();
    // Hazırlık is the project's current stage, where C adds.
    const stage = stageOf(world, 'Hazırlık');
    await person().click(within(stage).getByRole('button', { name: /^Hazırlık/ }));
    await settle();
    expect(world.main().textContent).not.toContain('Raf montajı');
    act(() => {
      (document.activeElement as HTMLElement | null)?.blur();
    });
    await person().keyboard('c');
    await settle();
    await person().keyboard('Anahtar teslimi{Enter}');
    await settle();
    expect(world.created).toMatchObject([{ title: 'Anahtar teslimi', parentId: id(2) }]);
    expect(rowOf(world, 'Anahtar teslimi')).toBeDefined();
    expect(rowOf(world, 'Raf montajı')).toBeDefined();
    await leave(world);
  });
});

describe('what a view asks the screen to change', () => {
  test('a column’s menu groups the List by it, in the address', async () => {
    const world = await open();
    const head = within(world.main()).getByRole('columnheader', { name: /^Assignee/ });
    fireEvent.contextMenu(head);
    await person().click(await world.view.findByRole('menuitem', { name: 'Group by assignee' }));
    await settle();
    expect(world.here()).toContain('group=assignee');
    await leave(world);
  });

  test('a field taken off the Board’s cards in Card options is the view’s, in the address', async () => {
    const world = await open({ path: '?view=board' });
    await person().click(within(world.main()).getByRole('button', { name: /^Card options/ }));
    await person().click(await world.view.findByRole('menuitemcheckbox', { name: 'Comments' }));
    await settle();
    expect(world.here()).toContain('comments');
    await leave(world);
  });

  test('a density chosen in Card options is the view’s, in the address', async () => {
    const world = await open({ path: '?view=board' });
    await person().click(within(world.main()).getByRole('button', { name: /^Card options/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: 'Spacious' }));
    await settle();
    expect(world.here()).toContain('density=spacious');
    await leave(world);
  });

  test('D asks the panel for the due day once: closed and opened again, it opens on the item alone', async () => {
    const world = await open({ path: '?cols=status,assignee,priority' });
    act(() => {
      rowOf(world, 'Raf montajı').focus();
    });
    await person().keyboard('d');
    await settle();
    expect(document.activeElement?.closest('[role="grid"]')).not.toBeNull();
    await person().keyboard('{Escape}');
    await settle();
    const panel = must(world.view.container.querySelector<HTMLElement>('[data-item-panel]'));
    await person().click(within(panel).getByRole('button', { name: 'Close' }));
    // It slides away, and is gone when its slide ends.
    fireEvent.animationEnd(panel);
    await settle();
    expect(world.here()).not.toContain('item=');
    act(() => {
      rowOf(world, 'Raf montajı').focus();
    });
    await person().keyboard('{Enter}');
    await settle();
    expect(world.here()).toContain(`item=${RAF}`);
    expect(world.view.queryByRole('grid')).toBeNull();
    await leave(world);
  });
});

describe('who is on the project, and what a reader is offered', () => {
  test('past four, the faces say how many more there are', async () => {
    const people = [1, 2, 3, 4, 5, 6].map((n) => aUser(`kisi${String(n)}`, id(500 + n)));
    const world = await open({
      items: [
        item(1, { typeId: STAGE, title: 'Plan' }),
        ...people.map((user, at) => item(10 + at, { parentId: id(1), assigneeId: user.id })),
      ],
      over: {
        members: () =>
          Promise.resolve([
            ...MEMBERS,
            ...people.map((user) => ({
              user,
              role: 'member' as const,
              joinedAt: WHEN,
              profile: NO_PROFILE,
            })),
          ]),
      },
    });
    const faces = within(world.main()).getByRole('img', { name: '6 people on this project' });
    expect(faces.textContent).toEndWith('+2');
    await leave(world);
  });

  test('a guest in a project with no items is told how they come, and offered nothing to add', async () => {
    const world = await open({ items: [], guest: true });
    expect(world.main().textContent).toContain(`${PROJECT.name} has no items yet`);
    expect(world.main().textContent).toContain('Nothing has been added yet.');
    expect(within(world.main()).queryByRole('button', { name: /^(New item|Add)/ })).toBeNull();
    await leave(world);
  });
});

describe('what is not drawn again (D-369)', () => {
  /** How often the head and the toolbar are drawn while `act` runs, by a part each of them draws once. */
  const drawnBy = async (
    change: () => Promise<void> | void,
  ): Promise<{ readonly head: number; readonly toolbar: number }> => {
    const pill = spyOn(healthPill, 'HealthPill');
    const popover = spyOn(fieldsPopover, 'FieldsPopover');
    try {
      await change();
      await settle();
      return { head: pill.mock.calls.length, toolbar: popover.mock.calls.length };
    } finally {
      pill.mockRestore();
      popover.mockRestore();
    }
  };

  test('a row chosen draws neither the head nor the toolbar', async () => {
    const world = await open();
    const box = must(rowOf(world, 'Raf montajı').querySelector('[role="checkbox"]'));
    expect(
      await drawnBy(() => {
        fireEvent.click(box);
      }),
    ).toEqual({ head: 0, toolbar: 0 });
    await leave(world);
  });

  test('an item’s new title draws neither the head nor the toolbar', async () => {
    const world = await open();
    expect(
      await drawnBy(() =>
        world.elsewhere((items) =>
          items.map((each) => (each.id === RAF ? { ...each, title: 'Raf montajı bitti' } : each)),
        ),
      ),
    ).toEqual({ head: 0, toolbar: 0 });
    expect(rowOf(world, 'Raf montajı bitti')).toBeDefined();
    await leave(world);
  });

  test('a letter typed in the search draws the toolbar and leaves the head', async () => {
    const world = await open();
    const field = within(world.main()).getByRole('searchbox', { name: 'Search items' });
    const drawn = await drawnBy(() => {
      fireEvent.change(field, { target: { value: 'r' } });
    });
    expect(drawn.head).toBe(0);
    expect(drawn.toolbar).toBeGreaterThan(0);
    await leave(world);
  });
});
