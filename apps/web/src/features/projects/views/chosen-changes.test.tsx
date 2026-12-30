/**
 * One change of the chosen items at a time (#2748): what it could not do stays chosen, said on the bar with Retry, and the rest is
 * let go; the bar shows that it waits; a server that failed is not told as a lost connection; and an Undo counts what comes back.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import { ApiError } from '../../../data/errors';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  clearToasts,
  id,
  item,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

type Setup = Pick<NonNullable<Parameters<typeof open>[0]>, 'refuse' | 'over' | 'arrives'>;

/** `count` tasks, IZM-10 on, all chosen by Ctrl A: in no stage, for a long List starts with its stages folded. */
const chosenOf = async (
  count: number,
  { assigneeId = null, ...setup }: Setup & { readonly assigneeId?: string | null } = {},
): Promise<World> => {
  const world = await open({
    ...setup,
    items: Array.from({ length: count }, (_, at) =>
      item(10 + at, { title: `Görev ${String(10 + at)}`, assigneeId }),
    ),
  });
  act(() => {
    rowOf(world, 'Görev 10').focus();
  });
  await person().keyboard('{Control>}a{/Control}');
  await settle();
  return world;
};

const bar = (world: World): HTMLElement =>
  world.view.getByRole('toolbar', { name: 'Selected items' });

const chosenCount = (world: World): string | null =>
  world.view.queryByRole('toolbar', { name: 'Selected items' })?.querySelector('span')
    ?.textContent ?? null;

const press = async (world: World, name: string): Promise<void> => {
  await person().click(within(bar(world)).getByRole('button', { name }));
  await settle();
};

const choose = async (world: World, action: string, choice: RegExp): Promise<void> => {
  await person().click(within(bar(world)).getByRole('button', { name: action }));
  await person().click(await world.view.findByRole('menuitemradio', { name: choice }));
  await settle();
};

/** An answer that comes when the test says. */
const answer = (): { readonly comes: Promise<void>; readonly send: () => void } => {
  let send: () => void = () => undefined;
  const comes = new Promise<void>((resolve) => {
    send = resolve;
  });
  return { comes, send };
};

const FAILED = new ApiError(500, 'INTERNAL', 'Down.');

describe('what a change could not do', () => {
  test('stays chosen alone, and Retry sends the same change for it and nothing else', async () => {
    let refuses = true;
    const world = await chosenOf(3, {
      refuse: (itemId) => refuses && itemId === id(11),
    });
    await choose(world, 'Status', /^In progress/);
    expect(chosenCount(world)).toBe('1 selected');
    expect(bar(world).textContent).toContain('1 could not be changed');
    refuses = false;
    await press(world, 'Retry');
    expect(world.manyRequests).toEqual([3, 1]);
    expect(world.updated.at(-1)?.itemId).toBe(id(11));
    // Done now, it stays chosen for the next change, as all of them do where none is refused.
    expect(chosenCount(world)).toBe('1 selected');
    expect(within(bar(world)).queryByRole('button', { name: 'Retry' })).toBeNull();
    await leave(world);
  });

  test('a delete keeps those not deleted chosen, and Retry deletes them, the bar going with the last', async () => {
    let refuses = true;
    const world = await chosenOf(3, {
      over: {
        deleteWorkItem: (_workspace, itemId) =>
          refuses && itemId === id(12)
            ? Promise.reject(new ApiError(409, 'TRASH_LIMIT', 'Full.'))
            : Promise.resolve({ deletionId: itemId, subItems: 0 }),
      },
    });
    await press(world, 'Delete');
    expect(chosenCount(world)).toBe('1 selected');
    expect(bar(world).textContent).toContain('1 could not be deleted');
    refuses = false;
    await press(world, 'Retry');
    await waitFor(() => {
      expect(chosenCount(world)).toBeNull();
    });
    await leave(world);
  });
});

describe('Retry pressed with the keyboard', () => {
  test.each(['list', 'board'])(
    'keeps the focus on the bar while it waits, refused again and done (%s)',
    async (view) => {
      let refuses = true;
      let held = answer();
      held.send();
      const world = await open({
        path: `?view=${view}`,
        items: [10, 11].map((at) => item(at, { title: `Görev ${String(at)}` })),
        refuse: (itemId) => refuses && itemId === id(11),
        arrives: () => held.comes,
      });
      for (const at of ['10', '11'])
        await person().click(world.view.getByRole('checkbox', { name: `Select Görev ${at}` }));
      await choose(world, 'Status', /^In progress/);
      const retry = within(bar(world)).getByRole('button', { name: 'Retry' });

      held = answer();
      act(() => {
        retry.focus();
      });
      await person().keyboard('{Enter}');
      expect(retry.getAttribute('aria-disabled')).toBe('true');
      expectFocusOn(retry);
      await person().keyboard('{Enter}');
      held.send();
      await settle();
      expect(world.manyRequests).toEqual([2, 1]);
      expect(retry.getAttribute('aria-disabled')).toBeNull();
      expectFocusOn(retry);

      refuses = false;
      await person().keyboard('{Enter}');
      await settle();
      expect(within(bar(world)).queryByRole('button', { name: 'Retry' })).toBeNull();
      expectFocusOn(within(bar(world)).getByRole('button', { name: 'Status' }));
      await leave(world);
    },
  );
});

describe('while a change runs', () => {
  test('the bar waits, saying so and keeping the focus, and a second press sends nothing', async () => {
    const { comes, send } = answer();
    let asked = 0;
    const world = await chosenOf(2, {
      over: {
        deleteWorkItems: (_workspace, { itemIds }) => {
          asked += 1;
          return comes.then(() => ({
            results: itemIds.map((itemId) => ({
              itemId,
              outcome: 'changed' as const,
              deletionId: itemId,
              subItems: 0,
            })),
          }));
        },
      },
    });
    const button = within(bar(world)).getByRole('button', { name: 'Delete' });
    await person().click(button);
    await waitFor(() => {
      expect(button.getAttribute('aria-disabled')).toBe('true');
    });
    expectFocusOn(button);
    await person().click(button);
    expect(asked).toBe(1);
    await waitFor(() => {
      expect(chosenCount(world)).toBe('Deleting 2 items…');
      expect(within(bar(world)).getByRole('status').textContent).toBe('Deleting 2 items…');
    });
    send();
    await waitFor(() => {
      expect(chosenCount(world)).toBeNull();
    });
    await leave(world);
  });

  test('two presses at once are one delete, and the bar does not wait after it', async () => {
    let asked = 0;
    const world = await chosenOf(2, {
      over: {
        deleteWorkItems: () => {
          asked += 1;
          return Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Sign in first.'));
        },
      },
    });
    const button = within(bar(world)).getByRole('button', { name: 'Delete' });
    act(() => {
      button.click();
      button.click();
    });
    await settle();
    expect(asked).toBe(1);
    expect(button.getAttribute('aria-disabled')).toBeNull();
    await leave(world);
  });

  test('a change asked from the context menu meanwhile is made too', async () => {
    const { comes, send } = answer();
    let isFirst = true;
    const world = await chosenOf(2, {
      arrives: () => {
        const waits = isFirst;
        isFirst = false;
        return waits ? comes : Promise.resolve();
      },
    });
    await choose(world, 'Status', /^In progress/);
    fireEvent.contextMenu(rowOf(world, 'Görev 10'), { clientX: 120, clientY: 80, button: 2 });
    await person().click(await world.view.findByRole('menuitem', { name: /^Assign to me/ }));
    send();
    await settle();
    await waitFor(() => {
      expect(world.items().filter((each) => each.assigneeId === IDS.me)).toHaveLength(2);
    });
    await leave(world);
  });
});

describe('what is said', () => {
  test('a server that failed is not told as a lost connection, and is told once: the bar and the toast say unknown', async () => {
    const world = await chosenOf(2, { refuse: () => FAILED });
    await choose(world, 'Status', /^In progress/);
    const said = world.view.getByText('The server ran into an error').parentElement?.textContent;
    expect(said).toEndWith('The server ran into an errorUnknown: IZM-10 and IZM-11');
    expect(bar(world).textContent).toContain('2 unknown');
    await leave(world);
  });

  test('so for a delete', async () => {
    const world = await chosenOf(2, {
      over: { deleteWorkItems: () => Promise.reject(FAILED) },
    });
    await press(world, 'Delete');
    const said = world.view.getByText('The server ran into an error').parentElement?.textContent;
    expect(said).toEndWith('The server ran into an errorUnknown: IZM-10 and IZM-11');
    expect(bar(world).textContent).toContain('2 unknown');
    await leave(world);
  });

  test('an Undo of two requests says how many are put back, and that all of them were', async () => {
    let held = answer();
    held.send();
    const world = await chosenOf(501, {
      arrives: (itemId) => (itemId === id(510) ? held.comes : Promise.resolve()),
    });
    await choose(world, 'Status', /^In progress/);
    held = answer();
    await person().click(await world.view.findByRole('button', { name: 'Undo' }));
    expect(await world.view.findByText('Putting back 500 of 501 items…')).toBeDefined();
    held.send();
    const end = await world.view.findByText('Undone: Moved 501 items to In progress');
    expect(end.closest('[data-work-toasts]')).not.toBeNull();
    expect(world.view.queryByText(/^Putting back/)).toBeNull();
    await leave(world);
  });
});

test('Nobody takes the person off every chosen item', async () => {
  const world = await chosenOf(2, { assigneeId: IDS.me });
  await choose(world, 'Assignee', /^Nobody$/);
  expect(world.updated.map((each) => each.request.assigneeId)).toEqual([null, null]);
  expect(world.view.getByText('Unassigned 2 items')).toBeDefined();
  await leave(world);
});
