/** The way back of an item moved between or within My work's sections (D-530): to the section it left, after the one above it there. */
import { useCallback } from 'react';
import type { MyWorkPlacement } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import type { TakeBack, UndoEnd } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { requestDetail } from '../parts/work-toast';
import { sectionOf, type Move, type SectionKey } from './model';
import type { MoveWords } from './my-work-data';
import { useMyWorkNow, type MyWorkRead } from './my-work-read';
import { useStableToast } from './stable-toast';

interface Moved {
  readonly itemId: string;
  readonly from: SectionKey;
  readonly to: SectionKey;
  /** Where it was placed, and the item above it there; none in To plan, where nothing is placed. */
  readonly was: MyWorkPlacement | null;
  readonly above: string | null;
}

const moveBack = ({ itemId, was, above }: Moved, now: MyWorkRead): Move => {
  if (was === null) return { kind: 'unplace', itemId };
  const stillThere = above === null || sectionOf(now, above) === was.section;
  return {
    kind: 'place',
    itemId,
    request: { section: was.section, ...(stillThere ? { after: above } : {}) },
  };
};

/** Offers a move's way back, `run` sending it. A move to another section says where; a reorder within one says nothing. */
export const useOfferBack = (
  words: React.RefObject<MoveWords>,
): ((moved: Moved, run: (back: Move) => Promise<boolean>) => TakeBack) => {
  const { t } = useI18n();
  const myWorkNow = useMyWorkNow();
  const describe = useDescribeFailure();
  const show = useStableToast();
  const undoable = useUndoable();
  return useCallback(
    (moved, run) => {
      const { itemId, from, to } = moved;
      const tag = `place:${itemId}`;
      const key = words.current.name(itemId);
      const notBack = (reason: string, failure?: unknown): UndoEnd => {
        show({
          tone: 'error',
          tag,
          message: t('projects.work.notPutBack', { item: key, reason }),
          ...requestDetail(t, failure),
        });
        return 'said';
      };
      const takeBack: TakeBack = async () => {
        let now: MyWorkRead;
        try {
          now = await myWorkNow();
        } catch (failure) {
          return notBack(describe(failure), failure);
        }
        // Moved on since: this Undo no longer says where the item is.
        if (sectionOf(now, itemId) !== to) return notBack(t('projects.bulk.changedSince'));
        return (await run(moveBack(moved, now))) ? 'undone' : 'said';
      };
      if (from === to) undoable.keep(t('projects.list.reordered', { key }), takeBack);
      else {
        const message = t('projects.mine.moved', { key, section: words.current.section(to) });
        undoable.show({ glyph: 'check', message, tag }, takeBack);
      }
      return takeBack;
    },
    [myWorkNow, describe, words, show, undoable, t],
  );
};
