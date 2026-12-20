/**
 * Where the keyboard goes in a grid of rows and cells (D-446, the APG tree grid): pure steps over indexes, and the one predicate
 * every handler of a row's keys asks — "is the focus on this row, or on one of its cells, and not on a control or a field
 * inside it?" (`ownRowOf`). The windowed rows (`windowed-rows.tsx`) walk the rows and the cells with these; the List's rows,
 * its treegrid moves and the screen's single keys ask the predicate, so a key that works on a focused row works the same on
 * any of its cells.
 */

/** The attribute a cell that can take the focus carries: its column's key. */
export const CELL_ATTRIBUTE = 'data-cell';

/** The attribute that marks an editor (a field, a popover, a cell's menu): a key or a press inside one is the editor's alone. */
export const CELL_EDITOR = 'data-cell-editor';

/** The attribute the List's add line carries while it is a draft (its field holds the focus or a title): its focus edge. */
export const DRAFT_ROW = 'data-draft-row';

/**
 * The row a key landing on `target` belongs to: the row itself (`role="row"`), or the row of a cell that has the focus. A
 * control or a field inside either — a button, a menu's trigger, an editor — is its own, and belongs to no row here.
 */
export const ownRowOf = (target: EventTarget | null): HTMLElement | null => {
  if (!(target instanceof HTMLElement)) return null;
  if (target.getAttribute('role') === 'row') return target;
  if (!target.hasAttribute(CELL_ATTRIBUTE)) return null;
  return target.closest<HTMLElement>('[role="row"]');
};

/** The column of the cell `target` is, or none where it is no cell. */
export const cellColumnOf = (target: EventTarget | null): string | null =>
  target instanceof HTMLElement ? target.getAttribute(CELL_ATTRIBUTE) : null;

/** A key as the steps read it: the key and whether a jump's modifier (Ctrl, or ⌘) is held with it alone. */
export interface GridKey {
  readonly key: string;
  readonly alt: boolean;
  readonly ctrl: boolean;
  readonly meta: boolean;
  readonly shift: boolean;
}

export const gridKeyOf = (event: {
  readonly key: string;
  readonly altKey: boolean;
  readonly ctrlKey: boolean;
  readonly metaKey: boolean;
  readonly shiftKey: boolean;
}): GridKey => ({
  key: event.key,
  alt: event.altKey,
  ctrl: event.ctrlKey,
  meta: event.metaKey,
  shift: event.shiftKey,
});

/**
 * A jump to the first or the last row of the body: Ctrl or ⌘ with Home or End, and ⌘↑ / ⌘↓ (macOS's own way to the top and
 * the foot of a list). `first`, `last`, or none for any other key.
 */
export const jumpOf = (press: GridKey): 'first' | 'last' | null => {
  if (press.alt || press.shift) return null;
  if (press.ctrl || press.meta) {
    if (press.key === 'Home') return 'first';
    if (press.key === 'End') return 'last';
  }
  if (press.meta && !press.ctrl) {
    if (press.key === 'ArrowUp') return 'first';
    if (press.key === 'ArrowDown') return 'last';
  }
  return null;
};

/** Whether a modifier is held that makes the key someone else's (Alt+↑ moves a row, Ctrl+A chooses): never a step. */
const modified = (press: GridKey): boolean => press.alt || press.ctrl || press.meta;

/**
 * The row a key moves the focus to among `count` rows from the row at `at`, `page` rows a page; none for a key the rows do not
 * take. A jump (`jumpOf`) goes to the body's first or last row.
 */
export const rowStep = (press: GridKey, at: number, count: number, page: number): number | null => {
  const jump = jumpOf(press);
  if (jump !== null) return jump === 'first' ? 0 : count - 1;
  if (modified(press)) return null;
  switch (press.key) {
    case 'ArrowDown':
      return Math.min(count - 1, at + 1);
    case 'ArrowUp':
      return Math.max(0, at - 1);
    case 'PageDown':
      return Math.min(count - 1, at + page);
    case 'PageUp':
      return Math.max(0, at - page);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
};

/**
 * The cell a key moves the focus to along a row of `count` cells from the cell at `at` — the walk of a row's cells, and of the
 * head's and the foot's: ← and →, Home and End. `row` for ← on the first cell, where a row of the body gives the focus back to
 * itself (`leaves`); none for any other key.
 */
export const cellStep = (
  press: GridKey,
  at: number,
  count: number,
  leaves = false,
): number | 'row' | null => {
  if (modified(press)) return null;
  switch (press.key) {
    case 'ArrowRight':
      return Math.min(count - 1, at + 1);
    case 'ArrowLeft':
      return leaves && at <= 0 ? 'row' : Math.max(0, at - 1);
    case 'Home':
      return 0;
    case 'End':
      return count - 1;
    default:
      return null;
  }
};
