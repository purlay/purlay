/**
 * What a screen reader hears when the row or the card in focus goes (#1861, D-417): somebody else's act is said politely, once,
 * by the item's key and what became of it; one's own, which says itself, is not said again, and neither is a row that went while
 * the focus was elsewhere.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { SnapshotItem } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  clearToasts,
  DONE,
  id,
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

const KIRA = 'Kira sözleşmesi';
const TADILAT = 'Tadilat firması seçimi';
const RAF = 'Raf montajı';

type Change = (items: readonly SnapshotItem[]) => readonly SnapshotItem[];
const without =
  (gone: string): Change =>
  (items) =>
    items.filter((each) => each.id !== gone);
/** Finished by a colleague: a new time, and them as its last writer. */
const finished =
  (done: string): Change =>
  (items) =>
    items.map((each) =>
      each.id === done
        ? {
            ...each,
            state: 'done',
            statusId: DONE,
            updatedAt: '2026-11-30T12:00:00.000Z',
            updatedBy: IDS.alice,
          }
        : each,
    );

/** What the page's polite lines say, a toast's words among them. */
const spoken = (): string =>
  [...document.querySelectorAll('[role="status"], [aria-live="polite"]')]
    .map((line) => line.textContent)
    .join(' | ');
const times = (words: string): number => spoken().split(words).length - 1;
/** Whatever is said of an item that went by itself. */
const WENT = /IZM-\d+ (was removed|no longer matches|is no longer)/;

const focus = (at: HTMLElement): void => {
  act(() => {
    at.focus();
  });
};
const card = (world: World, name: RegExp): HTMLElement =>
  world.view.getByRole('listitem', { name });

describe('the row in focus, taken away by someone else', () => {
  test('deleted: said once, by its key, the focus on the next row', async () => {
    const world = await open();
    focus(rowOf(world, KIRA));
    await world.elsewhere(without(id(3)));
    expectFocusOn(rowOf(world, TADILAT));
    expect(times('IZM-3 was removed')).toBe(1);
    await leave(world);
  });

  test('in Turkish', async () => {
    const world = await open({ locale: 'tr' });
    focus(rowOf(world, KIRA));
    await world.elsewhere(without(id(3)));
    expect(times('IZM-3 kaldırıldı')).toBe(1);
    await leave(world);
  });

  test('deleted a while after a change of one’s own to it: said all the same', async () => {
    const world = await open();
    focus(rowOf(world, KIRA));
    await person().keyboard('i');
    await settle();
    await world.elsewhere(without(id(3)));
    expect(times('IZM-3 was removed')).toBe(1);
    await leave(world);
  });

  test('deleted while the focus is on another row: nothing is said, and the focus stays', async () => {
    const world = await open();
    focus(rowOf(world, RAF));
    await world.elsewhere(without(id(3)));
    expectFocusOn(rowOf(world, RAF));
    expect(spoken()).not.toMatch(WENT);
    await leave(world);
  });

  test('a card on the Board, deleted, and one finished with the finished hidden', async () => {
    const world = await open({ path: '?view=board&done=hide' });
    focus(card(world, /Raf montajı/));
    await world.elsewhere(finished(id(6)));
    expectFocusOn(card(world, /Açılış daveti/));
    expect(times('IZM-6 no longer matches the filters')).toBe(1);
    focus(card(world, /Tadilat firması/));
    await world.elsewhere(without(id(4)));
    expect(times('IZM-4 was removed')).toBe(1);
    await leave(world);
  });

  test('a card moved into a column the Board hides', async () => {
    const world = await open({ path: `?view=board&lanes=${DONE}` });
    focus(card(world, /Raf montajı/));
    await world.elsewhere(finished(id(6)));
    expect(times('IZM-6 is no longer in this view')).toBe(1);
    await leave(world);
  });

  test('a row of the Timeline', async () => {
    await import('../views/timeline-view');
    const world = await open({ path: '?view=timeline' });
    focus(world.view.getByRole('row', { name: /^IZM-3 / }));
    await world.elsewhere(without(id(3)));
    expectFocusOn(world.view.getByRole('row', { name: /^IZM-4 / }));
    expect(times('IZM-3 was removed')).toBe(1);
    await leave(world);
  });
});

/** The page's heading, which stands over the view and over what is drawn in its place. */
const heading = (world: World): HTMLElement => world.view.getByRole('heading', { level: 1 });

describe('the row in focus, the last of its view (#2992)', () => {
  test.each([
    ['the List', '', (world: World): HTMLElement => rowOf(world, KIRA)],
    ['the Board', '?view=board', (world: World): HTMLElement => card(world, /Kira sözleşmesi/)],
    [
      'the Timeline',
      '?view=timeline',
      (world: World): HTMLElement => world.view.getByRole('row', { name: /^IZM-3 / }),
    ],
  ] as const)(
    '%s: the project empty now, it is said once and the heading has the focus',
    async (_, path, at) => {
      await import('../views/timeline-view');
      const world = await open({ path });
      await world.elsewhere((items) => items.filter((each) => each.id === id(3)));
      focus(at(world));
      await world.elsewhere(() => []);
      expect(world.view.queryByRole('grid')).toBeNull();
      expectFocusOn(heading(world));
      expect(times('IZM-3 was removed')).toBe(1);
      await leave(world);
    },
  );

  test('finished by someone else with the finished hidden: nothing is left to find, and it says so', async () => {
    const world = await open({ path: '?view=board&done=hide' });
    await world.elsewhere((items) => items.filter((each) => each.id === id(6)));
    focus(card(world, /Raf montajı/));
    await world.elsewhere(finished(id(6)));
    expect(world.view.queryByRole('listitem', { name: /Raf montajı/ })).toBeNull();
    expectFocusOn(heading(world));
    expect(times('IZM-6 no longer matches the filters')).toBe(1);
    await leave(world);
  });

  test('deleted by the person, it says itself; the focus is on the heading', async () => {
    const world = await open();
    await world.elsewhere((items) => items.filter((each) => each.id === id(3)));
    focus(rowOf(world, KIRA));
    await person().keyboard('{Shift>}{F10}{/Shift}');
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete' }));
    await settle();
    await world.elsewhere(without(id(3)));
    expectFocusOn(heading(world));
    expect(spoken()).not.toMatch(WENT);
    await leave(world);
  });

  test('the view left by Back for another takes nothing away: nothing is said, and the heading takes no focus', async () => {
    const world = await open();
    await person().click(world.view.getByRole('link', { name: 'Board' }));
    await settle();
    focus(card(world, /Kira sözleşmesi/));
    act(() => {
      world.view.world.history.back();
    });
    await settle();
    expect(rowOf(world, KIRA)).toBeDefined();
    expect(spoken()).not.toMatch(WENT);
    expect(document.activeElement?.tagName).not.toBe('H1');
    await leave(world);
  });
});

describe('the row in focus, taken away by the person', () => {
  test('its Delete says itself, whether the server answers first or the items are read again before', async () => {
    const answer = Promise.withResolvers<null>();
    const world = await open({ over: { deleteWorkItem: () => answer.promise } });
    focus(rowOf(world, KIRA));
    await person().keyboard('{Shift>}{F10}{/Shift}');
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete' }));
    await world.elsewhere(without(id(3)));
    expectFocusOn(rowOf(world, TADILAT));
    answer.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone.'));
    await settle();
    expect(spoken()).not.toMatch(WENT);
    await leave(world);
  });

  test('deleted and put back by its Undo, then deleted by someone else: that one is said', async () => {
    const world = await open();
    focus(rowOf(world, KIRA));
    await person().keyboard('{Shift>}{F10}{/Shift}');
    await person().click(await world.view.findByRole('menuitem', { name: 'Delete' }));
    await settle();
    expectFocusOn(rowOf(world, TADILAT));
    expect(spoken()).not.toMatch(WENT);
    await person().click(world.view.getByRole('button', { name: 'Undo' }));
    await settle();
    focus(rowOf(world, KIRA));
    await world.elsewhere(without(id(3)));
    expect(times('IZM-3 was removed')).toBe(1);
    await leave(world);
  });

  test('a change refused as the item is gone has said so: not said twice', async () => {
    const world = await open({
      over: {
        updateWorkItem: () => Promise.reject(new ApiError(404, 'WORK_ITEM_NOT_FOUND', 'Gone.')),
      },
    });
    focus(rowOf(world, KIRA));
    await person().keyboard('i');
    await settle();
    await world.elsewhere(without(id(3)));
    expect(spoken()).not.toMatch(WENT);
    await leave(world);
  });

  test('a card finished by its number, the finished hidden, is said as the move it is', async () => {
    const world = await open({ path: '?view=board&done=hide' });
    focus(card(world, /Raf montajı/));
    await person().keyboard('3');
    await settle();
    expect(world.updated.at(-1)).toMatchObject({ itemId: id(6), request: { status: DONE } });
    expect(spoken()).toContain('Moved IZM-6 to Done');
    expect(spoken()).not.toMatch(WENT);
    await leave(world);
  });
});
