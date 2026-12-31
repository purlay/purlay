/** The card carried over the Board, drawn under the pointer. */
import { useCallback } from 'react';
import type { SavedViewDensity, SnapshotItem } from '@purlay/types';
import { layoutMotion } from '../../../ui/flip';
import { blockedProps } from '../blocking';
import { BoardCard } from '../parts/board-card';
import { WorkGlyph } from '../parts/work-glyph';
import { CarriedStack } from './board-choice';
import type { ProjectWork } from './project-views';
import type { BoardDrag } from './use-board-drag';
import type { CardLook } from './use-card-look';

/**
 * The lifted card: a little larger, raised on its lift shadow, and never turned, so it travels straight and flat under the pointer
 * (the owner, 2026-12-08; the approved design's 1.6° turn is gone).
 */
const LIFT = 'scale(1.02)';

const LiftedCard = ({
  drag,
  card,
  work,
  look,
  density,
  reduced,
  cantGo,
}: {
  readonly drag: BoardDrag;
  readonly card: SnapshotItem;
  readonly work: ProjectWork;
  readonly look: CardLook;
  readonly density: SavedViewDensity;
  readonly reduced: boolean;
  /** Why it can't be let go where the pointer is, on a Board cut across (D-542). */
  readonly cantGo: string | null;
}): React.JSX.Element => {
  // Picked up, the carried card grows to its lift on the layout spring from the size it was, rather than jumping to it: once, as
  // it is drawn, the ref being the same function on every move of the pointer.
  const liftIn = useCallback(
    (element: HTMLDivElement | null): void => {
      if (element === null || reduced) return;
      const motion = layoutMotion(reduced);
      element.animate([{ transform: 'scale(1)' }, { transform: LIFT }], {
        duration: motion.duration,
        easing: motion.easing,
      });
    },
    [reduced],
  );
  return (
    <div
      aria-hidden="true"
      data-lifted-card=""
      className="pointer-events-none fixed top-0 left-0 z-popover"
      style={{
        width: drag.width,
        transform: `translate(${String(drag.x - drag.dx)}px, ${String(drag.y - drag.dy)}px)`,
      }}
    >
      <div ref={liftIn} style={reduced ? undefined : { transform: LIFT }}>
        {drag.carried === null ? null : <CarriedStack count={drag.carried.length} />}
        <BoardCard
          item={card}
          facts={look.factsOf(card)}
          today={work.today}
          density={density}
          toolbar={null}
          {...blockedProps(work, card.id)}
          {...look.edgeOf(card)}
          lifted
          className="cursor-grabbing border-edge-strong"
        />
      </div>
      {cantGo === null ? null : (
        <p
          data-cant-go=""
          className="mt-3 flex w-fit max-w-full items-start gap-1 rounded-2 border-hairline border-edge-strong bg-table-surface px-2 py-1 text-fine-loose text-ink"
        >
          <span className="inline-flex h-lh shrink-0 items-center text-pill-red-ink">
            <WorkGlyph name="ban" size="xs" />
          </span>
          <span className="min-w-0 break-words">{cantGo}</span>
        </p>
      )}
    </div>
  );
};

/**
 * The carried card's layer, there whether or not a card is carried, so a pickup or a drop adds nothing beside the row of
 * columns: the row stopping and starting to be the board's last child had the style of every card on the board worked
 * out again (D-369). It draws no box of its own.
 */
export const LiftLayer = ({
  drag,
  ...shared
}: Omit<React.ComponentProps<typeof LiftedCard>, 'drag' | 'card'> & {
  readonly drag: BoardDrag | null;
}): React.JSX.Element => {
  const card =
    drag === null ? undefined : shared.work.items.find((item) => item.id === drag.itemId);
  return (
    <div data-lift-layer="" className="contents">
      {drag !== null && card !== undefined ? (
        <LiftedCard drag={drag} card={card} {...shared} />
      ) : null}
    </div>
  );
};
