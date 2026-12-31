/**
 * A column is a well (D-418): its head with the status's pill (`board-column-head.tsx`), then its cards raised white on it.
 * The board's row stretches every well to its fullest column, and to the board's height at least, so the columns read as
 * lanes ending on one line; folded, a strip in the same well.
 */
import { useMemo, useState } from 'react';
import type { SavedViewDensity, SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { cn } from '../../../ui/cn';
import { WINDOW_ALL_BELOW, WindowedRows, type WindowedRowsHandle } from '../../../ui/windowed-rows';
import { pillLook } from '../parts/pill';
import { WorkGlyph } from '../parts/work-glyph';
import { isContainer } from '../project-work';
import { AddCard } from './board-add-card';
import { ColumnCount, ColumnHead, ColumnMark, laneHue } from './board-column-head';
import { laneTakesCards, type BoardLane } from './board-lanes';
import { useCardHeights } from './card-heights';
import type { ColumnChange } from './column-change';
import { COLUMN_DROP_RING, COLUMN_GROUND, COLUMN_HUE, COLUMN_WELL } from './column-hues';
import { columnSummary } from './column-summary';
import { livelyIconClasses } from './lively-icon';
import type { ProjectWork } from './project-views';
import type { BoardDrag } from './use-board-drag';
import { wipCards, wipState, type WipState } from './wip-meter';

/** The gap under a card, in a list and in a windowed row alike: 4 compact, 8 otherwise (Board design v1). */
const CARD_GAP: Readonly<
  Record<SavedViewDensity, { readonly list: string; readonly row: string }>
> = {
  compact: { list: 'gap-1', row: 'pb-1' },
  comfortable: { list: 'gap-2', row: 'pb-2' },
  spacious: { list: 'gap-2', row: 'pb-2' },
};

interface CardsProps {
  readonly cards: readonly SnapshotItem[];
  readonly renderCard: (card: SnapshotItem, fixed: boolean) => React.ReactNode;
  /** The view's density: each card's air and its windowed row (D-394). */
  readonly density: SavedViewDensity;
  readonly handle: (element: WindowedRowsHandle | null) => void;
  /** Whether a card draws the line of the project's fields (F7), which its windowed row holds then. */
  readonly holdsValues: (card: SnapshotItem) => boolean;
}

export interface ColumnProps extends CardsProps {
  readonly work: ProjectWork;
  /** Renames a status or gives it another tone, from its column's menu. */
  readonly change: (statusId: string, change: ColumnChange) => void;
  readonly lane: BoardLane;
  readonly drag: BoardDrag | null;
  /** Folded to a strip of its name and count (addendum Q5). */
  readonly collapsed: boolean;
  readonly onCollapsed: (collapsed: boolean) => void;
  /** Hides the column in the view, from its menu (D-464); `hideRefused`, why it cannot be now. */
  readonly onHide?: () => void;
  readonly hideRefused?: string;
  /**
   * The column's outer element, a section or its strip: what slides when a column folds, what takes the focus, and where a
   * carried card lands, its padding too.
   */
  readonly element: (element: HTMLElement | null) => void;
  /** Whether some column of the Board has a work-in-progress limit, so every head holds the meter's line (D-396). */
  readonly wipRow: boolean;
}

/** Its status's cards against its limit as the server counts them: every card of the status, the filter's hidden ones too. */
const useWip = (work: ProjectWork, lane: BoardLane): WipState | null => {
  const all = work.allItems ?? work.items;
  return useMemo(
    () =>
      lane.kind !== 'status'
        ? null
        : wipState(
            wipCards(all, lane.status.id, (item) => isContainer(work.project, item)),
            lane.status.wipLimit,
            lane.status.wipMode,
          ),
    [lane, all, work.project],
  );
};

/**
 * A 44px strip in the column's well: its count, then the status's pill on its side (D-418); a click or Enter opens the
 * column again. A card dropped on it moves to its status, as on the column. Its ring is drawn inside it: the board's
 * scroller clips its edges.
 */
const ColumnStrip = ({
  work,
  lane,
  count,
  wip,
  over,
  element,
  onOpen,
}: {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
  readonly count: number;
  readonly wip: WipState | null;
  /** A card is carried over it. */
  readonly over: boolean;
  readonly element: ColumnProps['element'];
  readonly onOpen: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const hue = laneHue(work, lane);
  return (
    <button
      type="button"
      ref={element}
      data-board-column={lane.id}
      data-board-strip=""
      aria-label={t('projects.board.expandColumn', { status: lane.name, count })}
      onClick={onOpen}
      className={cn(
        'relative flex w-11 shrink-0 cursor-pointer flex-col items-center gap-2 self-stretch py-3 text-ink transition-colors duration-hover ease-standard max-phone:snap-start',
        COLUMN_WELL,
        // Under the pointer it turns the buttons' hover grey; a card carried over it, the hue's tint in a ring.
        over
          ? cn(COLUMN_HUE[hue].drop, COLUMN_DROP_RING)
          : cn(COLUMN_GROUND, 'hover:bg-button-hover'),
      )}
    >
      <ColumnCount hue={hue} count={count} wip={wip} />
      <span className={pillLook(hue, 'side')}>
        <ColumnMark work={work} lane={lane} />
        <span className="whitespace-nowrap">{lane.name}</span>
      </span>
    </button>
  );
};

/** A column's cards: a list, a dashed place open where the carried one would land, or a window of a column of thousands. */
const ColumnCards = ({
  label,
  cards,
  carriedOver,
  renderCard,
  density,
  handle,
  holdsValues,
}: CardsProps & {
  readonly label: string;
  /** The card carried over the column from another; null while none is. */
  readonly carriedOver: BoardDrag | null;
}): React.JSX.Element => {
  // A windowed row is the card and the gap under it, so the density's air is the same as in a column that is not windowed.
  const { rowHeight, heightOf } = useCardHeights(density, holdsValues);
  if (cards.length >= WINDOW_ALL_BELOW)
    return (
      <div className="h-board-window">
        <WindowedRows
          label={label}
          rows={cards}
          rowHeight={rowHeight}
          heightOf={heightOf}
          handle={handle}
          rowKey={(card) => card.id}
          renderRow={(card, attributes) => (
            <div
              {...attributes}
              role="row"
              className={cn(attributes.className, CARD_GAP[density].row)}
            >
              {renderCard(card, true)}
            </div>
          )}
        />
      </div>
    );
  const placeholder =
    carriedOver === null ? null : (
      <div
        key="placeholder"
        aria-hidden="true"
        style={{ height: carriedOver.height }}
        className="shrink-0 rounded-2 border-check border-dashed border-drop-edge bg-accent-soft"
      />
    );
  return (
    // 8 between cards, 4 when compact (Board design v1).
    <div role="list" aria-label={label} className={cn('flex flex-col', CARD_GAP[density].list)}>
      {/* One flat list, each card keyed by its item: nested by place, a card was drawn anew as the cards above it left
          (a bulk delete, a carry), and the focus on it fell to the page. */}
      {cards.flatMap((card, index) => [
        carriedOver?.at === index ? placeholder : null,
        renderCard(card, false),
      ])}
      {carriedOver !== null && carriedOver.at >= cards.length ? placeholder : null}
    </div>
  );
};

/**
 * An empty column says so in a place a card would take, its status's glyph over the words, and how it fills to whoever may add
 * (D-418).
 */
const EmptyColumn = ({
  work,
  lane,
  adds,
}: {
  readonly work: ProjectWork;
  readonly lane: BoardLane;
  readonly adds: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div
      data-board-empty=""
      className="flex flex-col items-center gap-1 rounded-2 border-hairline border-dashed border-edge-container px-3 py-6 text-center text-control text-ink-secondary"
    >
      <span aria-hidden="true" className="mb-1 inline-flex text-ink-tertiary">
        <ColumnMark work={work} lane={lane} />
      </span>
      {t('projects.board.emptyColumn', { status: lane.name })}
      {!adds ? null : (
        <span className="text-fine-loose text-ink-tertiary">{t('projects.board.emptyHint')}</span>
      )}
    </div>
  );
};

export const Column = ({
  work,
  change,
  lane,
  cards,
  drag,
  collapsed,
  onCollapsed,
  onHide,
  hideRefused,
  element,
  wipRow,
  ...drawing
}: ColumnProps): React.JSX.Element => {
  const { t } = useI18n();
  // Where the quick add stands: at the top from the head's Add item, at the foot from the column's own (Board design v1).
  const [adding, setAdding] = useState<'top' | 'bottom' | null>(null);
  // Counted once per change of the column's cards, not on every move of a dragged card's pointer.
  const summary = useMemo(() => columnSummary(cards, work.today), [cards, work.today]);
  const wip = useWip(work, lane);
  const carriedOver = drag?.over === lane.id && drag.from !== lane.id ? drag : null;
  const over = carriedOver !== null;
  if (collapsed)
    return (
      <ColumnStrip
        work={work}
        lane={lane}
        count={cards.length}
        wip={wip}
        over={over}
        element={element}
        onOpen={() => {
          onCollapsed(false);
        }}
      />
    );
  // Someone no longer in the workspace takes no new work: their column has no Add, and a card dropped on it goes back.
  const adds = work.rights.edit && laneTakesCards(lane);
  const hue = laneHue(work, lane);
  const label = t('projects.board.column', { status: lane.name, count: cards.length });
  const addLine = (
    <AddCard
      work={work}
      lane={lane}
      onDone={() => {
        setAdding(null);
      }}
    />
  );
  return (
    <section
      ref={element}
      aria-label={label}
      data-board-column={lane.id}
      className={cn(
        'flex max-w-board-column-max min-w-board-column flex-1 shrink-0 flex-col p-2 transition-colors duration-hover ease-standard max-phone:w-board-column-narrow max-phone:max-w-none max-phone:min-w-0 max-phone:flex-none max-phone:snap-start',
        COLUMN_WELL,
        // The hue's tint appears only on the column a card is carried over (D-402), the whole well in its ring.
        over ? cn(COLUMN_HUE[hue].drop, COLUMN_DROP_RING) : COLUMN_GROUND,
      )}
    >
      <ColumnHead
        work={work}
        lane={lane}
        hue={hue}
        summary={summary}
        adds={adds}
        onAdd={() => {
          setAdding('top');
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
      <div data-board-body="" className="flex min-h-30 flex-1 flex-col gap-2">
        {adds && adding === 'top' ? addLine : null}
        <ColumnCards label={label} cards={cards} carriedOver={carriedOver} {...drawing} />
        {cards.length > 0 || over || adding !== null ? null : (
          <EmptyColumn work={work} lane={lane} adds={adds} />
        )}
        {!adds ? null : adding === 'bottom' ? (
          addLine
        ) : (
          <button
            type="button"
            onClick={() => {
              setAdding('bottom');
            }}
            className={cn(
              'flex h-9 w-full items-center gap-1 rounded-2 px-2 text-control font-normal text-ink-secondary transition-colors duration-hover ease-standard hover:bg-tint-hover hover:text-ink max-phone:h-11',
              livelyIconClasses,
            )}
          >
            <WorkGlyph name="plus" />
            {t('projects.board.addItem')}
          </button>
        )}
      </div>
    </section>
  );
};
