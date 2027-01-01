/**
 * What a bar for chosen items offers, each action said once: a project's own bar (`bulk-bar.tsx`) and that of the list over every
 * project (`all-items/all-items-bar.tsx`) draw the same ones, in the order and with the keys of their own.
 */
import { Fragment } from 'react';
import type { ProjectStatus, SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { StatusGlyph } from '../../../ui/status-glyph';
import { useSession } from '../../session/session';
import { useStepDoor } from '../../shell/overlay';
import { headingOf } from '../palette-actions';
import { estimateStep } from '../palette-fields';
import { BulkDuePicker } from '../parts/bulk-due-picker';
import { Face } from '../parts/face';
import { assignableMembers } from '../parts/person-picker';
import {
  DOT_TEXT,
  PRIORITIES_MOST_FIRST,
  PriorityGlyph,
  hueOfTone,
  priorityKey,
  priorityOfKey,
} from '../parts/pill';
import type { BarAction } from '../parts/selection-actions';
import { WorkGlyph } from '../parts/work-glyph';
import { WorkMenuChoice, WorkMenuGroup, WorkMenuSeparator } from '../parts/work-menu';
import { statusOfKey } from '../project-work';
import type { ChosenSets, FieldSets } from './chosen-fields';
import type { ProjectWork } from './project-views';

/** Runs `choose` for a key that names one of a menu's choices, as the menu shows beside each; says whether it did. */
const chosenByKey =
  <Choice,>(ofKey: (key: string) => Choice | undefined, choose: (choice: Choice) => void) =>
  (key: string): boolean => {
    const choice = ofKey(key);
    if (choice === undefined) return false;
    choose(choice);
    return true;
  };

export const useStatusAction = (
  statuses: readonly ProjectStatus[],
  items: readonly SnapshotItem[],
  { setStatus }: FieldSets,
): BarAction => {
  const { t } = useI18n();
  return {
    kind: 'menu',
    id: 'status',
    label: t('projects.list.column.status'),
    glyph: 'task',
    keeps: true,
    // A status's number chooses it, as a row's menu does.
    onKey: chosenByKey((key) => statusOfKey(statuses, key), setStatus),
    entries: (
      <WorkMenuGroup label={t('projects.work.status')}>
        {statuses.map((status, at) => (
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
      </WorkMenuGroup>
    ),
  };
};

export const useAssigneeAction = (
  members: ProjectWork['members'],
  items: readonly SnapshotItem[],
  { setAssignee }: FieldSets,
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
            setAssignee(null);
          }}
        >
          {t('projects.items.nobody')}
        </WorkMenuChoice>
        {assignableMembers(members, user.id).map((member) => (
          <WorkMenuChoice
            key={member.user.id}
            checked={items.every((item) => item.assigneeId === member.user.id)}
            mark={<Face name={member.user.displayName} username={member.user.username} size="xs" />}
            onSelect={() => {
              setAssignee(member.user);
            }}
          >
            {member.user.displayName}
          </WorkMenuChoice>
        ))}
      </>
    ),
  };
};

export const usePriorityAction = (
  items: readonly SnapshotItem[],
  { setPriority }: FieldSets,
): BarAction => {
  const { t } = useI18n();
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

export const useDueAction = ({ setDue }: ChosenSets): BarAction => {
  const { t } = useI18n();
  return {
    kind: 'picker',
    id: 'due',
    label: t('projects.bulk.due'),
    glyph: 'calendar',
    picker: (trigger, from) => <BulkDuePicker onDue={setDue} trigger={trigger} from={from} />,
  };
};

/** The estimate is typed, so its button opens ⌘K at the value, the very step its key does (D-531). */
export const useEstimateAction = (
  items: readonly SnapshotItem[],
  { setEstimate }: ChosenSets,
): BarAction => {
  const { t } = useI18n();
  const openStep = useStepDoor();
  return {
    kind: 'press',
    id: 'estimate',
    label: t('projects.panel.estimate'),
    glyph: 'clock',
    onPress: (): void => {
      const subject = headingOf(
        t,
        items.map((item) => item.title),
      );
      openStep?.(estimateStep({ t, items, subject, setEstimate }));
    },
  };
};

export const useDeleteAction = (onPress: () => void): BarAction => {
  const { t } = useI18n();
  return {
    kind: 'press',
    id: 'delete',
    label: t('projects.list.delete'),
    glyph: 'trash',
    danger: true,
    onPress,
  };
};
