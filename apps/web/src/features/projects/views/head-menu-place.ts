/**
 * Where a List column's menu opens (D-440): under its head's lower edge, however it is opened, so the head it is about is never
 * covered; from the edge of the column that is in sight, since a head may lie half under the pinned Item or past the frame.
 */
import { boxOf, type MenuAnchor } from '../../../ui/menu';
import { ITEM_COLUMN } from './list-columns';

/** The head as it is seen: cut where the frame ends, and where the pinned columns stand over it. */
export const headInSight = (head: Element): MenuAnchor => {
  const box = boxOf(head);
  const grid = head.closest('[role="treegrid"]');
  if (grid === null) return box;
  const frame = grid.getBoundingClientRect();
  const item = grid.querySelector(`[data-head-col="${ITEM_COLUMN}"]`);
  const start =
    item !== null && item !== head && head.closest('[data-pinned]') !== null
      ? item.getBoundingClientRect().right
      : frame.left;
  const left = Math.max(box.x, start);
  const right = Math.min(box.x + box.width, frame.right);
  return right > left ? { ...box, x: left, width: right - left } : box;
};
