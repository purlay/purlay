/**
 * Choosing List rows on a phone (D-413, #1705): a held row is chosen, then a tap chooses another or lets it go, and the bar is
 * the sheet My work's is. At rest the box's column is not drawn (D-383) but stays for a screen reader; a short press still
 * opens the item, a drift is a scroll, a mouse's other buttons never hold, and a press on the row's own control is the control's.
 */
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  clearToasts,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { HOLD_MS } from './row-hold';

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
      await press(world, KIRA, HOLD_MS);
      expect(chosenCount(world)).toBe('1 selected');
      expect(world.here()).toBe(before);
      expect(box(world, KIRA).getAttribute('aria-checked')).toBe('true');
      const list = rowsBox(world);
      expect(list.hasAttribute('data-choosing')).toBe(true);
      // The list ends above the sheet while it is up.
      expect(list.style.marginBottom).toContain('var(--size-touch)');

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
          jest.advanceTimersByTime(HOLD_MS);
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

  test('a short press opens the item, and a finger that drifts is a scroll that chooses nothing', async () => {
    await onPhone(async () => {
      const world = await open();
      const before = world.here();
      const target = within(rowOf(world, KIRA)).getByTitle(KIRA);
      jest.useFakeTimers();
      fireEvent.pointerDown(target, { pointerType: 'touch', clientX: 20, clientY: 20 });
      fireEvent.pointerMove(target, { pointerType: 'touch', clientX: 20, clientY: 60 });
      act(() => {
        jest.advanceTimersByTime(HOLD_MS);
      });
      fireEvent.pointerCancel(target, { pointerType: 'touch' });
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBeNull();

      await press(world, KIRA, HOLD_MS - 100);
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
        jest.advanceTimersByTime(HOLD_MS);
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
        jest.advanceTimersByTime(HOLD_MS);
      });
      fireEvent.pointerUp(target, { pointerType: 'mouse' });
      fireEvent.click(target);
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBe('1 selected');
      await leave(world);
    });
    const desk = await open();
    await press(desk, KIRA, HOLD_MS);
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
        jest.advanceTimersByTime(HOLD_MS);
      });
      // Nothing held: the browser's own menu is left alone.
      expect(fireEvent.contextMenu(target)).toBe(true);
      const pill = within(rowOf(world, KIRA)).getAllByRole('button').at(-1);
      if (pill === undefined) throw new Error('the row has no button');
      fireEvent.pointerDown(pill, { pointerType: 'touch' });
      act(() => {
        jest.advanceTimersByTime(HOLD_MS);
      });
      jest.useRealTimers();
      await settle();
      expect(chosenCount(world)).toBeNull();
      await leave(world);

      const guest = await open({ guest: true });
      await press(guest, KIRA, HOLD_MS);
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
    expect(rowsBox(world).style.marginBottom).toBe('');
    await leave(world);
  });
});
