/** The way back of an item moved between or within My work's sections (D-530): to the section it left, after the one above it there. */
import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { MyWorkPlacement } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import type { TakeBack } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { sectionOf, type Move, type SectionKey } from './model';
import type { MoveWords, MyWorkRead } from './my-work-data';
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
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const show = useStableToast();
  const undoable = useUndoable();
  return useCallback(
    (moved, run) => {
      const { itemId, from, to } = moved;
      const tag = `place:${itemId}`;
      const key = words.current.name(itemId);
      const takeBack: TakeBack = async () => {
        const now = client.getQueryData<MyWorkRead>(keys.myWork(workspace.id));
        // Moved on since: this Undo no longer says where the item is.
        if (now === undefined || sectionOf(now, itemId) !== to) {
          const reason = t('projects.bulk.changedSince');
          show({
            tone: 'error',
            tag,
            message: t('projects.work.notPutBack', { item: key, reason }),
          });
          return 'said';
        }
        return (await run(moveBack(moved, now))) ? 'undone' : 'said';
      };
      if (from === to) undoable.keep(t('projects.list.reordered', { key }), takeBack);
      else {
        const message = t('projects.mine.moved', { key, section: words.current.section(to) });
        undoable.show({ glyph: 'check', message, tag }, takeBack);
      }
      return takeBack;
    },
    [client, workspace.id, words, show, undoable, t],
  );
};
