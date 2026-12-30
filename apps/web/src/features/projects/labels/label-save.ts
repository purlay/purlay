/**
 * Saving a project's labels as the dialog left them (D-528), and why the server refused. The API changes each label on its own,
 * so a save is a run of calls, stopped at the first refusal: the ones gone first (a name they held is free again), then the
 * changed, the new, and the order, only where it differs from the one those leave.
 */
import type { ProjectLabel, SnapshotItem } from '@purlay/types';
import type { ProjectsApi } from '../../../data/endpoints/projects';
import { codeOf, type FailureCode } from '../../../data/failure';
import { optionChangesOf, type DraftOption } from '../fields/field-rules';

/** The calls a save makes. */
export type LabelCalls = Pick<
  ProjectsApi,
  'createLabel' | 'updateLabel' | 'deleteLabel' | 'reorderLabels'
>;

/**
 * Turns the labels as they stand into `wanted`. `reached` is told the labels as each call leaves them, so a run that ends half
 * way is known by what it made. Nothing is sent for what did not change; answers whether anything was.
 */
export const saveLabels = async (
  calls: LabelCalls,
  workspaceId: string,
  projectId: string,
  current: readonly ProjectLabel[],
  wanted: readonly DraftOption[],
  reached: (labels: readonly ProjectLabel[]) => void,
): Promise<boolean> => {
  const { gone, changed, made, order } = optionChangesOf(current, wanted);
  let latest = current;
  const leaves = (labels: readonly ProjectLabel[]): void => {
    latest = labels;
    reached(labels);
  };
  for (const id of gone) {
    await calls.deleteLabel(workspaceId, projectId, id);
    leaves(latest.filter((label) => label.id !== id));
  }
  for (const { id, change } of changed) {
    const answered = await calls.updateLabel(workspaceId, projectId, id, change);
    leaves(latest.map((label) => (label.id === id ? answered : label)));
  }
  for (const label of made)
    leaves([...latest, await calls.createLabel(workspaceId, projectId, label)]);
  if (order !== null)
    leaves((await calls.reorderLabels(workspaceId, projectId, { ids: [...order] })).labels);
  return latest !== current;
};

/** Why a write of the labels was refused, as far as the dialog says it in words of its own. */
export type LabelFailure =
  | 'taken'
  | 'limit'
  /** Somebody changed the project's labels meanwhile: read again, and say so. */
  | 'changed'
  | 'other';

const FAILURE_OF_CODE: ReadonlyMap<FailureCode, LabelFailure> = new Map([
  ['LABEL_NAME_TAKEN', 'taken'],
  ['LABELS_LIMIT', 'limit'],
  ['LABELS_CHANGED', 'changed'],
  ['LABEL_NOT_FOUND', 'changed'],
]);

export const labelFailureOf = (error: unknown): LabelFailure =>
  FAILURE_OF_CODE.get(codeOf(error)) ?? 'other';

/** How many of the items wear each label, by its id: what a delete of it takes from them. */
export const labelUsage = (
  items: readonly SnapshotItem[],
  labels: readonly ProjectLabel[],
): Readonly<Record<string, number>> => {
  const counts: Record<string, number> = {};
  for (const item of items)
    for (const place of item.labelRefs ?? []) {
      const label = labels[place];
      if (label !== undefined) counts[label.id] = (counts[label.id] ?? 0) + 1;
    }
  return counts;
};
