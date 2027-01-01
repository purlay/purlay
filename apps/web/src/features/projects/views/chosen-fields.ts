/**
 * A field of the chosen items set to one value, said once with one Undo (`bulk-changes.ts`), wherever it is asked: the bar's
 * menus, ⌘K, which has Labels… besides, and the item keys on one of them (D-531).
 */
import {
  LABELS_PER_ITEM_MAX,
  labelsWorn,
  type ProjectLabel,
  type ProjectStatus,
  type SnapshotItem,
  type User,
  type WorkItemPriority,
} from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { shortDay } from '../health-words';
import type { ProjectWork } from './project-views';
import type { ChangeChosen } from './bulk-changes';
import {
  assigneeStep,
  dueStep,
  priorityStep,
  savedStep,
  statusStep,
  type BulkStep,
} from './bulk-steps';
import { fieldSave } from './cell-saves';

/** Sets a field, of one item or of many. */
export interface FieldSets {
  readonly setStatus: (to: ProjectStatus) => void;
  readonly setPriority: (to: WorkItemPriority) => void;
  /** Nobody for `null`. */
  readonly setAssignee: (to: Pick<User, 'id' | 'displayName'> | null) => void;
  /** Puts a label on, last of those worn, or takes it off; the others stay. */
  readonly setLabel: (label: ProjectLabel, on: boolean) => void;
}

/** What the rows chosen have besides: their due date and their estimate. */
export interface ChosenSets extends FieldSets {
  /** No date for `null`; an item that starts after the day is left out, with why. */
  readonly setDue: (day: string | null) => void;
  /** No estimate for `null`. */
  readonly setEstimate: (minutes: number | null) => void;
}

/** What an item wears once a label is put on it, last, or taken off, by id. */
export const wornWith = (
  item: SnapshotItem,
  label: ProjectLabel,
  on: boolean,
  labels: readonly ProjectLabel[],
): readonly string[] => {
  const others = labelsWorn(item, labels).flatMap(({ id }) => (id === label.id ? [] : [id]));
  return on ? [...others, label.id] : others;
};

/** Gives the chosen items to the viewer: the menu's and the palette's Assign to me, and I. */
export const assignChosenToMe = (
  t: Translate,
  change: ChangeChosen,
  items: readonly SnapshotItem[],
  me: string,
  members: ProjectWork['members'],
): void => {
  void change(items, assigneeStep(t, me, members), (count) =>
    t('projects.bulk.assignedToYou', { count }),
  );
};

export const chosenSets = ({
  t,
  locale,
  items,
  work,
  change,
}: {
  readonly t: Translate;
  readonly locale: Locale;
  readonly items: readonly SnapshotItem[];
  /**
   * The project as it is when the change is made: its labels, which the items' own are read against, and its members, whom an
   * item can be given back to.
   */
  readonly work: () => Pick<ProjectWork, 'labels' | 'members'>;
  readonly change: ChangeChosen;
}): ChosenSets => {
  const labelStep =
    (label: ProjectLabel, on: boolean) =>
    (item: SnapshotItem): BulkStep => {
      const now = work().labels;
      const worn = labelsWorn(item, now);
      if (worn.some(({ id }) => id === label.id) === on) return { kind: 'skip' };
      if (on && worn.length >= LABELS_PER_ITEM_MAX)
        return {
          kind: 'refuse',
          reason: t('projects.labels.full', { count: LABELS_PER_ITEM_MAX }),
        };
      const labelIds = wornWith(item, label, on, now);
      return savedStep(fieldSave(t, locale, item, { column: 'labels', labelIds }, now));
    };
  return {
    setStatus: (to): void => {
      void change(items, statusStep(to), (count) =>
        t('projects.bulk.moved', { count, status: to.name }),
      );
    },
    setPriority: (to): void => {
      void change(items, priorityStep(to), (count) =>
        to === 'none'
          ? t('projects.bulk.unprioritized', { count })
          : t('projects.bulk.prioritized', { count, priority: t(`projects.priority.${to}`) }),
      );
    },
    setAssignee: (to): void => {
      void change(items, assigneeStep(t, to?.id ?? null, work().members), (count) =>
        to === null
          ? t('projects.bulk.unassigned', { count })
          : t('projects.bulk.assigned', { count, name: to.displayName }),
      );
    },
    setDue: (day): void => {
      void change(items, dueStep(t, day), (count) =>
        day === null
          ? t('projects.bulk.undated', { count })
          : t('projects.bulk.dated', { count, date: shortDay(locale, day) }),
      );
    },
    setEstimate: (minutes): void => {
      const step = (item: SnapshotItem): BulkStep =>
        savedStep(fieldSave(t, locale, item, { column: 'estimate', minutes }, []));
      void change(items, step, (count) =>
        minutes === null
          ? t('projects.bulk.unestimated', { count })
          : t('projects.bulk.estimated', { count, value: timeWords(t, minutes) }),
      );
    },
    setLabel: (label, on): void => {
      void change(items, labelStep(label, on), (count) =>
        t(on ? 'projects.bulk.labelOn' : 'projects.bulk.labelOff', { count, label: label.name }),
      );
    },
  };
};
