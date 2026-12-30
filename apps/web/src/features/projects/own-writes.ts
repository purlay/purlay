/**
 * The times this person's own writes left the items they have just made at, by which the Undo of making them (D-530) knows whether
 * anybody else has written them since. The server keeps no record of who wrote what: an item says its last writer alone, and the
 * trail leaves out words, labels, dates and values.
 *
 * - **Only a write the server took against the time known here carries it on**: it refuses one where somebody has written between,
 *   so the time it left is known to lie over nobody else's. One sent without a guard proves nothing, and neither does one from
 *   another tab, or one whose answer was lost: the item is then taken for worked on, and stays.
 * - **Kept for as long as the Undo is**, for the person who made them: once it is used, or gone from the last changes, nothing
 *   more is heard for it.
 */
import type { WorkItem } from '@purlay/types';
import { forgetWithPerson } from '../../lib/page-person';
import { isKept, type TakeBack } from './parts/last-changes';

/** By item: the time it had when nobody but this person had written it. */
export type OwnTimes = ReadonlyMap<string, string>;

/**
 * The items as they were made. Their first instant, not the last change the answer says: an answer asked for again may be of an
 * item somebody has changed by then.
 */
export const timesMade = (made: readonly WorkItem[]): Map<string, string> =>
  new Map(made.map((each) => [each.id, each.createdAt] as const));

let followed: readonly { readonly times: Map<string, string>; readonly by: TakeBack }[] = [];
forgetWithPerson(() => {
  followed = [];
});

/** Carries `times` on by the person's writes for as long as `by`, the Undo that asks them, is kept. */
export const followOwnWrites = (times: Map<string, string>, by: TakeBack): void => {
  followed = [...followed.filter((each) => isKept(each.by)), { times, by }];
};

/** A write of this page the server took, sent against the time `against`, if any, left the item at `at`. */
export const wroteOwn = (itemId: string, against: string | undefined, at: string): void => {
  if (against === undefined || followed.length === 0) return;
  followed = followed.filter((each) => isKept(each.by));
  for (const { times } of followed) if (times.get(itemId) === against) times.set(itemId, at);
};
