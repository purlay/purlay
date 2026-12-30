/**
 * A card carried to another person's column on a Board grouped by assignee (views gap V2): shown there at once, sent, and said
 * with Undo once the server takes it, as a move to another status is (`status-moves.ts`). A refusal is the screen's to say.
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSaidAssigned } from '../said-assigned';
import type { ChangeEnd, ProjectWork, SaidByView, WorkActions } from './project-views';

export type AssigneeMove = (
  item: SnapshotItem,
  to: { readonly assigneeId: string | null; readonly name: string },
  then?: (end: ChangeEnd) => void,
  /** The item as it was when the person opened the picker (a List cell's, #1980): the change is guarded against it. */
  seen?: SnapshotItem,
  /** What the view that asked says itself: the List's conflict under the cell (spec §7.4). */
  byView?: SaidByView,
) => void;

export const useAssigneeMove = (work: ProjectWork, actions: WorkActions): AssigneeMove => {
  const { t } = useI18n();
  const saidAssigned = useSaidAssigned(work, actions);
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then, seen, byView) => {
    const key = itemKeyOf(latest.current.project.key, item.number);
    const said = (end: ChangeEnd): void => {
      then?.(end);
      if (end === 'refused') return;
      const message =
        to.assigneeId === null
          ? t('projects.board.unassigned', { key })
          : t('projects.board.assignedTo', { key, name: to.name });
      saidAssigned(end, item, to.assigneeId, message);
    };
    actions.change(
      item,
      { assigneeId: to.assigneeId },
      { assigneeId: to.assigneeId },
      said,
      byView,
      seen,
    );
  };
};
