/**
 * What can be done to rows of the list over every project, from wherever it is asked (#2386): the bar, a row's keys and its
 * menu. One ground (`chosen-ground.ts`), so one refusal, one toast and one Undo whichever it was. The chosen rows go by the
 * bar's run (`views/chosen-changes.ts`), which keeps what was left out chosen; a row that is not one of them goes by itself,
 * and leaves the choice as it is.
 */
import type { SnapshotItem, WorkItem } from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import type { RowProject } from '../my-work/my-work-data';
import { useBulkChange, type ChangeChosen } from '../views/bulk-changes';
import { useBulkDelete } from '../views/bulk-delete';
import { statusStep, type BulkStep, type StepOf } from '../views/bulk-steps';
import { deleteAndPlace, useChosenOn, type ChosenChanges } from '../views/chosen-changes';
import type { ProjectWork } from '../views/project-views';
import type { DrawnView } from '../views/view-handle';
import { useChosenGround, type ChosenGround } from './chosen-ground';
import { rowOfItem } from './held-items';

const NO_MEMBERS = [] as const;

/** Why an item takes no change here, in words; none where it does. */
type RefusedFor = (item: SnapshotItem) => string | undefined;

/** The step for those that take it; the others refused with why, and not asked of the server. */
const unless =
  (refusedFor: RefusedFor, step: StepOf): StepOf =>
  (item): BulkStep => {
    const reason = refusedFor(item);
    return reason === undefined ? step(item) : { kind: 'refuse', reason };
  };

export interface ItemActs {
  readonly ground: ChosenGround;
  readonly members: ProjectWork['members'];
  readonly refusedFor: { readonly change: RefusedFor; readonly status: RefusedFor };
  /** A row as the runs take it. */
  readonly rowOf: (item: WorkItem) => SnapshotItem;
  /** The chosen rows and their run. */
  readonly changes: ChosenChanges;
  /** A change of one row, whatever is chosen. */
  readonly changeOne: ChangeChosen;
  readonly markDone: (rows: readonly SnapshotItem[]) => void;
  /** Deletes one row that is not among several chosen, the focus going to its neighbour. */
  readonly removeOne: (itemId: string) => void;
  /** Why none of these rows takes a change, where none does: the bar's actions are off with it, and the keys say it. */
  readonly noneTakesIt: (rows: readonly SnapshotItem[]) => string | undefined;
}

export const useItemActs = ({
  items,
  chosen,
  projects,
  view,
  letGo,
  onLeft,
}: {
  /** The list as it is read, in the order drawn. */
  readonly items: readonly WorkItem[];
  readonly chosen: ReadonlySet<string>;
  readonly projects: ReadonlyMap<string, RowProject>;
  /** Where the focus goes once rows are deleted. */
  readonly view: DrawnView;
  readonly letGo: (itemIds: Iterable<string>) => void;
  /** The items have gone: a panel open on one of them closes. */
  readonly onLeft: (itemIds: readonly string[]) => void;
}): ItemActs => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data ?? NO_MEMBERS;
  const ground = useChosenGround({
    items,
    projects,
    leave: (gone) => {
      onLeft(gone.map((item) => item.id));
    },
  });
  const changeRefused: RefusedFor = (item) =>
    ground.projectOf(item.id)?.archivedAt == null
      ? undefined
      : t('projects.allItems.bulk.archived');
  const refusedFor = {
    change: changeRefused,
    status: (item: SnapshotItem): string | undefined =>
      ground.projectOf(item.id) === undefined
        ? t('projects.mine.bulk.notRead')
        : changeRefused(item),
  };
  const rows = items.filter((item) => chosen.has(item.id)).map(rowOfItem);
  const neighbourOf = (gone: ReadonlySet<string>): string | undefined => {
    const first = items.findIndex((item) => gone.has(item.id));
    const stays = (item: WorkItem): boolean => !gone.has(item.id);
    return (items.slice(first).find(stays) ?? items.slice(0, first).findLast(stays))?.id;
  };
  const chosenRun = useChosenOn({
    ground: ground.ground,
    deletes: ground.deletes,
    view,
    items: rows,
    letGo,
    focusAfter: () => neighbourOf(chosen),
  });
  const bulk = useBulkChange(ground.ground);
  const deleteMany = useBulkDelete(ground.deletes);
  const changes: ChosenChanges = {
    ...chosenRun,
    change: (given, step, said) => chosenRun.change(given, unless(refusedFor.change, step), said),
  };
  return {
    ground,
    members,
    refusedFor,
    rowOf: rowOfItem,
    changes,
    changeOne: async (given, step, said): Promise<void> => {
      await bulk(given, unless(refusedFor.change, step), said);
    },
    markDone: (given): void => {
      const toDone: StepOf = (item) => {
        const done = ground.doneOf(item.id);
        // One finished already, as its project's "Not needed" is, stays as it was finished.
        return item.state === 'done' || done === undefined
          ? { kind: 'skip' }
          : statusStep(done)(item);
      };
      void changes.change(given, unless(refusedFor.status, toDone), (count) =>
        t('projects.mine.bulk.done', { count }),
      );
    },
    removeOne: (itemId): void => {
      void deleteAndPlace({
        deleteMany,
        ids: [itemId],
        next: neighbourOf(new Set([itemId])),
        view,
        letGo,
      });
    },
    noneTakesIt: (given): string | undefined =>
      given.every((item) => refusedFor.change(item) !== undefined)
        ? t('projects.allItems.bulk.allArchived')
        : undefined,
  };
};
