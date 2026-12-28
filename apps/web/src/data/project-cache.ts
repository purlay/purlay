/**
 * When a project is read again (D-514). Its items are not read while the person's own save of them is under way: a read
 * begun before the answer carries them as they were and would land over it. It is owed, and made once, when the last save
 * ends.
 */
import type { QueryClient } from '@tanstack/react-query';
import { readAgain } from './cache';
import { keys } from './keys';

/** The saves of one project's items under way, and whether a read of them waits for the last to end. */
interface Saving {
  underWay: number;
  owed: boolean;
}

const savings = new WeakMap<QueryClient, Map<string, Saving>>();

const savingOf = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): Saving | undefined => savings.get(client)?.get(`${workspaceId}/${projectId}`);

/** The project's items read again where they are held: now, or after the last save of them under way. */
export const readItemsAgain = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): void => {
  const saving = savingOf(client, workspaceId, projectId);
  if (saving === undefined) readAgain(client, keys.projectSnapshot(workspaceId, projectId));
  else saving.owed = true;
};

/**
 * A save of the project's items begins; answers what ends it. Called before the save lets go of the read on its way, which
 * is then owed.
 */
export const savingItems = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): (() => void) => {
  const queryKey = keys.projectSnapshot(workspaceId, projectId);
  const name = `${workspaceId}/${projectId}`;
  const held = savings.get(client) ?? new Map<string, Saving>();
  savings.set(client, held);
  const saving = held.get(name) ?? { underWay: 0, owed: false };
  held.set(name, saving);
  saving.underWay += 1;
  if (client.isFetching({ queryKey, exact: true }) > 0) saving.owed = true;
  return () => {
    saving.underWay -= 1;
    if (saving.underWay > 0) return;
    held.delete(name);
    // Not `readAgain`: a read still on its way began before the last answer, so it is cancelled for this one.
    if (saving.owed) void client.invalidateQueries({ queryKey, exact: true });
  };
};

/**
 * A project told of as changed: its items, which carry its fields and their options, and the project itself are read again
 * where they are held. One not read is left unread.
 */
export const projectChanged = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): void => {
  readItemsAgain(client, workspaceId, projectId);
  readAgain(client, keys.project(workspaceId, projectId));
};

/** Every held project read again, after a time no frame of them could arrive. */
export const heldProjectsAgain = (client: QueryClient): void => {
  const held = client.getQueryCache().findAll({ queryKey: ['work-items'] });
  for (const { queryKey } of held) {
    const [, workspaceId, kind, projectId] = queryKey;
    if (typeof workspaceId !== 'string' || typeof projectId !== 'string') continue;
    if (kind === 'snapshot') readItemsAgain(client, workspaceId, projectId);
    else if (kind === 'project') readAgain(client, queryKey);
  }
};
