/**
 * Choosing rows in the list over every project and the bar for them (#2386, D-563): by the box, a range, the keys, the head's box
 * and a held finger; what every row means while the list is read in pages; one change of items of several projects with one Undo;
 * and what a project's own state or the person's rights keep from being changed, said and never left out in silence.
 */
import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent, waitFor, within } from '@testing-library/react';
import type { WorkItem } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { projectChanged } from '../../../data/project-cache';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { installInView, type InView } from '../../../testing/in-view';
import { person } from '../../../testing/user';
import { LONG_PRESS_MS } from '../../../ui/long-press';
import {
  GEBZE_DONE,
  choose,
  inGebze,
  inIzmir,
  inNone,
  inOld,
  openAllItems,
  type AllItemsWorld,
} from '../testing/all-items-world';
import { holdRow } from '../testing/hold-row';
import {
  DOING,
  DONE,
  PROJECT_ID,
  blockedRefusal,
  id,
  leave,
  must,
  settle,
  tallViewports,
  wholeLine,
} from '../testing/project-world';

let inView: InView;
let world: AllItemsWorld | null = null;
const visit = async (options: Parameters<typeof openAllItems>[0]): Promise<AllItemsWorld> => {
  world = await openAllItems(options);
  return world;
};
installDom();
tallViewports();

beforeEach(() => {
  inView = installInView();
});
afterEach(() => {
  jest.useRealTimers();
  inView.restore();
});

/** A test that leaves its screen by itself: its toasts are emptied while they are drawn, as their store outlives it. */
const scene = (name: string, body: () => Promise<void>): void => {
  test(name, async () => {
    try {
      await body();
    } finally {
      if (world !== null) await leave(world);
      world = null;
    }
  });
};

const bar = (at: AllItemsWorld): HTMLElement => must(at.bar());
const action = (at: AllItemsWorld, name: string): HTMLElement =>
  within(bar(at)).getByRole('button', { name });

const press = async (at: AllItemsWorld, name: string): Promise<void> => {
  await person().click(action(at, name));
  await settle();
};

/** A choice in a menu of the bar. */
const pick = async (at: AllItemsWorld, menu: string, choice: string): Promise<void> => {
  await press(at, menu);
  await person().click(at.view.getByRole('menuitemradio', { name: choice }));
  await settle();
  await settle();
};

const undo = async (at: AllItemsWorld): Promise<void> => {
  await person().click(at.view.getByRole('button', { name: 'Undo' }));
  await settle();
  await settle();
};

const priorities = (at: AllItemsWorld): Record<number, string> =>
  Object.fromEntries(
    [...at.held.values()].map((each) => [Number(each.title.slice(6)), each.priority]),
  );

/** Runs `body` at a phone's width. */
const onPhone = async (body: () => Promise<void>): Promise<void> => {
  const real = Object.getOwnPropertyDescriptor(window, 'matchMedia');
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string): MediaQueryList =>
      ({
        matches: query.includes('max-width') || query.startsWith('(width <'),
        media: query,
        addEventListener: (): void => undefined,
        removeEventListener: (): void => undefined,
      }) as unknown as MediaQueryList,
  });
  try {
    await body();
  } finally {
    if (real === undefined) Reflect.deleteProperty(window, 'matchMedia');
    else Object.defineProperty(window, 'matchMedia', real);
  }
};

const BLOCKERS = [
  { id: id(4), projectId: PROJECT_ID, key: 'IZM-4', title: 'Madde 4', archived: false },
];
const FOUR = [inIzmir(1), inGebze(2), inNone(3), inIzmir(4)];

/** What a screen reader is told. */
const live = (): string =>
  [...document.querySelectorAll('[role="status"], [aria-live="polite"]')]
    .map((line) => line.textContent)
    .join(' | ');

/** The row has the focus as somebody else removes its item, and the list is read again. */
const removedElsewhere = async (at: AllItemsWorld, n: number): Promise<void> => {
  act(() => {
    at.row(n).focus();
  });
  at.held.delete(id(n));
  await act(() => at.view.world.client.refetchQueries());
  await settle();
  await settle();
};

describe('choosing rows', () => {
  scene(
    'a box chooses its row and opens nothing; Shift chooses every row from the last one',
    async () => {
      const at = await visit({ items: FOUR });
      expect(at.bar()).toBeNull();
      await choose(at, 1);
      expect(at.chosen()).toEqual([1]);
      expect(at.here()).not.toContain('item=');
      fireEvent.click(at.box(3), { shiftKey: true });
      await settle();
      expect(at.chosen()).toEqual([1, 2, 3]);
      expect(within(bar(at)).getByRole('status').textContent).toBe('3 selected');
      expect(at.box(2).getAttribute('aria-label')).toBe('Select Madde 2');
      expect(at.view.getByRole('grid').getAttribute('aria-multiselectable')).toBe('true');
      await expectNoAxeViolations(at.view.container);
    },
  );

  scene(
    'the keys choose as on a project’s List: Space, Shift with an arrow, Ctrl A, Escape',
    async () => {
      const at = await visit({ items: FOUR });
      at.row(1).focus();
      fireEvent.keyDown(at.row(1), { key: ' ' });
      fireEvent.keyDown(at.row(1), { key: 'ArrowDown', shiftKey: true });
      await settle();
      expect(at.chosen()).toEqual([1, 2]);
      expectFocusOn(at.row(2));
      fireEvent.keyDown(at.row(2), { key: 'a', ctrlKey: true });
      await settle();
      expect(at.chosen()).toEqual([1, 2, 3, 4]);
      // The list is read whole: nothing is left out, and nothing says so.
      expect(at.view.queryByText(/loaded items are selected/)).toBeNull();
      fireEvent.keyDown(at.row(2), { key: 'Escape' });
      await settle();
      expect(at.chosen()).toEqual([]);
      expect(at.bar()).toBeNull();
      fireEvent.keyDown(at.row(2), { key: 'Enter' });
      await settle();
      expect(at.here()).toContain(`item=${id(2)}`);
      expect(at.row(2).getAttribute('aria-current')).toBe('true');
      expect(at.row(2).getAttribute('aria-selected')).toBe('false');
    },
  );

  scene(
    'the head’s box is mixed while some are chosen, and Clear gives the focus back to the row',
    async () => {
      const at = await visit({ items: FOUR });
      const head = within(at.main()).getByRole('checkbox', { name: 'Select every item shown' });
      at.row(3).focus();
      await choose(at, 3);
      expect(head.getAttribute('aria-checked')).toBe('mixed');
      fireEvent.click(head);
      await settle();
      expect(at.chosen()).toEqual([1, 2, 3, 4]);
      expect(head.getAttribute('aria-checked')).toBe('true');
      await press(at, 'Clear selection');
      expect(at.chosen()).toEqual([]);
      expectFocusOn(at.row(3));
    },
  );

  scene('Clear goes to the first row where none of them had the focus', async () => {
    const at = await visit({ items: FOUR });
    fireEvent.click(within(at.main()).getByRole('checkbox', { name: 'Select every item shown' }));
    await settle();
    await press(at, 'Clear selection');
    expectFocusOn(at.row(1));
  });

  scene('while there are pages to read, every row is every row read, and it says so', async () => {
    inView.restore();
    inView = installInView(() => false);
    const at = await visit({ items: FOUR, pageSize: 2 });
    fireEvent.click(
      within(at.main()).getByRole('checkbox', { name: 'Select the 2 items loaded so far' }),
    );
    await settle();
    expect(at.chosen()).toEqual([1, 2]);
    expect(at.view.getByText('2 loaded items are selected')).toBeDefined();
    expect(
      at.view.getByText('The list goes on below. Items that are not loaded yet are not selected.'),
    ).toBeDefined();
    // The page that comes next is not chosen with them.
    await inView.bring(must(at.main().querySelector('[data-more] [role="gridcell"]')));
    await settle();
    expect(at.rows()).toEqual([1, 2, 3, 4]);
    expect(at.chosen()).toEqual([1, 2]);
  });

  scene('a chosen row a filter hides is not counted, and nothing is done to it', async () => {
    const at = await visit({
      items: [inIzmir(1, { priority: 'urgent' }), inGebze(2)],
    });
    await choose(at, 1, 2);
    await person().click(within(at.main()).getByRole('button', { name: 'Priority All' }));
    await settle();
    await person().click(at.view.getByRole('checkbox', { name: 'Urgent' }));
    await settle();
    await person().keyboard('{Escape}');
    await settle();
    expect(at.rows()).toEqual([1]);
    expect(within(bar(at)).getByRole('status').textContent).toBe('1 selected');
    await press(at, 'Delete');
    expect(at.deleted).toEqual([{ itemIds: [id(1)] }]);
    expect(at.held.has(id(2))).toBe(true);
  });

  scene(
    'a row in focus whose item somebody else removes is said, and the focus goes to the next',
    async () => {
      const at = await visit({ items: [inIzmir(21), inGebze(22), inIzmir(24)] });
      await removedElsewhere(at, 21);
      expect(at.rows()).toEqual([22, 24]);
      expectFocusOn(at.row(22));
      await waitFor(() => {
        expect(live()).toContain('IZM-21 is no longer in this list');
      });
    },
  );

  scene('the last row leaving under the focus is said too, the focus on the heading', async () => {
    const at = await visit({ items: [inIzmir(23)] });
    await removedElsewhere(at, 23);
    expect(at.rows()).toEqual([]);
    expectFocusOn(at.view.getByRole('heading', { level: 1 }));
    await waitFor(() => {
      expect(live()).toContain('IZM-23 is no longer in this list');
    });
  });

  scene('a guest has no boxes, no bar and no keys for it', async () => {
    const at = await visit({ items: FOUR, guest: true });
    expect(within(at.main()).queryByRole('checkbox')).toBeNull();
    fireEvent.keyDown(at.row(1), { key: ' ' });
    fireEvent.keyDown(at.row(1), { key: 'a', ctrlKey: true });
    await settle();
    expect(at.bar()).toBeNull();
    expect(at.row(1).hasAttribute('aria-selected')).toBe(false);
    expect(at.view.getByRole('grid').hasAttribute('aria-multiselectable')).toBe(false);
  });

  scene(
    'on a phone a held row is chosen, a tap then chooses another, and with none a tap opens',
    async () => {
      await onPhone(async () => {
        const at = await visit({ items: FOUR });
        await holdRow(at.row(1), LONG_PRESS_MS);
        expect(at.chosen()).toEqual([1]);
        expect(at.here()).not.toContain('item=');
        fireEvent.click(at.row(2));
        await settle();
        expect(at.chosen()).toEqual([1, 2]);
        // What the sheet has no room for is in its menu, an action that is off with why under it.
        await press(at, 'More');
        const status = at.view.getByRole('menuitem', { name: /^Status/ });
        expect(status.getAttribute('aria-disabled')).toBe('true');
        // Off, it is still reached by the arrows, and its reason is read as its description, whole.
        await person().keyboard('{ArrowDown}');
        await person().keyboard('{Home}');
        expectFocusOn(status);
        const described = must(status.getAttribute('aria-describedby'));
        expect(document.getElementById(described)?.textContent).toBe(
          'Each project has its own statuses. Select items of one project to change their status.',
        );
        await person().keyboard('{Enter}');
        expectFocusOn(status);
        await person().keyboard('{Escape}');
        await settle();
        fireEvent.click(at.row(1));
        fireEvent.click(at.row(2));
        await settle();
        expect(at.bar()).toBeNull();
        fireEvent.click(at.row(2));
        await settle();
        expect(at.here()).toContain(`item=${id(2)}`);
      });
    },
  );
});

describe('a change of items of several projects', () => {
  scene('goes in one request, is said once, and one Undo puts all of it back', async () => {
    const at = await visit({
      items: [inIzmir(1, { priority: 'low' }), inGebze(2), inNone(3)],
    });
    await choose(at, 1, 2, 3);
    await pick(at, 'Priority', 'High');
    expect(at.changed).toHaveLength(1);
    expect(priorities(at)).toEqual({ 1: 'high', 2: 'high', 3: 'high' });
    expect(at.chosen()).toEqual([1, 2, 3]);
    expect(at.view.getByText('Priority set to High on 3 items')).toBeDefined();
    await undo(at);
    expect(at.changed).toHaveLength(2);
    expect(priorities(at)).toEqual({ 1: 'low', 2: 'none', 3: 'none' });
  });

  scene(
    'Mark done finishes each in its own project’s way, and Undo brings back those that left the list',
    async () => {
      const at = await visit({
        items: [inIzmir(1, { statusId: DOING }), inGebze(2), inNone(3), inIzmir(4)],
      });
      await choose(at, 1, 2, 3);
      await press(at, 'Mark done');
      await settle();
      expect(at.changed[0]?.changes.map(({ set }) => set)).toEqual([
        { status: DONE },
        { status: GEBZE_DONE },
        { state: 'done' },
      ]);
      expect(at.rows()).toEqual([4]);
      expect(at.view.getByText('Marked 3 items done')).toBeDefined();
      await undo(at);
      expect(at.rows()).toEqual([1, 2, 3, 4]);
      expect(at.held.get(id(1))?.statusId).toBe(DOING);
      expect(at.held.get(id(3))?.state).toBe('open');
    },
  );

  scene(
    'Status is off over two projects, with why, and has the project’s own statuses over one',
    async () => {
      const at = await visit({ items: FOUR });
      await choose(at, 1, 2);
      const status = action(at, 'Status');
      const why =
        'Each project has its own statuses. Select items of one project to change their status.';
      expect(status.getAttribute('aria-disabled')).toBe('true');
      expect(
        at.view.container.ownerDocument.getElementById(
          must(status.getAttribute('aria-describedby')),
        )?.textContent,
      ).toBe(why);
      await press(at, 'Status');
      expect(at.view.queryByRole('menu')).toBeNull();
      expect(at.view.getAllByText(why).length).toBeGreaterThan(1);
      await expectNoAxeViolations(at.view.container);
      await choose(at, 1);
      await pick(at, 'Status', 'Teslim edildi');
      expect(at.held.get(id(2))?.statusId).toBe(GEBZE_DONE);
    },
  );

  scene('the archived project’s item is left as it is and named, the others changed', async () => {
    const at = await visit({ items: [inIzmir(1), inGebze(2), inOld(5)] });
    await choose(at, 1, 2, 5);
    await pick(at, 'Priority', 'High');
    expect(at.changed[0]?.changes.map(({ itemId }) => itemId)).toEqual([id(1), id(2)]);
    expect(priorities(at)).toEqual({ 1: 'high', 2: 'high', 5: 'none' });
    expect(
      at.view.getByText(wholeLine('Not changed: ESK-5 (its project is archived)')),
    ).toBeDefined();
    // What could not be changed stays chosen; the rest are let go.
    expect(at.chosen()).toEqual([5]);
    // Alone, it takes nothing: every action says so before it is pressed.
    for (const name of ['Mark done', 'Assignee', 'Status', 'Priority', 'Due date', 'Delete'])
      expect(action(at, name).getAttribute('aria-disabled')).toBe('true');
    const asked = at.changed.length;
    await press(at, 'Mark done');
    expect(at.changed).toHaveLength(asked);
    expect(
      at.view.getAllByText(
        'These items are in an archived project. Restore the project to change them.',
      ).length,
    ).toBeGreaterThan(0);
  });

  scene(
    'one project refuses and the others take it: the refused is named, kept chosen, and Retry asks for it alone',
    async () => {
      let refuses = true;
      const at = await visit({
        items: FOUR,
        refuse: (itemId) =>
          refuses && itemId === id(2) ? new ApiError(409, 'PROJECT_ARCHIVED', 'archived') : null,
      });
      await choose(at, 1, 2, 3);
      await pick(at, 'Priority', 'Urgent');
      expect(priorities(at)).toEqual({ 1: 'urgent', 2: 'none', 3: 'urgent', 4: 'none' });
      expect(at.view.getByText(wholeLine(/^Not changed: GBZ-2 \(/u))).toBeDefined();
      expect(at.chosen()).toEqual([2]);
      refuses = false;
      await press(at, 'Retry');
      await settle();
      expect(at.changed.at(-1)?.changes.map(({ itemId }) => itemId)).toEqual([id(2)]);
      expect(priorities(at)[2]).toBe('urgent');
    },
  );

  scene(
    'what somebody else wrote meanwhile stays, and another field of theirs is no hindrance',
    async () => {
      let first = true;
      const theirs = (held: Map<string, WorkItem>, n: number, over: Partial<WorkItem>): void => {
        held.set(id(n), {
          ...must(held.get(id(n))),
          ...over,
          updatedAt: '2027-06-01T09:00:00.000Z',
        });
      };
      const at = await visit({
        items: FOUR,
        arrives: (held) => {
          if (!first) return;
          first = false;
          theirs(held, 1, { priority: 'medium' });
          theirs(held, 2, { assigneeId: IDS.alice });
        },
      });
      await choose(at, 1, 2, 3);
      await pick(at, 'Priority', 'Low');
      await settle();
      expect(priorities(at)).toEqual({ 1: 'medium', 2: 'low', 3: 'low', 4: 'none' });
      expect(at.held.get(id(2))?.assigneeId).toBe(IDS.alice);
      expect(
        at.view.getByText(wholeLine('Not changed: IZM-1 (it changed meanwhile)')),
      ).toBeDefined();
    },
  );

  scene('one person is set on items of two projects', async () => {
    const at = await visit({ items: [inIzmir(1), inGebze(2)] });
    await choose(at, 1, 2);
    await pick(at, 'Assignee', 'Dogancan');
    expect([1, 2].map((n) => at.held.get(id(n))?.assigneeId)).toEqual([IDS.me, IDS.me]);
  });

  scene('Mark done leaves one finished already as it was finished', async () => {
    const dropped = inGebze(2, { statusId: id(813), state: 'done' });
    const at = await visit({
      items: [inIzmir(1), dropped],
      path: '&done=show',
    });
    await choose(at, 1, 2);
    await press(at, 'Mark done');
    await settle();
    expect(at.changed.flatMap(({ changes }) => changes.map(({ itemId }) => itemId))).toEqual([
      id(1),
    ]);
    expect(at.held.get(id(2))).toEqual(dropped);
  });

  scene('a finish held back by an open item offers the way to that item', async () => {
    const at = await visit({
      items: FOUR,
      refuse: (itemId) => (itemId === id(2) ? blockedRefusal(BLOCKERS, 1, true) : null),
    });
    await choose(at, 1, 2);
    await press(at, 'Mark done');
    await settle();
    expect(at.held.get(id(1))?.state).toBe('done');
    expect(at.chosen()).toEqual([2]);
    await person().click(at.view.getByRole('button', { name: 'Open IZM-4' }));
    await settle();
    expect(at.here()).toContain(id(4));
  });

  scene(
    'an item of a project that is not read yet is not marked done, and is named by its title',
    async () => {
      const at = await visit({ items: [inIzmir(1), inGebze(2)], unread: true });
      await choose(at, 1, 2);
      await press(at, 'Mark done');
      await settle();
      expect(at.held.get(id(1))?.state).toBe('done');
      expect(
        at.view.getByText(wholeLine('Not changed: “Madde 2” (its project is still loading)')),
      ).toBeDefined();
      expect(at.chosen()).toEqual([2]);
      expect(action(at, 'Status').getAttribute('aria-disabled')).toBe('true');
      expect(action(at, 'Priority').getAttribute('aria-disabled')).toBeNull();
    },
  );

  scene('five hundred chosen go in one request', async () => {
    const many = Array.from({ length: 500 }, (_, at) =>
      at % 2 === 0 ? inIzmir(at + 1) : inGebze(at + 1),
    );
    const at = await visit({ items: many, pageSize: 500 });
    at.row(1).focus();
    fireEvent.keyDown(at.row(1), { key: 'a', metaKey: true });
    await settle();
    expect(within(bar(at)).getByRole('status').textContent).toBe('500 selected');
    await pick(at, 'Priority', 'High');
    await waitFor(() => {
      expect(at.view.getByText('Priority set to High on 500 items')).toBeDefined();
    });
    expect(at.changed.map(({ changes }) => changes.length)).toEqual([500]);
    expect([...at.held.values()].every((each) => each.priority === 'high')).toBe(true);
  });
});

describe('a change on its way', () => {
  /** What holds a request, or a page, until it is let through. */
  const gate = (): { readonly shut: () => Promise<void>; readonly open: () => Promise<void> } => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    return {
      shut: () => promise,
      open: async (): Promise<void> => {
        resolve(undefined);
        await settle();
        await settle();
      },
    };
  };

  scene('is drawn at once, before the server answers', async () => {
    const { shut, open } = gate();
    const at = await visit({ items: FOUR, arrives: shut });
    await choose(at, 1, 2);
    await pick(at, 'Priority', 'Urgent');
    expect(priorities(at)[1]).toBe('none');
    expect([1, 2, 4].map((n) => at.row(n).textContent.includes('Urgent'))).toEqual([
      true,
      true,
      false,
    ]);
    await open();
    expect(priorities(at)[1]).toBe('urgent');
  });

  scene('is not undrawn by a page read before it', async () => {
    const change = gate();
    const page = gate();
    let reads = 0;
    const at = await visit({
      items: FOUR,
      arrives: change.shut,
      pageMade: () => {
        reads += 1;
        return reads === 2 ? page.shut() : undefined;
      },
    });
    await choose(at, 1);
    act(() => {
      void at.view.world.client.refetchQueries({ queryKey: keys.allItems(IDS.workspace) });
    });
    await settle();
    expect(reads).toBe(2);
    await pick(at, 'Priority', 'Urgent');
    await page.open();
    expect(at.row(1).textContent).toContain('Urgent');
    await change.open();
  });

  scene(
    'holds the bar for the same rows let go and chosen again: none is changed twice',
    async () => {
      const { shut, open } = gate();
      const at = await visit({ items: FOUR, arrives: shut });
      await choose(at, 1, 2);
      await pick(at, 'Priority', 'High');
      fireEvent.keyDown(at.row(1), { key: 'Escape' });
      await settle();
      expect(at.bar()).toBeNull();
      await choose(at, 1, 2);
      expect(action(at, 'Priority').getAttribute('aria-disabled')).toBe('true');
      await press(at, 'Priority');
      expect(at.view.queryByRole('menuitemradio', { name: 'Low' })).toBeNull();
      await open();
      await pick(at, 'Priority', 'Low');
      expect(at.changed).toHaveLength(2);
      expect(at.view.queryByText(/changed meanwhile/u)).toBeNull();
      expect(priorities(at)).toEqual({ 1: 'low', 2: 'low', 3: 'none', 4: 'none' });
    },
  );

  scene('holds the reads of its projects’ items until it ends', async () => {
    const { shut, open } = gate();
    const at = await visit({ items: FOUR, arrives: shut });
    const { client } = at.view.world;
    const snapshot = keys.projectSnapshot(IDS.workspace, PROJECT_ID);
    client.setQueryData(snapshot, null);
    await choose(at, 1, 2);
    await pick(at, 'Priority', 'High');
    act(() => {
      projectChanged(client, IDS.workspace, PROJECT_ID, 'values');
    });
    expect(client.getQueryState(snapshot)?.isInvalidated).toBe(false);
    await open();
    expect(client.getQueryState(snapshot)?.isInvalidated).toBe(true);
  });

  scene('has what else shows the items read again, and its own list but once', async () => {
    const at = await visit({ items: FOUR });
    const { client } = at.view.world;
    client.setQueryData(keys.myWork(IDS.workspace), null);
    const before = at.pages();
    await choose(at, 1, 2);
    await pick(at, 'Priority', 'High');
    expect(client.getQueryState(keys.myWork(IDS.workspace))?.isInvalidated).toBe(true);
    expect(at.pages()).toBe(before + 1);
  });
});

describe('a change made over an Undo still on its way (#3139)', () => {
  /** The bar holds a second change until the first is over, but not an Undo: one pressed, then the same rows changed again. */
  const overUndo = async (refusedBack: readonly number[]): Promise<AllItemsWorld> => {
    const gate = Promise.withResolvers<undefined>();
    let requests = 0;
    const at = await visit({
      items: [inIzmir(1, { priority: 'urgent' }), inNone(2, { priority: 'medium' })],
      arrives: async () => {
        requests += 1;
        if (requests === 2) await gate.promise;
      },
      refuse: (itemId) =>
        requests === 2 && refusedBack.some((n) => id(n) === itemId)
          ? new ApiError(403, 'FORBIDDEN', 'no')
          : null,
    });
    await choose(at, 1, 2);
    await pick(at, 'Priority', 'High');
    await undo(at);
    expect(at.row(1).textContent).toContain('Urgent');
    if (at.chosen().length === 0) await choose(at, 1, 2);
    await pick(at, 'Priority', 'Low');
    expect(at.changed).toHaveLength(2);
    gate.resolve(undefined);
    await settle();
    await settle();
    return at;
  };
  const undoNewest = async (at: AllItemsWorld): Promise<void> => {
    await person().click(must(at.view.getAllByRole('button', { name: 'Undo' }).at(-1)));
    await settle();
    await settle();
  };

  scene(
    'the Undo refused, goes back to what the server held, not to what it had drawn',
    async () => {
      const at = await overUndo([1, 2]);
      expect(priorities(at)).toEqual({ 1: 'low', 2: 'low' });
      await undoNewest(at);
      expect(priorities(at)).toEqual({ 1: 'high', 2: 'high' });
    },
  );

  scene('refused for one and taken for the other, each goes back to its own', async () => {
    const at = await overUndo([1]);
    await undoNewest(at);
    expect(priorities(at)).toEqual({ 1: 'high', 2: 'medium' });
  });
});

describe('deleting', () => {
  scene(
    'an own sub-item of somebody else’s item goes by itself, and only that item is named',
    async () => {
      const at = await visit({
        items: [
          inIzmir(31, { createdBy: IDS.alice }),
          inIzmir(32, { parentId: id(31) }),
          inGebze(33),
        ],
        role: 'member',
      });
      await choose(at, 31, 32, 33);
      await press(at, 'Delete');
      await settle();
      expect(at.deleted).toEqual([{ itemIds: [id(32), id(33)] }]);
      expect(at.view.getByText('2 items moved to the trash')).toBeDefined();
      expect(at.view.getByText(wholeLine(/^Not deleted: IZM-31\. /u))).toBeDefined();
      expect(at.chosen()).toEqual([31]);
    },
  );

  scene('somebody else’s sub-item goes with the own item above it, and is not named', async () => {
    const at = await visit({
      items: [inIzmir(34), inIzmir(35, { parentId: id(34), createdBy: IDS.alice }), inGebze(36)],
      role: 'member',
    });
    await choose(at, 34, 35, 36);
    await press(at, 'Delete');
    await settle();
    expect(at.deleted).toEqual([{ itemIds: [id(34), id(36)] }]);
    expect(at.view.queryByText(/Not deleted/u)).toBeNull();
  });

  scene('a delete the server refuses is named with why, and the other is gone', async () => {
    const at = await visit({
      items: FOUR,
      refuse: (itemId) => (itemId === id(3) ? new ApiError(403, 'FORBIDDEN', 'no') : null),
    });
    await choose(at, 1, 3);
    await press(at, 'Delete');
    await settle();
    expect(at.rows()).toEqual([2, 3, 4]);
    expect(at.view.getByText(wholeLine(/^Not deleted: “Madde 3”\. /u))).toBeDefined();
    expect(at.chosen()).toEqual([3]);
  });

  scene('a delete refused in a project not read yet is named by its title', async () => {
    const at = await visit({
      items: [inIzmir(1), inGebze(2)],
      unread: true,
      refuse: (itemId) => (itemId === id(2) ? new ApiError(403, 'FORBIDDEN', 'no') : null),
    });
    await choose(at, 1, 2);
    await press(at, 'Delete');
    await settle();
    expect(at.view.getByText(wholeLine(/^Not deleted: “Madde 2”\. /u))).toBeDefined();
    expect(at.chosen()).toEqual([2]);
  });

  scene('a member deletes their own; another’s is named with why and never asked for', async () => {
    const at = await visit({
      items: [
        inIzmir(1),
        inGebze(2, { createdBy: IDS.alice }),
        inNone(3, { title: 'Madde 3' }),
        inIzmir(4),
      ],
      role: 'member',
    });
    await choose(at, 1, 2, 3);
    await press(at, 'Delete');
    await settle();
    expect(at.deleted).toEqual([{ itemIds: [id(1), id(3)] }]);
    expect(at.rows()).toEqual([2, 4]);
    expect(at.view.getByText('2 items moved to the trash')).toBeDefined();
    expect(
      at.view.getByText(
        wholeLine(
          'Not deleted: GBZ-2. Only the person who made an item, an owner or an admin can delete it.',
        ),
      ),
    ).toBeDefined();
    expect(at.chosen()).toEqual([2]);
    expect(action(at, 'Delete').getAttribute('aria-disabled')).toBe('true');
    expect(action(at, 'Priority').getAttribute('aria-disabled')).toBeNull();
    await undo(at);
    expect(at.rows()).toEqual([1, 2, 3, 4]);
  });

  scene(
    'the panel open on a deleted item closes, and the focus goes to the row that takes its place',
    async () => {
      const at = await visit({ items: FOUR, path: `&item=${id(2)}` });
      await choose(at, 2);
      await press(at, 'Delete');
      await settle();
      expect(at.here()).not.toContain('item=');
      await waitFor(() => {
        expectFocusOn(at.row(3));
      });
    },
  );
});

scene('says all of it in Turkish', async () => {
  const at = await visit({
    items: [inIzmir(1), inOld(5)],
    locale: 'tr',
    pageSize: 1,
  });
  await settle();
  expect(at.rows()).toEqual([1, 5]);
  fireEvent.click(within(at.main()).getByRole('checkbox', { name: 'Gösterilen tüm işleri seç' }));
  await settle();
  await pick(at, 'Öncelik', 'Yüksek');
  expect(at.view.getByText(wholeLine('Değişmeyenler: ESK-5 (projesi arşivde)'))).toBeDefined();
  expect(
    within(bar(at)).getByRole('button', { name: 'Bitti yap' }).getAttribute('aria-disabled'),
  ).toBe('true');
});
