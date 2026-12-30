/**
 * A card carried to another priority's column on a Board grouped by priority (#2209): its priority set to that one, as a List
 * cell's is (`fieldSave`), shown, sent and said as every column's value is (`useSaidSave`).
 */
import { useRef } from 'react';
import type { SnapshotItem, WorkItemPriority } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { fieldSave } from './cell-saves';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';
import { useSaidSave } from './said-save';

export type PriorityMove = (
  item: SnapshotItem,
  to: WorkItemPriority,
  then?: (end: ChangeEnd) => void,
) => void;

export const usePriorityMove = (work: ProjectWork, actions: WorkActions): PriorityMove => {
  const { t, locale } = useI18n();
  const save = useSaidSave(work, actions);
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then) => {
    const { labels } = latest.current;
    save(
      item,
      fieldSave(t, locale, item, { column: 'priority', priority: to }, labels),
      'priority',
      then,
    );
  };
};
