/** The client of a person's reminders on an item (D-522): its paths, methods and bodies. */
import { expect, test } from 'bun:test';
import { aReminder } from '../../features/projects/testing/item-reminders-server';
import { IDS } from '../../testing/fixtures';
import { createHttp } from '../http';
import { createItemRemindersApi } from './projects-item-reminders';

test('those on an item are read, one is set, one is taken away, and all of them are listed', async () => {
  const reminder = aReminder();
  const listed = { reminders: [{ ...reminder, item: null }] };
  const answers: unknown[] = [{ itemId: IDS.api, reminders: [reminder] }, reminder, null, listed];
  const calls: unknown[] = [];
  const fetchFn = ((url: string, init: RequestInit) => {
    calls.push([
      `${String(init.method)} ${url}`,
      typeof init.body === 'string' ? (JSON.parse(init.body) as unknown) : undefined,
    ]);
    return Promise.resolve(new Response(JSON.stringify(answers.shift()), { status: 200 }));
  }) as unknown as typeof fetch;
  const api = createItemRemindersApi(createHttp(fetchFn));
  const at = `/api/workspaces/${IDS.workspace}/work-items/${IDS.api}/reminders`;

  expect((await api.itemReminders(IDS.workspace, IDS.api)).reminders).toEqual([reminder]);
  const input = { id: reminder.id, daysBefore: 2 };
  expect(await api.setItemReminder(IDS.workspace, IDS.api, input)).toEqual(reminder);
  await api.removeItemReminder(IDS.workspace, IDS.api, reminder.id);
  expect(await api.myItemReminders(IDS.workspace, 'finished')).toEqual(listed);
  expect(calls).toEqual([
    [`GET ${at}`, undefined],
    [`POST ${at}`, input],
    [`DELETE ${at}/${reminder.id}`, undefined],
    [`GET /api/workspaces/${IDS.workspace}/item-reminders?items=finished`, undefined],
  ]);
});
