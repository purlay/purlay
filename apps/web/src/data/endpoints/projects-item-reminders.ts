// The person's own reminders on one item (D-522): those they have, one more, and one taken away.
import { ItemReminder, ItemReminders, type SetItemReminderRequest } from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ItemRemindersApi {
  /** The caller's own on the item, the soonest first, those that sleep last. */
  readonly itemReminders: (
    workspaceId: string,
    itemId: string,
    signal?: AbortSignal,
  ) => Promise<ItemReminders>;
  /** One more; the same id, moment or days again answers the one there is. */
  readonly setItemReminder: (
    workspaceId: string,
    itemId: string,
    input: SetItemReminderRequest,
  ) => Promise<ItemReminder>;
  readonly removeItemReminder: (
    workspaceId: string,
    itemId: string,
    reminderId: string,
  ) => Promise<void>;
}

const listAt = (workspaceId: string, itemId: string): string =>
  `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}/reminders`;

export const createItemRemindersApi = (http: Http): ItemRemindersApi => ({
  itemReminders: (workspaceId, itemId, signal) =>
    http.request('GET', listAt(workspaceId, itemId), ItemReminders, options({}, signal)),
  setItemReminder: (workspaceId, itemId, input) =>
    http.request('POST', listAt(workspaceId, itemId), ItemReminder, options({ body: input })),
  removeItemReminder: (workspaceId, itemId, reminderId) =>
    http.send('DELETE', `${listAt(workspaceId, itemId)}/${at(reminderId)}`, options()),
});
