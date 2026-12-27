/** How the view on screen lays a project's items out, as the toolbar's buttons show it and change it (`view-row.tsx`). */
import type { ProjectField } from '@purlay/types';
import type { ListDrag } from './manual-order';
import type { WorkActions, WorkView } from './project-views';
import type { ViewState } from './view-state';

/** What a view shows, with what a view may leave out said as it is drawn. */
export type ShownView = WorkView &
  Required<Pick<WorkView, 'hidden' | 'order' | 'widths' | 'density'>>;

/** Changes a part of the view's state, the rest staying as it is. */
export type ChangeView = (part: Partial<ViewState>) => void;

export interface Arrangement {
  readonly shown: ShownView;
  /** The project's own fields in its order (D-457, F6): the List groups by and sorts by them too. */
  readonly fields: readonly ProjectField[];
  /**
   * What the project's container is called: Stage, or an epic project's Epic (`containerLabel`). None in a project without one,
   * whose List ungrouped is no grouping.
   */
  readonly container: string | null;
  /** Whether a List row can be dragged, and if not why (`listDrag`): the Sort menu says it (addendum A4). */
  readonly drag: ListDrag;
  /** Whether the person may move items (the Board's drag hint is for them). */
  readonly editable: boolean;
  /** How many columns the Board's view hides by key that its grouping draws (D-464, #2210). */
  readonly hiddenLanes: number;
  readonly change: ChangeView;
  /** What a view asks of the screen, which the toolbar asks in the same words: a sort, a grouping, the Board's columns, a fold. */
  readonly actions: WorkActions;
}
