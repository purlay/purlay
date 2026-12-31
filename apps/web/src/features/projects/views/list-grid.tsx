/** The List's grid in its frame: the head, the window of rows, the foot, the held heading, and the cues of columns past an edge. */
import { useMemo } from 'react';
import { cn } from '../../../ui/cn';
import { WindowedRows, type WindowedHead, type WindowedRowsProps } from '../../../ui/windowed-rows';
import { BlockedTip } from '../parts/blocked-chip';
import { ADD_FIELD } from './list-columns';
import { EdgeCues } from './list-edge-cues';
import { ListHeadRow } from './list-head';
import { treeStep } from './list-moves';
import type { ListRowParts } from './list-row-parts';
import { drawRow } from './list-rows';
import { heldLevels } from './sticky-group';
import { GroupCalcs, useGroupCalcs } from './group-calcs';
import { keyOfLine, type Line } from './tree-lines';
import { useCalcColumns } from './use-calc-columns';
import type { ListColumns } from './use-list-columns';

/** The lines a note puts under a row and takes away again: the rows in sight do not move for them. */
const isNoteOrRefusal = (line: Line): boolean => line.kind === 'note' || line.kind === 'refusal';

export const ListGrid = ({
  label,
  parts,
  columns: listColumns,
  listBox,
  indexOf,
  nested,
  foot,
  heldHeading,
}: {
  readonly label: string;
  readonly parts: ListRowParts;
  readonly columns: ListColumns;
  /** The frame's box: its rows, measured and dragged. */
  readonly listBox: React.RefObject<HTMLDivElement | null>;
  /** Where each item is drawn now. */
  readonly indexOf: React.RefObject<ReadonlyMap<string, number>>;
  /** Whether a phone's List holds a row that opens. */
  readonly nested: boolean;
  readonly foot: WindowedRowsProps<never>['foot'];
  /** The heading held under the head while its rows scroll (`use-held-heading.tsx`). */
  readonly heldHeading: (index: number) => React.ReactNode;
}): React.JSX.Element => {
  const { work, view, actions, phone, choice, shown, headings, heights, folds, drag } = parts;
  const { columns, cellColumns, layout } = listColumns;
  const pinnedWidth = layout?.pinned === true ? layout.pinnedWidth : null;
  // What each group's head says of the view's calculations (D-542); a phone draws no columns, so none.
  const calcColumns = useCalcColumns(columns, listColumns.fieldColumns, work.labels, view.calcs);
  const groupCalcs = useGroupCalcs(parts.list.groups, work.project, calcColumns);
  const heldAt = useMemo(
    () => heldLevels(shown, headings, heights),
    [shown, headings, heights.heading, heights.subheading],
  );
  // The box's head is drawn only where rows can be chosen and there is an item to choose.
  const boxDrawn = work.rights.edit && parts.list.lines.some((line) => line.kind === 'item');
  const listHead = (drawn: readonly string[]): WindowedHead => ({
    height: heights.head,
    landing: 'title',
    columns: [
      ...(boxDrawn ? drawn : drawn.filter((column) => column !== 'check')),
      ...(listColumns.addsField ? [ADD_FIELD] : []),
    ],
    render: (cell) => (
      <ListHeadRow
        drawn={drawn}
        boxDrawn={boxDrawn}
        cell={cell}
        view={view}
        actions={actions}
        columns={listColumns}
        choice={choice}
        listBox={listBox}
        labelled={work.labels.length > 0}
      />
    ),
  });
  return (
    <div
      ref={listBox}
      // Keeps its own pointer while a modal menu takes the page's, a sheet over it taking the presses (`index.css`, #2182).
      data-list-frame=""
      data-choosing={choice.choosing ? '' : undefined}
      // On a phone a tap is then the row's, on a status pill too (D-415, `row-parts.tsx`).
      data-tap-chooses={phone && choice.choosing ? '' : undefined}
      // Where some row of a phone's List opens, every row keeps a chevron's room before its title (`list-title-cell.tsx`, D-458).
      data-nested={nested ? '' : undefined}
      // The columns as one CSS value and the frame's width (D-433): a width changed is drawn by CSS, no row drawn again.
      data-pinned={pinnedWidth === null ? undefined : ''}
      style={
        layout === null
          ? undefined
          : {
              ['--cols' as string]: layout.template,
              ['--list-frame' as string]: `${String(listColumns.frame)}px`,
            }
      }
      className={cn(
        'relative flex min-h-0 flex-col',
        // While a row is carried the rows under it do not answer the pointer: no hover, no quick actions under the copy.
        drag.state !== null && 'cursor-grabbing select-none *:pointer-events-none',
      )}
    >
      <BlockedTip root={listBox} entryOf={(itemId) => work.blockedBy.get(itemId)} />
      <GroupCalcs value={groupCalcs}>
        <WindowedRows
          // A tree grid in every grouping: a group's head is a row whose items sit a level under it (D-429).
          role="treegrid"
          label={label}
          multiselectable={work.rights.edit ? true : undefined}
          colCount={parts.span}
          minWidth={layout?.width}
          pinnedWidth={pinnedWidth ?? undefined}
          {...(columns === null ? {} : { head: listHead(columns) })}
          // Over the rows' foot, the bar of the chosen rows: a row the keys reach stays clear of it.
          insetBottom={choice.choosing && !phone ? heights.bulkBar : 0}
          foot={foot}
          stuck={
            columns === null
              ? undefined
              : {
                  levels: heldAt,
                  render: heldHeading,
                }
          }
          rows={shown}
          rowHeight={heights.rowHeight}
          heightOf={heights.heightOf}
          flowWhenShort={phone}
          fit
          handle={parts.handle}
          rowKey={keyOfLine}
          isAside={isNoteOrRefusal}
          // An item's row has cells to walk at a desk; a heading, an add line and a carried row's place have none.
          cellsOf={(drawn) => (drawn.kind === 'item' ? cellColumns : null)}
          moveFrom={(key, at) => {
            const { to, turn } = treeStep(key, at, {
              lines: shown,
              headings,
              grouped: view.grouping !== null,
              hasCells: cellColumns !== null,
              index: indexOf.current,
            });
            if (turn?.line.kind === 'group') folds.toggleGroup(turn.line, turn.open);
            else if (turn !== undefined) folds.open(turn.line, turn.open);
            return to;
          }}
          renderRow={(drawn, attributes, index, stopCell) =>
            drawRow(drawn, attributes, index, stopCell, parts)
          }
        />
      </GroupCalcs>
      {layout === null ? null : <EdgeCues pinnedWidth={pinnedWidth} />}
    </div>
  );
};
