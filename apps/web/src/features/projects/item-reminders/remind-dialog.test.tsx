/** Remind me (D-522): set from the item's menu, said on its page, taken away there, whatever becomes of the answer. */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { fireEvent, waitFor, within } from '@testing-library/react';
import type { ItemReminder } from '@purlay/types';
import { ApiError } from '../../../data/errors';
import { personLeft } from '../../../lib/page-person';
import { expectNoAxeViolations } from '../../../testing/axe';
import { installDom } from '../../../testing/dom';
import { expectFocusOn } from '../../../testing/focus';
import { person } from '../../../testing/user';
import {
  REMINDED,
  aReminder,
  itemRemindersServer,
  type ItemRemindersServer,
} from '../testing/item-reminders-server';
import {
  ITEMS,
  PROJECT,
  clearToasts,
  id,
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
const DUE = '2027-01-08';
const ON_PAGE = `?item=${REMINDED}`;
const dueIn = (dueOn: string | null): typeof ITEMS =>
  ITEMS.map((each) => (each.id === REMINDED ? { ...each, dueOn } : each));

type Opening = NonNullable<Parameters<typeof open>[0]>;
const worldOf = (server: ItemRemindersServer, over: Opening = {}): Promise<World> =>
  open({ items: dueIn(DUE), ...over, over: { ...server.api, ...over.over } });

const fromMenu = async (world: World, title = TITLE): Promise<HTMLElement> => {
  fireEvent.contextMenu(rowOf(world, title));
  await person().click(await world.view.findByRole('menuitem', { name: 'Remind me…' }));
  const dialog = await world.view.findByRole('dialog', { name: 'Remind me' });
  await settle();
  return dialog;
};
const opened = async (
  server: ItemRemindersServer,
  over: Opening = {},
): Promise<{ readonly world: World; readonly dialog: HTMLElement }> => {
  const world = await worldOf(server, over);
  return { world, dialog: await fromMenu(world) };
};
const press = async (dialog: HTMLElement, name: string | RegExp): Promise<void> => {
  await person().click(within(dialog).getByRole('button', { name }));
  await settle();
};
const pick = (dialog: HTMLElement, name: RegExp): Promise<void> =>
  person().click(within(dialog).getByRole('radio', { name }));
const offered = (dialog: HTMLElement): readonly (string | null)[] =>
  [...dialog.querySelectorAll('label:has([type="radio"])')].map((label) => label.textContent);
const lineOf = (world: World, label = 'Reminder'): HTMLElement | null =>
  world.view.queryByText(label)?.closest('div')?.querySelector('button') ?? null;

const daysBefore = (days: number, over: Partial<ItemReminder> = {}): ItemReminder =>
  aReminder({
    id: id(960 + days),
    remindAt: null,
    daysBefore: days,
    tellsAt: `2027-01-0${String(8 - days)}T09:00:00.000Z`,
    ...over,
  });

describe('a reminder set on an item', () => {
  test('tomorrow is chosen already: Enter sets it, says when, and closes', async () => {
    const server = itemRemindersServer([], { dueOn: DUE });
    const { world, dialog } = await opened(server);
    expect(offered(dialog)).toEqual([
      'TomorrowThu, Dec 31 at 09:00',
      'Next MondayMon, Jan 4 at 09:00',
      'On the due dateFri, Jan 8 at 09:00',
      '1 day before the due dateThu, Jan 7 at 09:00',
      '2 days before the due dateWed, Jan 6 at 09:00',
      '1 week before the due dateFri, Jan 1 at 09:00',
      'Another day and time',
    ]);
    // Said where the moment is chosen: when nothing will come of it.
    expect(dialog.textContent).toContain(
      'If the item is finished, in the trash or in an archived project by then, you are not.',
    );
    expect(dialog.textContent).toContain('A reminder set by the due date moves with it.');
    expectFocusOn(within(dialog).getByRole('radio', { name: /^Tomorrow/ }));
    await expectNoAxeViolations(dialog);

    await press(dialog, 'Set reminder');
    expect(server.asked).toEqual([
      { id: expect.any(String) as string, remindAt: '2026-12-31T09:00:00.000Z' },
    ]);
    expect(world.view.getByText('Reminder set: Tomorrow at 09:00')).toBeDefined();
    await settleHold();
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });

  test('days before the due date are asked for as days, and the item’s page says them', async () => {
    const server = itemRemindersServer([], { dueOn: DUE });
    const world = await worldOf(server, { path: ON_PAGE });
    expect(lineOf(world) === null).toBe(true);
    const dialog = await fromMenu(world);
    await pick(dialog, /^2 days before/);
    await press(dialog, 'Set reminder');
    await settleHold();
    expect(server.asked).toEqual([{ id: expect.any(String) as string, daysBefore: 2 }]);
    expect(lineOf(world)?.textContent).toBe('2 days before the due date (Wed, Jan 6 at 09:00)');
    await leave(world);
  });

  test.each([
    ['no due date', null],
    ['one that is past', '2026-12-29'],
  ])('an item with %s is offered no days before it, nor told that they move', async (_, dueOn) => {
    const { world, dialog } = await opened(itemRemindersServer(), { items: dueIn(dueOn) });
    expect(offered(dialog)).toEqual([
      'TomorrowThu, Dec 31 at 09:00',
      'Next MondayMon, Jan 4 at 09:00',
      'Another day and time',
    ]);
    expect(dialog.textContent).not.toContain('moves with it');
    await leave(world);
  });

  test('a time of one’s own is refused at its field while it is past, and sent once it is not', async () => {
    setSystemTime(new Date('2026-12-30T10:00:00.000Z'));
    const server = itemRemindersServer();
    const { world, dialog } = await opened(server, { items: dueIn(null) });
    await pick(dialog, /^Another day/);
    const time = within(dialog).getByLabelText('Time');
    expect(time).toHaveProperty('value', '09:00');
    fireEvent.change(time, { target: { value: '' } });
    await press(dialog, 'Set reminder');
    expect(within(dialog).getByRole('alert').textContent).toContain('Choose a day and a time.');
    expect(time.getAttribute('aria-invalid')).toBe('true');
    fireEvent.change(time, { target: { value: '16:45' } });
    // The window stood open until the time had passed.
    setSystemTime(new Date('2026-12-31T16:45:00.000Z'));
    await press(dialog, 'Set reminder');
    expect(server.asked).toEqual([]);
    expect(within(dialog).getByRole('alert').textContent).toContain('at least a minute from now');
    fireEvent.change(time, { target: { value: '18:00' } });
    await press(dialog, 'Set reminder');
    expect(server.asked).toEqual([
      { id: expect.any(String) as string, remindAt: '2026-12-31T18:00:00.000Z' },
    ]);
    await leave(world);
  });

  test('the day of one’s own is typed as any other, and the time kept beside it', async () => {
    const server = itemRemindersServer();
    const { world, dialog } = await opened(server, { items: dueIn(null) });
    await pick(dialog, /^Another day/);
    await person().click(within(dialog).getByRole('button', { name: /^Day: / }));
    const field = await world.view.findByRole('textbox', { name: 'Day' });
    await person().clear(field);
    await person().type(field, '2027-02-03{Enter}');
    await settle();
    await press(dialog, 'Set reminder');
    expect(server.asked[0]?.remindAt).toBe('2027-02-03T09:00:00.000Z');
    await leave(world);
  });

  test('asked again after a lost answer it is one reminder, and another choice is another', async () => {
    const server = itemRemindersServer([], {
      dueOn: DUE,
      lose: (call, times) => call === 'setItemReminder' && times === 1,
      refuse: (call, times) =>
        call === 'setItemReminder' && times === 2 ? new ApiError(0, 'NETWORK', 'Lost.') : null,
    });
    const { world, dialog } = await opened(server);
    await pick(dialog, /^On the due date/);
    await press(dialog, 'Set reminder');
    expect(within(dialog).getAllByRole('alert')[0]?.textContent).toContain(
      'The reminder was not set.',
    );
    // It was: read again, it stands among those there are and is offered no more.
    expect(within(dialog).getByText('Your reminders')).toBeDefined();
    expect(offered(dialog)).not.toContain('On the due dateFri, Jan 8 at 09:00');
    await pick(dialog, /^Next Monday/);
    await press(dialog, 'Set reminder');
    await press(dialog, 'Set reminder');
    const [first, second, third] = server.asked.map((each) => each.id);
    expect(second).not.toBe(first);
    expect(third).toBe(second);
    expect(server.now()).toHaveLength(2);
    await leave(world);
  });

  test.each([
    ['item', 'You have 5 reminders on this item'],
    ['open', 'You have 200 reminders on open items in this workspace'],
    ['kept', 'You have 1,000 reminders in this workspace, those on finished items among them'],
  ] as const)('over the most (%s) it says which and what to do', async (scope, words) => {
    const { world, dialog } = await opened(
      itemRemindersServer([], {
        refuse: (call) => {
          if (call !== 'setItemReminder') return null;
          const full = new ApiError(409, 'ITEM_REMINDERS_LIMIT', 'Full.');
          return Object.assign(full, { reminderLimit: scope });
        },
      }),
    );
    await press(dialog, 'Set reminder');
    expect(within(dialog).getByRole('alert').textContent).toContain(words);
    await leave(world);
  });

  test.each([
    ['daysBefore', 'That moment has passed or the due date has moved.'],
    ['itemId', 'This item is finished.'],
  ])('what changed meanwhile (%s) is said in the window', async (field, words) => {
    const { world, dialog } = await opened(
      itemRemindersServer([], {
        refuse: (call) =>
          call === 'setItemReminder'
            ? new ApiError(400, 'VALIDATION_FAILED', 'No.', { [field]: 'No.' })
            : null,
      }),
    );
    await press(dialog, 'Set reminder');
    expect(within(dialog).getByRole('alert').textContent).toContain(words);
    await leave(world);
  });

  test('the fifth is set and the window closes as after any other; what was there is not moved under the press', async () => {
    const server = itemRemindersServer(
      [0, 1, 2, 7].map((days) =>
        daysBefore(days, days === 7 ? { tellsAt: '2027-01-01T09:00:00.000Z' } : {}),
      ),
      { dueOn: DUE },
    );
    const { world, dialog } = await opened(server);
    await press(dialog, 'Set reminder');
    expect(server.now()).toHaveLength(5);
    expect(within(dialog).getAllByRole('button', { name: /^Remove: / })).toHaveLength(4);
    await settleHold();
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });

  test('it is on the item’s page by the answer alone, in its place, where no reading follows', async () => {
    let down = false;
    const server = itemRemindersServer([aReminder()], {
      dueOn: DUE,
      refuse: (call) =>
        call === 'itemReminders' && down ? new ApiError(400, 'VALIDATION_FAILED', 'No.') : null,
    });
    const world = await worldOf(server, { path: ON_PAGE });
    const dialog = await fromMenu(world);
    down = true;
    await press(dialog, 'Set reminder');
    await settleHold();
    expect(lineOf(world)?.textContent).toBe('Tomorrow at 09:00, and 1 more');
    await leave(world);
  });

  test('a window open over midnight sets the day it says, and says the one it was set for', async () => {
    setSystemTime(new Date('2026-12-30T23:59:00.000Z'));
    const server = itemRemindersServer([], { dueOn: DUE });
    const { world, dialog } = await opened(server);
    setSystemTime(new Date('2026-12-31T00:05:00.000Z'));
    await press(dialog, 'Set reminder');
    // Nobody has looked away and the timer has not run yet: it still says the 31st, which is today by now.
    expect(server.asked[0]?.remindAt).toBe('2026-12-31T09:00:00.000Z');
    expect(world.view.getByText('Reminder set: Today at 09:00')).toBeDefined();
    await leave(world);
  });

  test('looked at again after midnight, tomorrow is another day', async () => {
    const { world, dialog } = await opened(itemRemindersServer());
    setSystemTime(new Date('2026-12-31T08:00:00.000Z'));
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(offered(dialog)[0]).toBe('TomorrowFri, Jan 1 at 09:00');
    await leave(world);
  });

  test('where the workspace’s clocks say another time, its own is said', async () => {
    const words = 'come at 09:00 in the workspace’s time zone (Pacific/Auckland)';
    const far = await opened(itemRemindersServer([], { dueOn: DUE }), { zone: 'Pacific/Auckland' });
    // Nine on the 8th there is the evening before here.
    expect(offered(far.dialog)).toContain('On the due dateThu, Jan 7 at 20:00');
    expect(far.dialog.textContent).toContain(words);
    await leave(far.world);
    const undated = await opened(itemRemindersServer(), {
      zone: 'Pacific/Auckland',
      items: dueIn(null),
    });
    expect(undated.dialog.textContent).not.toContain(words);
    await leave(undated.world);
    const full = [0, 1, 2, 3, 4].map((days) =>
      daysBefore(days, { tellsAt: `2027-01-0${String(7 - days)}T20:00:00.000Z` }),
    );
    const shut = await opened(itemRemindersServer(full), { zone: 'Pacific/Auckland' });
    expect(shut.dialog.textContent).toContain(words);
    await leave(shut.world);
    const here = await opened(itemRemindersServer([], { dueOn: DUE }));
    expect(here.dialog.textContent).not.toContain('time zone');
    await leave(here.world);
  });

  test('half a year away or more, the year is said', async () => {
    const { world, dialog } = await opened(itemRemindersServer(), { items: dueIn('2027-09-27') });
    expect(offered(dialog)).toContain('On the due dateMon, Sep 27, 2027 at 09:00');
    expect(offered(dialog)[0]).toBe('TomorrowThu, Dec 31 at 09:00');
    await leave(world);
  });

  test('why it was refused goes as something else is chosen', async () => {
    const { world, dialog } = await opened(
      itemRemindersServer([], {
        refuse: (call) => (call === 'setItemReminder' ? new ApiError(0, 'NETWORK', 'No.') : null),
      }),
    );
    await press(dialog, 'Set reminder');
    expect(within(dialog).queryByRole('alert') === null).toBe(false);
    await pick(dialog, /^Next Monday/);
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await leave(world);
  });

  test('a time that will not do has the focus, and why goes as another is written', async () => {
    const { world, dialog } = await opened(itemRemindersServer());
    await pick(dialog, /^Another day/);
    const time = within(dialog).getByLabelText('Time');
    fireEvent.change(time, { target: { value: '' } });
    await press(dialog, 'Set reminder');
    await waitFor(() => {
      expectFocusOn(time);
    });
    fireEvent.change(time, { target: { value: '18:00' } });
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(time.getAttribute('aria-invalid')).not.toBe('true');
    await leave(world);
  });

  test('the item gone under the open window, the window does not open by itself as it comes back', async () => {
    const { world } = await opened(itemRemindersServer([aReminder()]));
    const item = must(ITEMS.find((each) => each.id === REMINDED));
    await world.elsewhere((all) => all.filter((each) => each.id !== REMINDED));
    expect(world.view.queryByRole('dialog')).toBeNull();
    await world.elsewhere((all) => [...all, item]);
    expect(rowOf(world, TITLE)).toBeDefined();
    expect(world.view.queryByRole('dialog')).toBeNull();
    await leave(world);
  });
});

describe('the reminders there are', () => {
  test('are on the item’s page, the soonest first, and open the window that takes them away', async () => {
    const server = itemRemindersServer([aReminder(), daysBefore(1)]);
    const world = await worldOf(server, { path: ON_PAGE });
    const line = must(lineOf(world));
    expect(line.textContent).toBe('Sat, Jan 2 at 09:00, and 1 more');
    await person().click(line);
    const dialog = await world.view.findByRole('dialog', { name: 'Remind me' });
    await settle();
    expect(dialog.textContent).toContain('Sat, Jan 2 at 09:00');
    expect(dialog.textContent).toContain('1 day before the due dateThu, Jan 7 at 09:00');

    await press(dialog, 'Remove: Sat, Jan 2 at 09:00');
    expect(server.removed).toEqual([aReminder().id]);
    expect(world.view.getByText('Reminder removed')).toBeDefined();
    expectFocusOn(within(dialog).getByRole('heading', { name: 'Remind me' }));
    await press(dialog, 'Remove: 1 day before the due date');
    expect(within(dialog).queryByText('Your reminders')).toBeNull();
    await press(dialog, 'Cancel');
    expect(lineOf(world) === null).toBe(true);
    // The line that opened it has gone: the focus is at the panel's head, not on the page under it.
    expectFocusOn(must(document.getElementById(`panel-${REMINDED}`)));
    await leave(world);
  });

  test('the line it was opened from gone and another come: the panel’s head has the focus after it', async () => {
    const server = itemRemindersServer([aReminder()], { dueOn: DUE });
    const world = await worldOf(server, { path: ON_PAGE });
    const line = must(lineOf(world));
    await person().click(line);
    const dialog = await world.view.findByRole('dialog', { name: 'Remind me' });
    await settle();
    await press(dialog, 'Remove: Sat, Jan 2 at 09:00');
    await press(dialog, 'Set reminder');
    await settleHold();
    expect(world.view.queryByRole('dialog')).toBeNull();
    expect(line.isConnected).toBe(false);
    expect(lineOf(world)?.textContent).toBe('Tomorrow at 09:00');
    expectFocusOn(must(document.getElementById(`panel-${REMINDED}`)));
    await leave(world);
  });

  test('one told or taken away meanwhile is gone, as was asked; one refused stays with why', async () => {
    let refused = true;
    const server = itemRemindersServer([aReminder(), daysBefore(1)], {
      refuse: (call) =>
        call === 'removeItemReminder' && refused ? new ApiError(0, 'NETWORK', 'Lost.') : null,
    });
    const { world, dialog } = await opened(server);
    await press(dialog, 'Remove: Sat, Jan 2 at 09:00');
    expect(within(dialog).getByRole('alert').textContent).toContain(
      'The reminder was not removed.',
    );
    refused = false;
    server.elsewhere([daysBefore(1)]);
    await press(dialog, 'Remove: Sat, Jan 2 at 09:00');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    expect(within(dialog).queryByRole('button', { name: /^Remove: Sat/ })).toBeNull();
    await leave(world);
  });

  test('one is taken away at a time, and is gone by the answer alone where no reading follows', async () => {
    let down = false;
    const answer = Promise.withResolvers<undefined>();
    const server = itemRemindersServer([aReminder(), daysBefore(1)], {
      refuse: (call) =>
        call === 'itemReminders' && down ? new ApiError(400, 'VALIDATION_FAILED', 'No.') : null,
    });
    const { world, dialog } = await opened(server, {
      over: {
        removeItemReminder: async (...asked) => {
          await answer.promise;
          await server.api.removeItemReminder(...asked);
        },
      },
    });
    down = true;
    const first = within(dialog).getByRole('button', { name: /^Remove: Sat/ });
    const second = within(dialog).getByRole('button', { name: /^Remove: 1 day/ });
    fireEvent.click(first);
    fireEvent.click(second);
    fireEvent.click(first);
    expect(second.getAttribute('aria-disabled')).toBe('true');
    answer.resolve(undefined);
    await settle();
    expect(server.removed).toEqual([aReminder().id]);
    expect(within(dialog).getAllByRole('button', { name: /^Remove: / })).toHaveLength(1);
    await leave(world);
  });

  test('five are the most: nothing is offered until one is taken away', async () => {
    const server = itemRemindersServer([0, 1, 2, 3, 4].map((days) => daysBefore(days)));
    const { world, dialog } = await opened(server);
    expect(offered(dialog)).toEqual([]);
    expect(dialog.textContent).toContain('You have 5 reminders on this item');
    await press(dialog, 'Remove: 4 days before the due date');
    expect(offered(dialog)).toHaveLength(4);
    await leave(world);
  });

  test('one that rests says why, and can be taken away on a finished item', async () => {
    const told = daysBefore(1, { tellsAt: null });
    const done = ITEMS.map((each) =>
      each.id === REMINDED ? { ...each, dueOn: DUE, state: 'done' as const } : each,
    );
    for (const [over, line, shut] of [
      [{}, 'Told for this due date', null],
      [{ items: dueIn(null) }, 'Waits for a due date', null],
      [{ items: done }, 'Not told while the item is finished', 'Open it again'],
      [
        { project: { ...PROJECT, archivedAt: '2026-12-01T09:00:00.000Z' } },
        'Not told while the project is archived',
        'Restore it',
      ],
    ] as const) {
      const world = await worldOf(itemRemindersServer([told]), { ...over, path: ON_PAGE });
      const button = must(lineOf(world));
      expect(button.textContent).toBe(`1 day before the due date (${line})`);
      await person().click(button);
      const dialog = await world.view.findByRole('dialog', { name: 'Remind me' });
      await settle();
      expect(offered(dialog).length === 0).toBe(shut !== null);
      if (shut !== null) {
        expect(dialog.textContent).toContain(shut);
        await press(dialog, 'Remove: 1 day before the due date');
        expect(within(dialog).queryByText('Your reminders')).toBeNull();
      }
      await leave(world);
    }
  });

  test('a guest has theirs; a finished item and an archived project offer none in the menu', async () => {
    const server = itemRemindersServer([aReminder()]);
    const guest = await worldOf(server, { guest: true, path: ON_PAGE });
    expect(lineOf(guest) === null).toBe(false);
    expect(within(await fromMenu(guest)).getAllByRole('radio').length).toBeGreaterThan(0);
    await leave(guest);
    const archived = { ...PROJECT, archivedAt: '2026-12-01T09:00:00.000Z' };
    const world = await worldOf(server, { project: archived });
    fireEvent.contextMenu(rowOf(world, TITLE));
    await settle();
    expect(world.view.queryByRole('menuitem', { name: 'Remind me…' })).toBeNull();
    await leave(world);
  });

  test('another device’s change is read as the page gets the focus back', async () => {
    const server = itemRemindersServer();
    const world = await worldOf(server, { path: ON_PAGE });
    server.elsewhere([aReminder({ remindAt: '2026-12-31T09:00:00.000Z' })]);
    window.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(lineOf(world)?.textContent).toBe('Tomorrow at 09:00');
    await leave(world);
  });

  test('a due date changed on the item’s page moves what the line says, once it is saved', async () => {
    const server = itemRemindersServer([daysBefore(1)]);
    const world = await worldOf(server, { path: ON_PAGE });
    expect(lineOf(world)?.textContent).toContain('Thu, Jan 7 at 09:00');
    server.elsewhere([daysBefore(1, { tellsAt: '2027-01-14T09:00:00.000Z' })]);
    const panel = within(must(document.querySelector<HTMLElement>('[data-item-panel]')));
    await person().click(panel.getByRole('button', { name: 'Due: Jan 8' }));
    const field = await world.view.findByRole('textbox', { name: 'Due' });
    await person().clear(field);
    await person().type(field, '2027-01-15{Enter}');
    await settle();
    expect(lineOf(world)?.textContent).toBe('1 day before the due date (Thu, Jan 14 at 09:00)');
    await leave(world);
  });

  test('those that cannot be read are tried again', async () => {
    let down = true;
    const server = itemRemindersServer([aReminder()], {
      refuse: (call) =>
        call === 'itemReminders' && down ? new ApiError(403, 'FORBIDDEN', 'No.') : null,
    });
    const { world, dialog } = await opened(server);
    expect(dialog.textContent).toContain('Your reminders could not be loaded');
    down = false;
    await press(dialog, 'Retry');
    expect(within(dialog).getByText('Your reminders')).toBeDefined();
    await leave(world);
  });
});

test('in Turkish it says what a Turkish reader expects', async () => {
  const server = itemRemindersServer([daysBefore(7, { tellsAt: '2027-01-01T09:00:00.000Z' })]);
  const world = await worldOf(server, { locale: 'tr', path: ON_PAGE });
  expect(
    world.view.getByRole('button', { name: 'Son tarihten 1 hafta önce (1 Oca Cum 09:00)' }),
  ).toBeDefined();
  fireEvent.contextMenu(rowOf(world, TITLE));
  await person().click(await world.view.findByRole('menuitem', { name: 'Bana hatırlat…' }));
  const dialog = await world.view.findByRole('dialog', { name: 'Bana hatırlat' });
  await settle();
  expect(offered(dialog)[0]).toBe('Yarın31 Ara Per 09:00');
  expect(dialog.textContent).toContain('Yalnız size hatırlatılır.');
  await leave(world);
});
