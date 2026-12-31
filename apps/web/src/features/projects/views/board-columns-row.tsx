/**
 * The row of columns, at least the board's height and as tall as its fullest column, which every well stretches to: the wells
 * end on one line however far the board scrolls (D-418). The scroller cannot stretch them itself, its height being the view's,
 * not its content's. 12 between columns in every density (Board design v1, D-394).
 */
import { Column, type ColumnProps } from './board-column';
import { keptUnder, type BoardElements } from './board-elements';
import { HiddenLanes, NoLanes } from './board-hidden-lanes';
import type { BoardColumns } from './use-board-columns';
import type { LanesChange } from './use-lanes-change';

export const ColumnsRow = ({
  columns: { lanes, cardsIn, collapsed },
  elements,
  lanesChange,
  hides,
  onFold,
  ...shared
}: Pick<
  ColumnProps,
  'work' | 'change' | 'drag' | 'renderCard' | 'density' | 'wipRow' | 'holdsValues'
> & {
  readonly columns: BoardColumns;
  readonly elements: BoardElements;
  readonly lanesChange: LanesChange;
  /** Whether the view can leave a column out. */
  readonly hides: boolean;
  readonly onFold: (laneId: string, to: boolean) => void;
}): React.JSX.Element => (
  <div data-board-row="" className="flex min-h-full flex-1 shrink-0 items-stretch gap-3">
    {lanes.length === 0 ? (
      <NoLanes
        ref={lanesChange.noLanes}
        onlyEmpty={lanesChange.hidden.length === 0}
        onShowAll={lanesChange.showEverything}
      />
    ) : null}
    {lanes.map((lane) => (
      <Column
        key={lane.id}
        {...shared}
        lane={lane}
        cards={cardsIn(lane.id)}
        element={keptUnder(elements.columns, lane.id)}
        handle={keptUnder(elements.windows, lane.id)}
        collapsed={collapsed.has(lane.id)}
        onCollapsed={(to) => {
          onFold(lane.id, to);
        }}
        {...(hides
          ? {
              onHide: (): void => {
                lanesChange.hide(lane);
              },
              ...(lanesChange.hideRefused === undefined
                ? {}
                : { hideRefused: lanesChange.hideRefused }),
            }
          : {})}
      />
    ))}
    {/* The way back to the columns the view hides by key, at the row's end (D-464). It changes only with them, so a
        pickup or a drop adds nothing here (D-369). */}
    {lanesChange.hidden.length === 0 || lanes.length === 0 ? null : (
      <HiddenLanes
        ref={lanesChange.control}
        work={shared.work}
        lanes={lanesChange.hidden}
        onShow={(lane) => {
          lanesChange.asked.current = (): void => {
            lanesChange.show(lane);
          };
        }}
        onShowAll={() => {
          lanesChange.asked.current = lanesChange.showHidden;
        }}
        onCloseAutoFocus={lanesChange.onMenuClosed}
      />
    )}
  </div>
);
