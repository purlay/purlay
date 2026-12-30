/**
 * A card moved to another label's column on a Board grouped by label (D-528). It stands under its first label, so the column's
 * label takes the first one's place and the others it wears stay, in their order; one it wears already is not worn twice. No
 * label's column takes them all off, as a card with any left would stand under that one.
 */
import { useRef } from 'react';
import { labelsWorn, type ProjectLabel, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import type { Locale, Translate } from '../../../i18n/types';
import type { BoardLane } from './board-lanes';
import type { BulkStep } from './bulk-steps';
import { fieldSave, type FieldSave } from './cell-saves';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import { useSaidSave } from './said-save';

type LabelLane = Extract<BoardLane, { readonly kind: 'label' }>;

/** The labels a card wears once it stands in the column, by id. */
const labelsUnder = (
  item: SnapshotItem,
  to: ProjectLabel | null,
  labels: readonly ProjectLabel[],
): readonly string[] => {
  if (to === null) return [];
  const others = labelsWorn(item, labels).slice(1);
  return [to.id, ...others.filter((label) => label.id !== to.id).map((label) => label.id)];
};

/** The card's save; `null` where it stands there already, or the label is gone since: nothing is taken off for one. */
const labelSave = (
  t: Translate,
  locale: Locale,
  item: SnapshotItem,
  to: ProjectLabel | null,
  labels: readonly ProjectLabel[],
): FieldSave | null => {
  const first = labelsWorn(item, labels)[0]?.id ?? null;
  if (first === (to?.id ?? null)) return null;
  if (to !== null && !labels.some((label) => label.id === to.id)) return null;
  return fieldSave(
    t,
    locale,
    item,
    { column: 'labels', labelIds: labelsUnder(item, to, labels) },
    labels,
  );
};

/** Each of many cards carried together to a label's column (`useCarryMany`), as one card is, and back to the labels it wore. */
export const labelStep =
  (t: Translate, locale: Locale, to: ProjectLabel | null, labels: readonly ProjectLabel[]) =>
  (item: SnapshotItem): BulkStep => {
    const save = labelSave(t, locale, item, to, labels);
    return save === null
      ? { kind: 'skip' }
      : {
          kind: 'change',
          shown: save.shown,
          request: save.sent,
          back: { shown: save.back, request: save.sentBack },
        };
  };

export type LabelMove = (
  item: SnapshotItem,
  to: LabelLane,
  then?: (end: ChangeEnd) => void,
) => void;

export const useLabelMove = (work: ProjectWork, actions: WorkActions): LabelMove => {
  const { t, locale } = useI18n();
  const save = useSaidSave(work, actions);
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then) => {
    save(item, labelSave(t, locale, item, to.label, latest.current.labels), 'label', then);
  };
};
