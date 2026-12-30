/**
 * A card carried to another option's column on a Board grouped by a single-select field (D-457, F7): its value set to that option
 * (Empty's clears it), as a List cell's value is (`valueSave`), shown, sent and said as every column's value is (`useSaidSave`).
 */
import { useRef } from 'react';
import type { ProjectField, SnapshotItem, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import { fieldColumnOf } from '../fields/field-text';
import type { BoardLane } from './board-lanes';
import type { BulkStep } from './bulk-steps';
import { valueSave } from './cell-saves';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import { useSaidSave } from './said-save';

/**
 * Each of many cards carried together to an option's column (`useCarryMany`): its value set as one card's is, one already there
 * (or whose field or option is gone since) skipped, and back to the value it held.
 */
export const fieldStep =
  (
    t: Translate,
    locale: Locale,
    to: Extract<BoardLane, { readonly kind: 'option' }>,
    fields: readonly ProjectField[],
    people: readonly User[],
  ) =>
  (item: SnapshotItem): BulkStep => {
    const save = valueSave(
      t,
      locale,
      item,
      { column: fieldColumnOf(to.field), value: to.option?.id ?? null },
      fields,
      people,
    );
    return save === null
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: save.shown,
          request: save.sent,
          back: { shown: save.back, request: save.sentBack },
        };
  };

export type FieldMove = (
  item: SnapshotItem,
  to: Extract<BoardLane, { readonly kind: 'option' }>,
  then?: (end: ChangeEnd) => void,
) => void;

export const useFieldMove = (
  work: ProjectWork,
  actions: WorkActions,
  people: readonly User[],
): FieldMove => {
  const { t, locale } = useI18n();
  const save = useSaidSave(work, actions);
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then) => {
    const { fields } = latest.current;
    const asked = { column: fieldColumnOf(to.field), value: to.option?.id ?? null };
    save(item, valueSave(t, locale, item, asked, fields, people), 'field', then);
  };
};
