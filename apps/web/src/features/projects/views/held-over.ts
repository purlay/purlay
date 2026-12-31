/**
 * Where a carried card is held on a Board cut across (D-542), by the pointer or by the keys: what its bands draw the place from, and
 * what is said where it can't be let go.
 */
import type { KeyCarry } from './use-band-carry';
import type { BoardDrag } from './use-board-drag';
import type { Crossing } from './use-crossing';

export interface HeldOver {
  readonly laneId: string;
  readonly fold: string;
  /** The place among the cell's cards it would take. */
  readonly at: number;
  readonly height: number;
  /** Why it can't be let go here; none where it can. */
  readonly refusal: string | null;
  /** Carried by the keys: the place itself says what they do, or why it is refused, as no card stands over it. */
  readonly byKeys: boolean;
}

/** The place another than the card's own that it is held over; none over its own, over none, and while nothing is carried. */
export const heldOver = (
  drag: BoardDrag | null,
  carry: KeyCarry | null,
  crossing: Crossing | null,
): HeldOver | null => {
  if (crossing === null) return null;
  const refusal = crossing.refusal?.said ?? null;
  if (drag !== null)
    return drag.over === null || drag.band === null
      ? null
      : {
          laneId: drag.over,
          fold: drag.band,
          at: drag.at,
          height: drag.height,
          refusal,
          byKeys: false,
        };
  // At the head of the well, in sight beside its band's name: a long one's foot may be far below.
  return carry === null
    ? null
    : {
        laneId: carry.laneId,
        fold: carry.fold,
        at: 0,
        height: carry.height,
        refusal,
        byKeys: true,
      };
};
