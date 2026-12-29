/**
 * When a project is read again (D-514), and how much of it: its items only where their values changed, its fields'
 * definitions alone otherwise. Neither is taken while the person's own save of the items is under way: a read begun before
 * the answer carries them as they were and would land over it. It is owed, and made once, when the last save ends.
 */
import { CancelledError, type QueryClient } from '@tanstack/react-query';
import type { ProjectFields, ProjectField } from '@purlay/types';
import { readAgain } from './cache';
import { keys } from './keys';

/** The saves of one project's items under way, and whether a read of them waits for the last to end. */
interface Saving {
  underWay: number;
  owed: boolean;
  /** The definitions alone are owed; a read of the items owed beside them brings them too. */
  fieldsOwed: boolean;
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
  // A read of the items brings the definitions too: one of them alone, asked before, is older than what this brings.
  void client.cancelQueries({ queryKey: keys.projectFields(workspaceId, projectId), exact: true });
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
  const saving = held.get(name) ?? { underWay: 0, owed: false, fieldsOwed: false };
  held.set(name, saving);
  saving.underWay += 1;
  if (client.isFetching({ queryKey, exact: true }) > 0) saving.owed = true;
  return () => {
    saving.underWay -= 1;
    if (saving.underWay > 0) return;
    held.delete(name);
    // Not `readAgain`: a read still on its way began before the last answer, so it is cancelled for this one.
    if (saving.owed) void client.invalidateQueries({ queryKey, exact: true });
    else if (saving.fieldsOwed) readFieldsAgain(client, workspaceId, projectId);
  };
};

/** How a held snapshot takes its fields' definitions alone; the projects module says it, where the snapshot is read. */
export interface FieldDefinitions {
  readonly read: (
    workspaceId: string,
    projectId: string,
    signal: AbortSignal,
  ) => Promise<ProjectFields>;
  readonly put: (workspaceId: string, projectId: string, fields: readonly ProjectField[]) => void;
}

const definitions = new WeakMap<QueryClient, FieldDefinitions>();

export const keepDefinitions = (client: QueryClient, source: FieldDefinitions): void => {
  definitions.set(client, source);
};

/**
 * The project's fields read again and put into the held snapshot, its items left as they are. The one asked last answers: an
 * earlier read still on its way is let go, or its older fields would land over these. Where they cannot be had alone, the
 * items are read.
 */
const readFieldsAgain = (client: QueryClient, workspaceId: string, projectId: string): void => {
  const source = definitions.get(client);
  const snapshot = keys.projectSnapshot(workspaceId, projectId);
  // A read of the items on its way may have begun before the change: the one that follows it brings the definitions.
  const unread = client.getQueryData(snapshot) === undefined;
  if (
    source === undefined ||
    unread ||
    client.isFetching({ queryKey: snapshot, exact: true }) > 0
  ) {
    readItemsAgain(client, workspaceId, projectId);
    return;
  }
  const saving = savingOf(client, workspaceId, projectId);
  if (saving !== undefined) {
    saving.fieldsOwed = true;
    return;
  }
  const queryKey = keys.projectFields(workspaceId, projectId);
  void client.cancelQueries({ queryKey, exact: true });
  client
    .query({
      queryKey,
      queryFn: ({ signal }) => source.read(workspaceId, projectId, signal),
      staleTime: 0,
    })
    .then(
      (answer) => {
        // A save begun meanwhile holds its row by the fields it was begun with.
        const begun = savingOf(client, workspaceId, projectId);
        if (begun === undefined) source.put(workspaceId, projectId, answer.fields);
        else begun.fieldsOwed = true;
      },
      (failure: unknown) => {
        if (!(failure instanceof CancelledError)) readItemsAgain(client, workspaceId, projectId);
      },
    );
};

/**
 * The person has written the project's fields: a read of the definitions on its way was asked before, so its answer is let go
 * and they are asked for anew. Where the items are read instead (`andAsk` false), that read brings them.
 */
export const dropDefinitionsRead = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  { andAsk }: { readonly andAsk: boolean },
): void => {
  const queryKey = keys.projectFields(workspaceId, projectId);
  if (client.isFetching({ queryKey, exact: true }) === 0) return;
  void client.cancelQueries({ queryKey, exact: true });
  if (andAsk) readFieldsAgain(client, workspaceId, projectId);
};

/** What of a project a change of it moved (`ProjectChangedFrame`). */
export type ProjectChange = 'fields' | 'values';

/** A project told of as changed: what moved of it is read again where it is held. One not read is left unread. */
export const projectChanged = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  what: ProjectChange,
): void => {
  if (what === 'values') readItemsAgain(client, workspaceId, projectId);
  else readFieldsAgain(client, workspaceId, projectId);
  readAgain(client, keys.project(workspaceId, projectId));
};

/** Every project held, whole or its items: what may have changed while no frame of it could arrive. */
export const heldProjects = (
  client: QueryClient,
): readonly { readonly workspaceId: string; readonly projectId: string }[] => {
  const held = client.getQueryCache().findAll({ queryKey: ['work-items'] });
  return held.flatMap(({ queryKey }) => {
    const [, workspaceId, kind, projectId] = queryKey;
    if (typeof workspaceId !== 'string' || typeof projectId !== 'string') return [];
    return kind === 'snapshot' || kind === 'project' ? [{ workspaceId, projectId }] : [];
  });
};
