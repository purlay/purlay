/** What the views bar is drawn with: one object while nothing it shows changes. */
import { useMemo } from 'react';
import { NewView } from './new-view';
import { PROJECT_VIEWS, standardView } from './project-views';
import { mayChange, mayReorder, type BarView, type ViewRights } from './saved-views';
import type { ShippedViewKind } from './shipped-views';
import type { MadeView } from './use-made-view';
import type { ViewHint } from './use-view-hint';
import type { ViewMakes } from './use-view-makes';
import type { ViewPlacing } from './use-view-placing';
import type { ViewRefusals } from './use-view-refusals';
import type { ViewTabs } from './use-view-tabs';
import type { AddMode, BarChanges, BarPart, SavedState, ViewBarProps } from './view-bar';
import { preloadView } from './view-chunks';
import { isStandardId } from './view-names';

export type ViewBarPropsInputs = ViewTabs &
  Pick<ViewMakes, 'create' | 'make'> &
  Pick<MadeView, 'finishRename'> &
  Pick<ViewPlacing, 'reorder'> &
  Pick<ViewRefusals, 'nameProblem'> &
  Pick<ViewHint, 'firstUse' | 'dismissHint'> & {
    readonly projectId: string;
    readonly currentId: string;
    readonly kind: ShippedViewKind;
    readonly modified: boolean;
    readonly changes: BarChanges | null;
    readonly saved: SavedState;
    readonly refetch: () => unknown;
    readonly viewOf: (id: string) => BarView | undefined;
    readonly menuOf: (id: string) => React.ReactNode;
    readonly rights: ViewRights;
    readonly mayAdd: boolean;
    readonly adding: AddMode | null;
    readonly setAdding: (mode: AddMode | null) => void;
    readonly renaming: string | null;
    readonly setRenaming: (id: string | null) => void;
  };

export const useViewBarProps = ({
  projectId,
  tabs,
  goTo,
  currentId,
  kind,
  modified,
  changes,
  saved,
  refetch,
  viewOf,
  menuOf,
  rights,
  mayAdd,
  adding,
  setAdding,
  renaming,
  setRenaming,
  create,
  make,
  finishRename,
  reorder,
  nameProblem,
  firstUse,
  dismissHint,
}: ViewBarPropsInputs): ViewBarProps =>
  // One object while nothing it shows changes: the screen draws again for an item's change, the bar does not (D-369).
  useMemo(
    (): ViewBarProps => ({
      tabs,
      currentId,
      changes,
      saved,
      onRetry: () => void refetch(),
      onChoose: goTo,
      onReach: (id): void => {
        void preloadView(standardView(viewOf(id)?.kind ?? (isStandardId(id) ? id : 'list')));
      },
      menuOf: saved === 'none' ? null : menuOf,
      newView: mayAdd
        ? (mode): React.ReactNode => (
            <NewView
              projectId={projectId}
              mode={mode}
              kinds={PROJECT_VIEWS}
              kind={kind}
              modified={modified}
              leads={rights.leads}
              problem={(ask) => nameProblem(ask.name, ask.visibility, ask.id)}
              onCreate={create}
              onClose={() => {
                setAdding(null);
              }}
            />
          )
        : null,
      adding,
      onAdding: setAdding,
      onMake: make,
      hint: firstUse ? { onDismiss: dismissHint } : null,
      rename: {
        id: renaming,
        may: (id): boolean => {
          const view = viewOf(id);
          return view !== undefined && mayChange(view, rights);
        },
        start: setRenaming,
        problem: (id, name): string | null => {
          const view = viewOf(id);
          return view === undefined ? null : nameProblem(name, view.visibility, id);
        },
        finish: finishRename,
      },
      reorder: {
        may: (part: BarPart) => part !== 'standard' && mayReorder(part, rights),
        onReorder: (part, ids): void => {
          if (part !== 'standard') reorder(part, ids);
        },
      },
    }),
    [
      projectId,
      tabs,
      currentId,
      changes,
      saved,
      refetch,
      goTo,
      viewOf,
      menuOf,
      mayAdd,
      kind,
      modified,
      rights,
      nameProblem,
      create,
      adding,
      setAdding,
      make,
      firstUse,
      dismissHint,
      renaming,
      setRenaming,
      finishRename,
      reorder,
    ],
  );
