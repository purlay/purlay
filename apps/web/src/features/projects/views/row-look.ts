/** The look the List's lines share: the grid its rows stand on, the columns held at its left edge, the box that chooses. */
import { cn } from '../../../ui/cn';

/** The box's column and a status pill's, as a carried row and a phone's row draw them: the desk's grid sizes its own. */
export const COL = {
  check: 'w-9 shrink-0',
  status: 'w-list-status shrink-0',
} as const;

/**
 * The desk's row is a grid on the frame's columns (`--cols`, `list-columns.ts`), so a width a view keeps is one CSS value and
 * draws no row again (D-433). While the columns are wider than the frame (`data-pinned` on it), the box and Item stay at its left
 * edge, on the row's own surface, Item's edge firming once the rows are scrolled sideways.
 */
export const ROW_GRID: React.CSSProperties = { gridTemplateColumns: 'var(--cols)' };
/**
 * A line of one cell spanning the columns (a stage, a group, an add line, a refusal): as wide as the frame (`--list-frame`) and
 * held at its left edge, so its words stay in sight while the columns are scrolled sideways.
 */
export const SPANNING: React.CSSProperties = {
  position: 'sticky',
  left: 0,
  width: 'var(--list-frame)',
};
export const PINNED_BOX =
  '[[data-pinned]_&]:sticky [[data-pinned]_&]:left-0 [[data-pinned]_&]:z-raised [[data-pinned]_&]:bg-inherit';
export const PINNED_ITEM =
  '[[data-pinned]_&]:sticky [[data-pinned]_&]:left-9 [[data-pinned]_&]:z-raised [[data-pinned]_&]:bg-inherit [[data-pinned]_&]:border-r-hairline [[data-pinned]_&]:border-table-divider [[data-scrolled-x]_&]:border-edge-strong';

/**
 * A box that chooses rows — a row's, and the List head's that chooses every row shown — one look: 16 square, its press 32 over
 * the row's own padding (`.tmp/ui-rules.md`, Fitts: 32 on a desktop), the accent filled once anything it stands for is chosen;
 * it sinks a little under the press (`press-icon`) and its tick springs in (`mark-settle`, none under reduced motion).
 */
export const chooseBoxClasses = (filled: boolean): string =>
  cn(
    'press-icon relative inline-grid size-check place-items-center rounded-check border-check text-on-accent after:absolute after:-inset-2',
    filled ? 'border-check-fill bg-check-fill' : 'border-check-edge bg-table-surface',
  );

/**
 * On a phone the box's column costs a title's room (D-383), so it is drawn only while rows are chosen (`data-choosing` on the
 * list, set once a held row or Space chose one, D-415); at rest it stays out of the flow, unseen and untouched, for a screen
 * reader to reach.
 */
export const phoneChooseCellClasses =
  'max-phone:pointer-events-none max-phone:absolute max-phone:opacity-0 max-phone:[[data-choosing]_&]:pointer-events-auto max-phone:[[data-choosing]_&]:static max-phone:[[data-choosing]_&]:opacity-100';
