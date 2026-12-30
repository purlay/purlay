/**
 * The items this page took off its lists by the person's own act (a delete, a move out, a finish in My work), and those a
 * refusal told the person are gone: said once already, so the row in focus going with them is not said again
 * (`parts/left-words.ts`, D-417).
 *
 * Each is kept with the time of the item it was about: an item changed since has a later one, so somebody else's act on it
 * afterwards is said. What comes back from the trash may have the time it went with (the sub-items do), so a restore forgets
 * them all.
 */
import { forgetWithPerson } from '../../lib/page-person';

/** By item: its `updatedAt` as it went, or `undefined` where the act was sent without one. */
const taken = new Map<string, string | undefined>();

/** Items have come back: none of those that went is known to be gone any more. */
export const broughtBack = (): void => {
  taken.clear();
};
forgetWithPerson(broughtBack);

/** The item, as it was at `updatedAt`, is gone, and the person has been told or knows. */
export const tookAway = (itemId: string, updatedAt: string | undefined): void => {
  taken.set(itemId, updatedAt);
};

/** Whether the item, last held here at `updatedAt`, went as the person already knows. */
export const isTakenAway = (itemId: string, updatedAt: string): boolean => {
  if (!taken.has(itemId)) return false;
  const at = taken.get(itemId);
  return at === undefined || at === updatedAt;
};
