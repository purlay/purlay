/**
 * An item's days changed from the Calendar (D-406): a chip dragged to another day, an item moved a day from the day's list, a
 * No dates item dropped on a day. Shown at once, sent as one write, and said with Undo once the server takes it, as a Board
 * card's due day is (`card-changes.ts`); a refusal (the start after the due day, a write the person did not see) is the screen's
 * to say. Undo gives back both days unless the item was changed again since, when it takes nothing back.
 */
import { useCallback, useRef } from 'react';
import { itemKeyOf, type SnapshotItem, type UpdateWorkItemRequest } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import { movedWords } from './calendar-words';
import { dayNumber } from './timeline-model';
import { timelineWords } from './timeline-words';
import type { ProjectWork, WorkActions } from './project-views';

interface ItemDays {
  readonly startsOn: string | null;
  readonly dueOn: string | null;
}

/** Only the day or days that differ: a write of what the server has is no write. */
const differing = (item: ItemDays, to: ItemDays): UpdateWorkItemRequest => ({
  ...(item.startsOn === to.startsOn ? {} : { startsOn: to.startsOn }),
  ...(item.dueOn === to.dueOn ? {} : { dueOn: to.dueOn }),
});

export type Reschedule = (item: SnapshotItem, to: ItemDays) => void;

export const useReschedule = (work: ProjectWork, actions: WorkActions): Reschedule => {
  const { t, locale } = useI18n();
  const { show } = useWorkToast();
  // The items as they are now, for an Undo pressed after later changes.
  const latest = useRef(work);
  latest.current = work;
  return useCallback(
    (item, to) => {
      const request = differing(item, to);
      if (Object.keys(request).length === 0) return;
      const was: ItemDays = { startsOn: item.startsOn, dueOn: item.dueOn };
      const key = itemKeyOf(latest.current.project.key, item.number);
      actions.change(item, to, request, (end) => {
        if (end !== 'accepted') return;
        const words = timelineWords(locale, t, dayNumber(latest.current.today));
        show({
          glyph: 'check',
          message: movedWords(words, key, to, dayNumber),
          tag: `days:${item.id}`,
          actionLabel: t('projects.board.undo'),
          onAction: (): void => {
            const items = latest.current.allItems ?? latest.current.items;
            const now = items.find((each) => each.id === item.id);
            // Deleted since: nothing to give back.
            if (now === undefined) return;
            const same = (days: ItemDays): boolean =>
              now.startsOn === days.startsOn && now.dueOn === days.dueOn;
            // Changed again since, by anyone: this Undo no longer says what it holds, so it takes nothing back.
            if (!same(to) && !same(was)) return;
            actions.change(now, was, { startsOn: was.startsOn, dueOn: was.dueOn });
          },
        });
      });
    },
    [actions, locale, show, t],
  );
};
