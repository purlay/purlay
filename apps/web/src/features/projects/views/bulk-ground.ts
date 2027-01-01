/**
 * Where many chosen items stand, as a run over them needs it (`bulk-changes.ts`, `bulk-delete.ts`): one project's List or Board,
 * or the Overview's list of every project (`all-items/chosen-ground.ts`). The steps, the sending, the Undo and what is said are
 * the same on each.
 */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import type { DeleteOutcome } from '../delete-outcome';
import { useLeaveItem } from '../item-leaving';
import type { ChangeMany } from '../many-changes';
import { readAroundSnapshot, useHeldItems, type HeldItems } from '../project-store';
import { deleteRefusalWords, isContainer, linksOf } from '../project-work';
import { useDeleteItem } from '../use-delete-item';
import { useDescribeRunFailure } from './many-said';
import type { BlockedRefusal, ProjectWork, WorkActions } from './project-views';
import { refusalToastAction } from './row-parts';
import type { DrawnView } from './view-handle';

type WayOn = ReturnType<typeof refusalToastAction>;

/** What a change of many needs of it. */
export interface BulkGround {
  /** Shows the changes at once and sends them together. */
  readonly changeMany: ChangeMany;
  readonly held: Pick<HeldItems, 'now' | 'readAgain'>;
  /** Whether `held` has every item there is: one it lacks is gone. A list read in pages says nothing of one it lacks. */
  readonly isWhole: boolean;
  /** What else shows the items, read again once for the run. */
  readonly readAround: () => void;
  /** An item as a toast names it. */
  readonly keyOf: (item: SnapshotItem) => string;
  /** Whether it is a stage or an epic, which only the project's lead or an admin may close. */
  readonly isContainer: (item: SnapshotItem) => boolean;
  /** What is said beside the items, where they have room for it. */
  readonly notes: Pick<WorkActions, 'noteRefused' | 'dismissNote'>;
  /** What may be done about a finish refused over open blockers. */
  readonly wayOn: (itemId: string, blocked: BlockedRefusal | undefined) => WayOn;
}

/** What a delete of many needs of it. */
export interface DeleteGround {
  readonly items: () => readonly SnapshotItem[];
  readonly keyOf: BulkGround['keyOf'];
  /** The project an item leaves, by which its way out is known elsewhere (`moves-under-way.ts`). */
  readonly projectIdOf: (item: SnapshotItem) => string;
  /** Why an item is not asked for at all, in words; `null` where it is. */
  readonly refuses: (item: SnapshotItem) => string | null;
  readonly refusalOf: (item: SnapshotItem, failure: unknown) => string;
  /** One item alone, deleted as one is anywhere; none where a run of one says it. */
  readonly deleteOne: ((item: SnapshotItem) => Promise<DeleteOutcome['state'] | null>) | null;
  /** The items have gone: a panel open on one of them closes. */
  readonly leave: (gone: readonly SnapshotItem[]) => void;
}

const keyIn =
  (work: ProjectWork) =>
  (item: SnapshotItem): string =>
    itemKeyOf(work.project.key, item.number);

/** A project's List or Board. */
export const useProjectGround = (work: ProjectWork, actions: WorkActions): BulkGround => {
  const { t } = useI18n();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const held = useHeldItems(work.project.id);
  return {
    changeMany: (changes, options) => work.changes.changeMany(changes, options),
    held,
    isWhole: true,
    readAround: (): void => {
      void readAroundSnapshot(client, workspace.id, work.project.id);
    },
    keyOf: keyIn(work),
    isContainer: (item) => isContainer(work.project, item),
    notes: actions,
    wayOn: (itemId, blocked) => refusalToastAction(t, { blocked }, itemId, actions),
  };
};

export const useProjectDeletes = (work: ProjectWork, view: DrawnView): DeleteGround => {
  const { t } = useI18n();
  const describe = useDescribeRunFailure();
  const deleteOne = useDeleteItem(work, view);
  const leave = useLeaveItem(work, view);
  return {
    items: () => work.allItems ?? work.items,
    keyOf: keyIn(work),
    projectIdOf: () => work.project.id,
    // The bar offers it only where every chosen item is the person's to delete.
    refuses: () => null,
    refusalOf: (item, failure) =>
      deleteRefusalWords(t, describe, failure, work.project, item, linksOf(work)),
    deleteOne,
    leave,
  };
};
