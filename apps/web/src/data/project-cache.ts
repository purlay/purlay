/**
 * When a project is read again (D-514), and how much of it: its items only where their values changed, its fields'
 * definitions alone otherwise. Neither is taken while the person's own save of the items is under way: a read begun before
 * the answer carries them as they were and would land over it. It is owed, and made once, when the last save ends.
 */
import { CancelledError, hashKey, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type { ProjectFields, ProjectField } from '@purlay/types';
import { readAgain } from './cache';
import { isApiError, isTransient } from './errors';
import { HELD_READ_LONGEST_WAIT_MS, HELD_READ_WAIT_MS } from './held-read';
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
  /** Spreads the askings again of those refused together. */
  readonly random: () => number;
}

const definitions = new WeakMap<QueryClient, FieldDefinitions>();

export const keepDefinitions = (client: QueryClient, source: FieldDefinitions): void => {
  definitions.set(client, source);
};

/** Whether the same request may be answered later: not a refusal, nor a server without the route. */
const mayAnswerLater = (error: unknown): boolean =>
  isTransient(error) || (isApiError(error) && error.status >= 500);

/** Never sooner than the server asked, and up to twice as long, so those refused together do not all ask together. */
const waitAfter = (failures: number, error: unknown, random: () => number): number => {
  const grown = Math.min(HELD_READ_WAIT_MS * 2 ** failures, HELD_READ_LONGEST_WAIT_MS);
  const asked = isApiError(error) ? (error.retryAfter ?? 0) * 1_000 : 0;
  return Math.max(asked, grown) + Math.floor(random() * grown);
};

/**
 * The reads of definitions between a failure and the asking again, by their key: nothing of theirs is on its way, so the
 * asking to come is after whatever is heard now. One being asked again is not among them.
 */
const waitingOut = new WeakMap<QueryClient, Set<string>>();

const waitingOutOf = (client: QueryClient): Set<string> => {
  const held = waitingOut.get(client) ?? new Set<string>();
  waitingOut.set(client, held);
  return held;
};

/** Not one that was let go while it waited: its key is still held, but nothing is to be asked. */
const waitingToAsk = (client: QueryClient, queryKey: QueryKey): boolean =>
  waitingOutOf(client).has(hashKey(queryKey)) &&
  client.getQueryState(queryKey)?.fetchStatus !== 'idle';

/**
 * The project's fields read again and put into the held snapshot, its items left as they are. The one asked last answers: an
 * earlier read still on its way is let go, or its older fields would land over these. An answer asked for before the items
 * were last written is asked for anew, for the same reason. A failure that may pass is waited out, and only where the
 * definitions cannot be had alone are the items read.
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
  // One waiting out a failure asks after this change anyway, and asking now would not be waiting.
  if (waitingToAsk(client, queryKey)) return;
  void client.cancelQueries({ queryKey, exact: true });
  const writes = (): number | undefined => client.getQueryState(snapshot)?.dataUpdateCount;
  let askedOver = writes();
  client
    .query({
      queryKey,
      queryFn: ({ signal }) => {
        waitingOutOf(client).delete(hashKey(queryKey));
        askedOver = writes();
        return source.read(workspaceId, projectId, signal);
      },
      staleTime: 0,
      retry: (_failures, error) => mayAnswerLater(error),
      retryDelay: (failures, error) => {
        waitingOutOf(client).add(hashKey(queryKey));
        return waitAfter(failures, error, source.random);
      },
    })
    .then(
      (answer) => {
        if (writes() !== askedOver) {
          readFieldsAgain(client, workspaceId, projectId);
          return;
        }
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
  if (andAsk && waitingToAsk(client, queryKey)) return;
  void client.cancelQueries({ queryKey, exact: true });
  if (andAsk) readFieldsAgain(client, workspaceId, projectId);
};

/** What of a project a change of it moved (`ProjectChangedFrame`). */
export type ProjectChange = 'fields' | 'values';

/**
 * Whether the window coming back reads the held snapshot by itself (`refetchOnWindowFocus: 'always'`). Asked as it comes
 * back, before that read has begun: one already on its way was asked before, and brings nothing of this.
 */
const readOnReturn = (client: QueryClient, queryKey: QueryKey): boolean => {
  const query = client.getQueryCache().find({ queryKey, exact: true });
  return (
    query?.state.fetchStatus === 'idle' &&
    query.observers.some((observer) => observer.options.refetchOnWindowFocus === 'always')
  );
};

/**
 * A project told of as changed: what moved of it is read again where it is held. One not read is left unread. The project
 * itself is read with its items only: a change of the definitions alone says nothing else of it (`keepDefinitions`' `put`
 * keeps its count of fields). `onReturn`
 * says it is read as the window comes back.
 */
export const projectChanged = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  what: ProjectChange,
  { onReturn = false }: { readonly onReturn?: boolean } = {},
): void => {
  const readsItself =
    onReturn && readOnReturn(client, keys.projectSnapshot(workspaceId, projectId));
  if (!readsItself) {
    if (what === 'values') readItemsAgain(client, workspaceId, projectId);
    else readFieldsAgain(client, workspaceId, projectId);
  }
  if (what === 'values') {
    readAgain(client, keys.project(workspaceId, projectId));
    // The list over every project (D-550) may hold, or now owe, any item that changed.
    readAgain(client, keys.allItems(workspaceId));
  }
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
