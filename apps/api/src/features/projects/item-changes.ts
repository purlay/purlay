/**
 * What a write of an item did to the projects it touched, recorded in the one place (D-375, D-508): every write that makes an
 * item, changes it, puts it in the trash, brings it back or deletes it for good ends in `recordItemChange`, a person's or a
 * loop's, one or many at once.
 */
import type { Clock } from '../../platform/clock';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { recordProjectChange, watchProject, type ProjectWatch } from './events';
import { isContainerType } from './gate';
import type { ProjectsTx } from './schema';

/** Who wrote, and where: nobody (`null`) for a loop. */
export interface ItemWriter {
  readonly workspaceId: string;
  readonly userId: string | null;
}

/** What a project's health and dates are judged by of an item. */
interface ItemState {
  readonly project_id: string | null;
  readonly number: number | null;
  readonly state: 'open' | 'done';
  readonly due_on: Date | null;
}

/** An item as it was in use before the write and as it is after: none before a make and a restore, none after a delete. */
export interface ItemChange {
  readonly id: string;
  readonly typeId: string | null;
  readonly before: ItemState | null;
  readonly after: ItemState | null;
}

/** The watches of the projects a change touches, each once, none for an item in no project (`events.ts`). */
export const watchesOf = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  projectIds: readonly (string | null)[],
): Promise<readonly ProjectWatch[]> => {
  const watches: ProjectWatch[] = [];
  // By id, as the date check takes them: two moves between the same two projects take their logs in one order (`lock-order.ts`).
  const ids = [...new Set(projectIds)].filter((id): id is string => id !== null).toSorted();
  for (const projectId of ids) {
    const watch = await watchProject(transaction, clock, context.workspaceId, projectId);
    if (watch !== null) watches.push(watch);
  }
  return watches;
};

/**
 * What a change of an item did to the projects it touched, recorded last, after every row the change holds (`events.ts`). With
 * no project watched there is nothing to say: an item in none, a change that moves no health, or the end of a row in the trash,
 * which its project lost when it was deleted.
 */
export const recordItemChange = async (
  transaction: ProjectsTx,
  clock: Clock,
  writer: ItemWriter,
  watches: readonly ProjectWatch[],
  { id, typeId, before, after }: ItemChange,
): Promise<void> => {
  if (watches.length === 0) return;
  const container = await isContainerType(transaction, typeId);
  const due =
    before === null || after === null
      ? undefined
      : { from: dayOf(before.due_on), to: dayOf(after.due_on) };
  for (const watch of watches) {
    // The project it left names it by the number it had there; the row now holds the next project's (G9.6 E1).
    const there = after?.project_id === watch.projectId ? after : before;
    await recordProjectChange(transaction, clock, writer.userId, writer.workspaceId, watch, {
      kind: 'item',
      itemId: id,
      number: there?.number ?? null,
      container,
      from: before?.state ?? null,
      to: after?.state ?? null,
      ...(due === undefined || due.from === due.to ? {} : { due }),
    });
  }
};
