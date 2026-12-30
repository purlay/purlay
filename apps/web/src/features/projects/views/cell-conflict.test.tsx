/**
 * Another person's write of the field a List cell saves (spec §7.4, #2006), by the keys alone: the dialog under the cell, Keep
 * theirs focused and Escape keeping theirs, Use mine sent again against their write; a person who moved on is told on the
 * row's line, the focus left where it is; a choice the item already holds is saved; the person's own last write is asked about and names nobody;
 * and Try again reads the item first, so a save whose answer was lost is said as saved, once.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { useState } from 'react';
import type { ProjectSnapshot, SnapshotItem, WorkItem } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { renderApp } from '../../../testing/render';
import { NoteLine, type ConflictEnd } from './cell-conflict';
import type { ConflictWords } from './project-views';
import { projectSnapshotKey } from '../project-store';
import { IDS } from '../../../testing/fixtures';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  DOING,
  ITEMS,
  PROJECT_ID,
  clearToasts,
  id,
  leave,
  must,
  open,
  recordOf,
  rowOf,
  settle,
  tallViewports,
} from '../testing/project-world';

installDom();
tallViewports();

beforeEach(() => {
  localStorage.removeItem(`purlay.projects.expanded.${PROJECT_ID}`);
});

afterEach(async () => {
  await clearToasts();
});

const EVERY_FIELD = '?cols=status,assignee,start,due,priority,estimate';
const RAF = must(ITEMS.find((each) => each.id === id(6)));
const STALE = new ApiError(409, 'WORK_ITEM_CHANGED', 'changed');
const THEIR_TIME = '2026-12-01T08:30:00.000Z';
/** Raf montajı as Ayşe left it: Urgent. */
const theirs = (over: Partial<SnapshotItem> = {}): WorkItem =>
  recordOf({ ...RAF, priority: 'urgent', updatedAt: THEIR_TIME, updatedBy: IDS.alice, ...over });

const cellOf = (row: HTMLElement, column: string): HTMLElement =>
  must(row.querySelector<HTMLElement>(`[data-cell="${column}"]`));
const focused = (): HTMLElement | null =>
  document.activeElement instanceof HTMLElement ? document.activeElement : null;
const press = async (keys: string): Promise<void> => {
  await person().keyboard(keys);
  await settle();
};
const ontoCell = async (row: HTMLElement, column: string): Promise<void> => {
  act(() => {
    row.focus();
  });
  for (let step = 0; step < 8 && focused()?.getAttribute('data-cell') !== column; step += 1)
    await press('{ArrowRight}');
  expect(focused()?.getAttribute('data-cell')).toBe(column);
};
const dialog = (): HTMLElement | null => document.querySelector('[role="alertdialog"]');
/** The item whose row has the focus, on the row itself or on one of its cells. */
const rowWithFocus = (): string | null =>
  focused()?.closest('[data-item-id]')?.getAttribute('data-item-id') ?? null;
/** An element's name or description, from the element its `aria-*` names. */
const said = (element: HTMLElement, by: 'aria-labelledby' | 'aria-describedby'): string =>
  document.getElementById(element.getAttribute(by) ?? '')?.textContent ?? '';
/** Chooses Low in Raf montajı's priority cell, as a person does: onto the cell, Enter, 4. */
const chooseLow = async (row: HTMLElement): Promise<void> => {
  await ontoCell(row, 'priority');
  await press('{Enter}');
  await press('4');
};

describe('a choice another person’s write of the same field refused, the person still on the cell', () => {
  test('the dialog under it says who chose what, Keep theirs has the focus, and Escape keeps theirs and gives the cell back', async () => {
    let sends = 0;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: { workItem: () => Promise.resolve(theirs()) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    const shown = must(dialog());
    expect(said(shown, 'aria-labelledby')).toBe(
      'Ayşe Yılmaz changed the priority to Urgent while you were editing.',
    );
    // A full-width line under the row, its name and the values marked; Keep theirs a ghost, Use mine a secondary (#2025).
    expect(shown.closest('[data-note-line]')).not.toBeNull();
    expect([...shown.querySelectorAll('b')].map((mark) => mark.textContent)).toEqual([
      'Ayşe Yılmaz',
      'Urgent',
      'Low',
    ]);
    expect(within(shown).queryByRole('button', { name: 'Close' })).toBeNull();
    expect(said(shown, 'aria-describedby')).toBe('Your change to Low wasn’t saved.');
    expect(focused()?.textContent).toBe('Keep theirs');
    // Its line's row holds the List's one stop while it asks, so the row with the focus stays drawn wherever the List scrolls.
    expect(shown.closest('[role="row"]')?.getAttribute('tabindex')).toBe('0');
    expect(cellOf(rowOf(world, 'Raf montajı'), 'priority').getAttribute('tabindex')).not.toBe('0');
    // The cell shows their value meanwhile, and nothing says it as saved.
    expect(
      within(cellOf(rowOf(world, 'Raf montajı'), 'priority')).getByText('Urgent'),
    ).toBeDefined();
    expect(world.view.queryByText('Priority of IZM-6 set to Low')).toBeNull();
    // One announcement: the dialog's name, not a toast or a line as well.
    expect(document.querySelector('[role="alert"]')).toBeNull();
    await press('{Escape}');
    expect(dialog()).toBeNull();
    expect(world.updated).toHaveLength(1);
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'priority'));
    expect(
      within(cellOf(rowOf(world, 'Raf montajı'), 'priority')).getByText('Urgent'),
    ).toBeDefined();
    await leave(world);
  });

  test('the List’s stop moves to the asking line in a commit of its own, after the dialog’s frame, not nested in it (D-458)', async () => {
    let sends = 0;
    // The phase of each commit whose asking line holds the List's one stop.
    const stopHeldIn: string[] = [];
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: { workItem: () => Promise.resolve(theirs()) },
      onCommit: (_id, phase) => {
        const line = dialog()?.closest('[role="row"]');
        if (line?.getAttribute('tabindex') === '0') stopHeldIn.push(phase);
      },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    expect(focused()?.textContent).toBe('Keep theirs');
    expect(must(dialog()).closest('[role="row"]')?.getAttribute('tabindex')).toBe('0');
    // A nested update is React drawing the List again inside the commit that drew the dialog, before the browser may paint
    // it: the frame the conflict dialog's budget holds. The stop is a transition, drawn after that frame.
    expect(stopHeldIn[0]).toBe('update');
    await leave(world);
  });

  test('Keep theirs pressed keeps theirs and gives the cell back; a press elsewhere keeps theirs and leaves the focus there', async () => {
    // Each send meets a newer write of theirs: Urgent, High, then Medium, each choice of Low asked about.
    let reads = 0;
    const writes = [
      theirs(),
      theirs({ priority: 'high', updatedAt: '2026-12-01T08:40:00.000Z' }),
      theirs({ priority: 'medium', updatedAt: '2026-12-01T08:50:00.000Z' }),
    ];
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => STALE,
      over: { workItem: () => Promise.resolve(must(writes[Math.min(reads++, 2)])) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    await press('{Enter}');
    expect(dialog()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'priority'));
    expect(world.updated).toHaveLength(1);

    await press('{Enter}');
    await press('4');
    expect(dialog()).not.toBeNull();
    await person().pointer({ keys: '[MouseLeft]', target: document.body });
    await settle();
    expect(dialog()).toBeNull();
    expect(focused()).not.toBe(cellOf(rowOf(world, 'Raf montajı'), 'priority'));
    expect(world.updated).toHaveLength(2);
    expect(within(cellOf(rowOf(world, 'Raf montajı'), 'priority')).getByText('High')).toBeDefined();

    // The focus taken elsewhere (by a shortcut, a screen reader's move) is an answer too: theirs stays, the focus where it went.
    await ontoCell(rowOf(world, 'Raf montajı'), 'priority');
    await press('{Enter}');
    await press('4');
    expect(dialog()).not.toBeNull();
    const elsewhere = rowOf(world, 'Kira sözleşmesi');
    act(() => {
      elsewhere.focus();
    });
    await settle();
    expect(dialog()).toBeNull();
    expect(focused()).toBe(elsewhere);
    expect(world.updated).toHaveLength(3);
    await leave(world);
  });

  test('Tab keeps the focus between its two buttons; Use mine sends the choice again against their write', async () => {
    let sends = 0;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: { workItem: () => Promise.resolve(theirs()) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    await press('{Tab}');
    expect(focused()?.textContent).toBe('Use mine');
    await press('{Tab}');
    expect(focused()?.textContent).toBe('Keep theirs');
    await press('{Shift>}{Tab}{/Shift}');
    expect(focused()?.textContent).toBe('Use mine');
    await press('{Shift>}{Tab}{/Shift}');
    expect(focused()?.textContent).toBe('Keep theirs');
    await press('{Tab}');
    expect(focused()?.textContent).toBe('Use mine');
    await press('{Enter}');
    expect(dialog()).toBeNull();
    expect(world.updated.at(-1)).toEqual({
      itemId: id(6),
      request: { priority: 'low', expectedUpdatedAt: THEIR_TIME },
    });
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'priority'));
    expect(await world.view.findByText('Priority of IZM-6 set to Low')).toBeDefined();
    await leave(world);
  });

  test('Use mine is sent against the write the dialog named: one that landed while it was open is not overwritten unseen', async () => {
    let sends = 0;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: { workItem: () => Promise.resolve(theirs()) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    expect(dialog()).not.toBeNull();
    // A third write, High, reaches the snapshot while the dialog still says Urgent.
    act(() => {
      world.view.world.client.setQueryData<ProjectSnapshot>(
        projectSnapshotKey(IDS.workspace, PROJECT_ID),
        (was) =>
          was === undefined
            ? was
            : {
                ...was,
                items: was.items.map((each) =>
                  each.id === RAF.id
                    ? {
                        ...each,
                        priority: 'high',
                        updatedAt: '2026-12-01T08:40:00.000Z',
                        updatedBy: IDS.alice,
                      }
                    : each,
                ),
              },
      );
    });
    await press('{Tab}');
    await press('{Enter}');
    // Guarded by the item the dialog was about, so the server refuses it as stale rather than laying it over High.
    expect(world.updated.at(-1)).toEqual({
      itemId: id(6),
      request: { priority: 'low', expectedUpdatedAt: THEIR_TIME },
    });
    expect(await world.view.findByText('Priority of IZM-6 set to Low')).toBeDefined();
    await leave(world);
  });

  test('Use mine refused in its turn by a newer write asks again, naming that write; nothing is sent on its own', async () => {
    let reads = 0;
    const writes = [theirs(), theirs({ priority: 'high', updatedAt: '2026-12-01T08:40:00.000Z' })];
    const world = await open({
      path: EVERY_FIELD,
      // The choice, then Use mine: both meet a write of theirs.
      refuse: () => STALE,
      over: { workItem: () => Promise.resolve(must(writes[Math.min(reads++, 1)])) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    await press('{Tab}');
    await press('{Enter}');
    const again = must(dialog());
    expect(said(again, 'aria-labelledby')).toBe(
      'Ayşe Yılmaz changed the priority to High while you were editing.',
    );
    expect(focused()?.textContent).toBe('Keep theirs');
    expect(world.updated).toHaveLength(2);
    await settle();
    expect(world.updated).toHaveLength(2);
    await press('{Escape}');
    expect(dialog()).toBeNull();
    expect(world.updated).toHaveLength(2);
    expect(within(cellOf(rowOf(world, 'Raf montajı'), 'priority')).getByText('High')).toBeDefined();
    await leave(world);
  });

  test('its row gone while it is open (filtered out by their write): the focus goes to the List, never the page’s body', async () => {
    let sends = 0;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: { workItem: () => Promise.resolve(theirs()) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    expect(focused()?.textContent).toBe('Keep theirs');
    act(() => {
      world.view.world.client.setQueryData<ProjectSnapshot>(
        projectSnapshotKey(IDS.workspace, PROJECT_ID),
        (was) =>
          was === undefined
            ? was
            : { ...was, items: was.items.filter((each) => each.id !== RAF.id) },
      );
    });
    await settle();
    expect(dialog()).toBeNull();
    const now = must(focused());
    expect(now).not.toBe(document.body);
    expect(now.closest('[role="treegrid"]')).not.toBeNull();
    expect(world.updated).toHaveLength(1);
    await leave(world);
  });

  test('a status chosen from its pill by the pointer asks too: the person is on the cell, whose pill holds the focus', async () => {
    let sends = 0;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: {
        workItem: () => Promise.resolve(theirs({ priority: RAF.priority, statusId: DOING })),
      },
    });
    const status = cellOf(rowOf(world, 'Raf montajı'), 'status');
    await person().click(within(status).getByRole('button', { name: /^Status of Raf montajı/ }));
    await person().click(within(await world.view.findByRole('menu')).getByText('Done'));
    await settle();
    const shown = must(dialog());
    expect(said(shown, 'aria-labelledby')).toBe(
      'Ayşe Yılmaz changed the status to In progress while you were editing.',
    );
    expect(focused()?.textContent).toBe('Keep theirs');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    await press('{Escape}');
    expect(dialog()).toBeNull();
    expect(focused()).toBe(cellOf(rowOf(world, 'Raf montajı'), 'status'));
    expect(world.updated).toHaveLength(1);
    await leave(world);
  });

  test('a title typed, the person then on the title’s own buttons, has gone on: said on the line, no dialog takes the focus', async () => {
    let sends = 0;
    let answer: (item: WorkItem) => void = () => undefined;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: {
        workItem: () =>
          new Promise<WorkItem>((resolve) => {
            answer = resolve;
          }),
      },
    });
    await ontoCell(rowOf(world, 'Raf montajı'), 'title');
    await press('{F2}');
    await press('Benim başlığım');
    await press('{Enter}');
    const more = within(cellOf(rowOf(world, 'Benim başlığım'), 'title')).getByRole('button', {
      name: 'More for IZM-6',
    });
    act(() => {
      more.focus();
    });
    await act(async () => {
      answer(theirs({ priority: RAF.priority, title: 'Onun başlığı' }));
      await Promise.resolve();
    });
    await settle();
    expect(dialog()).toBeNull();
    expect(document.querySelector('[role="alert"]')?.textContent).toContain(
      'while you were editing',
    );
    await leave(world);
  });

  test('a choice the item already holds, another person having made the same, is saved: no dialog', async () => {
    let sends = 0;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: { workItem: () => Promise.resolve(theirs({ priority: 'low' })) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    expect(dialog()).toBeNull();
    expect(world.updated).toHaveLength(1);
    expect(await world.view.findByText('Priority of IZM-6 set to Low')).toBeDefined();
    // It is theirs, not this person's to take back (D-530).
    expect(world.view.queryByRole('button', { name: 'Undo' })).toBeNull();
    await leave(world);
  });

  test('under the person’s own last write, from another tab, it is asked about as any other, and nobody is named (#2745)', async () => {
    let sends = 0;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: { workItem: () => Promise.resolve(theirs({ updatedBy: IDS.me })) },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    expect(world.updated).toHaveLength(1);
    expect(said(must(dialog()), 'aria-labelledby')).toBe(
      'While you were editing, the priority changed to Urgent.',
    );
    expect(focused()?.textContent).toBe('Leave it');
    await person().click(within(must(dialog())).getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(world.updated.at(-1)).toEqual({
      itemId: id(6),
      request: { priority: 'low', expectedUpdatedAt: THEIR_TIME },
    });
    await leave(world);
  });
});

describe('a choice refused that way after the person moved on', () => {
  test('is said on the row’s line with Use mine, the focus left where it is, and no toast as well', async () => {
    let sends = 0;
    let answer: (item: WorkItem) => void = () => undefined;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: {
        workItem: () =>
          new Promise<WorkItem>((resolve) => {
            answer = resolve;
          }),
      },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    // On to the next row before the item is read again.
    await press('{ArrowDown}');
    const there = focused();
    await act(async () => {
      answer(theirs());
      await Promise.resolve();
    });
    await settle();
    expect(dialog()).toBeNull();
    expect(focused()).toBe(there);
    const line = must(document.querySelector<HTMLElement>('[role="alert"]'));
    expect(line.textContent).toContain(
      'Ayşe Yılmaz changed the priority to Urgent while you were editing.',
    );
    expect(line.textContent).toContain('Your change to Low wasn’t saved.');
    // Said once: by the line, not by an error toast too.
    expect(document.querySelectorAll('[role="alert"]')).toHaveLength(1);
    expect(
      [...document.querySelectorAll('[aria-live="polite"]')].some((toast) =>
        toast.textContent.includes('while you were editing'),
      ),
    ).toBe(false);
    // Closing it is keeping theirs, and named so, as the dialog's button is; not a bare Close.
    expect(within(line).getByRole('button', { name: 'Keep theirs' })).toBeDefined();
    expect(within(line).queryByRole('button', { name: 'Close' })).toBeNull();
    const useMine = within(line).getByRole('button', { name: 'Use mine' });
    act(() => {
      useMine.focus();
    });
    await press('{Enter}');
    expect(world.updated.at(-1)).toEqual({
      itemId: id(6),
      request: { priority: 'low', expectedUpdatedAt: THEIR_TIME },
    });
    expect(document.querySelector('[role="alert"]')).toBeNull();
    // The line gone with the button pressed on it, the focus goes to the item's row above it (the cell the keys walk), never the
    // page's body.
    expect(rowWithFocus()).toBe(id(6));
    await leave(world);
  });

  test('Keep theirs pressed on the line keeps theirs, and the focus goes to the item’s row', async () => {
    let sends = 0;
    let answer: (item: WorkItem) => void = () => undefined;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: {
        workItem: () =>
          new Promise<WorkItem>((resolve) => {
            answer = resolve;
          }),
      },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    await press('{ArrowDown}');
    await act(async () => {
      answer(theirs());
      await Promise.resolve();
    });
    await settle();
    const line = must(document.querySelector<HTMLElement>('[role="alert"]'));
    act(() => {
      within(line).getByRole('button', { name: 'Keep theirs' }).focus();
    });
    await press('{Enter}');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(world.updated).toHaveLength(1);
    expect(rowWithFocus()).toBe(id(6));
    await leave(world);
  });

  test('is no Tab stop of its own: its row is reached by ↓, → enters its buttons, ← and Escape give the row back (D-446)', async () => {
    let sends = 0;
    let answer: (item: WorkItem) => void = () => undefined;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: {
        workItem: () =>
          new Promise<WorkItem>((resolve) => {
            answer = resolve;
          }),
      },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    // Back on the row, then the answer: the line is drawn under it, said, taking nothing.
    await press('{Escape}');
    await act(async () => {
      answer(theirs());
      await Promise.resolve();
    });
    await settle();
    const line = must(document.querySelector<HTMLElement>('[role="alert"]'));
    const keep = within(line).getByRole('button', { name: 'Keep theirs' });
    const useMine = within(line).getByRole('button', { name: 'Use mine' });
    expect([keep.tabIndex, useMine.tabIndex]).toEqual([-1, -1]);
    const lineRow = must(line.closest<HTMLElement>('[role="row"]'));
    await press('{ArrowDown}');
    expect(focused()).toBe(lineRow);
    await press('{ArrowRight}');
    expect(focused()).toBe(keep);
    await press('{ArrowRight}');
    expect(focused()).toBe(useMine);
    await press('{ArrowRight}');
    expect(focused()).toBe(useMine);
    await press('{Home}');
    expect(focused()).toBe(keep);
    await press('{End}');
    expect(focused()).toBe(useMine);
    await press('{ArrowLeft}');
    expect(focused()).toBe(keep);
    await press('{ArrowLeft}');
    expect(focused()).toBe(lineRow);
    await press('{ArrowRight}');
    await press('{Escape}');
    expect(focused()).toBe(lineRow);
    await press('{ArrowRight}');
    expect(focused()).toBe(keep);
    // Enter presses the one focused, as before.
    await press('{Enter}');
    expect(document.querySelector('[role="alert"]')).toBeNull();
    expect(world.updated).toHaveLength(1);
    await leave(world);
  });
});

describe('a choice refused that way after its row was folded away', () => {
  test('is said in a toast with Use mine, as no line under the row is drawn', async () => {
    let sends = 0;
    let answer: (item: WorkItem) => void = () => undefined;
    const world = await open({
      path: EVERY_FIELD,
      refuse: () => (sends++ === 0 ? STALE : false),
      over: {
        workItem: () =>
          new Promise<WorkItem>((resolve) => {
            answer = resolve;
          }),
      },
    });
    await chooseLow(rowOf(world, 'Raf montajı'));
    // Its stage folded before the item is read again: the row is not drawn.
    const fold = must(
      world.view
        .getAllByRole('button', { expanded: true })
        .find((button) => button.closest('[data-stage-row]')?.textContent.includes('Hazırlık')),
    );
    await person().click(fold);
    await settle();
    expect(world.main().textContent).not.toContain('Raf montajı');
    await act(async () => {
      answer(theirs());
      await Promise.resolve();
    });
    await settle();
    expect(dialog()).toBeNull();
    // Away from its row, it names the item it is about.
    const told = await world.view.findByText(
      'IZM-6: Ayşe Yılmaz changed the priority to Urgent while you were editing.',
    );
    const toast = must(told.closest<HTMLElement>('[role="alert"]'));
    await person().click(within(toast).getByRole('button', { name: 'Use mine' }));
    await settle();
    expect(world.updated.at(-1)).toEqual({
      itemId: id(6),
      request: { priority: 'low', expectedUpdatedAt: THEIR_TIME },
    });
    await leave(world);
  });
});

describe('a person who may not change items', () => {
  test('meets no conflict: the cell opens no editor, nothing is sent, and no dialog is asked', async () => {
    const world = await open({
      path: EVERY_FIELD,
      guest: true,
      refuse: () => STALE,
      over: { workItem: () => Promise.resolve(theirs()) },
    });
    const row = rowOf(world, 'Raf montajı');
    await ontoCell(row, 'priority');
    expect(cellOf(row, 'priority').getAttribute('aria-readonly')).toBe('true');
    await press('{F2}');
    await press('4');
    expect(document.querySelector('[role="menu"]')).toBeNull();
    expect(dialog()).toBeNull();
    expect(world.updated).toHaveLength(0);
    await leave(world);
  });
});

describe('Try again after an answer lost on the way', () => {
  test.each([
    ['', IDS.me, 1],
    [' and with no Undo where somebody else made it so', IDS.alice, 0],
  ])(
    'reads the item first: one that already holds the choice is said as saved, sent once, with no dialog%s',
    async (_what, updatedBy, undos) => {
      const offline = new ApiError(0, 'NETWORK', 'The request did not reach the server.');
      let stored: WorkItem = recordOf(RAF);
      const world = await open({
        path: EVERY_FIELD,
        // The server takes the first send, and its answer never comes back.
        refuse: (_itemId, request) => {
          stored = recordOf({
            ...RAF,
            priority: request.priority ?? RAF.priority,
            updatedAt: '2026-12-01T08:45:00.000Z',
            updatedBy,
          });
          return offline;
        },
        over: { workItem: () => Promise.resolve(stored) },
      });
      await chooseLow(rowOf(world, 'Raf montajı'));
      const tryAgain = await world.view.findByRole('button', { name: 'Try again' });
      act(() => {
        tryAgain.focus();
      });
      await press('{Enter}');
      expect(world.updated).toHaveLength(1);
      expect(dialog()).toBeNull();
      expect(await world.view.findByText('Priority of IZM-6 set to Low')).toBeDefined();
      expect(world.view.queryAllByRole('button', { name: 'Undo' })).toHaveLength(undos);
      expect(
        within(cellOf(rowOf(world, 'Raf montajı'), 'priority')).getByText('Low'),
      ).toBeDefined();
      await leave(world);
    },
  );
});

describe('the note line, drawn alone', () => {
  const wordsOf = (value: string): ConflictWords => ({
    theirs: [
      { text: 'Ayşe Yılmaz', mark: 'name' },
      { text: ' changed the priority to ', mark: 'plain' },
      { text: value, mark: 'value' },
      { text: ' while you were editing.', mark: 'plain' },
    ],
    mine: [{ text: 'Your change to Low wasn’t saved.', mark: 'plain' }],
  });

  /** A conflict's line with a button beside it, as the List draws the rows under it; `say` gives it a new conflict. */
  const drawLine = async (
    asking: boolean,
  ): Promise<{
    readonly kept: ConflictEnd[];
    readonly say: (words: ConflictWords) => void;
    readonly elsewhere: () => HTMLElement;
  }> => {
    const kept: ConflictEnd[] = [];
    let say: (words: ConflictWords) => void = () => undefined;
    const Line = (): React.JSX.Element => {
      const [words, setWords] = useState(wordsOf('Urgent'));
      say = setWords;
      return (
        <>
          <NoteLine
            kind="conflict"
            words={words}
            asking={asking}
            onHeight={() => undefined}
            onKeep={(how) => {
              kept.push(how);
            }}
            onUseMine={() => undefined}
          />
          <button type="button">A cell below</button>
        </>
      );
    };
    const view = await renderApp(<Line />);
    await settle();
    return {
      kept,
      say: (words: ConflictWords): void => {
        act(() => {
          say(words);
        });
      },
      elsewhere: () => view.getByRole('button', { name: 'A cell below' }),
    };
  };

  test('a new conflict that reuses the line (its key is its row’s) is answered afresh: Keep theirs keeps theirs again', async () => {
    const { kept, say } = await drawLine(false);
    const keep = (): HTMLElement => must(document.querySelector('[role="alert"] button'));
    await person().click(keep());
    expect(kept).toEqual(['key']);
    // Still drawn (its note not yet gone), a newer write of theirs is said on it: its Keep theirs answers that one.
    say(wordsOf('High'));
    await person().click(keep());
    expect(kept).toEqual(['key', 'key']);
  });

  test('asked, a press outside keeps theirs once it is done, not as it goes down: the rows under it stay put under the pointer', async () => {
    const { kept, elsewhere } = await drawLine(true);
    expect(focused()?.textContent).toBe('Keep theirs');
    // Pressed and held on a cell below: the focus goes there, and the line is still drawn, still asking.
    const hand = person();
    await hand.pointer({ keys: '[MouseLeft>]', target: elsewhere() });
    await settle();
    expect(focused()).toBe(elsewhere());
    expect(dialog()).not.toBeNull();
    expect(kept).toEqual([]);
    // Let go: the press is the cell's click, and then theirs is kept, once.
    await hand.pointer({ keys: '[/MouseLeft]', target: elsewhere() });
    await settle();
    expect(kept).toEqual(['away']);
  });

  test('asked, a press the page takes before its release (a context menu) keeps theirs too, once', async () => {
    const { kept, elsewhere } = await drawLine(true);
    await person().pointer({ keys: '[MouseLeft>]', target: elsewhere() });
    await settle();
    expect(kept).toEqual([]);
    act(() => {
      elsewhere().dispatchEvent(new MouseEvent('contextmenu', { bubbles: true }));
    });
    await settle();
    expect(kept).toEqual(['away']);
  });
});
