/**
 * A field of the chosen items set to one value, said once with one Undo (`bulk-changes.ts`), wherever it is asked: the bar's
 * menus, and ⌘K, which has Labels… besides (D-531). An estimate is one item's at a time, as the server takes it (D-511).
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
import type { ChangeChosen } from './bulk-changes';
import { assigneeStep, priorityStep, savedStep, statusStep, type BulkStep } from './bulk-steps';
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

export const chosenSets = ({
  t,
  locale,
  items,
  labels,
  change,
}: {
  readonly t: Translate;
  readonly locale: Locale;
  readonly items: readonly SnapshotItem[];
  /** The project's labels as they are when the change is made, which the items' own are read against. */
  readonly labels: () => readonly ProjectLabel[];
  readonly change: ChangeChosen;
}): FieldSets => {
  const labelStep =
    (label: ProjectLabel, on: boolean) =>
    (item: SnapshotItem): BulkStep => {
      const now = labels();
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
      void change(items, assigneeStep(to?.id ?? null), (count) =>
        to === null
          ? t('projects.bulk.unassigned', { count })
          : t('projects.bulk.assigned', { count, name: to.displayName }),
      );
    },
    setLabel: (label, on): void => {
      void change(items, labelStep(label, on), (count) =>
        t(on ? 'projects.bulk.labelOn' : 'projects.bulk.labelOff', { count, label: label.name }),
      );
    },
  };
};
