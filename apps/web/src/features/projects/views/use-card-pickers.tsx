/** The pickers a card opens in place: its due day's, and its face's. */
import type { SnapshotItem, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { DayPicker } from '../parts/day-picker';
import { PersonPicker } from '../parts/person-picker';
import { useAssigneeMove } from './assignee-move';
import { useDueChange } from './card-changes';
import type { ProjectWork, WorkActions } from './project-views';

/** A card's picker, over what opens it. */
type PickerOf = (card: SnapshotItem) => (trigger: React.ReactElement) => React.ReactNode;

export interface CardPickers {
  /** Its due day, its start the earliest it may be. */
  readonly due: PickerOf;
  /** Who has it: a choice is an assignment, said with Undo, by person a move of column too. */
  readonly assignee: PickerOf;
}

export const useCardPickers = ({
  work,
  actions,
  people,
  me,
  onAssign,
}: {
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly people: readonly User[];
  readonly me: string;
  /** Someone was chosen for a card, which is about to be given to them. */
  readonly onAssign: (card: SnapshotItem, assigneeId: string | null) => void;
}): CardPickers => {
  const { t } = useI18n();
  const changeDue = useDueChange(work, actions);
  const moveAssignee = useAssigneeMove(work, actions);
  return {
    due: (card) => (trigger) => (
      <DayPicker
        label={t('projects.panel.due')}
        value={card.dueOn}
        today={work.today}
        {...(card.startsOn === null ? {} : { min: card.startsOn })}
        range={{ from: card.startsOn, to: card.dueOn }}
        refusal={t('projects.panel.startAfterDue')}
        onChange={(dueOn) => {
          changeDue(card, dueOn);
        }}
        trigger={trigger}
      />
    ),
    assignee: (card) => (trigger) => (
      <PersonPicker
        label={t('projects.panel.assignee')}
        members={work.members}
        meId={me}
        leadId={work.project.leadId}
        value={card.assigneeId}
        people={people}
        onChange={(assigneeId) => {
          if (assigneeId === card.assigneeId) return;
          const name =
            assigneeId === null
              ? t('projects.items.nobody')
              : (people.find((each) => each.id === assigneeId)?.displayName ??
                t('projects.work.former'));
          onAssign(card, assigneeId);
          moveAssignee(card, { assigneeId, name });
        }}
        trigger={trigger}
      />
    ),
  };
};
