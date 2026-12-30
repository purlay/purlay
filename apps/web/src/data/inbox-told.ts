/** What is read again as something was told or read in the core's inbox (D-286): the frame says the workspace and nothing else. */
import type { QueryClient } from '@tanstack/react-query';
import { readAgain } from './cache';
import { families, keys } from './keys';

export const inboxTold = (client: QueryClient, workspaceId: string): void => {
  // An open Updates list, in this workspace only.
  readAgain(client, keys.inbox(workspaceId));
  // One of its notices is that a report came (D-479): an open list of them has it.
  readAgain(client, families.reports);
  // Another is that a reminder on an item was told (D-522): the item's open page has it no longer.
  readAgain(client, keys.itemReminders(workspaceId));
};
