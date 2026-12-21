/**
 * Blocked, on every row (plan G2.6, design §6.29): the List's row and the Board's card of an item that waits on open work carry
 * the Blocked chip and one sentence for a screen reader; what it holds back carries Blocks; finishing the blocker unblocks it at
 * once, from the snapshot alone.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import { itemKeyOf, type LinkedItem } from '@purlay/types';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  DONE,
  PROJECT,
  blocksLink,
  clearToasts,
  id,
  leave,
  open,
  rowOf,
  settle,
  tallViewports,
} from './testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const RAF = id(6);
const TADILAT = id(4);
const far: LinkedItem = {
  id: id(500),
  key: 'TED-9',
  title: 'Tedarikçi onayı',
  state: 'open',
  startsOn: null,
  dueOn: null,
  projectId: id(701),
  projectName: 'Tedarik',
  archived: false,
};
const keyOf = (n: number): string => itemKeyOf(PROJECT.key, n);
/**
 * What a row's marks of one kind read: at a desk the one beside the title, its glyph and count alone (D-458); the phone's line
 * under the title, which keeps the word, is drawn on a phone alone (`list-phone-choose.test.tsx`).
 */
const marksOf = (row: HTMLElement, kind: 'blocked' | 'blocks'): (string | null)[] =>
  [...row.querySelectorAll(`[data-chip="${kind}"]`)].map((mark) => mark.textContent);

describe('Blocked on the List and the Board', () => {
  test('a blocked row says what blocks it, its blocker says how many it holds, and finishing the blocker unblocks it', async () => {
    const world = await open({
      links: [blocksLink(1, TADILAT, RAF), blocksLink(2, far.id, RAF)],
      linkedItems: [far],
    });
    const raf = rowOf(world, 'Raf montajı');
    expect(marksOf(raf, 'blocked')).toEqual(['2']);
    expect(raf.textContent).toContain(`Blocked by ${keyOf(4)} Tadilat firması seçimi and 1 more`);
    expect(marksOf(rowOf(world, 'Tadilat firması seçimi'), 'blocks')).toEqual(['1']);
    expect(rowOf(world, 'Kira sözleşmesi').querySelector('[data-chip]')).toBeNull();

    // Done from its status menu: one blocker is left, the far one.
    await person().click(
      within(rowOf(world, 'Tadilat firması seçimi')).getByRole('button', {
        name: /^Status of Tadilat firması seçimi/,
      }),
    );
    await person().click(await world.view.findByRole('menuitemradio', { name: /Done/ }));
    await waitFor(() => {
      expect(marksOf(rowOf(world, 'Raf montajı'), 'blocked')).toEqual(['']);
    });
    expect(rowOf(world, 'Raf montajı').textContent).toContain(
      'Blocked by TED-9 Tedarikçi onayı (Tedarik)',
    );
    expect(world.updated.at(-1)?.request.status).toBe(DONE);
    await leave(world);
  });

  test('a blocked card on the Board carries the chip in its foot', async () => {
    const world = await open({ path: '?view=board', links: [blocksLink(1, TADILAT, RAF)] });
    const card = within(world.main()).getByRole('listitem', {
      name: new RegExp(`^${keyOf(6)} Raf montajı,`),
    });
    expect(card.querySelector('[data-chip="blocked"]')?.textContent).toBe('Blocked');
    expect(card.textContent).toContain(`Blocked by ${keyOf(4)} Tadilat firması seçimi`);
    await leave(world);
  });

  test('Blocked only counts the chips, keeps the blocked rows alone, combines with Overdue, and says so in the address and on Filter', async () => {
    const world = await open({ links: [blocksLink(1, TADILAT, RAF)] });
    await person().click(within(world.main()).getByRole('button', { name: 'Filter' }));
    const blocked = await world.view.findByRole('menuitemcheckbox', { name: /Blocked only/ });
    // As many as there are chips: Raf montajı alone.
    expect(blocked.textContent).toBe('Blocked only1');
    await person().click(blocked);
    await settle();
    expect(
      [...world.main().querySelectorAll('[data-item-row]')].map((row) => row.textContent),
    ).toEqual([expect.stringContaining('Raf montajı') as unknown as string]);
    expect(world.here()).toContain('blocked=1');
    expect(within(world.main()).getByRole('button', { name: /^Filter/ }).textContent).toContain(
      'Blocked',
    );
    // With Overdue as well (Raf montajı is late too): both are said.
    await person().click(within(world.main()).getByRole('button', { name: /^Filter/ }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /Overdue/ }));
    await settle();
    expect(within(world.main()).getByRole('button', { name: /^Filter/ }).textContent).toContain(
      'Overdue, Blocked',
    );
    expect(world.main().querySelectorAll('[data-item-row]')).toHaveLength(1);
    await leave(world);
  });

  test('Blocked only with nothing blocked says so, and Show all items lets it go', async () => {
    const world = await open({ path: '?blocked=1' });
    expect(world.main().textContent).toContain('Nothing in this project is blocked.');
    await person().click(within(world.main()).getByRole('button', { name: 'Show all items' }));
    await settle();
    expect(world.here()).not.toContain('blocked=1');
    expect(world.main().querySelectorAll('[data-item-row]').length).toBeGreaterThan(1);
    await leave(world);
  });
});
