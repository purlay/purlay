/**
 * Where a Board column stands against its status's work-in-progress limit (D-396): pure, so the head's meter, its count and
 * its words read one rule. A column's cards for the limit are the server's (`wip-limit.ts`): every item of the status that
 * holds no others, whatever the view's filter hides.
 */
import type { SnapshotItem, WipMode } from '@purlay/types';

/** `room` below the last place; `last`, one place left; `at` the limit; `over` it (a soft limit passed, or a limit lowered). */
type WipLevel = 'room' | 'last' | 'at' | 'over';

export interface WipState {
  readonly level: WipLevel;
  readonly count: number;
  readonly limit: number;
  readonly mode: WipMode;
}

export const wipState = (count: number, limit: number | null, mode: WipMode): WipState | null => {
  if (limit === null) return null;
  const level: WipLevel =
    count > limit ? 'over' : count === limit ? 'at' : count === limit - 1 ? 'last' : 'room';
  return { level, count, limit, mode };
};

/** The cards a status holds for its limit: its items that hold no others, of every item the project has. */
export const wipCards = <Item extends Pick<SnapshotItem, 'statusId'>>(
  items: readonly Item[],
  statusId: string,
  holdsOthers: (item: Item) => boolean,
): number => items.filter((item) => item.statusId === statusId && !holdsOthers(item)).length;
