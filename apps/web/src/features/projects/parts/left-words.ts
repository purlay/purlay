/**
 * What is said when the row in focus goes from a view by somebody else's act (#1861, D-417): its key and what became of it, for
 * `useKeptPlace` to say once, politely, as it moves the focus. One's own act is not said here: a delete, a move and a refusal
 * have words of their own.
 *
 * Whose act it was is read from the item itself. A change of the person's is drawn before its answer, with the time the item
 * had, and comes back with the person as its last writer; anybody else's comes with a new time and its writer. An item no longer
 * held says nothing of itself: `taken-away.ts` knows those that went by the person's hand.
 */
import { useLayoutEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { isOnItsWay, itemMoveOf } from '../moves-under-way';
import { isTakenAway } from '../taken-away';
import type { ProjectWork } from '../views/project-views';

type Held = Pick<SnapshotItem, 'id' | 'updatedAt' | 'updatedBy'>;

/** What somebody else did to an item: took it out of what the screen holds, or changed it so that its view leaves it out. */
type Became = 'gone' | 'changed';

/** What somebody else made of `itemId` between two holdings of the items; `null` where it was the person, or nobody. */
const becameOf = (
  itemId: string,
  was: readonly Held[],
  now: readonly Held[],
  me: string,
): Became | null => {
  const before = was.find((item) => item.id === itemId);
  if (before === undefined) return null;
  const after = now.find((item) => item.id === itemId);
  if (after === undefined) return isTakenAway(itemId, before.updatedAt) ? null : 'gone';
  return after.updatedAt === before.updatedAt || after.updatedBy === me ? null : 'changed';
};

/**
 * The words for the row in focus as it goes: `wordsOf`'s, given the item as it is or last was. Called before `useKeptPlace`,
 * whose effect asks for them after this one has kept the items of the drawing before.
 */
export const useLeftWords = <Item extends Held>(
  items: readonly Item[],
  wordsOf: (item: Item, became: Became) => string | null,
): ((itemIds: readonly string[]) => string | null) => {
  const me = useSession().user.id;
  const drawings = useRef({ was: items, now: items });
  useLayoutEffect(() => {
    drawings.current = { was: drawings.current.now, now: items };
  });
  return (itemIds) => {
    const [itemId] = itemIds;
    // Several are the bar's, which the focus was on: no row in focus went.
    if (itemId === undefined || itemIds.length > 1) return null;
    const { was, now } = drawings.current;
    const became = becameOf(itemId, was, now, me);
    if (became === null) return null;
    const item = (became === 'gone' ? was : now).find((each) => each.id === itemId);
    return item === undefined ? null : wordsOf(item, became);
  };
};

/** The words for a row or a card of a project's view: removed, outside the filters now, or inside them and drawn nowhere. */
export const useProjectLeftWords = (
  work: ProjectWork,
): ((itemIds: readonly string[]) => string | null) => {
  const { t } = useI18n();
  const client = useQueryClient();
  const { project, items } = work;
  return useLeftWords(work.allItems ?? items, (item, became) => {
    // Its own delete or move is asked and not answered, and says how it ended.
    if (isOnItsWay(itemMoveOf(client, project.id, item.id))) return null;
    const key = itemKeyOf(project.key, item.number) || item.title;
    if (became === 'gone') return t('projects.menu.leftGone', { key });
    return items.some((each) => each.id === item.id)
      ? t('projects.menu.leftSight', { key })
      : t('projects.list.leftView', { key });
  });
};
