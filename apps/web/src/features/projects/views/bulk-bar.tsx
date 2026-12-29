/**
 * The List's bar for the chosen items (`tree-view.tsx`, design §6.34): how many, their status, their assignee, their priority
 * (addendum Q1), their due date, where they go (`bulk-move.tsx`), deleting them, letting them go. Each change is one per item,
 * paced to the server's writes (`bulk-changes.ts`), said once with one Undo; what is refused is listed with its reason, the rest
 * kept. Escape lets the chosen rows go.
 *
 * - **Status and Assignee stay on the bar**; the rest go into its "⋯" from the end where the list has no room for them (#2520).
 * - **Delete is offered as the item menu offers it** (r3 M16): only where every chosen item is the person's to delete, a stage
 *   only to its lead or an admin.
 * - **The toasts stand above the bar** while it is shown (r3 M2), so what a change says never covers the next control.
 */
import { Fragment } from 'react';
import type { ProjectStatus, SnapshotItem, TreeSort, WorkItemPriority } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { Face } from '../parts/face';
import {
  DOT_TEXT,
  PRIORITIES_MOST_FIRST,
  PriorityGlyph,
  hueOfTone,
  priorityKey,
  priorityOfKey,
} from '../parts/pill';
import { StatusGlyph } from '../../../ui/status-glyph';
import { useSession } from '../../session/session';
import { shortDay } from '../health-words';
import { useCanDelete } from '../item-change';
import { assignableMembers } from '../parts/person-picker';
import { BulkDuePicker } from '../parts/bulk-due-picker';
import type { BarAction } from '../parts/selection-actions';
import { SelectionBar } from '../parts/selection-bar';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenuChoice, WorkMenuLabel, WorkMenuSeparator } from '../parts/work-menu';
import { isContainer, statusOfKey } from '../project-work';
import type { ChangeChosen } from './bulk-changes';
import { BulkMove } from './bulk-move';
import { assigneeStep, priorityStep, statusStep, type BulkStep } from './bulk-steps';
import type { ChosenChanges } from './chosen-changes';
import type { ProjectWork, WorkActions } from './project-views';

/** Runs `choose` for a key that names one of a menu's choices, as the menu shows beside each; says whether it did. */
const chosenByKey =
  <Choice,>(ofKey: (key: string) => Choice | undefined, choose: (choice: Choice) => void) =>
  (key: string): boolean => {
    const choice = ofKey(key);
    if (choice === undefined) return false;
    choose(choice);
    return true;
  };

const useStatusAction = (
  work: ProjectWork,
  items: readonly SnapshotItem[],
  bulk: ChangeChosen,
): BarAction => {
  const { t } = useI18n();
  const setStatus = (status: ProjectStatus): void => {
    void bulk(items, statusStep(status), (count) =>
      t('projects.bulk.moved', { count, status: status.name }),
    );
  };
  return {
    kind: 'menu',
    id: 'status',
    label: t('projects.list.column.status'),
    glyph: 'task',
    keeps: true,
    onPhone: true,
    // A status's number chooses it, as a row's menu does.
    onKey: chosenByKey((key) => statusOfKey(work.project.statuses, key), setStatus),
    entries: (
      <>
        <WorkMenuLabel>{t('projects.work.status')}</WorkMenuLabel>
        {work.project.statuses.map((status, at) => (
          <WorkMenuChoice
            key={status.id}
            checked={items.every((item) => item.statusId === status.id)}
            shortcut={String(at + 1)}
            mark={
              <span className={DOT_TEXT[hueOfTone(status.tone)]}>
                <StatusGlyph shape={status.glyph} size="sm" />
              </span>
            }
            onSelect={() => {
              setStatus(status);
            }}
          >
            {status.name}
          </WorkMenuChoice>
        ))}
      </>
    ),
  };
};

const useAssigneeAction = (
  work: ProjectWork,
  items: readonly SnapshotItem[],
  bulk: ChangeChosen,
): BarAction => {
  const { t } = useI18n();
  const { user } = useSession();
  return {
    kind: 'menu',
    id: 'assignee',
    label: t('projects.list.column.assignee'),
    glyph: 'user',
    keeps: true,
    onPhone: true,
    // As every picker lists them: Nobody, then the people an item may be given to, the person first, then by name (r5 Coord 4).
    entries: (
      <>
        <WorkMenuChoice
          checked={items.every((item) => item.assigneeId === null)}
          mark={<WorkGlyph name="user" className="text-ink-tertiary" />}
          onSelect={() => {
            void bulk(items, assigneeStep(null), (count) =>
              t('projects.bulk.unassigned', { count }),
            );
          }}
        >
          {t('projects.items.nobody')}
        </WorkMenuChoice>
        {assignableMembers(work.members, user.id).map((member) => (
          <WorkMenuChoice
            key={member.user.id}
            checked={items.every((item) => item.assigneeId === member.user.id)}
            mark={<Face name={member.user.displayName} username={member.user.username} size="xs" />}
            onSelect={() => {
              void bulk(items, assigneeStep(member.user.id), (count) =>
                t('projects.bulk.assigned', { count, name: member.user.displayName }),
              );
            }}
          >
            {member.user.displayName}
          </WorkMenuChoice>
        ))}
      </>
    ),
  };
};

const usePriorityAction = (items: readonly SnapshotItem[], bulk: ChangeChosen): BarAction => {
  const { t } = useI18n();
  const setPriority = (priority: WorkItemPriority): void => {
    void bulk(items, priorityStep(priority), (count) =>
      priority === 'none'
        ? t('projects.bulk.unprioritized', { count })
        : t('projects.bulk.prioritized', {
            count,
            priority: t(`projects.priority.${priority}`),
          }),
    );
  };
  return {
    kind: 'menu',
    id: 'priority',
    label: t('projects.list.column.priority'),
    glyph: 'signal',
    // A priority's key chooses it: 1 urgent to 4 low, 0 none.
    onKey: chosenByKey(priorityOfKey, setPriority),
    entries: PRIORITIES_MOST_FIRST.map((priority) => (
      <Fragment key={priority}>
        {priority === 'none' ? <WorkMenuSeparator /> : null}
        <WorkMenuChoice
          checked={items.every((item) => item.priority === priority)}
          shortcut={priorityKey(priority)}
          mark={
            <span className="inline-grid w-4 shrink-0 place-items-center">
              <PriorityGlyph priority={priority} />
            </span>
          }
          onSelect={() => {
            setPriority(priority);
          }}
        >
          {t(`projects.priority.${priority}`)}
        </WorkMenuChoice>
      </Fragment>
    )),
  };
};

const useDueAction = (items: readonly SnapshotItem[], bulk: ChangeChosen): BarAction => {
  const { t, locale } = useI18n();
  const setDue = (day: string | null): void => {
    void bulk(
      items,
      (item): BulkStep =>
        item.dueOn === day
          ? { kind: 'skip' }
          : day !== null && item.startsOn !== null && day < item.startsOn
            ? { kind: 'refuse', reason: t('projects.bulk.startsAfter') }
            : {
                kind: 'change',
                shown: { dueOn: day },
                request: { dueOn: day },
                back: { shown: { dueOn: item.dueOn }, request: { dueOn: item.dueOn } },
              },
      (count) =>
        day === null
          ? t('projects.bulk.undated', { count })
          : t('projects.bulk.dated', { count, date: shortDay(locale, day) }),
    );
  };
  return {
    kind: 'picker',
    id: 'due',
    label: t('projects.bulk.due'),
    glyph: 'calendar',
    picker: (trigger, from) => <BulkDuePicker onDue={setDue} trigger={trigger} from={from} />,
  };
};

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
  const { t } = useI18n();
  const canDelete = useCanDelete();
  // As the item menu offers it: every chosen item the person's to delete, and a stage only to its lead or an admin.
  const mayDelete = items.every(
    (item) => canDelete(item) && (work.rights.containers || !isContainer(work.project, item)),
  );
  const status = useStatusAction(work, items, change);
  const assignee = useAssigneeAction(work, items, change);
  const priority = usePriorityAction(items, change);
  const due = useDueAction(items, change);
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
  const remove: BarAction = {
    kind: 'press',
    id: 'delete',
    label: t('projects.list.delete'),
    glyph: 'trash',
    danger: true,
    onPress: removeAll,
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
        status,
        assignee,
        priority,
        due,
        ...(work.noProject === undefined ? [move] : []),
        ...(mayDelete ? [remove] : []),
      ]}
    />
  );
};
