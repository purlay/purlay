/**
 * The Undo of one item's change, wherever it was made: a toast may be pressed long after, so it asks first whether the item still
 * holds what the change left. Where it does, it is put back, guarded by the item as it was asked of; where it changed
 * since, or it is gone, it is left as it is and the toast says so by the item's name. A field nobody touched since is
 * no hindrance: only what the change set is asked of.
 */
import { useCallback, useRef } from 'react';
import {
  itemKeyOf,
  type ProjectDetail,
  type SnapshotItem,
  type UpdateWorkItemRequest,
} from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { holdsAll } from './conflict';
import { withShown } from './fields/field-values';
import { useWorkToast } from './parts/work-toast';
import { useHeldItems } from './project-store';
import type { ItemChange, WorkActions } from './views/project-views';

type Shown = Parameters<ItemChange>[1];

/** What puts an item back: what its row shows, and what is sent. */
interface Back {
  readonly shown: Shown;
  readonly request: UpdateWorkItemRequest;
}

export type PutBack = (undo: {
  /** The item as it was before the change. */
  readonly item: SnapshotItem;
  /** What the change left it with. */
  readonly left: Shown;
  /** As it was, or worked out from the project's items as they are when Undo is pressed. */
  readonly back: Back | ((items: readonly SnapshotItem[]) => Back);
  /** Sends it where the screen's own way is not the asking place's, guarded by `now`, the item as it was asked of. */
  readonly send?: (now: SnapshotItem, back: Back) => void;
}) => void;

export const usePutBack = (
  project: ProjectDetail | undefined,
  { change }: Pick<WorkActions, 'change'>,
): PutBack => {
  const { t } = useI18n();
  const { show } = useWorkToast();
  // The project's items as the cache holds them: a menu that made the change is closed by now, and its own copy is from before.
  const held = useHeldItems(project?.id ?? '');
  const latest = useRef({ project, held, change });
  latest.current = { project, held, change };
  return useCallback(
    ({ item, left, back, send }) => {
      const items = latest.current.held.now();
      // The project let go of since, it is measured from what the change left; the guard decides.
      const now = latest.current.held.isHeld()
        ? items.find((each) => each.id === item.id)
        : withShown(item, left);
      const to = typeof back === 'function' ? back(items) : back;
      if (now !== undefined && holdsAll(now, left)) {
        if (send === undefined)
          latest.current.change(now, to.shown, to.request, undefined, undefined, now);
        else send(now, to);
        return;
      }
      // Put back by somebody already: there is nothing to do, and nothing to say.
      if (now !== undefined && holdsAll(now, to.shown)) return;
      const key = itemKeyOf(latest.current.project?.key ?? '', item.number);
      show({
        tone: 'error',
        tag: `undo:${item.id}`,
        message: t('projects.work.notPutBack', {
          // An item in no project has no key.
          item: key === '' ? item.title : key,
          reason: t(now === undefined ? 'projects.bulk.gone' : 'projects.bulk.changedSince'),
        }),
      });
    },
    [show, t],
  );
};
