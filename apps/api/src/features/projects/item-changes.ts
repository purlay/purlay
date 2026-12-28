/**
 * What a write of an item did to the projects it touched, recorded in the one place (D-375, D-508): every write that makes an
 * item, changes it, puts it in the trash, brings it back or deletes it for good ends in `recordItemChanges`, a person's or a
 * loop's, one item (`recordItemChange`) or many at once.
 */
import type { Clock } from '../../platform/clock';
import type { WorkspaceContext } from '../../platform/tenancy';
import { dayOf } from './dates';
import { recordProjectChanges, watchProjects, type ProjectWatch } from './events';
import type { ProjectTrigger } from './health-lines';
import { containerTypesAmong } from './gate';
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
  const ids = [...new Set(projectIds)].filter((id): id is string => id !== null);
  return await watchProjects(transaction, clock, context.workspaceId, ids);
};

/** What a change of an item is to a project it touched, as the project's log judges it. */
const triggerOf = (
  { id, before, after }: ItemChange,
  container: boolean,
  projectId: string,
): ProjectTrigger => {
  const due =
    before === null || after === null
      ? undefined
      : { from: dayOf(before.due_on), to: dayOf(after.due_on) };
  // The project it left names it by the number it had there; the row now holds the next project's (G9.6 E1).
  const there = after?.project_id === projectId ? after : before;
  return {
    kind: 'item',
    itemId: id,
    number: there?.number ?? null,
    container,
    from: before?.state ?? null,
    to: after?.state ?? null,
    ...(due === undefined || due.from === due.to ? {} : { due }),
  };
};

/**
 * What a write's changes of items, in the order they were made, did to the projects they touched, recorded last, after every row
 * the write holds (`events.ts`). With no project watched there is nothing to say: items in none, changes that move no health, or
 * the end of a row in the trash, which its project lost when it was deleted.
 */
export const recordItemChanges = async (
  transaction: ProjectsTx,
  clock: Clock,
  writer: ItemWriter,
  watches: readonly ProjectWatch[],
  changes: readonly ItemChange[],
): Promise<void> => {
  if (watches.length === 0) return;
  const containers = await containerTypesAmong(
    transaction,
    changes.map(({ typeId }) => typeId),
  );
  await recordProjectChanges(
    transaction,
    clock,
    writer.userId,
    writer.workspaceId,
    watches.flatMap((watch) => {
      const [first, ...rest] = changes
        .filter(
          ({ before, after }) =>
            before?.project_id === watch.projectId || after?.project_id === watch.projectId,
        )
        .map((change) =>
          triggerOf(
            change,
            change.typeId !== null && containers.has(change.typeId),
            watch.projectId,
          ),
        );
      return first === undefined ? [] : [{ watch, triggers: [first, ...rest] }];
    }),
  );
};

/** What a change of one item did to the projects it touched (`recordItemChanges`). */
export const recordItemChange = async (
  transaction: ProjectsTx,
  clock: Clock,
  writer: ItemWriter,
  watches: readonly ProjectWatch[],
  change: ItemChange,
): Promise<void> => {
  await recordItemChanges(transaction, clock, writer, watches, [change]);
};
