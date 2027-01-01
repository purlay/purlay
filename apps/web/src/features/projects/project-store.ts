/**
 * A project's snapshot in the client's cache (D-366, design §6.25): every item of the project in the compact shape, read once
 * and held, read again on focus — the browser asks with the answer's `ETag` and is told `304` while nothing changed, so an
 * unchanged project costs no body — and patched one row at a time when an item's answer arrives, so a view moves that row and
 * no other. Its key is in the items' family (`keys.workItems`), so whatever reads the items again reads it too.
 */
import {
  defaultScheduler,
  hashKey,
  notifyManager,
  replaceEqualDeep,
  useQuery,
  useQueryClient,
  type InvalidateQueryFilters,
  type QueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useSyncExternalStore } from 'react';
import type {
  ProjectDetail,
  FieldValue,
  ProjectField,
  ProjectLabel,
  ProjectSnapshot,
  SnapshotItem,
  WorkItem,
} from '@purlay/types';
import { keys } from '../../data/keys';
import { keepDefinitions, readItemsAgain, dropDefinitionsRead } from '../../data/project-cache';
import { rowValuesOf, underFields, withRowValues } from './fields/field-values';
import { useWorkspace } from '../shell/workspace';
import type { ProjectsApi } from '../../data/endpoints/projects';
import { useProjectsApi } from './projects-api';
import { tookAway } from './taken-away';

export const projectSnapshotKey = keys.projectSnapshot;

/**
 * Reads a query again when the window itself takes the focus back (G0c CO-P9). The query's own `refetchOnWindowFocus` hears
 * only a tab shown again (`visibilitychange`); a person who comes back from another window in front of the browser, the tab
 * never hidden, was shown the list as it was. A read already on its way is not asked twice.
 */
export const useRefetchOnWindowFocus = (
  refetch: UseQueryResult['refetch'],
  enabled = true,
): void => {
  const latest = useRef(refetch);
  latest.current = refetch;
  useEffect(() => {
    if (!enabled) return;
    const again = (): void => {
      void latest.current({ cancelRefetch: false });
    };
    window.addEventListener('focus', again);
    return (): void => {
      window.removeEventListener('focus', again);
    };
  }, [enabled]);
};

/** How a project's snapshot is read: its key and its request, for its screen and for a read ahead of it. */
interface SnapshotQuery {
  readonly queryKey: ReturnType<typeof projectSnapshotKey>;
  readonly queryFn: (context: { readonly signal: AbortSignal }) => Promise<ProjectSnapshot>;
  readonly structuralSharing: typeof shareSnapshot;
}

/**
 * A project's snapshot read: by its screen, and ahead of it when the sidebar sees the person reach for the project. How it is
 * shared goes with it: the cache holds the items as its last reader asked.
 */
export const projectSnapshotQuery = (
  api: Pick<ProjectsApi, 'projectSnapshot'>,
  workspaceId: string,
  projectId: string,
): SnapshotQuery => ({
  queryKey: projectSnapshotKey(workspaceId, projectId),
  queryFn: ({ signal }) => api.projectSnapshot(workspaceId, projectId, signal),
  structuralSharing: shareSnapshot,
});

/** The held project's count of its fields, put beside the read's own state as the definitions are. */
const countFields = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  fieldCount: number,
): void => {
  const query = client
    .getQueryCache()
    .find<ProjectDetail>({ queryKey: keys.project(workspaceId, projectId), exact: true });
  const held = query?.state.data;
  if (query === undefined || held === undefined || held.fieldCount === fieldCount) return;
  query.setState({ data: { ...held, fieldCount } });
};

/** Puts a project's fields, just read alone, into its held snapshot and its count. */
export const putFieldsInSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  fields: readonly ProjectField[],
): void => {
  putInSnapshot(client, workspaceId, projectId, (held) => underFields(held, fields));
  countFields(client, workspaceId, projectId, fields.length);
};

/** How this client's held snapshots take their fields' definitions alone (D-514). */
export const keepSnapshotDefinitions = (
  client: QueryClient,
  api: Pick<ProjectsApi, 'projectFields'>,
  random: () => number = Math.random,
): void => {
  keepDefinitions(client, {
    random,
    read: (workspaceId, projectId, signal) => api.projectFields(workspaceId, projectId, signal),
    put: (workspaceId, projectId, fields) => {
      putFieldsInSnapshot(client, workspaceId, projectId, fields);
    },
  });
};

/** The project's items, read again whenever the window comes back into focus: a `304` while nothing changed. */
export const useProjectSnapshot = (projectId: string): UseQueryResult<ProjectSnapshot> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  const snapshot = useQuery({
    ...projectSnapshotQuery(api, workspace.id, projectId),
    // Asked again on every return to the window, however fresh: the browser makes an unchanged project a `304`.
    refetchOnWindowFocus: 'always',
  });
  useRefetchOnWindowFocus(snapshot.refetch);
  const client = useQueryClient();
  // What a change of the fields alone reads and where it goes (D-514), said by whoever holds the items.
  useEffect(() => {
    keepSnapshotDefinitions(client, api);
  }, [api, client]);
  // The rows' places are found once the snapshot is read, while the page is idle, not by the first change made in it.
  const items = snapshot.data?.items;
  useEffect(() => {
    if (items === undefined) return;
    const place = (): void => {
      positionsOf(items);
    };
    if (typeof window.requestIdleCallback === 'function') {
      const handle = window.requestIdleCallback(place);
      return (): void => {
        window.cancelIdleCallback(handle);
      };
    }
    const handle = window.setTimeout(place, 0);
    return (): void => {
      window.clearTimeout(handle);
    };
  }, [items]);
  return snapshot;
};

/**
 * Where each item sits in a snapshot's items, beside the array: a patch finds its row without walking 5 000 of them, and a row
 * replaced in place keeps every position, so the next array inherits them (D-369).
 */
const positions = new WeakMap<readonly SnapshotItem[], ReadonlyMap<string, number>>();
const positionsOf = (items: readonly SnapshotItem[]): ReadonlyMap<string, number> => {
  const known = positions.get(items);
  if (known !== undefined) return known;
  const made = new Map(items.map((item, at) => [item.id, at] as const));
  positions.set(items, made);
  return made;
};

/** The snapshots this module made by a patch. */
const patched = new WeakSet<object>();
const isPatched = (data: unknown): boolean =>
  typeof data === 'object' && data !== null && patched.has(data);

/**
 * How a held snapshot takes the next one. A patch already keeps every row it does not touch the same object: it is held as it is,
 * not walked row by row against the last one, and the rows it draws are the very ones it was given, by which an Undo knows what
 * was refused under them (`heldUnder`, #3139). A read from the server is shared as usual, so a `304`'s rows stay the objects drawn.
 */
export const shareSnapshot = (held: unknown, next: unknown): unknown =>
  isPatched(next) ? next : replaceEqualDeep(held, next);

/** A row of the held items, by its id. */
export const snapshotRowOf = (
  items: readonly SnapshotItem[],
  itemId: string,
): SnapshotItem | undefined => {
  const at = positionsOf(items).get(itemId);
  return at === undefined ? undefined : items[at];
};

/** An item's answer as its row of the snapshot; none for an item in no project, which no snapshot holds. */
export const snapshotItemOf = (item: WorkItem): SnapshotItem | null =>
  item.projectId === null ||
  item.typeId === null ||
  item.statusId === null ||
  item.number === null ||
  item.rank === null
    ? null
    : {
        id: item.id,
        number: item.number,
        rank: item.rank,
        priority: item.priority,
        commentCount: item.commentCount,
        parentId: item.parentId,
        depth: item.depth,
        typeId: item.typeId,
        title: item.title,
        state: item.state,
        statusId: item.statusId,
        assigneeId: item.assigneeId,
        startsOn: item.startsOn,
        dueOn: item.dueOn,
        estimateMinutes: item.estimateMinutes,
        remainingMinutes: item.remainingMinutes,
        completedAt: item.completedAt,
        updatedAt: item.updatedAt,
        updatedBy: item.updatedBy,
        createdBy: item.createdBy,
      };

/** An item as an answer says it: with the labels it wears (D-439) and its values (D-457), where the answer says them. */
export type AnsweredItem = WorkItem & {
  readonly labelIds?: readonly string[];
  readonly fieldValues?: Readonly<Record<string, FieldValue>>;
};

/**
 * An item's answer as its row of the project's held snapshot, wearing its labels (D-439) and holding its values (D-457), as the
 * snapshot sends them: its `labelIds` counted into the snapshot's `labels` (`labelRefs`), its `fieldValues` keyed by their
 * fields' places (`values`), each left out when there is none. An answer that does not say its labels or its values leaves
 * those of `kept` (the row as it was, by default the held one): a title saved never takes them off. One naming a label, a field
 * or an option the held snapshot does not know, made since it was read, keeps `kept`'s of that kind too, and says
 * `unknownRefs`: the snapshot is to be read again once the row is patched (a patch would otherwise take back the mark that it
 * is stale).
 */
export const answeredRowOf = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  item: AnsweredItem,
  kept?: SnapshotItem,
): { readonly row: SnapshotItem | null; readonly unknownRefs: boolean } => {
  const row = snapshotItemOf(item);
  if (row === null) return { row: null, unknownRefs: false };
  const held = client.getQueryData<ProjectSnapshot>(projectSnapshotKey(workspaceId, projectId));
  const keptRow = kept ?? (held === undefined ? undefined : snapshotRowOf(held.items, item.id));
  const labels = labelRefsOf(item.labelIds, held?.labels ?? [], keptRow?.labelRefs);
  const values =
    item.fieldValues === undefined
      ? { values: keptRow?.values, unknown: false }
      : rowValuesOf(held?.fields ?? [], item.fieldValues);
  const wearing =
    labels.refs === undefined || labels.refs.length === 0
      ? row
      : { ...row, labelRefs: [...labels.refs] };
  return {
    row: withRowValues(wearing, values.unknown ? keptRow?.values : values.values),
    unknownRefs: labels.unknown || values.unknown,
  };
};

/** An answer's labels counted into the held labels; `kept`'s where it says none, or names one the held labels lack. */
const labelRefsOf = (
  labelIds: readonly string[] | undefined,
  labels: readonly ProjectLabel[],
  kept: readonly number[] | undefined,
): { readonly refs: readonly number[] | undefined; readonly unknown: boolean } => {
  if (labelIds === undefined) return { refs: kept, unknown: false };
  const places = new Map(labels.map((label, at) => [label.id, at] as const));
  const refs = labelIds.flatMap((labelId) => {
    const place = places.get(labelId);
    return place === undefined ? [] : [place];
  });
  return refs.length === labelIds.length ? { refs, unknown: false } : { refs: kept, unknown: true };
};

/**
 * When the cache tells the screen of a change: in the same turn, one microtask after the rows read by their id are drawn. React
 * draws a row told of its patch in a microtask it queues as the row is told, after the cache has queued its own; told one step
 * later, the screen (a List, a Board) is drawn in a commit of its own, and the changed row's own commit puts the value in the
 * document first (D-369: a field's or a priority's save from its cell was drawn with the whole List, about 8 ms later).
 */
const afterRowsDrawn = (tell: () => void): void => {
  queueMicrotask(() => {
    queueMicrotask(tell);
  });
};

/**
 * Changes the held snapshot of one project, if it was read; leaves every row it does not touch the same object. Answers the items
 * the cache holds after it, which a snapshot no screen has read with this module's sharing (`shareSnapshot`) holds as a copy.
 */
const change = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  next: (items: readonly SnapshotItem[]) => SnapshotItem[],
): readonly SnapshotItem[] | undefined => {
  // Told in the turn that made it (D-369): the cache tells its readers after a `setTimeout`, which put a change behind every
  // other task of the key press or the drop. Told at the end of this turn instead, what the change moves (a card to its
  // column, a row to its group, a count) is drawn with it, in the same frame.
  notifyManager.setScheduler(afterRowsDrawn);
  try {
    return client.setQueryData<ProjectSnapshot>(
      projectSnapshotKey(workspaceId, projectId),
      (held) => {
        if (held === undefined) return held;
        const made = { ...held, items: next(held.items) };
        patched.add(made);
        return made;
      },
    )?.items;
  } finally {
    notifyManager.setScheduler(defaultScheduler);
  }
};

/**
 * Puts what the server just answered into the held snapshot. A read of it already under way is cancelled first, as an
 * optimistic change does: answered after, it would put back what was there before. What that read was for, another person's
 * change among it, is read again (D-514).
 */
const putInSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  put: (held: ProjectSnapshot) => ProjectSnapshot,
): void => {
  const key = projectSnapshotKey(workspaceId, projectId);
  const onItsWay = client.isFetching({ queryKey: key, exact: true }) > 0;
  void client.cancelQueries({ queryKey: key });
  // Put beside the read's own state: what is known of how old the items are, and of their last failure, stays as it was.
  const query = client.getQueryCache().find<ProjectSnapshot>({ queryKey: key, exact: true });
  const held = query?.state.data;
  if (query !== undefined && held !== undefined) {
    const made = put(held);
    if (made !== held) {
      patched.add(made);
      query.setState({ data: made });
    }
  }
  if (onItsWay) readItemsAgain(client, workspaceId, projectId);
};

/**
 * A label just made, put last in the project's held labels (D-439), where the server puts it: every place an item's `labelRefs`
 * counts stays where it was, and an answer that wears the new label is read as the row it is, without the snapshot read again
 * (`answeredRowOf`). Once: the same label made again (a make sent twice) leaves the list as it is. A read answered after would
 * leave the label just made out of the item's save (`putInSnapshot`).
 */
export const addLabelToSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  label: ProjectLabel,
): void => {
  putInSnapshot(client, workspaceId, projectId, (held) => {
    const labels = held.labels ?? [];
    if (labels.some((each) => each.id === label.id)) return held;
    return { ...held, labels: [...labels, label] };
  });
};

/**
 * A field as the server answers it (D-457), put in the project's held fields: a field made goes last, where the server puts it,
 * and one changed in place (a rename, a number's look, an option's name or colour) takes its own place. Both leave every place
 * an item's `values` are keyed by where it was. A field or an option taken away, or the options reordered, are read again
 * instead (`reloadSnapshot`): a value is keyed by its field's place and a select's by its option's, so splicing them here would
 * leave every later one under the wrong field.
 */
export const putFieldInSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  field: ProjectField,
): void => {
  putInSnapshot(client, workspaceId, projectId, (held) => {
    const fields = held.fields ?? [];
    const place = fields.findIndex((each) => each.id === field.id);
    const next =
      place < 0 ? [...fields, field] : fields.map((each, at) => (at === place ? field : each));
    // By id: the answer may carry an order somebody else gave the options, which the items' values must follow.
    return underFields(held, next);
  });
  dropDefinitionsRead(client, workspaceId, projectId, { andAsk: true });
};

/** The project's snapshot read again: after a field or an option is taken away or the options are reordered, or a change failed halfway. */
export const reloadSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): Promise<void> => {
  dropDefinitionsRead(client, workspaceId, projectId, { andAsk: false });
  return client.invalidateQueries({ queryKey: projectSnapshotKey(workspaceId, projectId) });
};

/**
 * Everything that shows the project's items but its snapshot: My work, the open item, the overview. A write of items makes all
 * of it stale. The snapshot is its change's own to read, once nothing is in flight: read before that, it draws a row as it was.
 */
const aroundSnapshot = (
  workspaceId: string,
  projectId: string,
): Pick<InvalidateQueryFilters, 'queryKey' | 'predicate'> => {
  const snapshot = hashKey(projectSnapshotKey(workspaceId, projectId));
  return {
    queryKey: keys.workItems(workspaceId),
    predicate: (query) => query.queryHash !== snapshot,
  };
};

/** After a change of many: all of it that is on screen is read again now, once for the run. */
export const readAroundSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): Promise<void> => client.invalidateQueries(aroundSnapshot(workspaceId, projectId));

/**
 * After a change of one: each is read again when it is next opened. While the project is on screen only the overview is read
 * now, as a finish or a reopen can change the project's health: reading all the open panel shows too would be many requests at
 * each change. A person who left before the answer came may be on a screen that shows the item as it was, which is read again.
 */
export const outdateAroundSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): Promise<void> => {
  const snapshot = projectSnapshotKey(workspaceId, projectId);
  const onScreen = client.getQueryCache().find({ queryKey: snapshot })?.isActive() === true;
  if (!onScreen) return readAroundSnapshot(client, workspaceId, projectId);
  void client.invalidateQueries({
    ...aroundSnapshot(workspaceId, projectId),
    refetchType: 'none',
  });
  return client.invalidateQueries({ queryKey: [...keys.workItems(workspaceId), 'overview'] });
};

/** A project's items as the cache holds them, whether or not its screen is still drawn. */
export interface HeldItems {
  /** The items now, every answer already in them; none once the cache has let the project go. */
  readonly now: () => readonly SnapshotItem[];
  /** Whether the cache holds the project, though it may have no item: what tells an emptied one from one let go of. */
  readonly isHeld: () => boolean;
  /** Reads them again from the server; `unwatched` only while no screen does, whose items nobody keeps up to date. */
  readonly readAgain: (which: 'always' | 'unwatched') => Promise<void>;
}

/**
 * A project's held items, for what outlives the screen that asked for it: a run of many changes and its Undo (#2411), which go on
 * when the person leaves the List, and would read the items as they were on leaving from the screen's own copy.
 */
export const heldItems = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): HeldItems => {
  const queryKey = projectSnapshotKey(workspaceId, projectId);
  return {
    now: () => client.getQueryData<ProjectSnapshot>(queryKey)?.items ?? [],
    isHeld: () => client.getQueryData<ProjectSnapshot>(queryKey) !== undefined,
    readAgain: (which) =>
      client.refetchQueries({
        queryKey,
        exact: true,
        type: which === 'always' ? 'all' : 'inactive',
      }),
  };
};

export const useHeldItems = (projectId: string): HeldItems =>
  heldItems(useQueryClient(), useWorkspace().workspace.id, projectId);

/** A project's labels and fields, whose places a row's `labelRefs` and `values` count into. */
export interface Definitions {
  readonly labels: ProjectSnapshot['labels'];
  readonly fields: ProjectSnapshot['fields'];
}

/** A list's rows in the cache, as a change shown at once reads and draws them. */
export interface HeldRows {
  readonly rowOf: (itemId: string) => SnapshotItem | undefined;
  readonly definitions: () => Definitions;
  readonly patch: (...rows: readonly SnapshotItem[]) => void;
  /** Lets a read under way go: it would lay what was there before a change over it. */
  readonly stopReading: () => void;
  readonly readAgain: () => Promise<void>;
}

export const heldRows = (client: QueryClient, workspaceId: string, projectId: string): HeldRows => {
  const queryKey = projectSnapshotKey(workspaceId, projectId);
  return {
    rowOf: (itemId): SnapshotItem | undefined => {
      const items = client.getQueryData<ProjectSnapshot>(queryKey)?.items;
      return items === undefined ? undefined : snapshotRowOf(items, itemId);
    },
    definitions: (): Definitions => {
      const { labels, fields } = client.getQueryData<ProjectSnapshot>(queryKey) ?? {};
      return { labels, fields };
    },
    patch: (...rows): void => {
      patchSnapshot(client, workspaceId, projectId, ...rows);
    },
    stopReading: (): void => {
      void client.cancelQueries({ queryKey });
    },
    readAgain: () => client.invalidateQueries({ queryKey }),
  };
};

/** A row a patch replaced in place: what it was, and what it is now. */
export interface RowChange {
  readonly was: SnapshotItem;
  readonly now: SnapshotItem;
}

/**
 * What a patch replaced in place, beside the items it made: the items it was made from and the rows it changed (D-374). A reader
 * that drew those items learns what changed without walking 5 000 rows to find it. Only the newest step of a project is kept, so
 * no chain of older item lists stays alive behind it.
 */
const steps = new WeakMap<
  readonly SnapshotItem[],
  { readonly from: readonly SnapshotItem[]; readonly rows: readonly RowChange[] }
>();

/**
 * The rows replaced in place between the items a reader drew and the items it is given now: none for the same items, `undefined`
 * where they are not one patch apart (a read from the server, a row added or taken out, two patches since), and the reader walks
 * them as before.
 */
export const rowChangesBetween = (
  from: readonly SnapshotItem[] | undefined,
  to: readonly SnapshotItem[],
): readonly RowChange[] | undefined => {
  if (from === to) return [];
  const step = steps.get(to);
  return step !== undefined && step.from === from ? step.rows : undefined;
};

/** Who reads a row of a project's held snapshot by its id (`useSnapshotRow`), by the cache that holds it. */
const readers = new WeakMap<QueryClient, Map<string, Set<() => void>>>();
const readersOf = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
): Set<() => void> => {
  const byProject = readers.get(client) ?? new Map<string, Set<() => void>>();
  readers.set(client, byProject);
  const key = `${workspaceId}/${projectId}`;
  const held = byProject.get(key) ?? new Set<() => void>();
  byProject.set(key, held);
  return held;
};

/**
 * An item's row as the held snapshot has it now, read by its id (D-374). It is told of a row replaced in place in the change's own
 * task, so a status changed in a row is drawn in that row at once; what the change moves around it (a count, an order, a group)
 * follows when the cache tells its readers, a task later. The row given is kept while the snapshot holds no newer one: a row
 * patched since is found by the held positions, never by a walk.
 */
export const useSnapshotRow = (
  workspaceId: string,
  projectId: string,
  row: SnapshotItem,
): SnapshotItem => {
  const client = useQueryClient();
  const subscribe = useCallback(
    (told: () => void): (() => void) => {
      const held = readersOf(client, workspaceId, projectId);
      held.add(told);
      return (): void => {
        held.delete(told);
      };
    },
    [client, workspaceId, projectId],
  );
  const read = (): SnapshotItem => {
    const items = client.getQueryData<ProjectSnapshot>(
      projectSnapshotKey(workspaceId, projectId),
    )?.items;
    const at = items === undefined ? undefined : positions.get(items)?.get(row.id);
    return (at === undefined ? undefined : items?.[at]) ?? row;
  };
  return useSyncExternalStore(subscribe, read, read);
};

/** Rows replaced in place, or added in the order items were made (by id): all in one step, drawn together. */
export const patchSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  ...rows: readonly SnapshotItem[]
): void => {
  if (rows.length === 0) return;
  let step: { readonly from: readonly SnapshotItem[]; readonly rows: RowChange[] } | undefined;
  const held = change(client, workspaceId, projectId, (items) => {
    const known = positionsOf(items);
    const next = [...items];
    const replaced: RowChange[] = [];
    const added: SnapshotItem[] = [];
    for (const row of rows) {
      const at = known.get(row.id);
      const was = at === undefined ? undefined : items[at];
      if (at === undefined || was === undefined) {
        added.push(row);
        continue;
      }
      next[at] = row;
      replaced.push({ was, now: row });
    }
    step = added.length === 0 ? { from: items, rows: replaced } : undefined;
    for (const row of added) {
      const before = next.findIndex((item) => item.id > row.id);
      next.splice(before === -1 ? next.length : before, 0, row);
    }
    return next;
  });
  // Replaced in place: the new items keep every position, and are told apart from the old by these rows.
  if (step !== undefined && held !== undefined && held !== step.from) {
    positions.set(held, positionsOf(step.from));
    steps.delete(step.from);
    steps.set(held, step);
  }
  for (const told of readersOf(client, workspaceId, projectId)) told();
};

/** One row taken out by the person's own act: the item was deleted, or moved to another project or out of every one. */
export const removeFromSnapshot = (
  client: QueryClient,
  workspaceId: string,
  projectId: string,
  itemId: string,
): void => {
  const held = client.getQueryData<ProjectSnapshot>(projectSnapshotKey(workspaceId, projectId));
  const row = held?.items.find((item) => item.id === itemId);
  if (row !== undefined) tookAway(itemId, row.updatedAt);
  change(client, workspaceId, projectId, (items) => items.filter((item) => item.id !== itemId));
};
