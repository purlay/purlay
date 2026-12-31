/**
 * What a project's screen needs of its views (plan G1.V, views spec §2–§4, D-377): which view the address opens, what it shows,
 * whether it is changed from its own state, and the bar with every action on a view — made, saved, reset, renamed, copied,
 * shared, set as a default, moved and deleted with Undo. The screen draws the bar and the view; this puts its parts together.
 *
 * - **The address** names the view (`?view=list|board|<saved id>`); with none, the person's default, the project's, then List.
 *   A saved view the person cannot open (deleted, or someone's personal view, both 404 alike) opens the default, said once.
 * - **The state** is the view's own with the address's parameters over it (`view-state.ts`); clauses that name a status, a
 *   type or a person the project no longer holds are dropped and said once, and never make a view read as modified.
 * - **Rights**: a guest reads and keeps no view of their own (no saving, no default); an archived project's views only read.
 */
import { useCallback, useMemo, useRef, useState } from 'react';
import { useSession } from '../../session/session';
import type { KnownValues } from './more-filters';
import { keepsMore, type BarView, type ViewRights } from './saved-views';
import { useSavedViewWrites } from './saved-views-query';
import type { ShippedViewKind } from './shipped-views';
import { useAddressRepairs } from './use-address-repairs';
import { useAddressState } from './use-address-state';
import { useMadeView } from './use-made-view';
import { useOpenedView } from './use-opened-view';
import { useViewBarProps } from './use-view-bar-props';
import { useViewChanges } from './use-view-changes';
import { useViewHint } from './use-view-hint';
import { useViewMakes } from './use-view-makes';
import { useViewMenu } from './use-view-menu';
import { useViewPlacing } from './use-view-placing';
import { useViewRefusals } from './use-view-refusals';
import { useViewTabs } from './use-view-tabs';
import type { AddMode, BarChanges, ViewBarProps } from './view-bar';
import type { ViewState } from './view-state';

export interface ViewBarInputs {
  readonly projectId: string;
  /** The items in no project: standard views alone, and no saved views asked for. */
  readonly noProject: boolean;
  readonly write: boolean;
  /**
   * Whether the line that says how a view is made is for this person: who may write the project, or, until the project is read,
   * a member (D-441). Nothing else is offered on it: what may be done waits for the project.
   */
  readonly hintFor: boolean;
  readonly leads: boolean;
  readonly search: string;
  readonly pathname: string;
  readonly navigate: (to: string, options?: { readonly replace?: boolean }) => void;
  /** What the project holds now, which a filter's ids are read against; null until the project is read. */
  readonly known: KnownValues | null;
  /** A person's name by id: who shared a view. */
  readonly nameOfPerson: (userId: string) => string | null;
  /** Moves the content out toward the view chosen, before the address changes. */
  readonly onLeave: (from: string, to: string, order: readonly string[]) => void;
}

export interface ViewBarModel {
  /** The view the address asks for waits on the saved views: the screen draws its skeleton meanwhile. */
  readonly pending: boolean;
  readonly kind: ShippedViewKind;
  readonly currentId: string;
  readonly state: ViewState;
  /** Shows another state of the current view (a filter, a grouping, a sort): written to the address over the view's own. */
  readonly change: (next: ViewState) => void;
  readonly bar: ViewBarProps;
  /** Modified · Reset · Save view for a phone, on their own line under the controls; null while nothing is changed. */
  readonly changes: BarChanges | null;
  /** Whether the line that says how a view is made stands under the bar: a project with no saved view, for who may make one. */
  readonly emptyHint: boolean;
}

export const useViewBar = (inputs: ViewBarInputs): ViewBarModel => {
  const { projectId, write, leads, search, pathname, navigate, known } = inputs;
  const { user } = useSession();
  const writes = useSavedViewWrites(projectId);
  const rights = useMemo(
    (): ViewRights => ({ write, leads, me: user.id }),
    [write, leads, user.id],
  );
  const [renaming, setRenaming] = useState<string | null>(null);
  const [adding, setAdding] = useState<AddMode | null>(null);
  const orderRef = useRef<readonly string[]>([]);

  const opened = useOpenedView(inputs);
  const { views, currentId, current, kind, pending, saved } = opened;
  const address = useAddressState({ current, kind, pending, search, pathname, navigate, known });
  const { state, modified, go, change } = address;
  useAddressRepairs({ ...opened, ...address, known, search });
  const tabs = useViewTabs({ ...inputs, ...opened, orderRef });

  const viewOf = useCallback(
    (id: string): BarView | undefined => views.find((view) => view.id === id),
    [views],
  );
  const { failed, nameProblem } = useViewRefusals(views);
  const mayAdd = rights.write && saved === 'ready';
  const onSaveAsNew = useCallback((): void => {
    setAdding('save');
  }, []);
  const changes = useViewChanges({
    current,
    currentId,
    state,
    writes,
    failed,
    go,
    modified,
    newer: current !== undefined && keepsMore(current, known?.fields),
    rights,
    mayAdd,
    onSaveAsNew,
  });
  const made = useMadeView({ viewOf, writes, failed, setRenaming });
  const makes = useViewMakes({
    ...made,
    views,
    viewOf,
    state,
    writes,
    failed,
    goTo: tabs.goTo,
    setRenaming,
  });
  const placing = useViewPlacing({
    views,
    currentId,
    pathname,
    navigate,
    orderRef,
    writes,
    failed,
  });
  const menuOf = useViewMenu({
    ...placing,
    viewOf,
    defaults: opened.read?.defaults,
    rights,
    nameOfPerson: inputs.nameOfPerson,
    pathname,
    rename: setRenaming,
    duplicate: makes.duplicate,
  });
  const hint = useViewHint({
    userId: user.id,
    hintFor: inputs.hintFor,
    saved,
    views,
    mayAdd,
    modified,
  });
  const bar = useViewBarProps({
    ...tabs,
    ...makes,
    ...made,
    ...placing,
    ...hint,
    nameProblem,
    projectId,
    currentId,
    kind,
    modified,
    changes,
    saved,
    refetch: opened.refetch,
    viewOf,
    menuOf,
    rights,
    mayAdd,
    adding,
    setAdding,
    renaming,
    setRenaming,
  });

  const { emptyHint } = hint;
  return { pending, kind, currentId, state, change, bar, changes, emptyHint };
};
