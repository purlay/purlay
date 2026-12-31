/** Which row a line of the List is drawn as; and a carried row: its place among the rows, and its copy under the pointer. */
import { cssVar } from '@purlay/tokens';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { LiftedRow } from './lifted-row';
import type { ListDragState } from './list-drag';
import { GroupRow, StageRow } from './list-heading-rows';
import { ItemRow } from './list-item-row';
import type { ListRowParts, RowAttributes } from './list-row-parts';
import {
  AddRow,
  AddStageRow,
  EmptyRow,
  NoteRow,
  QuickAddRow,
  RefusalRow,
} from './list-spanning-rows';
import type { ProjectWork } from './project-views';
import { headingAt } from './sticky-group';
import type { Line } from './tree-lines';

/** The row left in its place while it is carried: faint, so the List keeps its shape (as the Board's card and My work's row). */
const LEFT_BEHIND = cssVar('opacity-carried');
/** The carried copy, as drawn: a little see-through, turned a little. */
const LIFTED_OPACITY = 0.96;
const LIFTED_TURN = 'rotate(-0.6deg)';

/** Where the carried row lands: a 2px line in the focus colour across the title column (addendum A4). */
const DropLine = (): React.JSX.Element => (
  <div
    aria-hidden="true"
    className="pointer-events-none absolute top-0 right-0 left-11 h-0-5 -translate-y-1/2 rounded-pill bg-focus-ring mark-forced"
  />
);

/** A plain function, not a component: the window draws fifty of these on every scroll. */
export const drawRow = (
  drawn: Line,
  attributes: RowAttributes,
  index: number,
  stopCell: string | null,
  parts: ListRowParts,
): React.JSX.Element => {
  // A carried row's place is that row, faint and inert, its branch folded, with the drop line on its top edge: kept by the
  // row's key, it becomes the row again on a drop. Not a row to assistive technology, and no tab stop.
  const place = drawn.kind === 'place';
  const line = place ? drawn.line : drawn;
  if (line.kind === 'group')
    return <GroupRow line={line} index={index} attributes={attributes} parts={parts} />;
  if (line.kind === 'note') return <NoteRow line={line} attributes={attributes} parts={parts} />;
  if (line.kind === 'refusal')
    return <RefusalRow line={line} attributes={attributes} parts={parts} />;
  if (line.kind === 'add-stage')
    return <AddStageRow line={line} attributes={attributes} parts={parts} />;
  if (line.kind === 'empty') return <EmptyRow line={line} attributes={attributes} parts={parts} />;
  if (line.kind === 'add')
    return line.depth === undefined ? (
      <AddRow line={line} attributes={attributes} parts={parts} />
    ) : (
      <QuickAddRow line={line} depth={line.depth} attributes={attributes} parts={parts} />
    );
  const placed: React.HTMLAttributes<HTMLElement> = place
    ? {
        'aria-rowindex': undefined,
        'aria-hidden': true,
        tabIndex: -1,
        inert: true,
        style: { ...attributes.style, opacity: LEFT_BEHIND },
      }
    : {};
  const dropLine = place ? <DropLine /> : null;
  if (line.kind === 'stage')
    return (
      <StageRow
        line={line}
        attributes={attributes}
        placed={placed}
        dropLine={dropLine}
        parts={parts}
      />
    );
  // Under a group's heading — every heading when grouped, the plan's loose items' too — an item sits a level below it; under a
  // stage it is a level below already.
  const heading = parts.shown[headingAt(parts.headings, index) ?? -1];
  const above = heading?.kind === 'group' ? heading.level : 0;
  return (
    <ItemRow
      line={line}
      attributes={attributes}
      placed={placed}
      dropLine={dropLine}
      level={line.level + above}
      stopCell={stopCell}
      parts={parts}
    />
  );
};

/** The carried row under the pointer: placed by the drag as the pointer moves, turned a little unless motion is reduced. */
export const DraggedCopy = ({
  state,
  lifted,
  reduced,
  item,
  work,
}: {
  readonly state: ListDragState;
  readonly lifted: React.RefObject<HTMLDivElement | null>;
  readonly reduced: boolean;
  readonly item: SnapshotItem | undefined;
  readonly work: ProjectWork;
}): React.JSX.Element | null =>
  item === undefined ? null : (
    <div
      ref={lifted}
      aria-hidden="true"
      className="pointer-events-none fixed top-0 left-0 z-popover"
      style={{
        width: state.width,
        opacity: LIFTED_OPACITY,
        transform: `translate(${String(state.left)}px, ${String(state.top)}px)`,
      }}
    >
      <div style={reduced ? {} : { transform: LIFTED_TURN }}>
        <LiftedRow item={item} itemKey={itemKeyOf(work.project.key, item.number)} work={work} />
      </div>
    </div>
  );
