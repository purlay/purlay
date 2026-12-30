/**
 * An item's place among its siblings changed, and changed back (D-530): a step up or down by the keys or the menu, which says
 * nothing, as the row is seen to move, and a row dropped by its grip. What an order is, is `manual-order.ts`'s.
 */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type SnapshotItem } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import type { TakeBack } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { heldItems } from '../project-store';
import { usePutBackIn } from '../put-back';
import { placeAfter, siblingBefore, stepTarget, type Step } from './manual-order';
import type { ProjectWork, WorkActions } from './project-views';

/**
 * The way back of a move among siblings, asked for once the server has taken it: after `before`, the sibling the item followed.
 * One moved again since stays where it was put; with that sibling gone there is no place to go back to, and first would be a new
 * move. `measure` is called as the rows are about to change places.
 */
export const useReorderBack = (): ((
  work: ProjectWork,
  actions: WorkActions,
  item: SnapshotItem,
  before: string | null,
  measure?: () => void,
) => TakeBack) => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const putBackIn = usePutBackIn();
  return ({ project }, actions, item, before, measure) => {
    const { parentId, rank } =
      heldItems(client, workspace.id, project.id)
        .now()
        .find((each) => each.id === item.id) ?? item;
    return () =>
      putBackIn(
        { project, actions },
        {
          item,
          left: { parentId, rank },
          back: (items) => {
            const place = placeAfter(items, item.id, parentId, before);
            if (place.after === undefined) return null;
            measure?.();
            return {
              shown: place.rank === null ? {} : { rank: place.rank },
              request: { after: place.after },
            };
          },
        },
      );
  };
};

/**
 * Moves an item one place up or down among its siblings, shown at once with its new key where one is known, through the view's
 * one way of changing an item. `false` at the edge, where nothing is sent.
 */
export const useStepItem = (): ((
  work: ProjectWork,
  actions: WorkActions,
  item: SnapshotItem,
  step: Step,
  items?: readonly SnapshotItem[],
) => boolean) => {
  const { t } = useI18n();
  const { keep } = useUndoable();
  const reorderBack = useReorderBack();
  return (work, actions, item, step, items = work.allItems ?? work.items) => {
    const target = stepTarget(items, item, step);
    if (target === null) return false;
    const before = siblingBefore(items, item);
    const shown = target.rank === null ? {} : { rank: target.rank };
    actions.change(item, shown, { after: target.after }, (end) => {
      if (end !== 'accepted') return;
      const key = itemKeyOf(work.project.key, item.number);
      keep(t('projects.list.reordered', { key }), reorderBack(work, actions, item, before));
    });
    return true;
  };
};
