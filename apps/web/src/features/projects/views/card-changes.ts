/**
 * A Board card's own changes in place (D-394): its title and its due day, shown at once, sent, and said with Undo once the
 * server takes them, as a move or an assignment is (`status-moves.ts`, `assignee-move.ts`). A refusal is the screen's to say.
 * Undo gives back what it was unless it was changed again since, when it takes nothing back.
 */
import { useRef } from 'react';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { shortDay } from '../health-words';
import type { ProjectWork, WorkActions } from './project-views';

type Field = 'title' | 'dueOn';

const useUndoableChange = <F extends Field>(
  work: ProjectWork,
  actions: WorkActions,
  field: F,
  said: (key: string, to: SnapshotItem[F]) => string,
): ((item: SnapshotItem, to: SnapshotItem[F], seen?: SnapshotItem) => void) => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  // The items as they are now, for an Undo pressed after later changes.
  const latest = useRef(work);
  latest.current = work;
  return (item, to, seen) => {
    const was = item[field];
    if (was === to) return;
    const key = itemKeyOf(latest.current.project.key, item.number);
    const change = { [field]: to } as Pick<SnapshotItem, F>;
    actions.change(
      item,
      change,
      change,
      (end) => {
        if (end !== 'accepted') return;
        show({
          glyph: 'check',
          message: said(key, to),
          tag: `${field}:${item.id}`,
          actionLabel: t('projects.board.undo'),
          onAction: (): void => {
            const items = latest.current.allItems ?? latest.current.items;
            const now = items.find((each) => each.id === item.id) ?? item;
            // Changed again since, by anyone: this Undo no longer says what it holds, so it takes nothing back.
            if (now[field] !== to && now[field] !== was) return;
            const back = { [field]: was } as Pick<SnapshotItem, F>;
            actions.change(now, back, back);
          },
        });
      },
      undefined,
      seen,
    );
  };
};

/** A title changed in place; `seen` is the card as it was when the field opened, which the rename is guarded against. */
export const useRename = (
  work: ProjectWork,
  actions: WorkActions,
): ((item: SnapshotItem, title: string, seen?: SnapshotItem) => void) => {
  const { t } = useI18n();
  return useUndoableChange(work, actions, 'title', (key) => t('projects.board.renamed', { key }));
};

/** A due day set or cleared from the card. */
export const useDueChange = (
  work: ProjectWork,
  actions: WorkActions,
): ((item: SnapshotItem, dueOn: string | null) => void) => {
  const { t, locale } = useI18n();
  return useUndoableChange(work, actions, 'dueOn', (key, dueOn) =>
    dueOn === null
      ? t('projects.board.dueCleared', { key })
      : t('projects.board.dueSet', { key, day: shortDay(locale, dueOn) }),
  );
};
