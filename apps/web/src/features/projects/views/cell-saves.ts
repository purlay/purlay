/**
 * A List cell's save of one field (D-448, spec §7): what the row shows at once and what is sent, what its Undo puts back, and the
 * words its toasts say — "Due date of OM-12 set to Dec 23" once taken, "Couldn't save the due date of OM-12" when it never reached
 * the server. Pure: the List (`use-cell-editing.ts`) sends it and says it.
 */
import {
  clearsField,
  isFieldRef,
  labelsWorn,
  type FieldRef,
  type ProjectField,
  type ProjectLabel,
  type SnapshotItem,
  type UpdateWorkItemRequest,
  type User,
} from '@purlay/types';
import type { Locale, Translate } from '../../../i18n/types';
import { timeWords } from '../estimate';
import { fieldColumnOf, valueWords } from '../fields/field-text';
import { compactOf, inputOf, placeKey, type ValuesPatch } from '../fields/field-values';
import { shortDay } from '../health-words';
import { sameValue } from '../same-value';
import type { CellSave } from './cell-edit';

type Fields = Partial<
  Pick<SnapshotItem, 'title' | 'estimateMinutes' | 'startsOn' | 'dueOn' | 'priority' | 'labelRefs'>
> & {
  /** The value of a project's field it sets, by the field's place (D-457). */
  readonly values?: ValuesPatch;
};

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
  save: Exclude<CellSave, { readonly column: 'assignee' | FieldRef }>,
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

/** A cell's save of a project's field (D-457). */
export type ValueSave = Extract<CellSave, { readonly column: FieldRef }>;

export const isValueSave = (save: CellSave): save is ValueSave => isFieldRef(save.column);

/**
 * A project's field's save against the item as it is now (D-457): it shows and sends that field alone, by its place on the row
 * and by its id to the server, so another person's value of another field written meanwhile is neither put back nor refused
 * over. `null` where the item holds that value already, or the field is gone from the project. `people` are those a person's
 * value is named by.
 */
export const valueSave = (
  t: Translate,
  locale: Locale,
  now: SnapshotItem,
  save: ValueSave,
  fields: readonly ProjectField[],
  people: readonly User[],
): FieldSave | null => {
  const place = fields.findIndex((field) => fieldColumnOf(field) === save.column);
  const field = fields[place];
  if (field === undefined) return null;
  const key = placeKey(place);
  const was = now.values?.[key];
  const asked = save.value;
  const clears = asked === null || asked === false || clearsField(field.kind, asked);
  const value = clears ? null : compactOf(field, asked);
  // An option taken away since the editor opened: nothing the row could show, and the server would refuse it.
  if (value === null && !clears) return null;
  if (sameValue(value ?? undefined, was)) return null;
  const words = valueWords(t, locale, field, value ?? undefined, people);
  return {
    shown: { values: { [key]: value } },
    back: { values: { [key]: was ?? null } },
    sent: { fieldValues: { [field.id]: clears ? null : asked } },
    sentBack: { fieldValues: { [field.id]: inputOf(field, was) } },
    said: (itemKey) =>
      words === null
        ? t('projects.fields.save.cleared', { key: itemKey, field: field.name })
        : t('projects.fields.save.set', { key: itemKey, field: field.name, value: words }),
    unsent: (itemKey) => t('projects.fields.save.unsent', { key: itemKey, field: field.name }),
  };
};
