/**
 * The List's bar for the chosen items (`tree-view.tsx`, design §6.34): how many, their status, their assignee, their priority
 * (addendum Q1), their due date, where they go (`bulk-move.tsx`), deleting them, letting them go. Each change is one per item,
 * paced to the server's writes (`bulk-changes.ts`), said once with one Undo; what is refused is listed with its reason, the rest
 * kept. Escape lets the chosen rows go.
 *
 * - **Status and Assignee stay on the bar**; the rest go into its "⋯" from the end where the list has no room for them (#2520).
 *   Estimate is in "⋯" at every width (#2939).
 * - **Delete is offered as the item menu offers it** (r3 M16): only where every chosen item is the person's to delete, a stage
 *   only to its lead or an admin.
 * - **The toasts stand above the bar** while it is shown (r3 M2), so what a change says never covers the next control.
 */
import type { TreeSort } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { everyRight } from '../item-actions';
import { useItemRights } from '../item-rights';
import type { BarAction } from '../parts/selection-actions';
import { SelectionBar } from '../parts/selection-bar';
import { FIELD_KEYS } from '../keys';
import {
  useAssigneeAction,
  useDeleteAction,
  useDueAction,
  useEstimateAction,
  usePriorityAction,
  useStatusAction,
} from './bulk-actions';
import { BulkMove } from './bulk-move';
import type { ChosenChanges } from './chosen-changes';
import { chosenSets } from './chosen-fields';
import type { ProjectWork, WorkActions } from './project-views';

export const BulkBar = ({
  work,
  actions,
  selected,
  chosen: { items, change, remove: removeAll, waiting, failure },
  sort,
  onClear,
  above,
  beside,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly selected: ReadonlySet<string>;
  /** The chosen items, and what is done to them (`chosen-changes.ts`). */
  readonly chosen: ChosenChanges;
  /** The view's sort, for the order a move keeps (`BulkMove`). */
  readonly sort: TreeSort;
  readonly onClear: () => void;
  /** Over the List's totals, by their height (`SelectionBar`). */
  readonly above?: number | undefined;
  /** Whether the item panel is open over the page (`SelectionBar`). */
  readonly beside: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const rightsOf = useItemRights();
  const mayDelete = everyRight(items.map((item) => rightsOf(work, item))).delete;
  const sets = chosenSets({ t, locale, items, work: () => work, change });
  const status = useStatusAction(work.project.statuses, items, sets);
  const assignee = useAssigneeAction(work.members, items, sets);
  const priority = usePriorityAction(items, sets);
  const due = useDueAction(sets);
  const estimate = useEstimateAction(items, sets);
  const remove = useDeleteAction(removeAll);
  const move: BarAction = {
    kind: 'picker',
    id: 'move',
    label: t('projects.bulk.move'),
    glyph: 'arrow-right',
    picker: (trigger, from) => (
      <BulkMove
        work={work}
        actions={actions}
        selected={selected}
        sort={sort}
        change={change}
        trigger={trigger}
        from={from}
      />
    ),
  };
  return (
    <SelectionBar
      count={selected.size}
      label={t('projects.list.bulk')}
      onClear={onClear}
      waiting={waiting}
      failure={failure}
      above={above}
      beside={beside}
      actions={[
        // Each does from a chosen row what its key does (D-531).
        { ...status, onPhone: true, shortcut: FIELD_KEYS.status },
        { ...assignee, shortcut: FIELD_KEYS.assignee },
        { ...priority, shortcut: FIELD_KEYS.priority },
        { ...due, shortcut: 'D' },
        // In "⋯" at every width: as a button it would lay the bar over the rows' titles at 1440, where they show beside it.
        { ...estimate, shortcut: FIELD_KEYS.estimate, folds: 'always' },
        ...(work.noProject ? [] : [move]),
        ...(mayDelete ? [remove] : []),
      ]}
    />
  );
};
