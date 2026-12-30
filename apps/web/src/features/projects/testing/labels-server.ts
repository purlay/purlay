/**
 * A server that keeps a project's labels and what each item wears by label id, for `open({ over })`: it answers every write of
 * them and serves the snapshot as the API does, an item's labels as places in the project's list.
 */
import type {
  ChangedWorkItem,
  ProjectLabel,
  ProjectLabels,
  ProjectSnapshot,
  SnapshotItem,
  UpdateWorkItemRequest,
} from '@purlay/types';
import type { Api } from '../../../data/api';
import { IDS } from '../../../testing/fixtures';
import { manyChangesServer } from './many-server';
import { ITEMS, PROJECT_ID, id, must, recordOf } from './project-world';

/** When every change of an item here is made. */
const CHANGED_AT = '2026-12-01T09:00:00.000Z';

export const ACIL: ProjectLabel = { id: id(901), name: 'Acil', tone: 'red' };
export const DEPO: ProjectLabel = { id: id(902), name: 'Depo', tone: 'teal' };
export const IZMIR: ProjectLabel = { id: id(903), name: 'İzmir', tone: 'blue' };

export interface LabelsServer {
  readonly over: Partial<Api>;
  /** The changes of items, one by one, whether sent alone or as many. */
  readonly sent: { readonly itemId: string; readonly request: UpdateWorkItemRequest }[];
  /** The writes of the labels themselves, in order: `PATCH <id>`, with what was sent. */
  readonly writes: [string, unknown?][];
  readonly labels: () => readonly ProjectLabel[];
  readonly wornBy: (itemId: string) => readonly string[];
  /** A change somebody else makes, which a page is not told of. */
  readonly elsewhere: (change: (labels: readonly ProjectLabel[]) => ProjectLabel[]) => void;
}

/** Kira sözleşmesi wears Acil then Depo, Raf montajı Depo; the others none. */
const WORN: readonly (readonly [string, readonly string[]])[] = [
  [id(3), [ACIL.id, DEPO.id]],
  [id(6), [DEPO.id]],
];

export const labelsServer = ({
  refuse,
}: {
  /** The failure of a write of the labels, asked before it lands; none lets it. */
  readonly refuse?: (write: string) => Error | undefined;
} = {}): LabelsServer => {
  let labels: ProjectLabel[] = [ACIL, DEPO, IZMIR];
  const worn = new Map<string, readonly string[]>(WORN);
  const sent: LabelsServer['sent'] = [];
  const writes: LabelsServer['writes'] = [];
  const write = (name: string, body?: unknown): void => {
    writes.push(body === undefined ? [name] : [name, body]);
    const failure = refuse?.(name);
    if (failure !== undefined) throw failure;
  };
  const changedAt = new Map<string, string>();
  const timedRowOf = (itemId: string): SnapshotItem => {
    const was = must(ITEMS.find((each) => each.id === itemId));
    return { ...was, updatedAt: changedAt.get(itemId) ?? was.updatedAt };
  };
  const rowOf = (item: SnapshotItem): SnapshotItem => {
    const refs = (worn.get(item.id) ?? [])
      .map((labelId) => labels.findIndex((label) => label.id === labelId))
      .filter((place) => place >= 0);
    return refs.length === 0 ? item : { ...item, labelRefs: refs };
  };
  const updateWorkItem = (
    _workspace: string,
    itemId: string,
    request: UpdateWorkItemRequest,
  ): Promise<ChangedWorkItem> => {
    sent.push({ itemId, request });
    if (request.labelIds !== undefined) worn.set(itemId, request.labelIds);
    changedAt.set(itemId, CHANGED_AT);
    return Promise.resolve<ChangedWorkItem>({
      ...recordOf(timedRowOf(itemId)),
      labelIds: [...(worn.get(itemId) ?? [])],
      previousUpdatedBy: null,
    });
  };
  return {
    sent,
    writes,
    labels: () => labels,
    wornBy: (itemId) => worn.get(itemId) ?? [],
    elsewhere: (change): void => {
      labels = change(labels);
    },
    over: {
      projectSnapshot: (): Promise<ProjectSnapshot> =>
        Promise.resolve<ProjectSnapshot>({
          projectId: PROJECT_ID,
          items: ITEMS.map(rowOf),
          links: [],
          linkedItems: [],
          labels: [...labels],
        }),
      updateWorkItem,
      // Many at once are guarded by the times this server answered, not by those of the world's own items.
      changeWorkItems: manyChangesServer({
        rowOf: timedRowOf,
        update: (itemId, request) => updateWorkItem(IDS.workspace, itemId, request),
        keep: () => () => undefined,
        onRequest: () => undefined,
      }),
      createLabel: async (_workspace, _project, input): Promise<ProjectLabel> => {
        await Promise.resolve();
        write('POST', { name: input.name, tone: input.tone });
        const made: ProjectLabel = {
          id: input.id,
          name: input.name,
          tone: input.tone ?? 'neutral',
        };
        labels = [...labels, made];
        return made;
      },
      updateLabel: async (_workspace, _project, labelId, input): Promise<ProjectLabel> => {
        await Promise.resolve();
        write(`PATCH ${labelId}`, input);
        labels = labels.map((label) => (label.id === labelId ? { ...label, ...input } : label));
        return must(labels.find((label) => label.id === labelId));
      },
      deleteLabel: async (_workspace, _project, labelId): Promise<void> => {
        await Promise.resolve();
        write(`DELETE ${labelId}`);
        labels = labels.filter((label) => label.id !== labelId);
        for (const [itemId, ids] of worn)
          worn.set(
            itemId,
            ids.filter((each) => each !== labelId),
          );
      },
      reorderLabels: async (_workspace, _project, input): Promise<ProjectLabels> => {
        await Promise.resolve();
        write('PUT order', input.ids);
        labels = input.ids.map((each) => must(labels.find((label) => label.id === each)));
        return { projectId: PROJECT_ID, labels };
      },
    },
  };
};
