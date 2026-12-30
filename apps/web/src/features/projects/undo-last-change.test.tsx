/**
 * Cmd/Ctrl+Z on a project's screen (D-530): the person's last change put back, through the same Undo its toast has; what
 * somebody has changed since is theirs; and where a key is typed, or belongs to something open, it is left to the browser.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, createEvent, fireEvent, waitFor, within } from '@testing-library/react';
import type { ChangedWorkItem, MadeFromItemTemplate, SnapshotItem } from '@purlay/types';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { personLeft } from '../../lib/page-person';
import { IDS } from '../../testing/fixtures';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import { projectSnapshotKey } from './project-store';
import {
  DOING,
  ITEMS,
  PROJECT_ID,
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
  tallViewports,
  type World,
} from './testing/project-world';

installDom();
tallViewports();
beforeEach(() => {
  personLeft();
});
afterEach(async () => {
  await clearToasts();
});

const TASK_ROW = 'Raf montajı';
const TASK_ID = id(6);

/** The key where the focus is; whether the screen took it. */
const press = (
  on: Element = document.activeElement ?? document.body,
  with_: KeyboardEventInit = { metaKey: true },
): boolean => {
  const event = createEvent.keyDown(on, { key: 'z', ...with_ });
  fireEvent(on, event);
  return event.defaultPrevented;
};
const pressed = async (on?: Element, with_?: KeyboardEventInit): Promise<boolean> => {
  const taken = press(on, with_);
  await settle();
  return taken;
};

const focusOn = (world: World, title: string): HTMLElement => {
  const row = rowOf(world, title);
  act(() => {
    row.focus();
  });
  return row;
};
const statuses = (world: World): readonly unknown[] =>
  world.updated.map(({ request }) => request.status);
const setStatus = async (world: World, title: string, digit: string): Promise<void> => {
  focusOn(world, title);
  await person().keyboard(digit);
  await settle();
};
const taskOf = (world: World): SnapshotItem =>
  must(world.items().find((each) => each.id === TASK_ID));

describe('Cmd/Ctrl+Z on a project', () => {
  test('puts the last change back, takes its toast away and says what was undone; then the key is the browser’s', async () => {
    const world = await open();
    expect(await pressed(rowOf(world, TASK_ROW))).toBe(false);
    await setStatus(world, TASK_ROW, '2');
    expect(world.view.getByText('Moved IZM-6 to In progress')).toBeDefined();
    expect(await pressed(document.body, { ctrlKey: true })).toBe(true);
    expect(statuses(world)).toEqual([DOING, TODO]);
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    expect(world.view.getByText('Undone: Moved IZM-6 to In progress')).toBeDefined();
    expect(await pressed()).toBe(false);
    expect(world.updated).toHaveLength(2);
    await leave(world);
  });

  test('a change taken back by its toast’s button is not taken back again by the key', async () => {
    const world = await open();
    await setStatus(world, TASK_ROW, '2');
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    expect(world.view.getByText('Undone: Moved IZM-6 to In progress')).toBeDefined();
    expect(await pressed()).toBe(false);
    expect(statuses(world)).toEqual([DOING, TODO]);
    await leave(world);
  });

  test('is left to a field, a menu and a dialog, and with Shift, with Alt, and to whoever handled it first', async () => {
    const world = await open();
    await setStatus(world, TASK_ROW, '2');
    const row = rowOf(world, TASK_ROW);
    for (const with_ of [
      { metaKey: true, shiftKey: true },
      { ctrlKey: true, altKey: true },
      { metaKey: false },
      { metaKey: true, isComposing: true },
    ])
      expect(await pressed(row, with_)).toBe(false);
    for (const [tag, role] of [
      ['input', null],
      ['textarea', null],
      ['button', 'menu'],
      ['button', 'dialog'],
    ] as const) {
      const holder = document.createElement('div');
      if (role !== null) holder.setAttribute('role', role);
      const inside = holder.appendChild(document.createElement(tag));
      document.body.append(holder);
      expect(await pressed(inside)).toBe(false);
      holder.remove();
    }
    const handled = (event: Event): void => {
      event.preventDefault();
    };
    row.addEventListener('keydown', handled);
    await pressed(row);
    row.removeEventListener('keydown', handled);
    expect(statuses(world)).toEqual([DOING]);
    // Held down, it is one press.
    await pressed(row);
    await setStatus(world, TASK_ROW, '2');
    expect(await pressed(row, { metaKey: true, repeat: true })).toBe(true);
    expect(statuses(world)).toEqual([DOING, TODO, DOING]);
    await leave(world);
  });

  test('what somebody else has made of the value since is left as it is and said, and nothing older is undone instead', async () => {
    const world = await open();
    await setStatus(world, 'Tadilat firması seçimi', '1');
    await setStatus(world, TASK_ROW, '2');
    await world.elsewhere((items) =>
      items.map((each) =>
        each.id === TASK_ID
          ? { ...each, ...statusDone, updatedAt: '2026-12-09T09:00:00.000Z' }
          : each,
      ),
    );
    const sent = world.updated.length;
    expect(await pressed()).toBe(true);
    expect(world.updated).toHaveLength(sent);
    expect(taskOf(world).statusId).toBe(statusDone.statusId);
    expect(world.view.getByText('IZM-6 was not put back: it changed meanwhile')).toBeDefined();
    expect(world.view.queryByText(/^Undone/)).toBeNull();
    // The next press is about the change before it.
    await pressed();
    expect(world.updated.at(-1)?.itemId).not.toBe(TASK_ID);
    await leave(world);
  });

  test('pressed twice while the last change is on its way, it waits for it, then takes back that and the one before', async () => {
    const answer = Promise.withResolvers<undefined>();
    let holds = false;
    const world = await open({ arrives: () => (holds ? answer.promise : Promise.resolve()) });
    await setStatus(world, TASK_ROW, '2');
    holds = true;
    await setStatus(world, TASK_ROW, '3');
    expect(press()).toBe(true);
    expect(press()).toBe(true);
    await settle();
    expect(statuses(world)).toHaveLength(2);
    holds = false;
    answer.resolve(undefined);
    await waitFor(() => {
      expect(statuses(world).slice(2)).toEqual([DOING, TODO]);
    });
    await settle();
    expect(taskOf(world).statusId).toBe(TODO);
    await leave(world);
  });

  test('a change refused while the press waited is over: the one before it stays', async () => {
    const answer = Promise.withResolvers<undefined>();
    let holds = false;
    const world = await open({
      arrives: () => (holds ? answer.promise : Promise.resolve()),
      refuse: () => holds,
    });
    await setStatus(world, TASK_ROW, '2');
    holds = true;
    await setStatus(world, TASK_ROW, '3');
    press();
    answer.resolve(undefined);
    await settle();
    await settle();
    expect(statuses(world)).toHaveLength(2);
    expect(taskOf(world).statusId).toBe(DOING);
    await leave(world);
  });

  test('an Undo the server refuses says so, and is not said as undone', async () => {
    let refuses = false;
    const world = await open({
      refuse: () => refuses && new ApiError(403, 'FORBIDDEN', 'no'),
    });
    await setStatus(world, TASK_ROW, '2');
    refuses = true;
    await pressed();
    expect(world.view.getByText(/^IZM-6 was not put back: /)).toBeDefined();
    expect(world.view.queryByText(/^Undone/)).toBeNull();
    expect(taskOf(world).statusId).toBe(DOING);
    await leave(world);
  });

  test('an Undo whose answer cannot be read is said not to be done', async () => {
    let answers = 0;
    const world = await open({
      over: {
        updateWorkItem: (_workspace, itemId) => {
          answers += 1;
          const row = must(ITEMS.find((each) => each.id === itemId));
          const changed = { ...recordOf({ ...row, statusId: DOING }), previousUpdatedBy: null };
          // The second answer, the Undo’s, is not one of an item at all.
          return Promise.resolve(answers === 2 ? (null as unknown as typeof changed) : changed);
        },
      },
    });
    await setStatus(world, TASK_ROW, '2');
    await pressed(document.body);
    expect(answers).toBe(2);
    expect(world.view.getByText('Not undone: Moved IZM-6 to In progress')).toBeDefined();
    expect(world.view.queryByText(/^Undone/) === null).toBe(true);
    await leave(world);
  });

  test('an Undo whose connection dropped is offered again, and pressed again it is sent once more', async () => {
    let isOffline = false;
    const world = await open({
      refuse: () => isOffline && new ApiError(0, 'NETWORK', 'lost'),
    });
    await setStatus(world, TASK_ROW, '2');
    isOffline = true;
    await pressed();
    expect(world.view.getByText('Not undone: Moved IZM-6 to In progress')).toBeDefined();
    isOffline = false;
    await pressed(document.body);
    expect(statuses(world)).toEqual([DOING, TODO, TODO]);
    expect(taskOf(world).statusId).toBe(TODO);
    expect(world.view.getByText('Undone: Moved IZM-6 to In progress')).toBeDefined();
    await leave(world);
  });

  test('an Undo whose answer alone was lost is found done when it is pressed again', async () => {
    let isLost = false;
    const world = await open({ refuse: () => isLost && new ApiError(0, 'NETWORK', 'lost') });
    await setStatus(world, TASK_ROW, '2');
    isLost = true;
    await pressed();
    await world.elsewhere((items) =>
      items.map((each) => (each.id === TASK_ID ? { ...each, statusId: TODO } : each)),
    );
    await pressed(document.body);
    expect(statuses(world)).toEqual([DOING, TODO]);
    expect(world.view.getByText('Undone: Moved IZM-6 to In progress')).toBeDefined();
    await leave(world);
  });

  describe('what the item was found to hold already', () => {
    /** The first change is refused as stale: the item is by then as asked, last written by `by`. */
    const already = (
      now: Partial<SnapshotItem>,
      by: string,
    ): { sent: object[]; over: Partial<Api> } => {
      const sent: object[] = [];
      const row = {
        ...must(ITEMS.find((each) => each.id === TASK_ID)),
        ...now,
        updatedAt: '2026-12-09T09:00:00.000Z',
        updatedBy: by,
      };
      return {
        sent,
        over: {
          updateWorkItem: (_workspace, _item, request): Promise<ChangedWorkItem> => {
            sent.push(request);
            return sent.length === 1
              ? Promise.reject(new ApiError(409, 'WORK_ITEM_CHANGED', 'stale'))
              : Promise.resolve({ ...recordOf(row), ...back, previousUpdatedBy: by });
          },
          workItem: () => Promise.resolve({ ...recordOf(row), labelIds: [], fieldValues: {} }),
        },
      };
    };
    const back = { statusId: TODO, priority: 'none' } as const;

    test.each([
      ['somebody else has given it is not taken back', IDS.alice, 1],
      ['one gave it oneself, the answer lost, is taken back', IDS.me, 2],
    ])('from a row: what %s', async (_what, by, requests) => {
      const { sent, over } = already({ statusId: DOING }, by);
      const world = await open({ over });
      await setStatus(world, TASK_ROW, '2');
      expect(world.view.queryAllByRole('button', { name: 'Undo' })).toHaveLength(requests - 1);
      await pressed(document.body);
      expect(sent).toHaveLength(requests);
      await leave(world);
    });

    test.each([
      ['somebody else has given it is not taken back', IDS.alice, 1],
      ['one gave it oneself, the answer lost, is taken back', IDS.me, 2],
    ])('from the panel: what %s', async (_what, by, requests) => {
      const { sent, over } = already({ priority: 'high' }, by);
      const world = await open({ path: `?item=${TASK_ID}`, over });
      const panel = await waitFor(() =>
        must(world.view.container.querySelector<HTMLElement>('[data-item-panel]')),
      );
      await person().click(within(panel).getByRole('button', { name: 'No priority' }));
      await person().click(await world.view.findByRole('menuitemradio', { name: /High/ }));
      await settle();
      await pressed(document.body);
      expect(sent).toHaveLength(requests);
      await leave(world);
    });
  });

  test('a field saved in the panel, which no toast says, is put back too', async () => {
    const world = await open({ path: `?item=${TASK_ID}` });
    const panel = await waitFor(() =>
      must(world.view.container.querySelector<HTMLElement>('[data-item-panel]')),
    );
    await person().click(within(panel).getByRole('button', { name: 'No priority' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /High/ }));
    await settle();
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    await pressed(document.body);
    expect(world.updated.map(({ request }) => request.priority)).toEqual(['high', 'none']);
    expect(world.view.getByText(/^Undone: .*IZM-6/)).toBeDefined();
    await leave(world);
  });

  test('a row stepped down by its keys goes back to its place, unless somebody has moved it since', async () => {
    const world = await open();
    const [first, second] = ['Kira sözleşmesi', 'Tadilat firması seçimi'].map((title) =>
      must(ITEMS.find((each) => each.title === title)),
    );
    const step = async (): Promise<void> => {
      focusOn(world, must(first).title);
      await person().keyboard('{Alt>}{ArrowDown}{/Alt}');
      await settle();
    };
    await step();
    await pressed();
    expect(world.updated.map(({ request }) => request)).toEqual([
      { after: must(second).id },
      { after: null },
    ]);
    expect(world.view.getByText(`Undone: Moved IZM-${String(must(first).number)}`)).toBeDefined();

    await step();
    await world.elsewhere((items) =>
      items.map((each) => (each.id === must(first).id ? { ...each, rank: 'Zz' } : each)),
    );
    await pressed();
    expect(world.updated).toHaveLength(3);
    expect(world.view.getByText(/was not put back: it changed meanwhile/)).toBeDefined();
    await leave(world);
  });

  test('a status set over one the project no longer has is said with no Undo, and not kept for the key', async () => {
    const world = await open({
      items: ITEMS.map((each) => (each.id === TASK_ID ? { ...each, statusId: id(900) } : each)),
    });
    await setStatus(world, TASK_ROW, '2');
    expect(statuses(world)).toEqual([DOING]);
    expect(world.view.getByText('Moved IZM-6 to In progress')).toBeDefined();
    expect(world.view.queryByRole('button', { name: 'Undo' }) === null).toBe(true);
    expect(await pressed(document.body)).toBe(false);
    await leave(world);
  });

  test('a delete comes back through the trash', async () => {
    const world = await open();
    focusOn(world, TASK_ROW);
    fireEvent.contextMenu(rowOf(world, TASK_ROW));
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete' }));
    await settle();
    expect(world.items().some((each) => each.id === TASK_ID)).toBe(false);
    await pressed(document.body);
    expect(world.items().some((each) => each.id === TASK_ID)).toBe(true);
    expect(world.view.getByText(/restored|put back/i)).toBeDefined();
    expect(await pressed(document.body)).toBe(false);
    await leave(world);
  });
});

const statusDone = {
  statusId: must(ITEMS.find((each) => each.state === 'done')).statusId,
  state: 'done',
} as const;

const toasts = (): HTMLElement => must(document.querySelector<HTMLElement>('[data-work-toasts]'));

describe('Cmd/Ctrl+Z after Duplicate', () => {
  const copy = item(41, {
    title: TASK_ROW,
    parentId: must(ITEMS.find((each) => each.id === TASK_ID)).parentId,
  });
  test('an answer that names no copy leaves nothing to take back', async () => {
    const world = await duplicated({
      duplicateWorkItem: () => Promise.resolve({ items: [], left: [] }),
    });
    expect(await pressed(document.body)).toBe(false);
    expect(world.deleted).toEqual([]);
    await leave(world);
  });

  /** The copy's row, whose title is its original's. */
  const copyRow = (world: World): HTMLElement =>
    must(
      [...world.main().querySelectorAll<HTMLElement>('[data-item-row]')].find((row) =>
        row.textContent.includes('IZM-41'),
      ),
    );

  const duplicated = async (over: Partial<Api> = {}): Promise<World> => {
    const world = await open({
      over: {
        duplicateWorkItem: (): Promise<MadeFromItemTemplate> =>
          Promise.resolve({ items: [recordOf(copy)], left: [] }),
        ...over,
      },
    });
    fireEvent.contextMenu(rowOf(world, TASK_ROW));
    await person().click(await world.view.findByRole('menuitem', { name: 'Duplicate' }));
    await settle();
    // The server has it from now on.
    await world.elsewhere((items) => [...items, copy]);
    return world;
  };

  test.each([
    ['the key', false],
    ['its toast', true],
  ])('puts the copy in the trash by %s: its toast goes, with its Open', async (_way, isToast) => {
    const world = await duplicated();
    expect(within(toasts()).getByRole('button', { name: 'Open' })).toBeDefined();
    if (isToast) {
      await person().click(world.view.getByRole('button', { name: 'Undo' }));
      await settle();
    } else await pressed(document.body);
    expect(world.deleted).toEqual([copy.id]);
    expect(world.view.getByText('Undone: copy IZM-41')).toBeDefined();
    await waitFor(() => {
      expect(world.view.queryAllByText(/made from IZM-6/).length).toBe(0);
    });
    expect(within(toasts()).queryAllByRole('button', { name: 'Open' }).length).toBe(0);
    await leave(world);
  });

  test('Open in its toast shows the copy, and leaves its Undo there', async () => {
    const world = await duplicated();
    await person().click(within(toasts()).getByRole('button', { name: 'Open' }));
    await settle();
    expect(world.view.container.querySelector('[data-item-panel]')?.textContent).toContain(
      'IZM-41',
    );
    expect(within(toasts()).getByRole('button', { name: 'Undo' })).toBeDefined();
    await leave(world);
  });

  test('says why where the server will not delete it, and what is not known where no answer came', async () => {
    for (const [failure, why] of [
      [new ApiError(403, 'FORBIDDEN', 'no'), 'IZM-41 was not put back: '],
      [new ApiError(0, 'NETWORK', 'lost'), 'it is not known whether the item was deleted'],
    ] as const) {
      const world = await duplicated({
        deleteWorkItem: () => Promise.reject(failure),
        trashedItem: () => Promise.reject(new ApiError(0, 'NETWORK', 'lost')),
      });
      await pressed(document.body);
      expect(world.view.getByText((words) => words.includes(why)).textContent).toContain(
        'IZM-41 was not put back',
      );
      expect(world.view.queryByText(/^Undone/)).toBeNull();
      await leave(world);
      personLeft();
    }
  });

  /** What the server's read of the project answers from `change` on; the screen's own copy stays as it was. */
  const answering = (): {
    readonly over: Partial<Api>;
    readonly change: (read: Api['projectSnapshot']) => void;
  } => {
    let later: Api['projectSnapshot'] | null = null;
    return {
      over: {
        projectSnapshot: (...asked) =>
          later === null
            ? Promise.resolve({
                projectId: PROJECT_ID,
                items: [...ITEMS, copy],
                links: [],
                linkedItems: [],
              })
            : later(...asked),
      },
      change: (read): void => {
        later = read;
      },
    };
  };

  test('nothing is deleted where the server cannot be asked what was done in it since', async () => {
    const read = answering();
    const world = await duplicated(read.over);
    read.change(() => Promise.reject(new ApiError(503, 'INTERNAL', 'down')));
    await pressed(document.body);
    expect(world.deleted).toEqual([]);
    expect(world.view.getByText(/^IZM-41 was not put back: /)).toBeDefined();
    expect(world.view.queryByText(/^Undone/) === null).toBe(true);
    await leave(world);
  });

  test('the project let go of by the cache, the server is asked all the same: worked on, it stays', async () => {
    const read = answering();
    const world = await duplicated(read.over);
    read.change(() =>
      Promise.resolve({
        projectId: PROJECT_ID,
        items: [...ITEMS, { ...copy, commentCount: 1 }],
        links: [],
        linkedItems: [],
      }),
    );
    world.view.world.client.removeQueries({
      queryKey: projectSnapshotKey(IDS.workspace, PROJECT_ID),
    });
    await pressed(document.body);
    expect(world.deleted).toEqual([]);
    expect(world.view.getByText('IZM-41 was not put back: it changed meanwhile')).toBeDefined();
    await leave(world);
  });

  test('a copy the person has gone on to change goes to the trash; one somebody wrote in between stays', async () => {
    for (const isBetween of [false, true]) {
      const world = await duplicated();
      if (isBetween)
        await world.elsewhere((items) =>
          items.map((each) =>
            each.id === copy.id
              ? {
                  ...each,
                  estimateMinutes: 60,
                  updatedAt: '2026-11-30T09:00:00.000Z',
                  updatedBy: IDS.alice,
                }
              : each,
          ),
        );
      act(() => {
        copyRow(world).focus();
      });
      await person().keyboard('2');
      await settle();
      await pressed(document.body);
      await pressed(document.body);
      expect(world.deleted).toEqual(isBetween ? [] : [copy.id]);
      await leave(world);
      personLeft();
    }
  });

  test('a copy that is not there any more is said to be gone, and nothing is deleted', async () => {
    const world = await duplicated();
    await world.elsewhere((items) => items.filter((each) => each.id !== copy.id));
    await pressed(document.body);
    expect(world.deleted).toEqual([]);
    expect(world.view.getByText('IZM-41 was not put back: it is no longer there')).toBeDefined();
    await leave(world);
  });

  test('a copy somebody has worked on since stays', async () => {
    const world = await duplicated();
    await world.elsewhere((items) =>
      items.map((each) => (each.id === copy.id ? { ...each, commentCount: 1 } : each)),
    );
    await pressed(document.body);
    expect(world.deleted).toEqual([]);
    expect(world.view.getByText('IZM-41 was not put back: it changed meanwhile')).toBeDefined();
    await leave(world);
  });
});
