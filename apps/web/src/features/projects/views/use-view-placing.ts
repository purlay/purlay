/** Where a saved view stands and for whom: made a default, shared or not, moved within its part, and deleted. */
import { useCallback, type RefObject } from 'react';
import type { SavedViewVisibility } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkToast } from '../parts/work-toast';
import { addressWith } from '../screen-address';
import type { BarView } from './saved-views';
import type { useSavedViewWrites } from './saved-views-query';
import { useDeleteView } from './use-delete-view';
import type { ViewRefusals } from './use-view-refusals';
import { isStandardId, nameOf } from './view-names';

export interface ViewPlacingInputs {
  readonly views: readonly BarView[];
  readonly currentId: string;
  readonly pathname: string;
  readonly navigate: (to: string, options?: { readonly replace?: boolean }) => void;
  /** The tabs' ids in the order the bar draws them: who takes the focus of a deleted one. */
  readonly orderRef: RefObject<readonly string[]>;
  readonly writes: Pick<
    ReturnType<typeof useSavedViewWrites>,
    'setDefault' | 'share' | 'reorder' | 'removeLater'
  >;
  readonly failed: ViewRefusals['failed'];
}

export interface ViewPlacing {
  readonly setDefault: (scope: 'me' | 'project', id: string, on: boolean) => void;
  readonly share: (view: BarView) => void;
  /** The ids of the views of a part the person orders, as the bar shows them. */
  readonly partIds: (part: SavedViewVisibility) => string[];
  readonly reorder: (part: SavedViewVisibility, ids: readonly string[]) => void;
  readonly move: (view: BarView, by: -1 | 1) => void;
  readonly remove: (view: BarView) => void;
}

export const useViewPlacing = ({
  views,
  currentId,
  pathname,
  navigate,
  orderRef,
  writes,
  failed,
}: ViewPlacingInputs): ViewPlacing => {
  const { t } = useI18n();
  const { user } = useSession();
  const { show } = useWorkToast();

  const setDefault = useCallback(
    (scope: 'me' | 'project', id: string, on: boolean): void => {
      const choice = !on ? {} : isStandardId(id) ? { kind: id } : { viewId: id };
      writes.setDefault({ scope, ...choice }).then(() => {
        if (!on) return;
        const name = nameOf(t, views, id);
        show({
          glyph: 'check',
          message: t(
            scope === 'me' ? 'projects.views.defaultSet' : 'projects.views.projectDefaultSet',
            { name },
          ),
        });
      }, failed);
    },
    [writes, t, views, show, failed],
  );

  const share = useCallback(
    (view: BarView): void => {
      const sharing = view.visibility === 'personal';
      writes.share(view.id, sharing).then(
        () => {
          show({
            glyph: sharing ? 'people' : 'eye',
            message: t(sharing ? 'projects.views.sharedDone' : 'projects.views.unsharedDone', {
              name: view.name,
            }),
          });
        },
        (failure: unknown) => {
          failed(failure, sharing ? 'shared' : 'personal');
        },
      );
    },
    [writes, show, t, failed],
  );

  const partIds = useCallback(
    (part: SavedViewVisibility): string[] =>
      views
        .filter(
          (view) => view.visibility === part && (part === 'shared' || view.createdBy === user.id),
        )
        .map((view) => view.id),
    [views, user.id],
  );
  const reorder = useCallback(
    (part: SavedViewVisibility, ids: readonly string[]): void => {
      writes.reorder({ visibility: part, ids: [...ids] }).catch(failed);
    },
    [writes, failed],
  );
  const move = useCallback(
    (view: BarView, by: -1 | 1): void => {
      const ids = partIds(view.visibility);
      const at = ids.indexOf(view.id);
      const to = at + by;
      if (at === -1 || to < 0 || to >= ids.length) return;
      [ids[at], ids[to]] = [ids[to] ?? view.id, view.id];
      reorder(view.visibility, ids);
    },
    [partIds, reorder],
  );

  const deleteView = useDeleteView(writes, failed);
  const remove = useCallback(
    (view: BarView): void => {
      // The tab beside it takes the focus, which its menu would hand back to a tab that is gone (D-389).
      const order = orderRef.current;
      const at = order.indexOf(view.id);
      focusAfterDelete(order[at - 1] ?? order[at + 1] ?? null);
      if (view.id === currentId) navigate(addressWith(pathname, '', {}), { replace: true });
      deleteView(view);
    },
    [deleteView, currentId, navigate, pathname, orderRef],
  );

  return { setDefault, share, partIds, reorder, move, remove };
};

/** While a menu that closed over a deleted tab may still hand its focus back, how long the tab beside it waits to take it. */
const FOCUS_SETTLE_MS = [0, 150, 300] as const;

/**
 * Puts the focus on a tab of the bar (or + View, with none), once the deleted tab's menu has closed: each try leaves a focus that
 * has landed somewhere real alone, so it takes only what would otherwise fall to the page.
 */
const focusAfterDelete = (tabId: string | null): void => {
  for (const wait of FOCUS_SETTLE_MS)
    window.setTimeout(() => {
      const active = document.activeElement;
      if (active !== null && active !== document.body && active.isConnected) return;
      const bar = document.querySelector('[data-view-bar]');
      const tab =
        tabId === null
          ? null
          : bar?.querySelector<HTMLElement>(`[data-tab="${CSS.escape(tabId)}"]`);
      (tab ?? bar?.querySelector<HTMLElement>('[data-add-view]'))?.focus();
    }, wait);
};
