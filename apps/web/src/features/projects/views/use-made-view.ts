/** The toast of the view just made from + View's menu, and a view's rename, which says that toast again under the new name. */
import { useCallback, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkToast } from '../parts/work-toast';
import type { BarView } from './saved-views';
import type { useSavedViewWrites } from './saved-views-query';
import type { ViewRefusals } from './use-view-refusals';

export interface MadeViewInputs {
  readonly viewOf: (id: string) => BarView | undefined;
  readonly writes: Pick<ReturnType<typeof useSavedViewWrites>, 'share' | 'update'>;
  readonly failed: ViewRefusals['failed'];
  readonly setRenaming: (id: string | null) => void;
}

export interface MadeView {
  readonly sayMade: (viewId: string, name: string) => void;
  /** Ends a rename in a tab: null keeps the name as it was. */
  readonly finishRename: (id: string, name: string | null) => void;
}

export const useMadeView = ({ viewOf, writes, failed, setRenaming }: MadeViewInputs): MadeView => {
  const { t } = useI18n();
  const { show, dismiss, whenGone } = useWorkToast();

  /** The toast of the view just made from + View's menu: said again under the name its rename gives it. */
  const madeToast = useRef<{ readonly viewId: string; readonly toast: number } | null>(null);
  const sayMade = useCallback(
    (viewId: string, name: string): void => {
      const toast = show({
        glyph: 'check',
        message: t('projects.views.createdPersonal', { name }),
        actionLabel: t('projects.views.shareShort'),
        onAction: (): void => {
          // Shared, it is no longer the view "only you see": a rename after says nothing of it.
          madeToast.current = null;
          writes.share(viewId, true).then(
            () => {
              show({ glyph: 'people', message: t('projects.views.sharedDone', { name }) });
            },
            (failure: unknown) => {
              failed(failure, 'shared');
            },
          );
        },
      });
      madeToast.current = { viewId, toast };
      // Gone (its time up, dismissed or shared), it is not said again under a later name.
      whenGone(toast, () => {
        if (madeToast.current?.toast === toast) madeToast.current = null;
      });
    },
    [show, t, writes, failed, whenGone],
  );

  const finishRename = useCallback(
    (id: string, name: string | null): void => {
      setRenaming(null);
      const view = viewOf(id);
      if (name === null || view === undefined) return;
      writes.update(id, { name, expectedUpdatedAt: view.updatedAt }).then(() => {
        // The view just made, renamed while its toast stands: the toast says the name it has now.
        if (madeToast.current?.viewId !== id) return;
        dismiss(madeToast.current.toast);
        sayMade(id, name);
      }, failed);
    },
    [viewOf, writes, failed, dismiss, sayMade, setRenaming],
  );

  return { sayMade, finishRename };
};
