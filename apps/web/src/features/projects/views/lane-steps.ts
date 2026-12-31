/** What a card takes of the column it is moved to, as a step of one item (`bulk-steps.ts`): for many, and with a band's (D-542). */
import type { User } from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import type { BoardLane } from './board-lanes';
import { assigneeStep, priorityStep, statusStep, type StepOf } from './bulk-steps';
import { fieldStep } from './field-move';
import { labelStep } from './label-move';
import type { ProjectWork } from './project-views';

export const laneStep = (
  {
    t,
    locale,
    work,
    people,
  }: {
    readonly t: Translate;
    readonly locale: Locale;
    readonly work: ProjectWork;
    readonly people: readonly User[];
  },
  to: BoardLane,
): StepOf => {
  switch (to.kind) {
    case 'status':
      return statusStep(to.status);
    case 'priority':
      return priorityStep(to.id);
    case 'label':
      return labelStep(t, locale, to.label, work.labels);
    case 'option':
      return fieldStep(t, locale, to, work.fields, people);
    case 'person':
      return assigneeStep(t, to.assigneeId, work.members);
  }
};
