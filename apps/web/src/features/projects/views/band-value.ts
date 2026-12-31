/**
 * What a card takes of the band it is let go in, on a Board cut across its columns (D-542): the value the band stands for, as a
 * step of one item (`bulk-steps.ts`), so it goes with the column's in one change; or why a drop cannot give it. And what an item
 * made in the band starts with.
 */
import {
  fieldOfRef,
  isFieldRef,
  labelsWorn,
  TICKED_GROUP,
  UNTICKED_GROUP,
  WORK_ITEM_PRIORITIES,
  type FieldRef,
  type SnapshotItem,
  type TreeGrouping,
  type User,
} from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import type { CardTakes } from './board-add-card';
import {
  assigneeStep,
  priorityStep,
  savedStep,
  statusStep,
  type BulkStep,
  type StepOf,
} from './bulk-steps';
import { valueSave } from './cell-saves';
import { labelStep } from './label-move';
import type { ProjectWork } from './project-views';

/** What a Board is cut across by, and what its bands' values are read against. */
export interface BandsAsked {
  readonly t: Translate;
  readonly locale: Locale;
  readonly work: ProjectWork;
  /** Those a person's value is named by. */
  readonly people: readonly User[];
  readonly grouping: TreeGrouping;
}

const SKIP: BulkStep = { kind: 'skip' };

const isMember = (work: ProjectWork, userId: string): boolean =>
  work.members.some((member) => member.user.id === userId);

/** Whether the band stands for a person who may be given nothing: someone no longer in the workspace. */
const ofFormer = ({ work, grouping }: BandsAsked, id: string | null): boolean => {
  if (id === null) return false;
  const byPerson =
    grouping === 'assignee' ||
    (isFieldRef(grouping) && fieldOfRef(work.fields, grouping)?.kind === 'person');
  return byPerson && !isMember(work, id);
};

const fieldValueStep = (
  { t, locale, work, people }: BandsAsked,
  column: FieldRef,
  id: string | null,
): StepOf => {
  const value = id === TICKED_GROUP ? true : id === UNTICKED_GROUP ? null : id;
  return (item) => savedStep(valueSave(t, locale, item, { column, value }, work.fields, people));
};

/** What a card takes to stand in the band `id` (`null`, the band of none); one that stands there already is not asked. */
export const bandStep = (asked: BandsAsked, id: string | null): StepOf => {
  const { t, locale, work, grouping } = asked;
  const refuse = (reason: string): BulkStep => ({ kind: 'refuse', reason });
  if (ofFormer(asked, id)) return () => refuse(t('projects.board.across.former'));
  if (isFieldRef(grouping)) return fieldValueStep(asked, grouping, id);
  switch (grouping) {
    case 'status': {
      const status = work.project.statuses.find((each) => each.id === id);
      return status === undefined ? (): BulkStep => SKIP : statusStep(status);
    }
    case 'assignee':
      return assigneeStep(t, id, work.members);
    case 'priority':
      return priorityStep(WORK_ITEM_PRIORITIES.find((each) => each === id) ?? 'none');
    case 'label': {
      const label = work.labels.find((each) => each.id === id) ?? null;
      const step = labelStep(t, locale, label, work.labels);
      // It stands under the first of several: which of them the band's would take the place of is the person's to say.
      return (item: SnapshotItem): BulkStep =>
        labelsWorn(item, work.labels).length > 1
          ? refuse(t('projects.board.across.manyLabels'))
          : step(item);
    }
    // Where an item belongs is its parent, which may be a task deep in the stage; a Board is never cut across by a day.
    case 'stage':
    case 'due':
      return () => refuse(t('projects.board.across.place'));
  }
};

/** What an item made in the band starts with; none where nothing may be made for it. */
export const bandTakes = (asked: BandsAsked, id: string | null): CardTakes | null => {
  const { work, grouping } = asked;
  if (ofFormer(asked, id)) return null;
  // The band of no stage: not in the project's current one, as an item made elsewhere is.
  if (grouping === 'stage') return { parentId: id };
  if (id === null) return {};
  if (isFieldRef(grouping)) {
    const field = fieldOfRef(work.fields, grouping);
    if (field === undefined || id === UNTICKED_GROUP) return {};
    return { fieldValues: { [field.id]: id === TICKED_GROUP ? true : id } };
  }
  switch (grouping) {
    case 'status':
      return { statusId: id };
    case 'assignee':
      return { assigneeId: id };
    case 'priority':
      return { priority: WORK_ITEM_PRIORITIES.find((each) => each === id) ?? 'none' };
    case 'label':
      return { labelIds: [id] };
    case 'due':
      return null;
  }
};
