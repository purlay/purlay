/** The bar's tabs: the standard views, then the saved ones, and what choosing one does to the address. */
import { useCallback, useMemo, useRef, type RefObject } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { PROJECT_VIEWS, VIEW_PARAM, standardView } from './project-views';
import type { BarView } from './saved-views';
import type { BarTab } from './view-bar';

/** The item open in the panel, which a view's address holds beyond its state. */
const ITEM = 'item';

export interface ViewTabsInputs {
  readonly views: readonly BarView[];
  readonly opening: string;
  readonly currentId: string;
  readonly search: string;
  readonly pathname: string;
  readonly navigate: (to: string) => void;
  /** Moves the content out toward the view chosen, before the address changes. */
  readonly onLeave: (from: string, to: string, order: readonly string[]) => void;
  /** Kept at the tabs' ids in the order the bar draws them. */
  readonly orderRef: RefObject<readonly string[]>;
}

export interface ViewTabs {
  readonly tabs: readonly BarTab[];
  readonly goTo: (id: string) => void;
}

export const useViewTabs = ({
  views,
  opening,
  currentId,
  search,
  pathname,
  navigate,
  onLeave,
  orderRef,
}: ViewTabsInputs): ViewTabs => {
  const { t } = useI18n();
  // A tab's link is the view alone, so the item opened or closed in the panel draws no tab again (D-369); choosing a view
  // keeps the panel open on the item it shows.
  const hrefOf = useCallback(
    (id: string): string =>
      id === opening
        ? pathname
        : `${pathname}?${new URLSearchParams({ [VIEW_PARAM]: id }).toString()}`,
    [opening, pathname],
  );
  const latestSearch = useRef(search);
  latestSearch.current = search;
  const goTo = useCallback(
    (id: string): void => {
      onLeave(currentId, id, orderRef.current);
      const item = new URLSearchParams(latestSearch.current).get(ITEM);
      const to = hrefOf(id);
      navigate(item === null ? to : `${to}${to.includes('?') ? '&' : '?'}${ITEM}=${item}`);
    },
    [onLeave, currentId, navigate, hrefOf, orderRef],
  );

  const tabs = useMemo(
    (): readonly BarTab[] => [
      ...PROJECT_VIEWS.map((view) => ({
        id: view.id,
        label: t(view.label),
        glyph: view.glyph,
        href: hrefOf(view.id),
        part: 'standard' as const,
      })),
      ...views.map((view) => ({
        id: view.id,
        label: view.name,
        glyph: standardView(view.kind).glyph,
        href: hrefOf(view.id),
        part: view.visibility,
      })),
    ],
    [views, t, hrefOf],
  );
  orderRef.current = tabs.map((tab) => tab.id);

  return { tabs, goTo };
};
