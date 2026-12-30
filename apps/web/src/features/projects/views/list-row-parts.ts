/**
 * What the List's rows are drawn from (`list-rows.tsx`): one set for a drawing of the List. Each kind of row names the parts it
 * reads (`Pick`), so what a change here reaches is read from its type.
 */
import type { WindowedRowsHandle, WindowedRowsProps } from '../../../ui/windowed-rows';
import type { SingleKeyGate } from '../keys';
import type { ItemContextMenu } from '../parts/item-context-menu';
import type { StatusMove } from '../status-moves';
import type { ChosenKeys } from './chosen-keys';
import type { ChosenSubject } from './chosen-menu';
import type { ProjectWork, WorkActions, WorkView } from './project-views';
import type { RowContext } from './row-context';
import type { Line } from './tree-lines';
import type { AddLines } from './use-add-lines';
import type { CellEditing } from './use-cell-editing';
import type { FocusBack } from './use-focus-back';
import type { LineHeights } from './use-line-heights';
import type { ListChoice } from './use-list-choice';
import type { ListFolds } from './use-list-folds';
import type { ListLines } from './use-list-lines';
import type { Drag, ReorderByKey } from './use-list-reorder';
import type { RowMotion } from './use-row-motion';
import type { StageClose } from './use-stage-close';

/** What the window gives a row to carry: its place, its tab stop, its box. */
export type RowAttributes = Parameters<WindowedRowsProps<Line>['renderRow']>[1];

export interface ListRowParts {
  readonly work: ProjectWork;
  readonly view: WorkView;
  readonly actions: WorkActions;
  readonly phone: boolean;
  /** How many columns a line across all of them spans; none on a phone, whose List is no table. */
  readonly span: number | undefined;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  readonly list: ListLines;
  /** The lines drawn: with a carried row's place among them. */
  readonly shown: readonly Line[];
  /** The heading each line drawn sits under (`headingsOf`). */
  readonly headings: Int32Array;
  readonly heights: LineHeights;
  readonly adds: AddLines;
  readonly choice: ListChoice;
  readonly motion: RowMotion;
  readonly folds: ListFolds;
  readonly stages: StageClose;
  readonly edits: CellEditing;
  readonly focusBack: FocusBack;
  readonly menu: ItemContextMenu<ChosenSubject>;
  readonly drag: Drag;
  readonly reorderByKey: ReorderByKey;
  readonly moveStatus: StatusMove;
  /** Which single keys are on for this person (`single-keys-context.tsx`). */
  readonly singleKeys: SingleKeyGate;
  /** The item keys on one of several chosen (D-531). */
  readonly chosenKeys: ChosenKeys;
  readonly ctx: RowContext;
}

/** Enter on the row itself, not on a control in it. */
export const onRowEnter =
  (act: () => void) =>
  (event: React.KeyboardEvent<HTMLElement>): void => {
    if (event.target !== event.currentTarget || event.key !== 'Enter') return;
    event.preventDefault();
    act();
  };
