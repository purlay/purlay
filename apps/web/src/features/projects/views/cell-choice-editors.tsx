/**
 * The List's cells chosen in place (D-448, spec §7, plan PR 9): Priority's menu, the assignee's person picker, the day picker
 * of the start and the due date, and the labels' picker (D-439, `parts/label-picker.tsx`), each opened over its cell from the
 * parts the item panel draws (`parts/work-menu.tsx`, `parts/person-picker.tsx`, `parts/day-picker.tsx`), which keep their look
 * there. The status's menu is its pill's own (`row-parts.tsx`, `StatusMenu` with `cell`).
 *
 * Each is drawn only while its cell is edited, opens as it is drawn, and holds the item as it was then: what is chosen is sent
 * guarded against it (#1980), so a write that landed meanwhile refuses it instead of being overwritten. How it ended goes to the
 * List, which puts the focus back on the cell (a choice, Escape) or walks on (Tab).
 */
import { useQueryClient } from '@tanstack/react-query';
import { startTransition, useMemo, useRef, useState } from 'react';
import {
  labelsWorn,
  messageId,
  savedViewNameKey,
  type SnapshotItem,
  type WorkItemPriority,
} from '@purlay/types';
import { codeOf, failureKey } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { systemClock } from '../../../system-clock';
import { shortDay } from '../health-words';
import { DayPicker } from '../parts/day-picker';
import { LabelPicker, type MakeFailure, type MakeLabel } from '../parts/label-picker';
import { PersonPicker } from '../parts/person-picker';
import { PRIORITIES_MOST_FIRST, PriorityGlyph, priorityKey, priorityOfKey } from '../parts/pill';
import { WorkMenu, WorkMenuChoice, WorkMenuGroup, WorkMenuSeparator } from '../parts/work-menu';
import { addLabelToSnapshot, projectSnapshotKey } from '../project-store';
import { knownPeople, useProjectsApi } from '../projects-api';
import { sameValue } from '../same-value';
import { dayBoundsOf, type CellSave, type EditEnd } from './cell-edit';
import { EditorScope } from './cell-editor';
import type { ProjectWork } from './project-views';

export interface ChoiceEditorProps {
  readonly item: SnapshotItem;
  /** The item's key (OM-12): the editor's name says whose field it is. */
  readonly itemKey: string;
  /** Saves a choice that differs from the item's, guarded against `seen`, the item as it was when the editor opened. */
  readonly onSave: (save: CellSave, seen: SnapshotItem) => void;
  readonly onEnd: (how: EditEnd) => void;
}

/** What an editor opens at: the whole cell (positioned), under nothing a pointer reaches, and nothing a screen reader reads. */
const cellAnchor = (): React.JSX.Element => (
  <span aria-hidden="true" className="pointer-events-none absolute inset-0" />
);

export const PriorityEditor = ({ item, onSave, onEnd }: ChoiceEditorProps): React.JSX.Element => {
  const { t } = useI18n();
  const [seen] = useState(item);
  // A press outside unless a key or a choice says otherwise.
  const ended = useRef<EditEnd>('away');
  const choose = (priority: WorkItemPriority): void => {
    ended.current = 'enter';
    if (priority !== item.priority) onSave({ column: 'priority', priority }, seen);
  };
  // Ended once: a number key ends it at once, and the menu then closes as the List gives the cell its focus back. A second end
  // would give the cell the focus again later, over whatever holds it by then, as a conflict's dialog under the cell (#2035).
  const over = useRef(false);
  // The List's end of it in a transition: the change it carries is drawn first, as the status menu's is (D-369).
  const end = (): void => {
    if (over.current) return;
    over.current = true;
    const how = ended.current;
    startTransition(() => {
      onEnd(how);
    });
  };
  return (
    <EditorScope>
      <WorkMenu
        open
        modal={false}
        cellEditor
        // Named by its column, as the status's menu is; it opens on the priority the item has and says its keys (D-458).
        inCell
        label={t('projects.list.column.priority')}
        trigger={cellAnchor()}
        onOpenChange={(next) => {
          if (!next) end();
        }}
        onEscapeKeyDown={() => {
          ended.current = 'escape';
        }}
        onCloseAutoFocus={(event) => {
          event.preventDefault();
        }}
        onKeyDown={(event) => {
          if (event.key === 'Tab') ended.current = event.shiftKey ? 'shift-tab' : 'tab';
          // A priority's key chooses it, as the menu shows beside each: 1 urgent to 4 low, 0 none.
          const priority = priorityOfKey(event.key);
          if (priority === undefined) return;
          event.preventDefault();
          choose(priority);
          end();
        }}
      >
        <WorkMenuGroup label={t('projects.panel.priority')}>
          {PRIORITIES_MOST_FIRST.map((priority) => (
            <PriorityChoice
              key={priority}
              priority={priority}
              checked={priority === item.priority}
              onChoose={choose}
            />
          ))}
        </WorkMenuGroup>
      </WorkMenu>
    </EditorScope>
  );
};

/** One priority of the menu, as the bulk bar's draws it: its mark, its name, its key; None after a line. */
const PriorityChoice = ({
  priority,
  checked,
  onChoose,
}: {
  readonly priority: WorkItemPriority;
  readonly checked: boolean;
  readonly onChoose: (priority: WorkItemPriority) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {priority === 'none' ? <WorkMenuSeparator /> : null}
      <WorkMenuChoice
        checked={checked}
        shortcut={priorityKey(priority)}
        mark={
          <span className="inline-grid w-4 shrink-0 place-items-center">
            <PriorityGlyph priority={priority} />
          </span>
        }
        onSelect={() => {
          onChoose(priority);
        }}
      >
        {t(`projects.priority.${priority}`)}
      </WorkMenuChoice>
    </>
  );
};

export const AssigneeEditor = ({
  item,
  itemKey,
  work,
  me,
  onSave,
  onEnd,
}: ChoiceEditorProps & {
  readonly work: Pick<ProjectWork, 'members' | 'project'>;
  readonly me: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [seen] = useState(item);
  // Everyone the cell may name, the project's people a guest's members lack among them (a former holder).
  const people = useMemo(
    () => knownPeople(work.members, work.project.people) ?? [],
    [work.members, work.project.people],
  );
  return (
    <EditorScope>
      <PersonPicker
        label={t('projects.list.edit.assignee', { key: itemKey })}
        members={work.members}
        meId={me}
        leadId={work.project.leadId}
        value={item.assigneeId}
        people={people}
        onChange={(assigneeId) => {
          if (assigneeId !== item.assigneeId) onSave({ column: 'assignee', assigneeId }, seen);
        }}
        trigger={cellAnchor()}
        inCell={{ onEnd }}
      />
    </EditorScope>
  );
};

/** Why the server did not make a label, as the picker says it. */
const makeFailureOf = (error: unknown): MakeFailure => {
  const code = codeOf(error);
  if (code === 'LABEL_NAME_TAKEN') return 'taken';
  if (code === 'LABELS_LIMIT') return 'projectFull';
  return failureKey(code) === 'failure.network' ? 'unsent' : 'refused';
};

/**
 * The labels' picker over the cell (D-439): what is ticked is saved once, as the item's whole list in its order, when it closes
 * by Done, Tab or a press outside, and only where it differs from the labels the item wore when it opened; Escape saves nothing.
 * A label made in it is the project's at once, put in the held snapshot before the item's labels are sent, so the answer that
 * wears it is read as the row it is (`answeredRowOf`).
 */
export const LabelsEditor = ({
  item,
  itemKey,
  work,
  workspaceId,
  onSave,
  onEnd,
}: ChoiceEditorProps & {
  readonly work: Pick<ProjectWork, 'labels' | 'project' | 'rights'>;
  readonly workspaceId: string;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const client = useQueryClient();
  const [seen] = useState(item);
  const [worn] = useState(() => labelsWorn(item, work.labels).map((label) => label.id));
  // One id per name asked for: a make sent again after a lost answer is the same make, which the server answers once.
  const asked = useRef(new Map<string, string>());
  const make: MakeLabel = async (name) => {
    const key = savedViewNameKey(name);
    const id = asked.current.get(key) ?? messageId(systemClock.now());
    asked.current.set(key, id);
    try {
      const made = await api.createLabel(workspaceId, work.project.id, { id, name });
      addLabelToSnapshot(client, workspaceId, work.project.id, made);
      return { made };
    } catch (error) {
      const failed = makeFailureOf(error);
      // Someone else made it meanwhile: the project is read again, so the picker lists it to tick.
      if (failed === 'taken')
        void client.invalidateQueries({
          queryKey: projectSnapshotKey(workspaceId, work.project.id),
        });
      return { failed };
    }
  };
  return (
    <EditorScope>
      <LabelPicker
        label={t('projects.list.edit.labels', { key: itemKey })}
        labels={work.labels}
        worn={worn}
        {...(work.rights.edit ? { make } : {})}
        onEnd={(chosen, how) => {
          if (how !== 'escape' && !sameValue(chosen, worn))
            onSave({ column: 'labels', labelIds: chosen }, seen);
          onEnd(how);
        }}
        trigger={cellAnchor()}
      />
    </EditorScope>
  );
};

export const DayEditor = ({
  item,
  itemKey,
  column,
  today,
  onSave,
  onEnd,
}: ChoiceEditorProps & {
  readonly column: 'start' | 'due';
  /** The workspace's day: what Today picks and the grid marks. */
  readonly today: string;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const [seen] = useState(item);
  const bound = dayBoundsOf(item, column);
  const value = column === 'start' ? item.startsOn : item.dueOn;
  return (
    <EditorScope>
      <DayPicker
        label={t(column === 'start' ? 'projects.list.edit.start' : 'projects.list.edit.due', {
          key: itemKey,
        })}
        value={value}
        today={today}
        {...(bound.kind === 'min' ? { min: bound.day } : {})}
        {...(bound.kind === 'max' ? { max: bound.day } : {})}
        range={{ from: item.startsOn, to: item.dueOn }}
        // A day past the other of the pair is off, and a press on it says why (spec §7, §12).
        {...(bound.kind === 'none'
          ? {}
          : {
              refusal: t(
                bound.kind === 'min'
                  ? 'projects.list.edit.afterStart'
                  : 'projects.list.edit.beforeDue',
                { day: shortDay(locale, bound.day) },
              ),
            })}
        onChange={(day) => {
          if (day !== value) onSave({ column, day }, seen);
        }}
        trigger={cellAnchor()}
        inCell={{ onEnd }}
      />
    </EditorScope>
  );
};
