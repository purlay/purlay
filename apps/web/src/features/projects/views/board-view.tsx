/**
 * A project's Board (design §6.17, §6.25; D-366), as the approved design draws it (2026-11-30): a column per status in the
 * project's order, 240–320px wide, headed by the status's pill, its count, its late cards and its estimate, its cards by due date; a stage is the List's
 * grouping and has no card here. A card moves to another status by dragging it (it lifts under the pointer, straight and flat,
 * its place stays faint, a dashed place opens where it would land, it settles there on the spring), by its menu, or from the keyboard: the
 * arrows walk the cards, a number key moves the focused card to that column, Enter opens it. A refused move slides back
 * and says why. A column of thousands is drawn in windows. On a phone the columns are 280px and snap as they scroll.
 *
 * Its parts stand in files of their own (#2333), put together in `use-board.ts`:
 * - **what stands where**: `use-board-columns.ts` (the columns and the cards in each), `use-card-look.ts` (what a card says);
 * - **the drag**: `use-board-drag.ts` (the gesture, over the places of `board-place.ts`), `use-board-moves.ts` (what a drop does);
 * - **the focus**: `use-board-focus.ts` (the card the person is at), `use-card-events.ts` (its keys and presses),
 *   `use-board-handle.ts` (what the screen around asks);
 * - **the drawing**: `board-columns-row.tsx`, `board-column.tsx`, `board-card-slot.tsx`, `board-lift-layer.tsx`.
 */
import { useCallback, useMemo, useRef } from 'react';
import type { SnapshotItem } from '@purlay/types';
import { cn } from '../../../ui/cn';
import { SCROLLS_ROWS } from '../../../ui/rows-clear';
import { BlockedTip } from '../parts/blocked-chip';
import { SHEET_HEIGHT } from '../parts/selection-bar';
import { BandsRow } from './board-bands-row';
import { CardSlot } from './board-card-slot';
import { ColumnsRow } from './board-columns-row';
import { BoardContextMenu } from './board-context-menu';
import { LiftLayer } from './board-lift-layer';
import { BulkBar } from './bulk-bar';
import { useColumnChange } from './column-change';
import type { SetPlace } from './group-lines';
import type { ProjectViewProps } from './project-views';
import { useBoard } from './use-board';

const BoardView = ({ work, view, actions, label }: ProjectViewProps): React.JSX.Element => {
  const board = useBoard({ work, view, actions });
  const { columns, bands, menu, chosen, lanesChange, dragging, cards, inputs, settlingId, phone } =
    board;
  const { choice } = chosen;
  const { drag } = dragging;
  const { focus, look } = cards;
  const changeColumn = useColumnChange(work);
  const latestCards = useRef(cards);
  const onHeadKey = useCallback((fold: string, event: React.KeyboardEvent<HTMLElement>) => {
    latestCards.current.focus.headKey(fold, event);
  }, []);
  latestCards.current = cards;
  const renderCard = (card: SnapshotItem, fixed: boolean, place?: SetPlace): React.ReactNode => (
    <CardSlot
      key={card.id}
      card={card}
      fixed={fixed}
      {...place}
      latest={latestCards}
      inputs={inputs}
      live={focus.at(card.id)}
      picked={choice.selected.has(card.id)}
      carried={dragging.carries(card.id)}
      stop={card.id === focus.tabStop}
      menuFor={menu.target?.open === true && menu.target.subject.itemId === card.id}
      renaming={card.id === board.renamingId}
      settles={card.id === settlingId && drag === null}
    />
  );
  const latestRender = useRef(renderCard);
  latestRender.current = renderCard;
  const menuFor = menu.target?.open === true ? menu.target.subject.itemId : null;
  const carriedId = drag?.itemId ?? null;
  const carriedList = drag?.carried ?? null;
  // Another function only where a card's own state may be another: a band none of it reaches is not drawn again, nor is any for a
  // move of the pointer that carries one.
  const renderInBand = useMemo(
    () =>
      (card: SnapshotItem, place: SetPlace): React.ReactNode =>
        latestRender.current(card, false, place),
    // What `renderCard` reads of a card's own state.
    [
      inputs,
      focus.here,
      focus.tabStop,
      choice.selected,
      carriedId,
      carriedList,
      menuFor,
      board.renamingId,
      settlingId,
    ],
  );
  // Drawn wherever the Board is scrolled to: what has the focus, what Tab stops at, what is carried, and what is on its way to its
  // place.
  const { focused, tabStop, wanted } = focus;
  const kept = useMemo(
    () =>
      new Set(
        [focused, tabStop, wanted, carriedId, menuFor, board.renamingId, settlingId].filter(
          (itemId) => itemId !== null,
        ),
      ),
    [focused, tabStop, wanted, carriedId, menuFor, board.renamingId, settlingId],
  );
  // By status, a column with a limit draws a meter's line under its head, and so every head holds one (D-396).
  const wipRow =
    columns.grouping.kind === 'status' &&
    work.project.statuses.some((status) => status.wipLimit !== null);
  return (
    <>
      <div
        ref={cards.elements.board}
        {...SCROLLS_ROWS}
        role="region"
        aria-label={label}
        data-board-dragging={drag === null ? undefined : ''}
        // On a phone the bar is a sheet over the page's foot: the board ends above it while it is up.
        style={phone && choice.choosing ? { marginBottom: SHEET_HEIGHT } : undefined}
        className={cn(
          // The board clips sideways, so it gives a collapsed column's strip and a button at its edge 8px of room, cancelled by a
          // margin so nothing moves: a column's well starts where the page's text does (D-418). On a phone it snaps the columns that
          // far in (UX §7).
          'relative -mx-2 -mt-0-5 flex min-h-board-min items-start overflow-x-auto px-2 pt-0-5 pb-4 max-phone:-mr-4 max-phone:scroll-pl-2 max-phone:snap-x max-phone:snap-mandatory max-phone:pr-4 max-phone:data-board-dragging:snap-none',
          drag !== null && 'cursor-grabbing select-none',
        )}
      >
        <BlockedTip root={cards.elements.board} entryOf={(itemId) => work.blockedBy.get(itemId)} />
        <BoardContextMenu menu={menu} board={cards.menu} look={look} changes={chosen.changes} />
        {/* With no card there is nothing to cut across: the columns stand as on any Board, and take the first one. */}
        {bands !== null && bands.bands.length > 0 ? (
          <BandsRow
            work={work}
            actions={actions}
            columns={columns}
            bands={bands}
            elements={cards.elements}
            lanesChange={lanesChange}
            hides={actions.lanesBy !== undefined}
            phone={phone}
            density={inputs.density}
            hidden={view.hidden}
            drag={drag}
            holdsValues={look.holdsValues}
            wipRow={wipRow}
            change={changeColumn}
            onFold={board.fold}
            renderCard={renderInBand}
            kept={kept}
            order={view.sort}
            stop={focus.headStop}
            onHeadKey={onHeadKey}
            onHeadFocus={focus.setHead}
          />
        ) : (
          <ColumnsRow
            work={work}
            change={changeColumn}
            columns={columns}
            elements={cards.elements}
            lanesChange={lanesChange}
            hides={actions.lanesBy !== undefined}
            onFold={board.fold}
            drag={drag}
            renderCard={renderCard}
            density={inputs.density}
            wipRow={wipRow}
            holdsValues={look.holdsValues}
          />
        )}
        <LiftLayer
          drag={drag}
          work={work}
          look={look}
          density={inputs.density}
          reduced={inputs.reduced}
          staysIn={board.staysIn}
        />
      </div>
      {/* Outside the board's sideways scroller, so it stands at the foot of the view however far the columns are scrolled. */}
      {chosen.keys.picker}
      {choice.choosing ? (
        <BulkBar
          work={work}
          actions={actions}
          selected={choice.selected}
          chosen={chosen.changes}
          sort={view.sort}
          onClear={() => {
            chosen.clear(focus.focused);
          }}
          beside={view.openId !== null}
        />
      ) : null}
    </>
  );
};

export default BoardView;
