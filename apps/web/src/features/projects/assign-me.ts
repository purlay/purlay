/**
 * An item taken by the viewer, said one way wherever it was asked (r3 S4): the I key on a row, a card or the panel, and the item
 * menu's Assign to me. Once the server has taken it a toast says "Assigned *key* to you" with Undo, which gives it back to whom
 * it was assigned before, as a status's Undo does (`status-moves.ts`): a stray I never takes a teammate's task unseen. One toast
 * an item; a refused change is said only as the refusal.
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkToast } from './parts/work-toast';
import type { ProjectWork, WorkActions } from './views/project-views';

export const useAssignMe = (
  work: ProjectWork | null,
  actions: WorkActions,
  me: string,
): ((item: SnapshotItem) => void) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  // The items as they are now, for an Undo pressed after later changes.
  const latest = useRef(work);
  latest.current = work;
  return (item) => {
    const now = latest.current;
    if (now === null || item.assigneeId === me) return;
    const was = item.assigneeId;
    const key = itemKeyOf(now.project.key, item.number);
    actions.change(item, { assigneeId: me }, { assigneeId: me }, (end) => {
      if (end !== 'accepted') return;
      show({
        glyph: 'check',
        message: t('projects.work.assignedToYou', { key }),
        tag: `assign:${item.id}`,
        actionLabel: t('projects.board.undo'),
        onAction: (): void => {
          const items = latest.current?.allItems ?? latest.current?.items ?? [];
          const current = items.find((each) => each.id === item.id) ?? item;
          // Given to someone else since: this Undo no longer says who has it, so it takes nothing back.
          if (current.assigneeId !== me) return;
          actions.change(current, { assigneeId: was }, { assigneeId: was });
        },
      });
    });
  };
};
