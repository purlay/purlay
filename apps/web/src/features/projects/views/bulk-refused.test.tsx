/**
 * What a person is offered for the items a change of many left out over open blockers (design §6.34, D-378): each keeps its line
 * under the row, or on its card, with the way to the blocker and Finish anyway; the run's one toast offers it too for the only
 * one left out. All of it is said once, by that toast.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor, within } from '@testing-library/react';
import type { UpdateWorkItemRequest } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  DONE,
  STAGE,
  blockedRefusal,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

installDom();
tallViewports();

afterEach(async () => {
  await clearToasts();
});

const TITLES = ['Boya', 'Zemin', 'Tabela'] as const;
const [BOYA, ZEMIN, TABELA] = [id(10), id(11), id(12)];
const BLOCKERS = [{ id: id(1), projectId: null, key: 'IZM-1', title: 'Plan', archived: false }];

/** The three as they are chosen, `refused` waiting on open work; whoever may finish them anyway can. */
const chosen = async (
  refused: readonly string[],
  {
    path = '',
    mayOverride = true,
    failure = blockedRefusal(BLOCKERS, 1, mayOverride),
  }: { path?: string; mayOverride?: boolean; failure?: ApiError } = {},
): Promise<World> => {
  const world = await open({
    path,
    items: [
      item(1, { typeId: STAGE, title: 'Plan' }),
      ...TITLES.map((title, at) => item(10 + at, { parentId: id(1), depth: 2, title })),
    ],
    refuse: (itemId: string, request: UpdateWorkItemRequest): boolean | ApiError =>
      refused.includes(itemId) && request.status === DONE && request.override === undefined
        ? failure
        : false,
  });
  for (const title of TITLES)
    await person().click(world.view.getByRole('checkbox', { name: `Select ${title}` }));
  await person().click(
    within(world.view.getByRole('toolbar', { name: 'Selected items' })).getByRole('button', {
      name: 'Status',
    }),
  );
  await person().click(await world.view.findByRole('menuitemradio', { name: /^Done/ }));
  await settle();
  return world;
};

const toasts = (world: World): readonly HTMLElement[] => [
  ...world.view.container.ownerDocument.querySelectorAll<HTMLElement>(
    '[data-work-toasts] [data-toast]',
  ),
];

/** One toast is drawn: counted, for a list of elements that differs is written out whole and takes minutes. */
const expectOneToast = (world: World): void => {
  expect(toasts(world).length).toBe(1);
};

const lines = (world: World): readonly (string | null)[] =>
  [...world.main().querySelectorAll('[data-refusal-line]')].map((line) =>
    line.getAttribute('data-refusal-line'),
  );

/** Gives the reason in the dialog and finishes. */
const finishIn = async (world: World): Promise<void> => {
  const dialog = await world.view.findByRole('dialog');
  await person().type(within(dialog).getByRole('textbox'), 'Bekleyemez');
  await person().click(within(dialog).getByRole('button', { name: 'Finish anyway' }));
  await waitFor(() => {
    expect(world.updated.at(-1)?.request.override).toEqual({ reason: 'Bekleyemez' });
  });
};

describe('items a change of many left out for want of a right', () => {
  test('one reason: the toast says it, and the row has a mark whose tip the keyboard opens, there until the bar lets it go', async () => {
    const world = await chosen([ZEMIN], { failure: new ApiError(403, 'FORBIDDEN', 'No.') });
    const reason = 'You don’t have permission to do this here';
    expectOneToast(world);
    expect(must(toasts(world)[0]).textContent).toContain(reason);
    const mark = within(world.main()).getByRole('button', { name: `${reason}.` });
    expect(mark.textContent).toStartWith('Not changed');
    const row = must(mark.closest<HTMLElement>('[data-item-id]'));
    expect(row.getAttribute('data-item-id')).toBe(ZEMIN);
    // The row's quick actions are there beside it.
    expect(within(row).getByRole('group', { name: 'Quick actions' })).toBeDefined();
    act(() => {
      row.focus();
    });
    while (document.activeElement !== mark && row.contains(document.activeElement))
      await person().keyboard('{Tab}');
    expectFocusOn(mark);
    expect((await world.view.findByRole('tooltip')).textContent).toBe(`${reason}.`);
    // The one left is let go: the bar says nothing of it any more, and neither does its row.
    await person().click(within(row).getByRole('checkbox'));
    await settle();
    expect(within(world.main()).queryByText('Not changed')).toBeNull();
    await leave(world);
  });
});

describe('items a change of many left out over open blockers', () => {
  test('the only one left out: the one toast offers Finish anyway, by one request of its own, and keeps its Undo', async () => {
    const world = await chosen([ZEMIN]);
    expectOneToast(world);
    const [toast] = toasts(world);
    expect(must(toast).textContent).toContain('Moved 2 items to Done');
    expect(lines(world)).toEqual([ZEMIN]);
    const buttons = within(must(toast)).getAllByRole('button');
    expect(buttons.map((button) => button.textContent)).toEqual(['Finish anyway…', 'Undo']);

    await person().click(must(buttons[0]));
    // The Undo of the two is still to be had, the offer taken.
    expect(
      within(must(toasts(world)[0]))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Undo']);
    await finishIn(world);
    expect(world.updated.at(-1)).toMatchObject({ itemId: ZEMIN, request: { status: DONE } });
    expect(world.manyRequests).toEqual([3]);
    await waitFor(() => {
      expect(lines(world)).toEqual([]);
    });
    await leave(world);
  });

  test('several: one toast with the reason, a line under each with Finish anyway, and those left still chosen', async () => {
    const world = await chosen([ZEMIN, TABELA]);
    expectOneToast(world);
    expect(
      within(must(toasts(world)[0]))
        .getAllByRole('button')
        .map((button) => button.textContent),
    ).toEqual(['Undo']);
    expect(lines(world)).toEqual([ZEMIN, TABELA]);
    expect(
      world.view.getByRole('toolbar', { name: 'Selected items' }).querySelector('span')
        ?.textContent,
    ).toBe('2 selected');
    // Said once: the lines are read where they stand.
    expect(world.main().querySelectorAll('[role="alert"]').length).toBe(0);
    const said = [...world.main().querySelectorAll('[role="status"]')].map(
      (line) => line.textContent,
    );
    expect(said.join(' ')).not.toContain('can’t be done yet');

    const line = must(world.main().querySelector<HTMLElement>(`[data-refusal-line="${TABELA}"]`));
    await person().click(within(line).getByRole('button', { name: 'Finish anyway…' }));
    await finishIn(world);
    expect(world.updated.at(-1)?.itemId).toBe(TABELA);
    await waitFor(() => {
      expect(lines(world)).toEqual([ZEMIN]);
    });
    await leave(world);
  });

  test('one who may not finish it anyway is offered the way to the blocker, in the toast and on the line', async () => {
    const world = await chosen([BOYA], { mayOverride: false });
    const toast = must(toasts(world)[0]);
    expect(within(toast).queryByRole('button', { name: 'Finish anyway…' })).toBeNull();
    expect(within(toast).getByRole('button', { name: 'Open IZM-1' })).toBeDefined();
    const line = must(world.main().querySelector<HTMLElement>('[data-refusal-line]'));
    expect(within(line).getByRole('button', { name: 'Open IZM-1' })).toBeDefined();
    await leave(world);
  });

  test('on the Board each refused card says why, with Finish anyway on it, under one toast', async () => {
    const world = await chosen([ZEMIN, TABELA], { path: '?view=board' });
    expectOneToast(world);
    const cards = [...world.main().querySelectorAll<HTMLElement>('[data-board-card]')];
    const offering = cards.filter(
      (card) => within(card).queryByRole('button', { name: 'Finish anyway…' }) !== null,
    );
    expect(offering.map((card) => card.getAttribute('data-item-id'))).toEqual([ZEMIN, TABELA]);
    for (const card of offering) expect(card.textContent).toContain('can’t be done yet');
    await leave(world);
  });
});
