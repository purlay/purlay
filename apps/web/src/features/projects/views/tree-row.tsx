/** What an item's row of the List shows (`list-item-row.tsx`): its cells, drawn again only when its own state changes. */
import { memo } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { movementClass } from '../../../ui/motion';
import { useSnapshotRow } from '../project-store';
import { drawCell } from './list-cells';
import { doneAmong, rowCellOf, type RowBodyProps } from './row-cell';
import { ROW_GRID } from './row-look';

/** A phone's row is the box and the title's cell, whose line under the title holds the status and the fields (D-458). */
const PHONE_COLUMNS: readonly string[] = ['check', 'title'];

/**
 * Whether the items under a row draw it the same: as many, as many of them done. A child's title or date saved leaves its
 * parent's row as drawn (D-448).
 */
export const sameUnder = (a: readonly SnapshotItem[], b: readonly SnapshotItem[]): boolean =>
  a === b || (a.length === b.length && doneAmong(a) === doneAmong(b));

/** The same row, whatever new line object a change of another item made for it. */
const sameRow = (a: RowBodyProps, b: RowBodyProps): boolean =>
  a.line.item === b.line.item &&
  a.line.level === b.line.level &&
  a.line.depth === b.line.depth &&
  a.line.inset === b.line.inset &&
  a.line.last === b.line.last &&
  a.line.hasChildren === b.line.hasChildren &&
  a.line.expanded === b.line.expanded &&
  a.line.overdueBelow === b.line.overdueBelow &&
  sameUnder(a.under, b.under) &&
  a.noted === b.noted &&
  a.movingBack === b.movingBack &&
  a.opened === b.opened &&
  a.isChosen === b.isChosen &&
  a.stop === b.stop &&
  a.stopCell === b.stopCell &&
  a.editing === b.editing &&
  a.blockedCount === b.blockedCount &&
  a.firstBlocker === b.firstBlocker &&
  a.blocksCount === b.blocksCount &&
  a.ctx === b.ctx;

/**
 * A row's cells (memoised): drawn again when its own item, line, note, choice or opening changes, or what every row shares,
 * never because the list scrolled or another item changed (D-366 performance gate: a status change at 5 000 items).
 */
export const RowBody = memo(function RowBody(row: RowBodyProps): React.JSX.Element {
  const words = useI18n();
  const { line, movingBack, opened, isChosen, ctx } = row;
  const { work, actions, reduced, inner, columns } = ctx;
  // The row's own item as the held snapshot has it now: a change of it is drawn here in the change's own task (D-369).
  const item = useSnapshotRow(ctx.workspaceId, work.project.id, line.item);
  const cell = rowCellOf(row, item, words);
  return (
    <div
      ref={(element) => {
        if (element === null) inner.current.delete(item.id);
        else inner.current.set(item.id, element);
      }}
      onAnimationEnd={() => {
        if (movingBack) actions.movedBack(item.id);
      }}
      // It draws the row's keyboard ring over its own cells (`index.css`, #1944).
      data-row-box=""
      style={columns === null ? undefined : ROW_GRID}
      className={cn(
        // Its tint layer, under its words: a new row's highlight plays on it (`use-row-motion.ts`, addendum Q8).
        'relative isolate h-full items-center border-b-hairline border-table-divider text-row transition-colors duration-hover ease-standard after:pointer-events-none after:absolute after:inset-0 after:-z-10 after:bg-table-selected after:opacity-0 max-phone:items-start max-phone:py-2',
        columns === null ? 'flex' : 'grid',
        // Its fill is `--row-fill` (`index.css`), which its quick actions' fade ends in.
        opened
          ? 'row-fill-selected shadow-open-row hover:row-fill-selected-hover'
          : isChosen
            ? 'row-fill-selected hover:row-fill-selected-hover'
            : // Its own surface at rest, which the pinned box and Item take up (`bg-inherit`) over what scrolls under them.
              'row-fill-surface hover:row-fill-hover group-data-menu-for:row-fill-hover',
        movingBack && movementClass('move-back', reduced),
      )}
    >
      {(columns ?? PHONE_COLUMNS).map((column) => drawCell(column, cell))}
    </div>
  );
}, sameRow);
