/** The item's page says what the server last said of the person's reminders (D-522), and when it asks again. */
import { afterEach, beforeEach, describe, expect, setSystemTime, test } from 'bun:test';
import { fireEvent, within } from '@testing-library/react';
import type { ItemReminder } from '@purlay/types';
import { personLeft } from '../../../lib/page-person';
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
  clearToasts,
  leave,
  must,
  open,
  rowOf,
  settle,
  tallViewports,
  type World,
} from '../testing/project-world';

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

const items = ITEMS.map((each) => (each.id === REMINDED ? { ...each, dueOn: '2027-01-08' } : each));
const dayBefore = (tellsAt: string): ItemReminder =>
  aReminder({ remindAt: null, daysBefore: 1, tellsAt });

/** The item's page, and how often each item's reminders were asked for. */
const page = async (
  server: ItemRemindersServer,
  arrives?: () => Promise<void>,
): Promise<{ readonly world: World; readonly asked: string[] }> => {
  const asked: string[] = [];
  const world = await open({
    items,
    path: `?item=${REMINDED}`,
    ...(arrives === undefined ? {} : { arrives }),
    over: {
      ...server.api,
      itemReminders: (workspaceId, itemId) => {
        asked.push(itemId);
        return server.api.itemReminders(workspaceId, itemId);
      },
    },
  });
  return { world, asked };
};
const lineOf = (world: World): HTMLElement | null =>
  world.view.queryByText('Reminder')?.closest('div')?.querySelector('button') ?? null;
const says = (world: World): string | null => lineOf(world)?.textContent ?? null;
const dueOn = async (world: World, day: string): Promise<void> => {
  const panel = within(must(document.querySelector<HTMLElement>('[data-item-panel]')));
  await person().click(panel.getByRole('button', { name: /^Due: / }));
  const field = await world.view.findByRole('textbox', { name: 'Due' });
  await person().clear(field);
  await person().type(field, `${day}{Enter}`);
  await settle();
};

describe('the line is asked for again', () => {
  test('after the last of two changes on their way at once, not after the first alone', async () => {
    const answers = [Promise.withResolvers<undefined>(), Promise.withResolvers<undefined>()];
    const [first, second] = answers;
    let sent = 0;
    const server = itemRemindersServer([dayBefore('2027-01-07T09:00:00.000Z')]);
    const { world } = await page(server, async () => {
      sent += 1;
      await answers[sent - 1]?.promise;
    });
    await dueOn(world, '2027-01-19');
    await dueOn(world, '2027-01-29');
    server.elsewhere([dayBefore('2027-01-18T09:00:00.000Z')]);
    setSystemTime(new Date('2026-12-30T10:00:05.000Z'));
    first?.resolve(undefined);
    await settle();
    server.elsewhere([dayBefore('2027-01-28T09:00:00.000Z')]);
    setSystemTime(new Date('2026-12-30T10:00:10.000Z'));
    second?.resolve(undefined);
    await settle();
    expect(says(world)).toBe('1 day before the due date (Thu, Jan 28 at 09:00)');
    await leave(world);
  });

  test('as the day turns: what was tomorrow is today', async () => {
    const at = '2026-12-31T09:00:00.000Z';
    const server = itemRemindersServer([aReminder({ remindAt: at, tellsAt: at })]);
    const { world, asked } = await page(server);
    expect(says(world)).toBe('Tomorrow at 09:00');
    asked.length = 0;
    setSystemTime(new Date('2026-12-31T08:00:00.000Z'));
    document.dispatchEvent(new Event('visibilitychange'));
    await settle();
    expect(says(world)).toBe('Today at 09:00');
    expect(asked).not.toEqual([]);
    await leave(world);
  });

  test('as the window itself is looked at again, its tab never hidden: one that was told is gone', async () => {
    const server = itemRemindersServer([aReminder()]);
    const { world } = await page(server);
    expect(says(world)).toBe('Sat, Jan 2 at 09:00');
    server.elsewhere([]);
    window.dispatchEvent(new Event('focus'));
    await settle();
    expect(lineOf(world) === null).toBe(true);
    await leave(world);
  });

  test('as it is shown anew, another item’s page asking for its own once', async () => {
    const server = itemRemindersServer([aReminder()]);
    const { world, asked } = await page(server);
    asked.length = 0;
    const other = must(ITEMS.find((each) => each.title === 'Kira sözleşmesi'));
    await person().click(within(rowOf(world, other.title)).getByText(other.title));
    await settle();
    expect(lineOf(world) === null).toBe(true);
    expect(asked).toEqual([other.id]);
    server.elsewhere([aReminder({ remindAt: '2026-12-31T09:00:00.000Z' })]);
    const reminded = must(ITEMS.find((each) => each.id === REMINDED));
    await person().click(within(rowOf(world, reminded.title)).getByText(reminded.title));
    await settle();
    expect(says(world)).toBe('Tomorrow at 09:00');
    await leave(world);
  });
});

test('a press that gives the line no focus, as Safari’s, still has it back when the window closes', async () => {
  const { world } = await page(itemRemindersServer([aReminder()]));
  const line = must(lineOf(world));
  fireEvent.click(line);
  await world.view.findByRole('dialog', { name: 'Remind me' });
  await settle();
  fireEvent.keyDown(must(document.activeElement), { key: 'Escape' });
  await settle();
  expectFocusOn(line);
  await leave(world);
});
