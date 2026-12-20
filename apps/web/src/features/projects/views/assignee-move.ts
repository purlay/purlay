/**
 * A card carried to another person's column on a Board grouped by assignee (views gap V2): shown there at once, sent, and said
 * with Undo once the server takes it, as a move to another status is (`status-moves.ts`). A refusal is the screen's to say.
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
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
  const { show } = useWorkToast();
  // The items as they are now, for an Undo pressed after later changes.
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then, seen, byView) => {
    const was = item.assigneeId;
    const key = itemKeyOf(latest.current.project.key, item.number);
    const said = (end: ChangeEnd): void => {
      then?.(end);
      if (end !== 'accepted') return;
      const message =
        to.assigneeId === null
          ? t('projects.board.unassigned', { key })
          : t('projects.board.assignedTo', { key, name: to.name });
      // Taken from someone no longer in the workspace: the server gives work to no former member, so an Undo would only be
      // refused. None is offered, and the toast says why.
      const fromFormer =
        was !== null && !latest.current.members.some((member) => member.user.id === was);
      if (fromFormer) {
        show({
          glyph: 'check',
          message,
          detail: t('projects.board.noUndoFormer'),
          tag: `assign:${item.id}`,
        });
        return;
      }
      show({
        glyph: 'check',
        message,
        tag: `assign:${item.id}`,
        actionLabel: t('projects.board.undo'),
        onAction: (): void => {
          const items = latest.current.allItems ?? latest.current.items;
          const now = items.find((each) => each.id === item.id) ?? item;
          // Given to someone else since: this Undo no longer says who has it, so it takes nothing back.
          if (now.assigneeId !== to.assigneeId) return;
          actions.change(now, { assigneeId: was }, { assigneeId: was });
        },
      });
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
