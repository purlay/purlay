/**
 * A List cell's save of one field (D-448, spec §7): what the row shows at once and what is sent, what its Undo puts back, and the
 * words its toasts say — "Due date of OM-12 set to Dec 23" once taken, "Couldn't save the due date of OM-12" when it never reached
 * the server. Pure: the List (`tree-view.tsx`) sends it and says it.
 */
import {
  labelsWorn,
  type ProjectLabel,
  type SnapshotItem,
  type UpdateWorkItemRequest,
} from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { shortDay } from '../health-words';
import { sameValue } from '../same-value';
import type { CellSave } from './cell-edit';

type Fields = Partial<
  Pick<SnapshotItem, 'title' | 'estimateMinutes' | 'startsOn' | 'dueOn' | 'priority' | 'labelRefs'>
>;

export interface FieldSave {
  /** What the row shows at once, and what Undo shows. */
  readonly shown: Fields;
  readonly back: Fields;
  /** What is sent, and what Undo sends: the shown fields themselves, but an item's labels go by id (D-439). */
  readonly sent: UpdateWorkItemRequest;
  readonly sentBack: UpdateWorkItemRequest;
  /** Said once the server took it, for the item's key. */
  readonly said: (key: string) => string;
  /** Said when it never reached the server. */
  readonly unsent: (key: string) => string;
}

/** A save whose request is the very fields it shows: every field a cell edits but an item's labels. */
const plain = (
  shown: Fields & UpdateWorkItemRequest,
  back: Fields & UpdateWorkItemRequest,
  said: FieldSave['said'],
  unsent: FieldSave['unsent'],
): FieldSave => ({ shown, back, sent: shown, sentBack: back, said, unsent });

/** An item's labels by their places in the project's list (`labelRefs`), as ids. */
const labelIdsOf = (
  labelRefs: readonly number[] | undefined,
  labels: readonly ProjectLabel[],
): string[] => labelsWorn({ labelRefs }, labels).map((label) => label.id);

/** Ids as places in the project's list, in their order; an id the list lacks is left out. */
const labelRefsOf = (ids: readonly string[], labels: readonly ProjectLabel[]): number[] => {
  const places = new Map(labels.map((label, at) => [label.id, at] as const));
  return ids.flatMap((id) => {
    const place = places.get(id);
    return place === undefined ? [] : [place];
  });
};

/**
 * A field's save against the item as it is now; `null` where it holds that value already. `labels` are the project's, in its
 * order, which an item's labels are read and shown against.
 */
export const fieldSave = (
  t: Translate,
  locale: Locale,
  now: SnapshotItem,
  save: Exclude<CellSave, { readonly column: 'assignee' }>,
  labels: readonly ProjectLabel[],
): FieldSave | null => {
  switch (save.column) {
    case 'title':
      return save.title === now.title
        ? null
        : plain(
            { title: save.title },
            { title: now.title },
            (key) => t('projects.list.edit.titleSet', { key, value: save.title }),
            (key) => t('projects.list.edit.titleUnsent', { key }),
          );
    case 'estimate':
      return save.minutes === now.estimateMinutes
        ? null
        : plain(
            { estimateMinutes: save.minutes },
            { estimateMinutes: now.estimateMinutes },
            (key) =>
              save.minutes === null
                ? t('projects.list.edit.estimateCleared', { key })
                : t('projects.list.edit.estimateSet', { key, value: timeWords(t, save.minutes) }),
            (key) => t('projects.list.edit.estimateUnsent', { key }),
          );
    case 'start':
      return save.day === now.startsOn
        ? null
        : plain(
            { startsOn: save.day },
            { startsOn: now.startsOn },
            (key) =>
              save.day === null
                ? t('projects.list.edit.startCleared', { key })
                : t('projects.list.edit.startSet', { key, value: shortDay(locale, save.day) }),
            (key) => t('projects.list.edit.startUnsent', { key }),
          );
    case 'due':
      return save.day === now.dueOn
        ? null
        : plain(
            { dueOn: save.day },
            { dueOn: now.dueOn },
            (key) =>
              save.day === null
                ? t('projects.list.edit.dueCleared', { key })
                : t('projects.list.edit.dueSet', { key, value: shortDay(locale, save.day) }),
            (key) => t('projects.list.edit.dueUnsent', { key }),
          );
    case 'priority':
      return save.priority === now.priority
        ? null
        : plain(
            { priority: save.priority },
            { priority: now.priority },
            (key) =>
              t('projects.list.edit.prioritySet', {
                key,
                value: t(`projects.priority.${save.priority}`),
              }),
            (key) => t('projects.list.edit.priorityUnsent', { key }),
          );
    case 'labels': {
      const refs = labelRefsOf(save.labelIds, labels);
      // Ordered: the same labels in another order are a change, the first being the one the item is grouped under.
      if (sameValue(refs, now.labelRefs)) return null;
      const names = labelsWorn({ labelRefs: refs }, labels).map((label) => label.name);
      return {
        shown: { labelRefs: refs },
        back: { labelRefs: now.labelRefs ?? [] },
        sent: { labelIds: labelIdsOf(refs, labels) },
        sentBack: { labelIds: labelIdsOf(now.labelRefs, labels) },
        said: (key) =>
          names.length === 0
            ? t('projects.list.edit.labelsCleared', { key })
            : t('projects.list.edit.labelsSet', { key, value: names.join(', ') }),
        unsent: (key) => t('projects.list.edit.labelsUnsent', { key }),
      };
    }
  }
};
