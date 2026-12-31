/**
 * A refusal is said in a toast once, as the List says it: from its note, whether or not a card slides back, since with less
 * motion the screen plays no move back at all (`useOptimisticChanges`). A blocked finish standing when the view is drawn (it
 * stays until dismissed) was said already: a switch of view does not say it again.
 */
import { useEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import type { ProjectWork, WorkActions } from './project-views';
import { refusalToastAction } from './row-parts';

export const useBoardRefusals = (
  work: ProjectWork,
  actions: WorkActions,
  reduced: boolean,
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
      told.current.add(itemId);
      show({
        tone: 'error',
        message: note.words,
        ...(note.more === undefined ? {} : { detail: note.more }),
        ...refusalToastAction(t, note, itemId, actions),
      });
    }
    for (const itemId of told.current)
      if (work.notes.get(itemId)?.refused !== true) told.current.delete(itemId);
  }, [work.notes, show, t, actions]);
  // With less motion there is no slide to wait for: a card asked back is back at once.
  useEffect(() => {
    if (!reduced) return;
    for (const itemId of work.movingBack) actions.movedBack(itemId);
  }, [work.movingBack, reduced, actions]);
};
