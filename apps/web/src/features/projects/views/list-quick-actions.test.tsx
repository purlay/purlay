/**
 * A row's quick actions sit over the end of its title (D-458, #2075). While another cell of the row is being edited they are
 * not offered: the person is in that cell, and the strip would cover the words of the very item they are changing (scan 0.19,
 * LATER-1).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import { installDom } from '../../../testing/dom';
import { person } from '../../../testing/user';
import {
  clearToasts,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const EVERY_FIELD = '?cols=status,assignee,start,due,priority,estimate';

const quickOf = (row: HTMLElement): HTMLElement =>
  within(row).getByRole('group', { name: 'Quick actions', hidden: true });
const isShown = (strip: HTMLElement): boolean => !strip.classList.contains('hidden');

describe('a row’s quick actions while a cell is edited', () => {
  test('are drawn at rest, taken away while the priority is chosen, and back when it ends', async () => {
    const world = await open({ path: EVERY_FIELD });
    const row = rowOf(world, 'Raf montajı');
    expect(isShown(quickOf(row))).toBe(true);

    act(() => {
      row.focus();
    });
    for (let step = 0; step < 8; step += 1) {
      if (document.activeElement?.getAttribute('data-cell') === 'priority') break;
      await person().keyboard('{ArrowRight}');
      await settle();
    }
    await person().keyboard('{Enter}');
    await settle();
    expect(must(document.querySelector('[data-cell-editor]'))).toBeDefined();
    expect(isShown(quickOf(rowOf(world, 'Raf montajı')))).toBe(false);

    await person().keyboard('{Escape}');
    await settle();
    expect(isShown(quickOf(rowOf(world, 'Raf montajı')))).toBe(true);
    await leave(world);
  });
});
