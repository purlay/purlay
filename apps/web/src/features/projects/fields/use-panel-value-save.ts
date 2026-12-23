/**
 * The item panel's save of a project's field (D-457): as a List cell's (`valueSave`), sent through the panel's own change. A
 * choice refused because its option was deleted unseen is said, and its editor opened again or its other ticks saved (#2179).
 */
import { useRef } from 'react';
import type { FieldValueInput, ProjectField, SnapshotItem, User } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { ItemEdits } from '../use-item-edits';
import type { ProjectWork } from '../views/project-views';
import { valueSave } from '../views/cell-saves';
import { fieldColumnOf } from './field-text';
import { claimsGoneOption, stayedAt, useRecoverGoneOption } from './gone-option';

export const usePanelValueSave = ({
  row,
  work,
  people,
  edits,
}: {
  /** The item's row; `undefined` until the project holds it. */
  readonly row: SnapshotItem | undefined;
  readonly work: ProjectWork;
  readonly people: readonly User[];
  readonly edits: ItemEdits;
}): ((field: ProjectField, value: FieldValueInput) => void) => {
  const { t, locale } = useI18n();
  const recover = useRecoverGoneOption(work.project.id, work.fields);
  const save = (field: ProjectField, value: FieldValueInput, seen?: SnapshotItem): void => {
    if (row === undefined) return;
    const column = fieldColumnOf(field);
    const made = valueSave(t, locale, row, { column, value }, work.fields, people);
    if (made === null) return;
    const refused = (failure: unknown, against: SnapshotItem): boolean => {
      if (!claimsGoneOption(field, value, failure)) return false;
      void recover(field, value, failure, {
        // Guarded as the refused write was, so what another person wrote meanwhile is asked about.
        resend: (left): void => {
          latest.current(field, left, against);
        },
        reopen: (): void => {
          // The panel's field is opened by its own button.
          const button = document.querySelector<HTMLButtonElement>(
            `button[data-field="${column}"]`,
          );
          if (stayedAt(button)) button?.click();
        },
      });
      return true;
    };
    edits.change(row, made.shown, made.sent, { refused, seen });
  };
  const latest = useRef(save);
  latest.current = save;
  return save;
};
