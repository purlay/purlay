/**
 * Choosing List rows on a phone (D-415, #1705): a held row is chosen, then a tap chooses another or lets it go, and the bar is
 * the sheet My work's is. At rest the box's column is not drawn (D-383) but stays for a screen reader; a short press still
 * opens the item, a drift is a scroll, a mouse's other buttons never hold, and a press on the row's own control is the control's.
 */
import { afterEach, describe, expect, jest, test } from 'bun:test';
import type { SnapshotItem } from '@purlay/types';
import { act, fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  ITEMS,
  blocksLink,
  clearToasts,
  id,
  leave,
  must,
  open,
  PROJECT_ID,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { LONG_PRESS_MS } from '../../../ui/long-press';

installDom();
tallViewports();

afterEach(async () => {
  jest.useRealTimers();
  await clearToasts();
});

/** Runs `body` on a phone's width: the List's width query (`max-width`) matches, a wider one does not. */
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

/** Longer than any timer a mounted screen sets. */
const AN_HOUR_MS = 60 * 60 * 1_000;
const KIRA = 'Kira sözleşmesi';
const RAF = 'Raf montajı';

const box = (world: World, title: string): HTMLElement =>
  within(rowOf(world, title)).getByRole('checkbox', { name: `Select ${title}` });

const chosenCount = (world: World): string | null =>
  world.view.queryByRole('toolbar', { name: 'Selected items' })?.querySelector('span')
    ?.textContent ?? null;

/** The element the List's rows sit in: it carries `data-choosing` while rows are chosen. */
const rowsBox = (world: World): HTMLElement => {
  const found = rowOf(world, KIRA).closest<HTMLElement>('[data-choosing]');
  return found ?? world.main();
};

/** A finger pressed on a row's title for `ms`, then lifted, and the click the browser sends after it. */
const press = async (world: World, title: string, ms: number): Promise<void> => {
  const target = within(rowOf(world, title)).getByTitle(title);
  jest.useFakeTimers();
  fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
  act(() => {
    jest.advanceTimersByTime(ms);
  });
  fireEvent.pointerUp(target, { pointerType: 'touch' });
  fireEvent.click(target);
  // The task a moved focus asks for runs on the page's clock: left waiting, it stops the real clock's next timer (as below).
  act(() => {
    jest.advanceTimersByTime(1);
  });
  jest.useRealTimers();
  await settle();
};

describe('choosing List rows on a phone', () => {
  test('at rest the box is out of the flow and unseen, yet named for a screen reader', async () => {
    await onPhone(async () => {
      const world = await open();
      const cell = box(world, KIRA).parentElement;
      expect(cell?.className).toContain('max-phone:absolute');
      expect(cell?.className).toContain('max-phone:opacity-0');
      expect(cell?.className).toContain('max-phone:[[data-choosing]_&]:opacity-100');
      expect(rowOf(world, KIRA).querySelector('[data-choosing]')).toBeNull();
      expect(world.main().querySelector('[data-choosing]')).toBeNull();
      await leave(world);
    });
  });

  test('a held row is chosen without opening; a tap then chooses another, again lets it go; Clear ends it', async () => {
    await onPhone(async () => {
      const world = await open();
      const before = world.here();
      await press(world, KIRA, LONG_PRESS_MS);
      expect(chosenCount(world)).toBe('1 selected');
      expect(world.here()).toBe(before);
      expect(box(world, KIRA).getAttribute('aria-checked')).toBe('true');
      const list = rowsBox(world);
      expect(list.hasAttribute('data-choosing')).toBe(true);
      // The List's frame ends above the sheet while it is up.
      expect(list.parentElement?.style.marginBottom).toContain('var(--size-touch)');

      fireEvent.click(rowOf(world, RAF));
      await settle();
      expect(chosenCount(world)).toBe('2 selected');
      expect(world.here()).toBe(before);
      fireEvent.click(rowOf(world, RAF));
      await settle();
      expect(chosenCount(world)).toBe('1 selected');

      await person().click(world.view.getByRole('button', { name: 'Clear selection' }));
      await settle();
      expect(chosenCount(world)).toBeNull();
      expect(world.main().querySelector('[data-choosing]')).toBeNull();
      // Nothing chosen: a tap opens the item again.
      fireEvent.click(rowOf(world, RAF));
      await settle();
      expect(world.here()).not.toBe(before);
      await leave(world);
    });
  });

  test('what the sheet has no room for is in its “⋯”: Priority, Due date, Estimate, Move and Delete', async () => {
    await onPhone(async () => {
      const world = await open({ items: ITEMS });
      await press(world, KIRA, LONG_PRESS_MS);
      const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
      const named = within(bar)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent);
      expect(named).toEqual(['Status', 'Assignee', 'More', 'Clear selection']);
      await person().click(within(bar).getByRole('button', { name: 'More' }));
      const menu = await world.view.findByRole('menu', { name: 'More' });
      expect(
        within(menu)
          .getAllByRole('menuitem')
          .map((entry) => entry.textContent),
      ).toEqual(['Priority', 'Due date', 'Estimate', 'Move', 'Delete']);
      await person().click(within(menu).getByRole('menuitem', { name: 'Delete' }));
      await settle();
      expect(world.deleted).toEqual([id(3)]);
      await leave(world);
    });
  });

  test('a hold the browser ends with no click (a lift or a cancel) does not swallow the next tap', async () => {
    await onPhone(async () => {
      const world = await open();
      const tap = async (title: string): Promise<void> => {
        const target = within(rowOf(world, title)).getByTitle(title);
        fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
        fireEvent.pointerUp(target, { pointerType: 'touch' });
        fireEvent.click(target);
        await settle();
      };
      for (const end of ['lift', 'cancel'] as const) {
        const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
        jest.useFakeTimers();
        fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
        act(() => {
          jest.advanceTimersByTime(LONG_PRESS_MS);
        });
        // A phone often sends no click after a long press, and none after a hold that turned into a scroll.
        if (end === 'lift') fireEvent.pointerUp(target, { pointerType: 'touch' });
        else fireEvent.pointerCancel(target, { pointerType: 'touch' });
        jest.useRealTimers();
        await settle();
        expect(chosenCount(world)).toBe('1 selected');
        await tap(RAF);
        expect(chosenCount(world)).toBe('2 selected');
        await person().click(world.view.getByRole('button', { name: 'Clear selection' }));
        await settle();
      }
      await leave(world);
    });
  });

  test('a press held on the menu a row opened (its Status, portalled out of the row) is the menu’s, not the row’s hold', async () => {
    await onPhone(async () => {
      const world = await open();
      await person().click(within(rowOf(world, KIRA)).getByRole('button', { name: /^Status/ }));
      await settle();
      const choice = world.view.getAllByRole('menuitemradio')[0];
      if (choice === undefined) throw new Error('the Status menu has no choice');
      // The choice is outside the row on the page, yet React hands its press to the row.
      expect(rowOf(world, KIRA).contains(choice)).toBe(false);
      jest.useFakeTimers();
      fireEvent.pointerDown(choice, { pointerType: 'touch', clientX: 20, clientY: 20 });
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBeNull();
      await leave(world);
    });
  });

  test('a hold in flight is dropped when the window loses the focus or the page is hidden', async () => {
    await onPhone(async () => {
      const world = await open();
      const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
      const hidden = Object.getOwnPropertyDescriptor(document, 'visibilityState');
      jest.useFakeTimers();
      fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
      fireEvent.blur(window);
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
      Object.defineProperty(document, 'visibilityState', {
        configurable: true,
        get: () => 'hidden',
      });
      fireEvent(document, new Event('visibilitychange'));
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      if (hidden === undefined) Reflect.deleteProperty(document, 'visibilityState');
      else Object.defineProperty(document, 'visibilityState', hidden);
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBeNull();
      await leave(world);
    });
  });

  test('a row whose item leaves the List under the finger is not chosen half a second later, nor when it comes back', async () => {
    await onPhone(async () => {
      const world = await open();
      const { client } = world.view.world;
      const found = client
        .getQueriesData<{ readonly items: readonly SnapshotItem[] }>({
          predicate: (query) => JSON.stringify(query.queryKey).includes(PROJECT_ID),
        })
        .find(([, data]) => Array.isArray(data?.items));
      if (found?.[1] === undefined) throw new Error('the project has no snapshot');
      const [key, snapshot] = found;
      const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
      jest.useFakeTimers();
      fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
      // Someone else moves the item out of the project while the finger is down.
      act(() => {
        client.setQueryData(key, {
          ...snapshot,
          items: snapshot.items.filter((each) => each.title !== KIRA),
        });
        // The cache tells its readers on the next tick.
        jest.advanceTimersByTime(1);
      });
      expect(world.view.queryByTitle(KIRA)).toBeNull();
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      act(() => {
        client.setQueryData(key, snapshot);
        jest.advanceTimersByTime(1);
      });
      // Every timer set on the page's clock runs before the real clock is back, the far ones too: one left waiting stops the
      // real clock's next timer of no delay from ever running.
      act(() => {
        jest.advanceTimersByTime(AN_HOUR_MS);
      });
      jest.useRealTimers();
      await settle();
      expect(world.view.queryByTitle(KIRA)).not.toBeNull();
      expect(chosenCount(world)).toBeNull();
      await leave(world);
    });
  });

  test('a short press opens the item, and a finger that drifts is a scroll that chooses nothing', async () => {
    await onPhone(async () => {
      const world = await open();
      const before = world.here();
      const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
      jest.useFakeTimers();
      fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
      fireEvent.pointerMove(target, { pointerType: 'touch', clientX: 20, clientY: 60 });
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      fireEvent.pointerCancel(target, { pointerType: 'touch' });
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBeNull();

      await press(world, KIRA, LONG_PRESS_MS - 100);
      expect(chosenCount(world)).toBeNull();
      expect(world.here()).not.toBe(before);
      await leave(world);
    });
  });

  test('a small drift still holds; a phone’s own menu is not drawn over a hold', async () => {
    await onPhone(async () => {
      const world = await open();
      const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
      jest.useFakeTimers();
      fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
      fireEvent.pointerMove(target, { pointerType: 'touch', clientX: 24, clientY: 23 });
      // Android's long press asks for its menu while the finger is down.
      expect(fireEvent.contextMenu(target)).toBe(false);
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      expect(fireEvent.contextMenu(target)).toBe(false);
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBe('1 selected');
      await leave(world);
    });
  });

  test('a mouse’s main button holds as a finger does at a phone’s width; at a desk nothing holds', async () => {
    await onPhone(async () => {
      const world = await open();
      const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
      jest.useFakeTimers();
      fireEvent.pointerDown(target, { pointerType: 'mouse', button: 0 });
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      fireEvent.pointerUp(target, { pointerType: 'mouse' });
      fireEvent.click(target);
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBe('1 selected');
      await leave(world);
    });
    const desk = await open();
    await press(desk, KIRA, LONG_PRESS_MS);
    expect(chosenCount(desk)).toBeNull();
    await leave(desk);
  });

  test('another mouse button never holds, a press on the row’s own control is the control’s, and a guest chooses nothing', async () => {
    await onPhone(async () => {
      const world = await open();
      const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
      jest.useFakeTimers();
      fireEvent.pointerDown(target, { pointerType: 'mouse', button: 2 });
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      const pill = within(rowOf(world, KIRA)).getAllByRole('button').at(-1);
      if (pill === undefined) throw new Error('the row has no button');
      fireEvent.pointerDown(pill, { pointerType: 'touch' });
      act(() => {
        jest.advanceTimersByTime(LONG_PRESS_MS);
      });
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBeNull();
      // Nothing held: a right click is the item's own menu (D-417), never a hold.
      fireEvent.pointerDown(target, { pointerType: 'mouse', button: 2 });
      expect(fireEvent.contextMenu(target, { clientX: 20, clientY: 20 })).toBe(false);
      fireEvent.keyDown(await world.view.findByRole('menu', { name: /^More for / }), {
        key: 'Escape',
      });
      await settle();
      expect(chosenCount(world)).toBeNull();
      await leave(world);

      const guest = await open({ guest: true });
      await press(guest, KIRA, LONG_PRESS_MS);
      expect(chosenCount(guest)).toBeNull();
      expect(guest.main().querySelector('[data-choosing]')).toBeNull();
      await leave(guest);
    });
  });

  test('at a desk a tap opens the item even while rows are chosen', async () => {
    const world = await open();
    const before = world.here();
    await person().click(box(world, KIRA));
    await settle();
    expect(chosenCount(world)).toBe('1 selected');
    fireEvent.click(rowOf(world, RAF));
    await settle();
    expect(chosenCount(world)).toBe('1 selected');
    expect(world.here()).not.toBe(before);
    expect(rowsBox(world).parentElement?.style.marginBottom).toBe('');
    await leave(world);
  });
});

describe('a phone’s card (D-458)', () => {
  const TADILAT = 'Tadilat firması seçimi';

  test('where no row opens the List is not marked nested; the line under the title says status, day, face, priority and the first label', async () => {
    await onPhone(async () => {
      // The fixture's one item under an item taken out: no row of this List opens.
      const items = ITEMS.filter((each) => each.parentId !== id(4)).map((each) =>
        each.title === TADILAT ? { ...each, priority: 'high' as const, labelRefs: [0, 1] } : each,
      );
      const labels = [
        { id: id(700), name: 'Tadilat', tone: 'amber' as const },
        { id: id(701), name: 'Hukuk', tone: 'blue' as const },
      ];
      const world = await open({
        path: '?cols=status,assignee,due,priority,labels',
        items,
        over: {
          projectSnapshot: () => Promise.resolve({ projectId: PROJECT_ID, items, labels }),
        },
      });
      expect(rowsBox(world).hasAttribute('data-nested')).toBe(false);
      const row = rowOf(world, TADILAT);
      const title = within(row).getByTitle(TADILAT);
      // 15/20 on its line, two lines at most; one in a windowed List.
      expect(title.parentElement?.className).toContain('max-phone:text-row-phone');
      // One edge 16 in; where a row opens, past the chevron's 44 px press, so the pill below never covers it.
      const column = title.parentElement?.parentElement?.className;
      expect(column).toContain('max-phone:ml-3');
      expect(column).toContain('max-phone:[[data-nested]_&]:ml-4');
      expect(title.className).toContain('max-phone:line-clamp-2');
      expect(title.className).toContain('max-phone:[[data-windowed]_&]:line-clamp-1');
      const line = within(row).getByRole('button', { name: /^Status of / }).parentElement;
      // The first label alone, last: the one the line cuts short where it runs out of room.
      // A count of a thousand days and more is written with its comma.
      expect(line?.textContent).toMatch(/^In progressNov 25, [\d,]+ days? overdueHighTadilat$/);
      // Crowded, the priority keeps its mark and drops its word whole, never cut to a letter: the word wraps under the mark
      // in a one-line box that hides it, and stays in the row's text for a screen reader.
      const priority = must(line?.querySelector('[data-priority]'));
      expect(priority.textContent).toBe('High');
      expect(line?.className).toContain('*:data-priority:flex-wrap');
      expect(line?.className).toContain('*:data-priority:h-5');
      expect(line?.className).toContain('*:data-priority:gap-y-5');
      expect(line?.className).toContain('*:data-priority:overflow-hidden');
      expect(line?.className).toContain('*:data-priority:min-w-4');
      // The face keeps the assignee's name for a screen reader.
      expect(within(must(line)).getByRole('img').getAttribute('aria-label')).not.toBe('');
      await leave(world);
    });
  });

  test('Blocked’s and Blocks’ words stay on the line, after the status', async () => {
    await onPhone(async () => {
      const world = await open({ links: [blocksLink(1, id(4), id(6))] });
      const lineOf = (title: string): string | null | undefined =>
        within(rowOf(world, title)).getByRole('button', { name: /^Status of / }).parentElement
          ?.textContent;
      expect(lineOf(TADILAT)).toMatch(/^In progressBlocks1/);
      expect(lineOf('Raf montajı')).toMatch(/^To doBlocked/);
      await leave(world);
    });
  });

  test('the status hidden by the view leaves the line without its pill', async () => {
    await onPhone(async () => {
      const world = await open({ path: '?cols=assignee,due,priority' });
      expect(
        within(rowOf(world, TADILAT)).queryByRole('button', { name: /^Status of / }),
      ).toBeNull();
      await leave(world);
    });
  });
});
