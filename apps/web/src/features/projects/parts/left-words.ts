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
import { itemKeyOf, type ProjectSnapshot, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useSession } from '../../session/session';
import { useWorkspace } from '../../shell/workspace';
import { isOnItsWay, itemMoveOf } from '../moves-under-way';
import { projectSnapshotKey } from '../project-store';
import { isTakenAway } from '../taken-away';
import type { ProjectWork } from '../views/project-views';
import type { LeftWithView } from './kept-place';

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

/** What `useKeptPlace` asks for the row in focus as it goes: by itself, or with its view as the last of it. */
export interface LeftWords {
  readonly leftWords: (itemIds: readonly string[]) => string | null;
  readonly leftWithView: (itemIds: readonly string[]) => LeftWithView | null;
}

/**
 * The words for the row in focus as it goes: `wordsOf`'s, given the item as it is or last was. Called before `useKeptPlace`,
 * whose effect asks for them after this one has kept the items of the drawing before. `heldNow` reads the items as they are held
 * when the view has gone and draws them no more; `lastWordsOf` is what is said then, `wordsOf` where it is the same.
 */
export const useLeftWords = <Item extends Held>(
  items: readonly Item[],
  wordsOf: (item: Item, became: Became) => string | null,
  heldNow: () => readonly Item[],
  lastWordsOf: (item: Item, became: Became) => string | null = wordsOf,
): LeftWords => {
  const me = useSession().user.id;
  const drawings = useRef({ was: items, now: items });
  useLayoutEffect(() => {
    drawings.current = { was: drawings.current.now, now: items };
  });
  const said = (
    itemIds: readonly string[],
    was: readonly Item[],
    now: readonly Item[],
    words: typeof wordsOf,
  ): string | null => {
    const [itemId] = itemIds;
    // Several are the bar's, which the focus was on: no row in focus went.
    if (itemId === undefined || itemIds.length > 1) return null;
    const became = becameOf(itemId, was, now, me);
    if (became === null) return null;
    const item = (became === 'gone' ? was : now).find((each) => each.id === itemId);
    return item === undefined ? null : words(item, became);
  };
  return {
    leftWords: (itemIds) => said(itemIds, drawings.current.was, drawings.current.now, wordsOf),
    leftWithView: (itemIds): LeftWithView | null => {
      const { now: drawn } = drawings.current;
      const held = heldNow();
      const asDrawn = (itemId: string): boolean => {
        const item = held.find((each) => each.id === itemId);
        return item !== undefined && item === drawn.find((each) => each.id === itemId);
      };
      // As it was drawn, the item did not go: its view did, for another.
      return itemIds.some(asDrawn) ? null : { words: said(itemIds, drawn, held, lastWordsOf) };
    },
  };
};

/** The words for a row or a card of a project's view: removed, outside the filters now, or inside them and drawn nowhere. */
export const useProjectLeftWords = (work: ProjectWork): LeftWords => {
  const { t } = useI18n();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { project, items } = work;
  const wordsWhere =
    (
      drawnStill: (item: SnapshotItem) => boolean,
    ): ((item: SnapshotItem, became: Became) => string | null) =>
    (item, became): string | null => {
      // Its own delete or move is asked and not answered, and says how it ended.
      if (isOnItsWay(itemMoveOf(client, project.id, item.id))) return null;
      const key = itemKeyOf(project.key, item.number) || item.title;
      if (became === 'gone') return t('projects.menu.leftGone', { key });
      return drawnStill(item)
        ? t('projects.menu.leftSight', { key })
        : t('projects.list.leftView', { key });
    };
  return useLeftWords(
    work.allItems ?? items,
    wordsWhere((item) => items.some((each) => each.id === item.id)),
    () =>
      client.getQueryData<ProjectSnapshot>(projectSnapshotKey(workspace.id, project.id))?.items ??
      [],
    // A view goes for its last item where the filters leave none, or the project has none.
    wordsWhere(() => false),
  );
};
