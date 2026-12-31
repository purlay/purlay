/** What every row of the List shares (`use-row-context.ts` makes it), and the List's side of a cell's editor. */
import type { ProjectStatus, SnapshotItem, User } from '@purlay/types';
import type { FieldColumns } from '../fields/field-cell';
import type { CellSave, EditEnd, EditableColumn } from './cell-edit';
import type { ListDrag } from './manual-order';
import type { ProjectWork, WorkActions, WorkView } from './project-views';
import type { Line } from './tree-lines';

/** What a row asks of the List (`use-row-acts.ts`): the same functions from one drawing to the next. */
export interface RowActs {
  /** Chooses a row; with `range` (Shift held), every row from the last one chosen to it. */
  readonly choose: (id: string, range?: boolean) => void;
  readonly open: (line: Line & { kind: 'item' | 'stage' }, to: boolean) => void;
  readonly measure: () => void;
  readonly copyLink: (item: SnapshotItem) => void;
  /** Deletes an item into the trash, said with its Undo (`use-delete-item.ts`). */
  readonly deleteItem: (item: SnapshotItem) => void;
  /** Moves an item under a place, said as every move is (`item-moves.ts`). */
  readonly moveUnder: (item: SnapshotItem, parent: SnapshotItem | null) => void;
  /** Opens an add line under an item, or beside it at the deepest level (the row's quick add). */
  readonly addUnder: (item: SnapshotItem) => void;
  /** Whether a row's quick add has a place to add: none under a closed stage, nor on No project's List. */
  readonly canAddUnder: (item: SnapshotItem) => boolean;
  /** Sets an item's status, said with its Undo (`status-moves.ts`); `seen` guards a cell menu's move (#1980). */
  readonly moveStatus: (item: SnapshotItem, to: ProjectStatus, seen?: SnapshotItem) => void;
}

/** What every row of the List shares, stable across scrolls so a row redraws only when its own item or state changes. */
export interface RowContext extends RowActs {
  /** The work as every row reads it alike: its shape, people, day and rights. */
  readonly work: ProjectWork;
  readonly actions: WorkActions;
  readonly grouping: WorkView['grouping'];
  /**
   * The workspace the rows' snapshot is held under. Given here, not read from the workspace's context, whose value is made anew
   * on every navigation and would draw every row again with it.
   */
  readonly workspaceId: string;
  readonly reduced: boolean;
  readonly me: string;
  readonly inner: { readonly current: Map<string, HTMLElement> };
  readonly keyOf: (item: SnapshotItem) => string;
  /** The digits of the project's highest item number: every key is held to the width of the longest, so titles start on one edge. */
  readonly keyDigits: number;
  /** The project's items as they are now: the row's `work` changes only with what every row draws alike. */
  readonly itemsNow: () => readonly SnapshotItem[];
  /** Whether the List shows the manual order a step changes (`listDrag`). */
  readonly order: ListDrag;
  /** The columns the view hides (`parts/view-fields.ts`). */
  readonly hidden: ReadonlySet<string>;
  /**
   * The columns drawn, in order (`drawnColumns`), whose places the cells name (`aria-colindex`); none on a phone, whose row is
   * no table of columns.
   */
  readonly columns: readonly string[] | null;
  /** The person columns narrowed to their faces (64 px or less, spec §3.2): their cells leave the name out. */
  readonly facesOnly: ReadonlySet<string>;
  /** How many label chips the Labels cell draws before "+n" (`labelChipsFit`, from the column's width). */
  readonly labelsFit: number;
  /** The day an instant falls on in the workspace's zone (`useWorkspaceDays`), read once for every row. */
  readonly dayOf: (instant: string) => string;
  /** The columns drawn whose cells this person edits in place (`editableColumnsOf`, D-448); none on a phone or without rights. */
  readonly editable: readonly EditableColumn[];
  /** What a cell's editor does with its edit: saves it, ends (the List places the focus), or says one that could not be kept. */
  readonly cellEdit: CellEdits;
  /** The project's fields by their columns' keys (D-457): a row draws a cell for each of them that is drawn. */
  readonly fieldColumns: FieldColumns;
  /** How wide each multi-select's column is, which says how many choices its cells show; no other field's cell reads its own. */
  readonly choiceWidths: ReadonlyMap<string, number>;
  /** The people a row names and a picker offers from: the members, and the people the project tells a guest of. */
  readonly people: readonly User[];
  /** Who a person field's value is named from: `people`, and those its fields still name who have left. */
  readonly valuePeople: readonly User[];
}

/** The List's side of a cell's editor (`use-cell-editing.ts`): stable across draws, so a row redraws only when its own edit changes. */
export interface CellEdits {
  readonly save: (
    item: SnapshotItem,
    save: CellSave,
    /** The item as the editor saw it when it opened: what the save is guarded against (#1980). */
    seen: SnapshotItem,
  ) => void;
  readonly end: (item: SnapshotItem, column: EditableColumn, how: EditEnd) => void;
  readonly dropped: (item: SnapshotItem, column: EditableColumn) => void;
}
