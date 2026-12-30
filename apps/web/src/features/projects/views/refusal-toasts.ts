/**
 * A refusal said in a toast, once (as the List and the Board say it): from the screen's note of an item, whether or not the view
 * draws a row that slides back, since with less motion the screen plays no move back at all (`useOptimisticChanges`). A blocked
 * finish standing when the view is drawn (it stays until dismissed) was said already: a switch of view does not say it again.
 * The Calendar has no row to put the note beside, so the toast is all of it; it also clears the move-back the screen holds. A
 * same-field conflict's note is the List's line alone, never a toast as well.
 */
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { refusalOfItem, refusalToastAction } from './row-parts';
import type { ProjectWork, WorkActions } from './project-views';

export const useRefusalToasts = (work: ProjectWork, actions: WorkActions): void => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  const told = useRef(
    new Set(
      [...work.notes].flatMap(([itemId, note]) => (note.blocked === undefined ? [] : [itemId])),
    ),
  );
  useEffect(() => {
    for (const [itemId, note] of work.notes) {
      // A conflict the person moved on from is said by its own line under the row (`role="alert"`), once (spec §7.4).
      if (!note.refused || note.said === true || note.conflict !== undefined) continue;
      if (told.current.has(itemId)) continue;
      told.current.add(itemId);
      show({
        tone: 'error',
        message: refusalOfItem(t, work, itemId, note.words),
        ...(note.more === undefined ? {} : { detail: note.more }),
        ...refusalToastAction(t, note, itemId, actions),
      });
    }
    for (const itemId of told.current)
      if (work.notes.get(itemId)?.refused !== true) told.current.delete(itemId);
  }, [work.notes, show, t, actions]);
  // Nothing slides back on a calendar: an item asked back is back at once.
  useEffect(() => {
    for (const itemId of work.movingBack) actions.movedBack(itemId);
  }, [work.movingBack, actions]);
};
