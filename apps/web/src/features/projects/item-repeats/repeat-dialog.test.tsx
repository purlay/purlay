/** An item set to repeat from its menu, and how it does changed, paused and deleted from its page (D-521), whatever becomes of the answer. */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import { ApiError } from '../../../data/errors';
import { personLeft } from '../../../lib/page-person';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { IDS } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  REPEATED,
  aRepeat,
  itemRepeatsServer,
  type ItemRepeatsServer,
} from '../testing/item-repeats-server';
import {
  ITEMS,
  PROJECT,
  clearToasts,
  id,
  item,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';
import { settleHold } from '../testing/settle-hold';

installDom();
tallViewports();
beforeEach(() => {
  // A Wednesday.
  setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
});
afterEach(async () => {
  setSystemTime();
  await clearToasts();
  personLeft();
});

const TITLE = 'Tadilat firması seçimi';
const refused = (status: number, code: ApiError['code']): ApiError =>
  new ApiError(status, code, 'No.');

const fromMenu = async (world: World, title = TITLE): Promise<HTMLElement> => {
  fireEvent.contextMenu(rowOf(world, title));
  await person().click(await world.view.findByRole('menuitem', { name: 'Repeat…' }));
  const dialog = await world.view.findByRole('dialog', { name: 'Repeat' });
  await settle();
  return dialog;
};
const opened = async (
  server: ItemRepeatsServer,
  over: Parameters<typeof open>[0] = {},
): Promise<{ readonly world: World; readonly dialog: HTMLElement }> => {
  const world = await open({ ...over, over: server.api });
  return { world, dialog: await fromMenu(world) };
};
const press = async (dialog: HTMLElement, name: string): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name }));
  await settle();
};
/** The connection was lost for some minutes and is back: what is open is read again. */
const connectionBack = async (): Promise<void> => {
  setSystemTime(new Date(Date.now() + 5 * 60_000));
  window.dispatchEvent(new Event('offline'));
  window.dispatchEvent(new Event('online'));
  await settle();
};
const everyIn = (dialog: HTMLElement): HTMLInputElement =>
  within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Every how many' });
const write = async (field: HTMLInputElement, words: string): Promise<void> => {
  await person().clear(field);
  if (words !== '') await person().type(field, words);
};
const says = (dialog: HTMLElement, words: string | RegExp): void => {
  expect(dialog.textContent).toMatch(words);
};

describe('an item set to repeat', () => {
  test('begins with every week on the weekday it is, and says the days that come and what is made', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server);
    expect(
      within(dialog).getByRole('button', { name: 'Wednesday' }).getAttribute('aria-pressed'),
    ).toBe('true');
    says(dialog, 'Every Wednesday');
    says(dialog, 'Next: January\u00a06, January\u00a013, and January\u00a020');
    says(dialog, 'Given to Dogancan');
    says(dialog, 'With 1 sub-item');
    says(dialog, 'copy of this item as it is now');
    says(dialog, 'even if the last is still open');
    // The focus is on its name once it is read: Tab goes to the first field.
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Repeat' }));
    await person().tab();
    expectFocusOn(everyIn(dialog));
    await expectNoAxeViolations(dialog);

    await press(dialog, 'Set repeat');
    expect(server.set).toEqual([
      {
        id: expect.any(String) as string,
        fromItemId: REPEATED,
        rule: { unit: 'week', every: 1, weekdays: [3] },
        endsOn: null,
      },
    ]);
    expect(world.view.getByText(`“${TITLE}” repeats. Next: January 6`)).toBeDefined();
    await settleHold();
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });

  test('the item gone under the open window, the window does not open by itself as it comes back', async () => {
    const { world } = await opened(itemRepeatsServer(null));
    const gone = must(ITEMS.find((each) => each.id === REPEATED));
    await world.elsewhere((all) => all.filter((each) => each.id !== REPEATED));
    expect(world.view.queryByRole('dialog')).toBeNull();
    await world.elsewhere((all) => [...all, gone]);
    expect(rowOf(world, TITLE)).toBeDefined();
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });

  test('by the month says what becomes of a short one, by keyboard alone', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server);
    within(dialog).getByRole('button', { name: 'month' }).focus();
    await person().keyboard('{Enter}');
    const day = within(dialog).getByRole<HTMLInputElement>('textbox', { name: 'Day of the month' });
    expect(day.value).toBe('30');
    await write(day, '31');
    says(dialog, 'Every month on the 31st, or on the last day of a shorter month');
    says(dialog, 'Next: December\u00a031, January\u00a031, and February\u00a028');
    within(dialog).getByRole('button', { name: 'Set repeat' }).focus();
    await person().keyboard('{Enter}');
    await settle();
    expect(server.set[0]?.rule).toEqual({ unit: 'month', every: 1, day: 31 });
    await leave(world);
  });

  test('what makes no rhythm is said at its field, focused, and nothing is sent', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '');
    // Emptied to be written anew: not told off for it yet.
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await press(dialog, 'Set repeat');
    await waitFor(() => {
      expectFocusOn(everyIn(dialog));
    });
    says(dialog, 'Write a whole number from 1 to 52.');
    await write(everyIn(dialog), '2');
    await press(dialog, 'Wednesday');
    says(dialog, 'Choose at least one day.');
    await press(dialog, 'Set repeat');
    await waitFor(() => {
      expectFocusOn(within(dialog).getByRole('button', { name: 'Monday' }));
    });
    expect(server.set).toEqual([]);
    await leave(world);
  });

  test('a lost answer: pressed again it is the same one, with what was changed since', async () => {
    const server = itemRepeatsServer(null, {
      lose: (call, time) => call === 'createItemRepeat' && time === 1,
    });
    const { world, dialog } = await opened(server);
    await press(dialog, 'Set repeat');
    says(dialog, 'It wasn’t set to repeat.');
    await write(everyIn(dialog), '2');
    await press(dialog, 'Set repeat');
    expect(server.set).toHaveLength(2);
    expect(server.set[1]?.id).toBe(server.set[0]?.id ?? '');
    expect(server.now()?.rule).toEqual({ unit: 'week', every: 2, weekdays: [3] });
    await leave(world);
  });

  test('written on while the set is answered: the window goes on with the repeat, the words and the focus in it', async () => {
    const server = itemRepeatsServer(null);
    const answer = Promise.withResolvers<undefined>();
    const createItemRepeat: typeof server.api.createItemRepeat = async (...asked) => {
      const made = await server.api.createItemRepeat(...asked);
      await answer.promise;
      return made;
    };
    const { world, dialog } = await opened({ ...server, api: { ...server.api, createItemRepeat } });
    await write(everyIn(dialog), '2');
    await press(dialog, 'Set repeat');
    await write(everyIn(dialog), '3');
    answer.resolve(undefined);
    await settle();
    await settleHold();
    expect(server.now()?.rule).toMatchObject({ every: 2 });
    expect(everyIn(dialog).value).toBe('3');
    expectFocusOn(everyIn(dialog));
    expect(within(dialog).getByRole('button', { name: 'Pause' })).toBeDefined();
    // Closed by Escape it is kept, over the repeat now.
    await person().keyboard('{Escape}');
    await settle();
    const again = await fromMenu(world);
    expect(everyIn(again).value).toBe('3');
    await press(again, 'Save');
    expect(server.now()?.rule).toMatchObject({ every: 3 });
    expect(server.set).toHaveLength(1);
    await leave(world);
  });

  test('a second press while the first is out sends nothing', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server);
    const set = within(dialog).getByRole('button', { name: 'Set repeat' });
    fireEvent.click(set);
    fireEvent.click(set);
    await settle();
    expect(server.set).toHaveLength(1);
    await leave(world);
  });

  test('somebody set it meanwhile: theirs is shown and said', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server);
    server.elsewhere(() => aRepeat({ setBy: IDS.alice }));
    await press(dialog, 'Set repeat');
    says(dialog, 'Somebody has just set this item to repeat.');
    says(dialog, 'Every Monday');
    expect(within(dialog).getByRole('button', { name: 'Delete repeat' })).toBeDefined();
    await leave(world);
  });

  test('set by somebody else and read again on its own, another form is shown: nothing typed is carried into theirs', async () => {
    const server = itemRepeatsServer(null, {
      refuse: (call) => (call === 'createItemRepeat' ? refused(500, 'INTERNAL') : null),
    });
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '4');
    await press(dialog, 'Set repeat');
    says(dialog, 'It wasn’t set to repeat.');
    server.elsewhere(() => aRepeat({ setBy: IDS.alice }));
    await connectionBack();
    expect(everyIn(dialog).value).toBe('1');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Repeat' }));
    await leave(world);
  });

  test('begun and left, then set by somebody and deleted, it begins anew', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '4');
    await person().keyboard('{Escape}');
    server.elsewhere(() => aRepeat());
    await press(await fromMenu(world), 'Cancel');
    server.elsewhere(() => null);
    expect(everyIn(await fromMenu(world)).value).toBe('1');
    await leave(world);
  });

  test('more under it than one makes is said before it is sent, and nothing is sent', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server, {
      items: [
        ...ITEMS,
        ...Array.from({ length: 50 }, (_, at) => item(100 + at, { parentId: REPEATED, depth: 3 })),
      ],
    });
    says(dialog, 'At most 50 sub-items are made with it, and this item has 51.');
    expect(within(dialog).getByRole('button', { name: 'Set repeat' })).toHaveProperty(
      'disabled',
      true,
    );
    await person().type(everyIn(dialog), '{Enter}');
    await settle();
    expect(server.set).toEqual([]);
    await leave(world);
  });

  test('each refusal says what to do', async () => {
    for (const [failure, words] of [
      [refused(409, 'ITEM_REPEATS_LIMIT'), 'at most 50 items that repeat'],
      [refused(403, 'FORBIDDEN'), 'can have this kind of item made'],
      [refused(500, 'INTERNAL'), 'It wasn’t set to repeat.'],
    ] as const) {
      const server = itemRepeatsServer(null, {
        refuse: (call) => (call === 'createItemRepeat' ? failure : null),
      });
      const { world, dialog } = await opened(server);
      await press(dialog, 'Set repeat');
      expect(within(dialog).getByRole('alert').textContent).toContain(words);
      await leave(world);
    }
  });

  test('Clear lets go why it was not set too', async () => {
    const server = itemRepeatsServer(null, {
      refuse: (call) => (call === 'createItemRepeat' ? refused(500, 'INTERNAL') : null),
    });
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '4');
    await person().keyboard('{Escape}');
    const again = await fromMenu(world);
    await press(again, 'Set repeat');
    expect(within(again).getByRole('alert').textContent).toContain('It wasn’t set to repeat.');
    await press(again, 'Clear');
    expect(within(again).queryAllByRole('alert').length).toBe(0);
    await leave(world);
  });

  test('closed by Escape it comes back as it was left, and by Cancel it does not', async () => {
    const server = itemRepeatsServer(null);
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '4');
    await person().keyboard('{Escape}');
    await settle();
    const again = await fromMenu(world);
    expect(everyIn(again).value).toBe('4');
    await press(again, 'Cancel');
    const anew = await fromMenu(world);
    expect(everyIn(anew).value).toBe('1');
    await leave(world);
  });
});

describe('an item that repeats', () => {
  test('is changed by what is another alone, and a day passed over is said first', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    says(dialog, 'Next: January\u00a04, January\u00a011, and January\u00a018');
    says(dialog, 'Due 2 days after it is made');
    says(dialog, 'made from the copy that was kept');
    await write(everyIn(dialog), '2');
    says(dialog, 'counted from today: it comes January\u00a011, and no longer January\u00a04');
    await expectNoAxeViolations(dialog);
    await press(dialog, 'Save');
    expect(server.changed).toEqual([
      {
        rule: { unit: 'week', every: 2, weekdays: [1] },
        expectedUpdatedAt: '2026-12-07T09:00:00.000Z',
      },
    ]);
    expect(world.view.getByText('Saved. Next: January 11')).toBeDefined();
    await leave(world);
  });

  test('given to nobody, or to somebody who left, is said, and what the project no longer has', async () => {
    const { assigneeId: somebody, ...nobodys } = must(aRepeat().definition.items[0]);
    expect(somebody).toBeDefined();
    const given = (item: typeof nobodys & { readonly assigneeId?: string }): ItemRepeatsServer =>
      itemRepeatsServer(
        aRepeat({
          left: [{ kind: 'label', count: 1 }],
          definition: { v: 1, contains: false, items: [item] },
        }),
      );
    const free = await opened(given(nobodys));
    says(free.dialog, 'Given to nobody');
    says(free.dialog, '1 label');
    await leave(free.world);
    const former = await opened(given({ ...nobodys, assigneeId: id(990) }));
    says(former.dialog, 'Assigned to a former member');
    await leave(former.world);
  });

  test('what was begun and is back can be cleared, and the focus goes to the window’s name', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '4');
    await person().keyboard('{Escape}');
    const again = await fromMenu(world);
    await press(again, 'Clear');
    expect(everyIn(again).value).toBe('1');
    expectFocusOn(within(again).getByRole('heading', { name: 'Repeat' }));
    await leave(world);
  });

  test('saved untouched it closes and sends nothing', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    await press(dialog, 'Save');
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(server.changed).toEqual([]);
    await leave(world);
  });

  test('what was saved is begun no more: opened after somebody else’s change, theirs is shown', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '4');
    await press(dialog, 'Save');
    await settleHold();
    server.elsewhere((repeat) =>
      repeat === null ? null : { ...repeat, rule: { unit: 'week', every: 2, weekdays: [1] } },
    );
    expect(everyIn(await fromMenu(world)).value).toBe('2');
    await leave(world);
  });

  test('a read on its way as it is paused does not draw the older answer over the pause', async () => {
    const server = itemRepeatsServer(aRepeat());
    const reading = Promise.withResolvers<undefined>();
    let held = false;
    const itemRepeat: typeof server.api.itemRepeat = async (...asked) => {
      const answer = await server.api.itemRepeat(...asked);
      if (held) await reading.promise;
      return answer;
    };
    const { world, dialog } = await opened({ ...server, api: { ...server.api, itemRepeat } });
    held = true;
    await connectionBack();
    await press(dialog, 'Pause');
    says(dialog, 'Paused since December\u00a030.');
    reading.resolve(undefined);
    await settle();
    says(dialog, 'Paused since December\u00a030.');
    await leave(world);
  });

  test('three days behind, it is promised once for them all', async () => {
    const behind = { rule: { unit: 'day', every: 1 } as const, nextOn: '2026-12-28' };
    const { world, dialog } = await opened(
      itemRepeatsServer(aRepeat({ ...behind, madeOn: '2026-12-27' })),
    );
    says(dialog, 'Next: today, December\u00a031, and January\u00a01');
    // Another rhythm that has today too passes over nothing.
    await press(dialog, 'week');
    await press(dialog, 'Wednesday');
    expect(dialog.textContent).not.toContain('no longer');
    await leave(world);
  });

  test('a yearly one that has ended names its own month', async () => {
    const yearly = aRepeat({
      rule: { unit: 'month', every: 12, day: 5 },
      startsOn: '2025-03-05',
      madeOn: '2026-03-05',
      nextOn: null,
      endsOn: '2026-04-01',
    });
    const { world, dialog } = await opened(itemRepeatsServer(yearly));
    says(dialog, 'Every year on March\u00a05');
    await leave(world);
  });

  test('a lost answer of a save: pressed again it finds itself saved', async () => {
    const server = itemRepeatsServer(aRepeat(), {
      lose: (call, time) => call === 'updateItemRepeat' && time === 1,
    });
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '2');
    await press(dialog, 'Save');
    says(dialog, 'It wasn’t saved.');
    await press(dialog, 'Save');
    expect(world.view.getByText('Saved. Next: January 11')).toBeDefined();
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await leave(world);
  });

  test('changed by somebody else meanwhile: said, and theirs replaced only by another press', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '2');
    server.elsewhere((repeat) =>
      repeat === null ? null : { ...repeat, rule: { unit: 'day', every: 5 } },
    );
    await press(dialog, 'Save');
    says(dialog, 'Somebody changed it since you opened this.');
    says(dialog, 'How often');
    expect(server.now()?.rule).toEqual({ unit: 'day', every: 5 });
    expect(everyIn(dialog).value).toBe('2');
    await press(dialog, 'Save');
    expect(server.now()?.rule).toEqual({ unit: 'week', every: 2, weekdays: [1] });
    await leave(world);
  });

  test('a pause of somebody else’s stands in nobody’s way', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '2');
    server.elsewhere((repeat) =>
      repeat === null ? null : { ...repeat, nextOn: null, pausedAt: '2026-12-30T09:00:00.000Z' },
    );
    await press(dialog, 'Save');
    expect(server.now()?.rule).toEqual({ unit: 'week', every: 2, weekdays: [1] });
    expect(world.view.getByText('Saved. It is still paused')).toBeDefined();
    await leave(world);
  });

  test('deleted by somebody else meanwhile: said, and it can be set again', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '2');
    server.elsewhere(() => null);
    await press(dialog, 'Save');
    says(dialog, 'Somebody has deleted the repeat.');
    await press(dialog, 'Set repeat');
    expect(server.set).toHaveLength(1);
    await leave(world);
  });

  test('is paused and resumed at once, what was typed left as it is', async () => {
    const server = itemRepeatsServer(aRepeat());
    const { world, dialog } = await opened(server);
    await write(everyIn(dialog), '3');
    await press(dialog, 'Pause');
    expect(server.changed.at(-1)).toMatchObject({ paused: true });
    says(dialog, 'Paused since December\u00a030.');
    says(dialog, 'What falls while it is paused is not made.');
    expect(everyIn(dialog).value).toBe('3');
    await press(dialog, 'Resume');
    expect(server.now()?.pausedAt).toBeNull();
    expect(world.view.getByText(`“${TITLE}” goes on. Next: January 4`)).toBeDefined();
    await leave(world);
  });

  test('is deleted once it is asked again, and gone already is what was asked for', async () => {
    const server = itemRepeatsServer(aRepeat(), {
      refuse: (call) =>
        call === 'deleteItemRepeat' ? refused(404, 'ITEM_REPEAT_NOT_FOUND') : null,
    });
    const { world, dialog } = await opened(server);
    await press(dialog, 'Delete repeat');
    const asks = await world.view.findByRole('dialog', { name: 'Delete this repeat?' });
    says(asks, 'The items it made so far stay.');
    expect(server.deleted).toEqual([]);
    await press(asks, 'Delete repeat');
    expect(server.deleted).toEqual([id(1100)]);
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(world.view.getByText(`“${TITLE}” no longer repeats`)).toBeDefined();
    await leave(world);
  });

  test('paused after today’s was made: it goes on with the next, whichever of its items it is opened from', async () => {
    const paused = { nextOn: null, pausedAt: '2026-12-30T09:00:00.000Z', madeOn: '2026-12-30' };
    const server = itemRepeatsServer(
      aRepeat({ ...paused, rule: { unit: 'week', every: 1, weekdays: [3] } }),
    );
    const { world, dialog } = await opened(server);
    says(dialog, 'If it is resumed today: January\u00a06');
    await press(dialog, 'Resume');
    expect(server.now()?.nextOn).toBe('2027-01-06');
    says(dialog, 'Next: January\u00a06, January\u00a013, and January\u00a020');
    await leave(world);
  });

  test('a delete or a pause refused is said, and the window stays', async () => {
    const server = itemRepeatsServer(aRepeat(), {
      refuse: (call) =>
        call === 'deleteItemRepeat' || call === 'updateItemRepeat'
          ? refused(503, 'DATABASE_UNAVAILABLE')
          : null,
    });
    const { world, dialog } = await opened(server);
    await press(dialog, 'Pause');
    says(dialog, 'It wasn’t paused.');
    await press(dialog, 'Delete repeat');
    await press(
      await world.view.findByRole('dialog', { name: 'Delete this repeat?' }),
      'Delete repeat',
    );
    says(dialog, 'The repeat wasn’t deleted.');
    await leave(world);
  });

  test('says why it was not made and what to do, that it has ended, and how it goes on', async () => {
    const failing = itemRepeatsServer(
      aRepeat({
        nextOn: '2026-12-28',
        refusal: { at: '2026-12-30T09:00:00.000Z', reason: 'WIP_LIMIT_REACHED' },
      }),
    );
    const one = await opened(failing);
    says(one.dialog, 'It couldn’t be made on December\u00a028.');
    says(one.dialog, 'move an item out of it, or raise its limit');
    says(one.dialog, 'tried again by itself');
    await leave(one.world);

    const over = itemRepeatsServer(aRepeat({ nextOn: null, endsOn: '2026-12-21' }));
    const two = await opened(over);
    says(two.dialog, 'It has ended: its last day was December\u00a021.');
    expect(within(two.dialog).queryByRole('button', { name: 'Pause' })).toBeNull();
    await person().click(within(two.dialog).getByRole('button', { name: /^Last day/ }));
    await person().click(await two.world.view.findByRole('button', { name: 'None, it goes on' }));
    says(two.dialog, 'Next: January\u00a04');
    await press(two.dialog, 'Save');
    expect(over.changed).toMatchObject([{ endsOn: null }]);
    await leave(two.world);
  });
});

describe('who may', () => {
  test('a member reads another’s with the reason and no way to change it; the lead changes it', async () => {
    const server = itemRepeatsServer(aRepeat({ setBy: IDS.alice }));
    const { world, dialog } = await opened(server, { role: 'member' });
    says(dialog, 'Every Monday');
    says(dialog, 'Set by Ayşe Yılmaz');
    says(dialog, 'Only who set it, the project’s lead, or an owner or an admin can change it.');
    expect(
      within(dialog)
        .getAllByRole('button')
        .map((button) => button.getAttribute('aria-label') ?? button.textContent),
    ).toEqual(['Close', 'Close']);
    await expectNoAxeViolations(dialog);
    await leave(world);

    const lead = await opened(server, {
      role: 'member',
      project: { ...PROJECT, leadId: IDS.me },
    });
    expect(within(lead.dialog).getByRole('button', { name: 'Save' })).toBeDefined();
    await leave(lead.world);
  });

  test('a member changes the one they set', async () => {
    const server = itemRepeatsServer(aRepeat({ setBy: IDS.me }));
    const { world, dialog } = await opened(server, { role: 'member' });
    await press(dialog, 'Pause');
    expect(server.now()?.pausedAt).not.toBeNull();
    await leave(world);
  });

  test('who may not change it reads its last day, of a paused one too', async () => {
    for (const over of [{}, { pausedAt: '2026-12-20T09:00:00.000Z' }]) {
      const theirs = aRepeat({ setBy: IDS.alice, endsOn: '2027-01-08', ...over });
      const { world, dialog } = await opened(itemRepeatsServer(theirs), { role: 'member' });
      says(dialog, 'Last day: January\u00a08');
      await leave(world);
    }
  });

  test('one that has ended tells who may not change it no way to go on', async () => {
    const over = aRepeat({ setBy: IDS.alice, nextOn: null, endsOn: '2026-12-21' });
    const { world, dialog } = await opened(itemRepeatsServer(over), { role: 'member' });
    says(dialog, 'It has ended: its last day was December\u00a021.');
    // Said once.
    expect(dialog.textContent).not.toContain('Last day:');
    expect(dialog.textContent).not.toContain('Choose a later one');
    await leave(world);
  });

  test('one of the project its item was moved out of is that project’s lead’s, not this one’s', async () => {
    const server = itemRepeatsServer(aRepeat({ setBy: IDS.alice }), { of: { projectId: id(701) } });
    const { world, dialog } = await opened(server, {
      role: 'member',
      project: { ...PROJECT, leadId: IDS.me },
    });
    says(dialog, 'Only who set it');
    expect(within(dialog).queryByRole('button', { name: 'Save' })).toBeNull();
    await leave(world);
  });

  test('a guest and an archived project have no way in', async () => {
    const server = itemRepeatsServer(aRepeat());
    for (const over of [
      { guest: true },
      { project: { ...PROJECT, archivedAt: '2026-12-01T09:00:00.000Z' } },
    ]) {
      const world = await open({ ...over, over: server.api, path: `?item=${REPEATED}` });
      expect(world.view.queryByRole('button', { name: /Every Monday/ })).toBeNull();
      fireEvent.contextMenu(rowOf(world, TITLE));
      await settle();
      expect(world.view.queryByRole('menuitem', { name: 'Repeat…' })).toBeNull();
      await leave(world);
    }
  });

  test('a rhythm of a later release says only that it repeats', async () => {
    const server = itemRepeatsServer(aRepeat(), { of: { rule: { unit: 'last-weekday' } } });
    const { world, dialog } = await opened(server);
    says(dialog, 'repeats in a way this version of Purlay doesn’t know');
    expect(within(dialog).queryByRole('textbox')).toBeNull();
    await leave(world);
  });

  test('one that cannot be read is tried again', async () => {
    let down = true;
    const server = itemRepeatsServer(aRepeat(), {
      refuse: (call) => (call === 'itemRepeat' && down ? refused(403, 'FORBIDDEN') : null),
    });
    const { world, dialog } = await opened(server);
    says(dialog, 'How it repeats couldn’t be read');
    down = false;
    await press(dialog, 'Retry');
    says(dialog, 'Every Monday');
    await leave(world);
  });
});

describe('the item’s page', () => {
  test('has a line only for one that repeats, which opens the window and has the focus back', async () => {
    const server = itemRepeatsServer(aRepeat());
    const world = await open({ over: server.api, path: `?item=${REPEATED}` });
    const line = await world.view.findByRole('button', {
      name: 'Every Monday, next January\u00a04',
    });
    await person().click(line);
    const dialog = await world.view.findByRole('dialog', { name: 'Repeat' });
    await settle();
    await press(dialog, 'Pause');
    await press(dialog, 'Cancel');
    const paused = await world.view.findByRole('button', { name: 'Every Monday, paused' });
    expectFocusOn(paused);
    // Deleted there, the line goes; where the focus on it goes is its own test (`item-repeat-line.test.tsx`).
    await person().click(paused);
    const again = await world.view.findByRole('dialog', { name: 'Repeat' });
    await settle();
    await press(again, 'Delete repeat');
    await press(
      await world.view.findByRole('dialog', { name: 'Delete this repeat?' }),
      'Delete repeat',
    );
    expect(must(document.querySelector('[data-item-panel]')).textContent).not.toContain('Repeats');
    await leave(world);

    const plain = await open({ over: itemRepeatsServer(null).api, path: `?item=${REPEATED}` });
    expect(must(document.querySelector('[data-item-panel]')).textContent).not.toContain('Repeats');
    await leave(plain);
  });

  test.each([
    [
      'has the focus',
      (line: HTMLElement): void => {
        line.focus();
      },
    ],
    [
      'was given none by the press, as in Safari',
      (): void => {
        document.getElementById('main')?.focus();
      },
    ],
  ])(
    'keeps the focus where the line went before the window did; the line %s',
    async (_, pressed) => {
      const server = itemRepeatsServer(aRepeat());
      const world = await open({ over: server.api, path: `?item=${REPEATED}` });
      const line = await world.view.findByRole('button', {
        name: 'Every Monday, next January\u00a04',
      });
      pressed(line);
      fireEvent.click(line);
      const dialog = await world.view.findByRole('dialog', { name: 'Repeat' });
      await settle();
      // Deleted by somebody else: the page reads it, and its line goes, while the window still stands.
      server.elsewhere(() => null);
      await write(everyIn(dialog), '2');
      await press(dialog, 'Save');
      expect(line.isConnected).toBe(false);
      await press(dialog, 'Cancel');
      expect(world.view.queryByRole('dialog')).toBeNull();
      expectFocusOn(document.getElementById(`panel-${REPEATED}`));
      await leave(world);
    },
  );
});

describe('in Turkish, and in the workspace’s zone', () => {
  test('the window’s words', async () => {
    const server = itemRepeatsServer(aRepeat({ rule: { unit: 'month', every: 1, day: 31 } }));
    const world = await open({ over: server.api, locale: 'tr' });
    fireEvent.contextMenu(rowOf(world, TITLE));
    await person().click(await world.view.findByRole('menuitem', { name: 'Tekrarla…' }));
    const dialog = await world.view.findByRole('dialog', { name: 'Tekrarla' });
    await settle();
    says(dialog, 'Her ayın 31’inde, kısa aylarda son günü');
    says(dialog, 'Atanan: Dogancan');
    expect(within(dialog).getByRole('button', { name: 'Tekrarı sil' })).toBeDefined();
    expect(within(dialog).getByRole('button', { name: 'Duraklat' })).toBeDefined();
    await leave(world);
  });

  test('half past eleven at night in Istanbul is still that day, in a browser in New York too', async () => {
    const machine = process.env.TZ;
    process.env.TZ = 'America/New_York';
    try {
      // Wednesday the 30th, 23:30 there; Wednesday 15:30 here.
      setSystemTime(new Date('2026-12-30T20:30:00.000Z'));
      const server = itemRepeatsServer(null, { zone: 'Europe/Istanbul' });
      const late = await opened(server, { zone: 'Europe/Istanbul' });
      says(late.dialog, 'Every Wednesday');
      await press(late.dialog, 'month');
      says(late.dialog, 'Every month on the 30th');
      await press(late.dialog, 'Cancel');
      await leave(late.world);
      // Half an hour and a minute later it is the 31st there, and the 30th here still.
      setSystemTime(new Date('2026-12-30T21:01:00.000Z'));
      const next = await opened(itemRepeatsServer(null, { zone: 'Europe/Istanbul' }), {
        zone: 'Europe/Istanbul',
      });
      says(next.dialog, 'Every Thursday');
      says(next.dialog, 'Next: January\u00a07');
      await leave(next.world);
    } finally {
      if (machine === undefined) delete process.env.TZ;
      else process.env.TZ = machine;
    }
  });

  test('today is the workspace’s: past midnight there, a day earlier here', async () => {
    setSystemTime(new Date('2026-12-30T22:30:00.000Z'));
    const server = itemRepeatsServer(null, { zone: 'Europe/Istanbul' });
    const { world, dialog } = await opened(server, { zone: 'Europe/Istanbul' });
    // The 31st there, a Thursday.
    says(dialog, 'Every Thursday');
    says(dialog, 'Next: January\u00a07');
    await leave(world);
  });
});
