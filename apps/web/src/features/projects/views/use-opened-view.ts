/**
 * Which view the address opens (D-377), read beside the project's saved views: with none asked, the person's default, the
 * project's, then List.
 */
import { useMemo, useRef } from 'react';
import type { ShippedViewKind } from './shipped-views';
import { VIEW_PARAM, standardView } from './project-views';
import { openingId, type BarView, type ViewsRead } from './saved-views';
import { useProjectViews } from './saved-views-query';
import type { SavedState } from './view-bar';
import { isStandardId } from './view-names';

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface OpenedViewInputs {
  readonly projectId: string;
  /** The items in no project: standard views alone, and no saved views asked for. */
  readonly noProject: boolean;
  readonly search: string;
}

export interface OpenedView {
  readonly saved: SavedState;
  readonly read: ViewsRead | undefined;
  readonly views: readonly BarView[];
  readonly refetch: () => unknown;
  /** The view opened with no view asked for. */
  readonly opening: string;
  /** The view the address asks for waits on the saved views. */
  readonly pending: boolean;
  /** The address asks for a saved view the person cannot open. */
  readonly unavailable: boolean;
  /** The address names a view that is not one. */
  readonly unknown: boolean;
  readonly currentId: string;
  /** The saved view on screen; none for a standard view. */
  readonly current: BarView | undefined;
  readonly kind: ShippedViewKind;
}

const savedStateOf = (
  noProject: boolean,
  query: ReturnType<typeof useProjectViews>,
): SavedState => {
  if (noProject) return 'none';
  if (query.isPending) return 'loading';
  return query.isError && query.data === undefined ? 'failed' : 'ready';
};

/**
 * What the project opened on with no view asked for is held while it stays open: setting or clearing a default, or another
 * person's project default read on the window's return, never moves the view on screen. A held saved view that is gone is
 * resolved again.
 */
const useHeldOpening = (
  projectId: string,
  read: ViewsRead | undefined,
  views: readonly BarView[],
): string => {
  const held = useRef<{ readonly projectId: string; readonly id: string } | null>(null);
  const stillOpens = (id: string): boolean =>
    isStandardId(id) || views.some((view) => view.id === id);
  if (read !== undefined && (held.current?.projectId !== projectId || !stillOpens(held.current.id)))
    held.current = { projectId, id: openingId(read) };
  return held.current?.projectId === projectId ? held.current.id : openingId(read);
};

/** What the address asks for, read against the saved views. */
const askedOf = (
  asked: string | null,
  views: readonly BarView[],
  saved: SavedState,
  opening: string,
): Pick<OpenedView, 'pending' | 'unavailable' | 'unknown' | 'currentId'> => {
  const savedAsked = asked !== null && ID.test(asked);
  const askedView = savedAsked ? views.find((view) => view.id === asked) : undefined;
  // A saved view, or the default (which may be one), waits for the list rather than drawing List and jumping.
  const pending = saved === 'loading' && (savedAsked || asked === null);
  const unavailable = savedAsked && saved === 'ready' && askedView === undefined;
  const unknown = asked !== null && !isStandardId(asked) && !savedAsked;
  const currentId =
    asked !== null && isStandardId(asked)
      ? asked
      : askedView !== undefined
        ? askedView.id
        : savedAsked
          ? standardView('list').id
          : opening;
  return { pending, unavailable, unknown, currentId };
};

export const useOpenedView = ({ projectId, noProject, search }: OpenedViewInputs): OpenedView => {
  const query = useProjectViews(projectId, !noProject);
  const read = query.data;
  const saved = savedStateOf(noProject, query);
  const views = useMemo(() => read?.views ?? [], [read]);
  const opening = useHeldOpening(projectId, read, views);
  const asked = new URLSearchParams(search).get(VIEW_PARAM);
  const address = askedOf(asked, views, saved, opening);
  const { currentId } = address;
  const current = views.find((view) => view.id === currentId);
  const kind: ShippedViewKind = current?.kind ?? (isStandardId(currentId) ? currentId : 'list');

  return { ...address, saved, read, views, refetch: query.refetch, opening, current, kind };
};
