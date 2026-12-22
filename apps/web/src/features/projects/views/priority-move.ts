/**
 * A card carried to another priority's column on a Board grouped by priority (#2209): its priority set to that one, shown at
 * once, sent through the screen's one change, as a List cell's priority is (`fieldSave`), and said with Undo once the server
 * takes it, as a move of status, assignee or a field's value is. A refusal, and a conflict with someone's change since, are the
 * screen's to say, as for those.
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem, type WorkItemPriority } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { fieldSave } from './cell-saves';
import type { ChangeEnd, ProjectWork, WorkActions } from './project-views';

export type PriorityMove = (
  item: SnapshotItem,
  to: WorkItemPriority,
  then?: (end: ChangeEnd) => void,
) => void;

export const usePriorityMove = (work: ProjectWork, actions: WorkActions): PriorityMove => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  // The items as they are now, for an Undo pressed after later changes.
  const latest = useRef(work);
  latest.current = work;
  return (item, to, then) => {
    const save = fieldSave(
      t,
      locale,
      item,
      { column: 'priority', priority: to },
      latest.current.labels,
    );
    // The priority it holds already: nothing to send, the card settles back.
    if (save === null) {
      then?.('refused');
      return;
    }
    const key = itemKeyOf(latest.current.project.key, item.number);
    actions.change(item, save.shown, save.sent, (end) => {
      then?.(end);
      if (end !== 'accepted') return;
      show({
        glyph: 'check',
        message: save.said(key),
        tag: `priority:${item.id}`,
        actionLabel: t('projects.board.undo'),
        onAction: (): void => {
          const items = latest.current.allItems ?? latest.current.items;
          const now = items.find((each) => each.id === item.id);
          // Moved on since: this Undo no longer says where it stands, so it takes nothing back.
          if (now?.priority !== to) return;
          actions.change(now, save.back, save.sentBack);
        },
      });
    });
  };
};
