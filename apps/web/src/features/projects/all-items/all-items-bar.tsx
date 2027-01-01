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
import { useI18n } from '../../../i18n/i18n-provider';
import type { SnapshotItem } from '@purlay/types';
import type { BarAction } from '../parts/selection-actions';
import { SelectionBar } from '../parts/selection-bar';
import {
  useAssigneeAction,
  useDeleteAction,
  useDueAction,
  useEstimateAction,
  usePriorityAction,
  useStatusAction,
} from '../views/bulk-actions';
import { chosenSets } from '../views/chosen-fields';
import type { ChosenGround } from './chosen-ground';
import type { ItemActs } from './item-acts';

const NO_STATUSES = [] as const;

/** Why Status is off for these: they are of more than one project, or of one that is not read yet. */
export const useStatusesOf = (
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
  acts,
  chosen,
  beside,
  onClear,
}: {
  /** The changes of these rows, which their keys and menu make too. */
  readonly acts: ItemActs;
  /** The rows chosen among them. */
  readonly chosen: ReadonlySet<string>;
  /** Whether the item panel is open over the list. */
  readonly beside: boolean;
  readonly onClear: () => void;
}): React.JSX.Element | null => {
  const { t, locale } = useI18n();
  const { ground, members, refusedFor, changes, markDone } = acts;
  const { items: rows, change, remove, waiting, failure } = changes;
  const sets = chosenSets({
    t,
    locale,
    items: rows,
    // Labels are a project's own, and not offered here.
    work: () => ({ labels: [], members }),
    change,
  });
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
    onPress: () => {
      markDone(rows);
    },
  };
  const status = useStatusAction(statuses, rows, sets);
  const assignee = useAssigneeAction(members, rows, sets);
  const priority = usePriorityAction(rows, sets);
  const due = useDueAction(sets);
  const estimate = useEstimateAction(rows, sets);
  const removal = useDeleteAction(remove);
  if (rows.length === 0 || chosen.size === 0) return null;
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
