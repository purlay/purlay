/**
 * A view deleted from its menu (G9.6 V2): out of the bar at once, its delete held while its Undo is offered, so an Undo finds the
 * view on the server as it was, with its maker, its place and every default that named it. The delete is sent when the toast goes
 * without an Undo, or as the page is left; refused then, the view comes back and the refusal is said.
 */
import { useCallback } from 'react';
import type { SavedView } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { withdrawUndo, type TakeBack } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { useWorkToast } from '../parts/work-toast';
import type { useSavedViewWrites } from './saved-views-query';

export const useDeleteView = (
  writes: Pick<ReturnType<typeof useSavedViewWrites>, 'removeLater'>,
  failed: (failure: unknown) => void,
): ((view: Pick<SavedView, 'id' | 'name'>) => void) => {
  const { t } = useI18n();
  const { show, dismiss, whenGone } = useWorkToast();
  const undoable = useUndoable();
  return useCallback(
    (view) => {
      const takeBack: TakeBack = () => {
        window.removeEventListener('pagehide', leaving);
        if (held.undo()) return Promise.resolve('undone');
        // Pressed as the delete was already being sent.
        show({
          tone: 'error',
          message: t('projects.work.notPutBack', {
            item: view.name,
            reason: t('projects.bulk.gone'),
          }),
        });
        return Promise.resolve('said');
      };
      const toast = undoable.show(
        { glyph: 'trash', message: t('projects.views.deleted', { name: view.name }) },
        takeBack,
      );
      // Another write of the project sends the delete first: its Undo is then over, and so is its toast.
      const held = writes.removeLater(view.id, () => {
        dismiss(toast);
      });
      const leaving = (): void => {
        window.removeEventListener('pagehide', leaving);
        // The page is going: nothing is left to say a refusal on, and the view, still on the server, is there on the way back.
        held.send(true).catch(() => undefined);
      };
      window.addEventListener('pagehide', leaving);
      whenGone(toast, () => {
        // Sent now, so its Undo is over, the key's too.
        withdrawUndo(takeBack);
        window.removeEventListener('pagehide', leaving);
        held.send().catch(failed);
      });
    },
    [writes, failed, undoable, show, dismiss, whenGone, t],
  );
};
