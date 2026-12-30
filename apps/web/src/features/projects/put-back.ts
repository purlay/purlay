/**
 * The Undo of one item's change, wherever it was made: a toast may be pressed long after, so it asks first whether the item still
 * holds what the change left. Where it does, it is put back, guarded by the item as it was asked of; where it changed
 * since, or it is gone, it is left as it is and the toast says so by the item's name, as it does where the server refuses it: the
 * row whose note says why may be far out of sight. A field nobody touched since is no hindrance: only what the change set is
 * asked of. One that broke off, with nobody knowing whether it arrived, fails on, so that it is offered again (`undoable.ts`): asked
 * again, it finds the item back, or as it was before the Undo.
 */
import { useCallback, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import {
  itemKeyOf,
  type ProjectDetail,
  type SnapshotItem,
  type UpdateWorkItemRequest,
} from '@purlay/types';
import { isUnconfirmedMutation } from '../../data/errors';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkspace } from '../shell/workspace';
import { holdsAll } from './conflict';
import { withShown } from './fields/field-values';
import type { UndoEnd } from './parts/last-changes';
import { useWorkToast } from './parts/work-toast';
import { heldItems } from './project-store';
import { useDescribeWorkFailure } from './projects-api';
import type { ChangeEnd, ItemChange, WorkActions } from './views/project-views';

type Shown = Parameters<ItemChange>[1];

/** What puts an item back: what its row shows, and what is sent. */
interface Back {
  readonly shown: Shown;
  readonly request: UpdateWorkItemRequest;
}

interface Undoing {
  /** The item as it was before the change. */
  readonly item: SnapshotItem;
  /** What the change left it with. */
  readonly left: Shown;
  /** As it was, or worked out from the project's items as they are when Undo is pressed: `null`, its place is gone. */
  readonly back: Back | ((items: readonly SnapshotItem[]) => Back | null);
  /** Once it is back. */
  readonly onBack?: () => void;
}

export type PutBack = (undo: Undoing) => Promise<UndoEnd>;

/** Where an item is put back: its project, and the screen's way of changing it. */
interface PutBackPlace {
  readonly project: ProjectDetail | undefined;
  readonly actions: Pick<WorkActions, 'change'>;
}

/** Sends what puts an item back, guarded by `now`, the item as it was asked of, and waits for its end. */
const sendBack = (
  { change }: PutBackPlace['actions'],
  now: SnapshotItem,
  { shown, request }: Back,
): Promise<{ readonly end: ChangeEnd; readonly failure: unknown }> =>
  new Promise((resolve) => {
    change(
      now,
      shown,
      request,
      (end, failure) => {
        resolve({ end, failure });
      },
      undefined,
      now,
    );
  });

export const usePutBackIn = (): ((place: PutBackPlace, undo: Undoing) => Promise<UndoEnd>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const client = useQueryClient();
  const { show } = useWorkToast();
  const describe = useDescribeWorkFailure();
  return useCallback(
    async ({ project, actions }, { item, left, back, onBack }) => {
      const notBack = (reason: string): UndoEnd => {
        const key = itemKeyOf(project?.key ?? '', item.number);
        show({
          tone: 'error',
          tag: `undo:${item.id}`,
          // An item in no project has no key.
          message: t('projects.work.notPutBack', { item: key === '' ? item.title : key, reason }),
        });
        return 'said';
      };
      // The project's items as the cache holds them: a menu that made the change is closed by now, and its own copy is from before.
      const held = heldItems(client, workspace.id, project?.id ?? '');
      const items = held.now();
      // The project let go of since, it is measured from what the change left; the guard decides.
      const now = held.isHeld() ? items.find((each) => each.id === item.id) : withShown(item, left);
      if (now === undefined) return notBack(t('projects.bulk.gone'));
      const to = typeof back === 'function' ? back(items) : back;
      // Put back by somebody already: there is nothing to send.
      if (to !== null && !holdsAll(now, left) && holdsAll(now, to.shown)) return 'undone';
      if (!holdsAll(now, left)) return notBack(t('projects.bulk.changedSince'));
      if (to === null) return notBack(t('projects.bulk.placeWasGone'));
      const { end, failure } = await sendBack(actions, now, to);
      if (end !== 'refused') {
        onBack?.();
        return 'undone';
      }
      if (failure instanceof Error && isUnconfirmedMutation(failure)) throw failure;
      return notBack(failure === undefined ? t('projects.bulk.changedSince') : describe(failure));
    },
    [client, workspace.id, show, t, describe],
  );
};

export const usePutBack = (
  project: ProjectDetail | undefined,
  actions: PutBackPlace['actions'],
): PutBack => {
  const putBackIn = usePutBackIn();
  const latest = useRef({ project, actions });
  latest.current = { project, actions };
  return useCallback((undo) => putBackIn(latest.current, undo), [putBackIn]);
};
