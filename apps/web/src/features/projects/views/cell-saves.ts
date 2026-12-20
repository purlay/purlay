/**
 * A List cell's save of one field (D-448, spec §7): what the row shows at once and sends, what its Undo puts back, and the words
 * its toasts say — "Due date of OM-12 set to Dec 23" once taken, "Couldn't save the due date of OM-12" when it never reached the
 * server. Pure: the List (`tree-view.tsx`) sends it and says it.
 */
import type { SnapshotItem } from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { shortDay } from '../health-words';
import type { CellSave } from './cell-edit';

type Fields = Partial<
  Pick<SnapshotItem, 'title' | 'estimateMinutes' | 'startsOn' | 'dueOn' | 'priority'>
>;

export interface FieldSave {
  readonly shown: Fields;
  readonly back: Fields;
  /** Said once the server took it, for the item's key. */
  readonly said: (key: string) => string;
  /** Said when it never reached the server. */
  readonly unsent: (key: string) => string;
}

/** A field's save against the item as it is now; `null` where it holds that value already. */
export const fieldSave = (
  t: Translate,
  locale: Locale,
  now: SnapshotItem,
  save: Exclude<CellSave, { readonly column: 'assignee' }>,
): FieldSave | null => {
  switch (save.column) {
    case 'title':
      return save.title === now.title
        ? null
        : {
            shown: { title: save.title },
            back: { title: now.title },
            said: (key) => t('projects.list.edit.titleSet', { key, value: save.title }),
            unsent: (key) => t('projects.list.edit.titleUnsent', { key }),
          };
    case 'estimate':
      return save.minutes === now.estimateMinutes
        ? null
        : {
            shown: { estimateMinutes: save.minutes },
            back: { estimateMinutes: now.estimateMinutes },
            said: (key) =>
              save.minutes === null
                ? t('projects.list.edit.estimateCleared', { key })
                : t('projects.list.edit.estimateSet', { key, value: timeWords(t, save.minutes) }),
            unsent: (key) => t('projects.list.edit.estimateUnsent', { key }),
          };
    case 'start':
      return save.day === now.startsOn
        ? null
        : {
            shown: { startsOn: save.day },
            back: { startsOn: now.startsOn },
            said: (key) =>
              save.day === null
                ? t('projects.list.edit.startCleared', { key })
                : t('projects.list.edit.startSet', { key, value: shortDay(locale, save.day) }),
            unsent: (key) => t('projects.list.edit.startUnsent', { key }),
          };
    case 'due':
      return save.day === now.dueOn
        ? null
        : {
            shown: { dueOn: save.day },
            back: { dueOn: now.dueOn },
            said: (key) =>
              save.day === null
                ? t('projects.list.edit.dueCleared', { key })
                : t('projects.list.edit.dueSet', { key, value: shortDay(locale, save.day) }),
            unsent: (key) => t('projects.list.edit.dueUnsent', { key }),
          };
    case 'priority':
      return save.priority === now.priority
        ? null
        : {
            shown: { priority: save.priority },
            back: { priority: now.priority },
            said: (key) =>
              t('projects.list.edit.prioritySet', {
                key,
                value: t(`projects.priority.${save.priority}`),
              }),
            unsent: (key) => t('projects.list.edit.priorityUnsent', { key }),
          };
  }
};
