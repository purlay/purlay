/**
 * The assigned work's table: the column names, the windowed lines, and over them the chosen rows' bar, a row's menu, the
 * Blocked tooltip and the line a carried row would land on.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { BlockedTip } from '../parts/blocked-chip';
import { SHEET_HEIGHT } from '../parts/selection-bar';
import { TABLE_FRAME } from '../parts/table-frame';
import { viewRoomClasses } from '../parts/work-page';
import { AssignedLine, type LineView } from './my-work-assigned-line';
import { MyWorkColumns, type ChooseAll } from './my-work-columns';
import { DropLine } from './my-work-drag-marks';
import { keyOfLine, type Line, type LineHeights } from './my-work-lines';

export const AssignedTable = ({
  lines,
  view,
  heights,
  handle,
  listBox,
  chooseAll,
  probe,
  moveFrom,
  bar,
  menu,
}: {
  readonly lines: readonly Line[];
  readonly view: LineView;
  readonly heights: LineHeights;
  readonly handle: React.RefObject<WindowedRowsHandle | null>;
  readonly listBox: React.RefObject<HTMLDivElement | null>;
  readonly chooseAll: ChooseAll;
  /** The key column's hidden probe (`key-probe.tsx`). */
  readonly probe: React.ReactNode;
  readonly moveFrom: (key: string, at: number) => number | null;
  /** The chosen rows' bar, while any is chosen. */
  readonly bar: React.ReactNode;
  /** A row's context menu, while one is asked. */
  readonly menu: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { phone, chosen, drag } = view;
  const lineTop = drag?.target?.lineTop ?? null;
  return (
    <div className={viewRoomClasses}>
      <div
        className={cn(
          TABLE_FRAME,
          // As tall as its rows, never taller than the room left: a long list scrolls inside it, as the List's (D-449).
          'relative flex min-h-0 flex-col max-phone:-mx-4 max-phone:rounded-none max-phone:border-none',
        )}
        // On a phone the bar is a sheet over the page's foot: the list ends above it while it is up.
        style={phone && chosen.size > 0 ? { marginBottom: SHEET_HEIGHT } : undefined}
      >
        {/* Every row drawn, a guest's too: a guest chooses rows to place them (D-386). */}
        <MyWorkColumns choose={chooseAll} />
        <div
          ref={listBox}
          className={cn(
            'relative flex min-h-0 flex-col',
            drag !== null && 'cursor-grabbing select-none [&_[data-line]]:pointer-events-none',
          )}
        >
          {probe}
          <WindowedRows
            label={t('projects.mine.list')}
            rows={lines}
            rowHeight={heights.row}
            heightOf={heights.heightOf}
            flowWhenShort={phone}
            fit
            // The chosen rows' bar floats at the list's foot at a desk: the list keeps it a room under its rows.
            insetBottom={chosen.size > 0 && !phone ? heights.bar : 0}
            handle={handle}
            rowKey={keyOfLine}
            moveFrom={moveFrom}
            renderRow={(line, attributes) => (
              <AssignedLine line={line} attributes={attributes} view={view} />
            )}
          />
          {bar}
          {menu}
          <BlockedTip root={listBox} entryOf={view.blockedOf} />
          {lineTop === null ? null : <DropLine top={lineTop} />}
        </div>
      </div>
    </div>
  );
};
