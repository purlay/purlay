/**
 * The bar for the items chosen in the list over every project (#2386): the project List's own bar, actions and runs
 * (`views/bulk-actions.tsx`, `views/chosen-changes.ts`), over items whose projects differ.
 *
 * - **What means the same in every project is offered for all of them**: Mark done (each to its own project's first done status),
 *   who has it, the priority, the due day, the estimate, Delete.
 * - **Status is offered where all of them are of one project**, as each project has its own. Otherwise it stays in its place, off,
 *   and says why. So does an action none of the chosen takes.
 * - **Where only some of them do not take a change** the others are changed, and those are named with why (`chosen-ground.ts`).
 * - **Labels, the place and a project's own fields** are changed in the project's own List: nothing here holds them.
 */
import type { SnapshotItem, WorkItem } from '@purlay/types';
import { useMembers } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import type { RowProject } from '../my-work/my-work-data';
import type { BarAction } from '../parts/selection-actions';
import { SelectionBar } from '../parts/selection-bar';
import type { DrawnView } from '../views/view-handle';
import {
  useAssigneeAction,
  useDeleteAction,
  useDueAction,
  useEstimateAction,
  usePriorityAction,
  useStatusAction,
} from '../views/bulk-actions';
import type { ChangeChosen } from '../views/bulk-changes';
import { statusStep, type BulkStep, type StepOf } from '../views/bulk-steps';
import { useChosenOn } from '../views/chosen-changes';
import { chosenSets } from '../views/chosen-fields';
import { useChosenGround, type ChosenGround } from './chosen-ground';
import { rowOfItem } from './held-items';

const NO_STATUSES = [] as const;
const NO_MEMBERS = [] as const;

/** Why an item takes no change here, in words; none where it does. */
type RefusedFor = (item: SnapshotItem) => string | undefined;

const useRefusals = ({
  projectOf,
}: ChosenGround): { readonly change: RefusedFor; readonly status: RefusedFor } => {
  const { t } = useI18n();
  const change: RefusedFor = (item) =>
    projectOf(item.id)?.archivedAt == null ? undefined : t('projects.allItems.bulk.archived');
  return {
    change,
    status: (item) =>
      projectOf(item.id) === undefined ? t('projects.mine.bulk.notRead') : change(item),
  };
};

/** The step for those that take it; the others refused with why, and not asked of the server. */
const unless =
  (refusedFor: RefusedFor, step: StepOf): StepOf =>
  (item): BulkStep => {
    const reason = refusedFor(item);
    return reason === undefined ? step(item) : { kind: 'refuse', reason };
  };

/** Why Status is off for these: they are of more than one project, or of one that is not read yet. */
const useStatusesOf = (
  items: readonly SnapshotItem[],
  { projectOf }: ChosenGround,
): { readonly statuses: Parameters<typeof useStatusAction>[0]; readonly off?: string } => {
  const { t } = useI18n();
  const projects = new Map(items.map((item) => [projectOf(item.id)?.id, projectOf(item.id)]));
  if (projects.size > 1)
    return { statuses: NO_STATUSES, off: t('projects.allItems.bulk.statusOfMany') };
  const [project] = projects.values();
  return project === undefined
    ? { statuses: NO_STATUSES, off: t('projects.allItems.bulk.statusUnread') }
    : { statuses: project.statuses };
};

/**
 * It stands with the table, and draws nothing while no row is chosen: a change on its way is known of by the rows chosen next, as
 * on a project's List.
 */
export const AllItemsBar = ({
  items,
  chosen,
  projects,
  view,
  beside,
  letGo,
  onClear,
  onLeft,
}: {
  /** The list as it is read, in the order drawn. */
  readonly items: readonly WorkItem[];
  /** The rows chosen among them. */
  readonly chosen: ReadonlySet<string>;
  readonly projects: ReadonlyMap<string, RowProject>;
  /** Where the focus goes once the chosen are deleted. */
  readonly view: DrawnView;
  /** Whether the item panel is open over the list. */
  readonly beside: boolean;
  readonly letGo: (itemIds: Iterable<string>) => void;
  readonly onClear: () => void;
  /** The items have gone: a panel open on one of them closes. */
  readonly onLeft: (itemIds: readonly string[]) => void;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const { workspace } = useWorkspace();
  const members = useMembers(workspace.id).data ?? NO_MEMBERS;
  const ground = useChosenGround({
    items,
    projects,
    leave: (gone) => {
      onLeft(gone.map((item) => item.id));
    },
  });
  const refusedFor = useRefusals(ground);
  const rows = items.filter((item) => chosen.has(item.id)).map(rowOfItem);
  const {
    change: changeAll,
    remove,
    waiting,
    failure,
  } = useChosenOn({
    ground: ground.ground,
    deletes: ground.deletes,
    view,
    items: rows,
    letGo,
    focusAfter: () => {
      const first = items.findIndex((item) => chosen.has(item.id));
      const stays = (item: WorkItem): boolean => !chosen.has(item.id);
      return (items.slice(first).find(stays) ?? items.slice(0, first).findLast(stays))?.id;
    },
  });
  const change: ChangeChosen = (given, step, said) =>
    changeAll(given, unless(refusedFor.change, step), said);
  const sets = chosenSets({
    t,
    locale,
    items: rows,
    // Labels are a project's own, and not offered here.
    work: () => ({ labels: [], members }),
    change,
  });
  const markDone = (): void => {
    const toDone: StepOf = (item) => {
      const done = ground.doneOf(item.id);
      // One finished already, as its project's "Not needed" is, stays as it was finished.
      return item.state === 'done' || done === undefined
        ? { kind: 'skip' }
        : statusStep(done)(item);
    };
    void changeAll(rows, unless(refusedFor.status, toDone), (count) =>
      t('projects.mine.bulk.done', { count }),
    );
  };
  const { statuses, off: noStatus } = useStatusesOf(rows, ground);
  const noneTakesIt = rows.every((item) => refusedFor.change(item) !== undefined)
    ? t('projects.allItems.bulk.allArchived')
    : undefined;
  const noneGoes = rows.every((item) => ground.deletes.refuses(item) !== null)
    ? t('projects.allItems.bulk.notYours')
    : undefined;
  const done: BarAction = {
    kind: 'press',
    id: 'done',
    label: t('projects.mine.markDone'),
    glyph: 'check',
    keeps: true,
    onPhone: true,
    onPress: markDone,
  };
  const status = useStatusAction(statuses, rows, sets);
  const assignee = useAssigneeAction(members, rows, sets);
  const priority = usePriorityAction(rows, sets);
  const due = useDueAction(sets);
  const estimate = useEstimateAction(rows, sets);
  const removal = useDeleteAction(remove);
  if (rows.length === 0) return null;
  return (
    <SelectionBar
      count={rows.length}
      label={t('projects.list.bulk')}
      onClear={onClear}
      waiting={waiting}
      failure={failure}
      beside={beside}
      actions={[
        { ...done, off: noneTakesIt },
        { ...assignee, off: noneTakesIt },
        { ...status, keeps: false, off: noneTakesIt ?? noStatus },
        { ...priority, off: noneTakesIt },
        { ...due, off: noneTakesIt },
        { ...estimate, off: noneTakesIt, folds: 'first' },
        { ...removal, off: noneTakesIt ?? noneGoes },
      ]}
    />
  );
};
