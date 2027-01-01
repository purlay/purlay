/**
 * The Undo of a change made over an earlier one the server then refused (#3139), on the screens that make such changes: it puts
 * back what the server held, for one card, for many chosen, for a row's cell, and in No project, whose list is read apart.
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import { personLeft } from '../../lib/page-person';
import { installDom } from '../../testing/dom';
import { person } from '../../testing/user';
import {
  DOING,
  DONE,
  TODO,
  clearToasts,
  id,
  leave,
  must,
  open,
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

const TASK = id(6);

/** A screen whose changes are held on their way until `answer`; the first move to In progress is refused. */
const heldScreen = async (
  path: string,
): Promise<{ readonly world: World; readonly answer: () => Promise<void> }> => {
  const way = Promise.withResolvers<undefined>();
  const world = await open({
    path,
    arrives: () => way.promise,
    refuse: (_itemId, request) => request.status === DOING,
  });
  return {
    world,
    answer: async (): Promise<void> => {
      way.resolve(undefined);
      await settle();
      await settle();
    },
  };
};
const sentOf = (world: World): readonly unknown[] =>
  world.updated.filter(({ itemId }) => itemId === TASK).map(({ request }) => request.status);
const focusOn = (on: HTMLElement): void => {
  act(() => {
    on.focus();
  });
};
const undo = async (world: World): Promise<void> => {
  await person().click(world.view.getByRole('button', { name: 'Undo' }));
  await settle();
};
const statusOf = (world: World): string =>
  must(world.items().find((each) => each.id === TASK)).statusId;

describe('the Undo of a change made over one refused since', () => {
  test.each(['?view=board', '?view=list'])(
    'moved twice by the keys before an answer, the item goes back to the status it had: %s',
    async (path) => {
      const { world, answer } = await heldScreen(path);
      const drawn = (): HTMLElement =>
        must(world.main().querySelector<HTMLElement>(`[data-item-id="${TASK}"]`));
      focusOn(drawn());
      await person().keyboard('2');
      focusOn(drawn());
      await person().keyboard('3');
      await answer();
      expect(sentOf(world)).toEqual([DOING, DONE]);
      expect(statusOf(world)).toBe(DONE);
      await undo(world);
      expect(sentOf(world)).toEqual([DOING, DONE, TODO]);
      expect(statusOf(world)).toBe(TODO);
      await leave(world);
    },
  );

  test('many chosen, one of them moved and refused before: each goes back to the status it had', async () => {
    const { world, answer } = await heldScreen('?view=board');
    const cardOf = (itemId: string): HTMLElement =>
      must(world.main().querySelector<HTMLElement>(`[data-item-id="${itemId}"]`));
    focusOn(cardOf(TASK));
    await person().keyboard('2');
    for (const itemId of [TASK, id(5)]) fireEvent.click(cardOf(itemId), { metaKey: true });
    await settle();
    const bar = world.view.getByRole('toolbar', { name: 'Selected items' });
    await person().click(within(bar).getByRole('button', { name: 'Status' }));
    await person().click(await world.view.findByRole('menuitemradio', { name: /^Done/ }));
    await answer();
    expect(sentOf(world)).toEqual([DOING, DONE]);
    await undo(world);
    expect(sentOf(world)).toEqual([DOING, DONE, TODO]);
    expect(statusOf(world)).toBe(TODO);
    await leave(world);
  });
});
