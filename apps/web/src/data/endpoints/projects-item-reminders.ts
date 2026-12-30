// The person's own reminders on items (D-522): those on one item, one more, one taken away, and all of them over the workspace.
import {
  ItemReminder,
  ItemReminders,
  MyItemReminders,
  type MyItemRemindersQuery,
  type SetItemReminderRequest,
} from '@purlay/types';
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
  /** All of the caller's over the workspace, on open items or on the others, each with its item. */
  readonly myItemReminders: (
    workspaceId: string,
    items: NonNullable<MyItemRemindersQuery['items']>,
    signal?: AbortSignal,
  ) => Promise<MyItemReminders>;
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
  myItemReminders: (workspaceId, items, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/item-reminders`,
      MyItemReminders,
      options({ query: { items } }, signal),
    ),
});
