/**
 * A refusal is said in a toast as well as beside its row in the List (design §6.34), once: the row may be far down, or folded.
 * A blocked finish standing when the view is drawn (it stays until dismissed) was said already: a switch of view does not say it
 * again. A same-field conflict's line under its drawn row says it alone (`role="alert"`, spec §7.4): a toast says it, with Use
 * mine, only where the row is not drawn (folded, filtered out, scrolled away), as nothing else would.
 */
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import type { ProjectWork, WorkActions } from './project-views';
import { refusalOfItem, refusalToastAction } from './row-parts';
import type { InnerBoxes } from './use-row-motion';

export const useListRefusalToasts = (
  work: ProjectWork,
  actions: WorkActions,
  /** The rows drawn, by item. */
  inner: InnerBoxes,
): void => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const told = useRef(
    new Set(
      [...work.notes].flatMap(([itemId, note]) => (note.blocked === undefined ? [] : [itemId])),
    ),
  );
  useEffect(() => {
    for (const [itemId, note] of work.notes) {
      if (!note.refused || note.said === true || told.current.has(itemId)) continue;
      const { conflict } = note;
      told.current.add(itemId);
      // A conflict on a drawn row is said by its line, and counts as told: scrolled away later, it is not said again.
      if (conflict !== undefined && inner.current.has(itemId)) continue;
      show({
        tone: 'error',
        message: refusalOfItem(t, work, itemId, note.words),
        ...(note.more === undefined ? {} : { detail: note.more }),
        ...(conflict === undefined
          ? refusalToastAction(t, note, itemId, actions)
          : { actionLabel: t('projects.panel.useMine'), onAction: conflict.useMine }),
      });
    }
    for (const itemId of told.current)
      if (work.notes.get(itemId)?.refused !== true) told.current.delete(itemId);
  }, [work.notes, work.items, work.allItems, work.project.key, show, t, actions]);
};
