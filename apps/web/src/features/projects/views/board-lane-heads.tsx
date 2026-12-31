/** The columns' heads over a Board of bands (D-542): once, held at the top of its scroller, each folded where its column is. */
import { useMemo, useState } from 'react';
import type { SnapshotItem, WorkItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { AddCard, addedTo } from './board-add-card';
import { useWip } from './board-column';
import { ColumnCount, ColumnHead, ColumnMark, laneHue } from './board-column-head';
import { keptUnder, type BoardElements } from './board-elements';
import { laneTakesCards, type BoardLane } from './board-lanes';
import type { ColumnChange } from './column-change';
import { COLUMN_WIDTH } from './column-hues';
import { columnSummary } from './column-summary';
import { livelyIconClasses } from './lively-icon';
import type { ProjectWork } from './project-views';
import type { BoardColumns } from './use-board-columns';
import type { LanesChange } from './use-lanes-change';

interface HeadProps {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
  readonly cards: readonly SnapshotItem[];
  readonly collapsed: boolean;
  readonly change: (statusId: string, change: ColumnChange) => void;
  readonly onCollapsed: (collapsed: boolean) => void;
  readonly onHide?: () => void;
  readonly hideRefused?: string;
  readonly element: (element: HTMLElement | null) => void;
  readonly wipRow: boolean;
  readonly onMade: (item: WorkItem) => Promise<void>;
}

/** A column's head over every band, or folded, its count and mark, which open it again. */
const LaneHead = ({
  work,
  lane,
  cards,
  collapsed,
  change,
  onCollapsed,
  onHide,
  hideRefused,
  element,
  wipRow,
  onMade,
}: HeadProps): React.JSX.Element => {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const summary = useMemo(() => columnSummary(cards, work.today), [cards, work.today]);
  const wip = useWip(work, lane);
  const hue = laneHue(work, lane);
  if (collapsed)
    return (
      <button
        type="button"
        ref={element}
        data-board-column={lane.id}
        data-board-strip=""
        title={lane.name}
        aria-label={t('projects.board.expandColumn', { status: lane.name, count: cards.length })}
        onClick={() => {
          onCollapsed(false);
        }}
        className="flex w-11 shrink-0 cursor-pointer flex-col items-center gap-1 rounded-2 py-1 text-ink transition-colors duration-hover ease-standard hover:bg-button-hover max-phone:snap-start"
      >
        <ColumnMark work={work} lane={lane} />
        <ColumnCount hue={hue} count={cards.length} wip={wip} />
      </button>
    );
  const adds = work.rights.edit && laneTakesCards(lane);
  return (
    <section
      ref={element}
      aria-label={t('projects.board.column', { status: lane.name, count: cards.length })}
      data-board-column={lane.id}
      className={cn('px-2 max-phone:snap-start', COLUMN_WIDTH)}
    >
      <ColumnHead
        work={work}
        lane={lane}
        hue={hue}
        summary={summary}
        adds={adds}
        onAdd={() => {
          setAdding(true);
        }}
        onCollapse={() => {
          onCollapsed(true);
        }}
        {...(onHide === undefined ? {} : { onHide })}
        {...(hideRefused === undefined ? {} : { hideRefused })}
        lively={livelyIconClasses}
        change={change}
        wip={wip}
        wipRow={wipRow}
      />
      {!adding ? null : (
        <AddCard
          work={work}
          takes={addedTo(lane)}
          onMade={onMade}
          onDone={() => {
            setAdding(false);
          }}
        />
      )}
    </section>
  );
};

export const LaneHeads = ({
  ref,
  work,
  columns: { lanes, cardsIn, collapsed },
  elements,
  lanesChange,
  hides,
  wipRow,
  change,
  onFold,
  onMade,
}: {
  readonly ref: React.Ref<HTMLDivElement>;
  readonly work: ProjectWork;
  readonly columns: Pick<BoardColumns, 'lanes' | 'cardsIn' | 'collapsed'>;
  readonly elements: BoardElements;
  readonly lanesChange: LanesChange;
  readonly hides: boolean;
  readonly wipRow: boolean;
  readonly change: (statusId: string, change: ColumnChange) => void;
  readonly onFold: (laneId: string, to: boolean) => void;
  readonly onMade: (item: WorkItem) => Promise<void>;
}): React.JSX.Element => {
  const { hideRefused } = lanesChange;
  return (
    <div
      ref={ref}
      data-board-heads=""
      className="sticky top-0 z-sticky flex gap-3 bg-table-page pt-2"
    >
      {lanes.map((lane) => (
        <LaneHead
          key={lane.id}
          work={work}
          lane={lane}
          cards={cardsIn(lane.id)}
          collapsed={collapsed.has(lane.id)}
          change={change}
          onCollapsed={(to) => {
            onFold(lane.id, to);
          }}
          element={keptUnder(elements.columns, lane.id)}
          wipRow={wipRow}
          onMade={onMade}
          {...(hides
            ? {
                onHide: (): void => {
                  lanesChange.hide(lane);
                },
                ...(hideRefused === undefined ? {} : { hideRefused }),
              }
            : {})}
        />
      ))}
    </div>
  );
};
