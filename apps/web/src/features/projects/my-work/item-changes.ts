/** An item finished or given a due date from My work: shown at once, taken back if refused, and to be undone (D-530). */
import { useCallback, useMemo, useRef } from 'react';
import type { UpdateWorkItemRequest, WorkItem } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { shortDay } from '../health-words';
import { asChange } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { requestDetail } from '../parts/work-toast';
import { useMineCache, type MineCache } from './mine-cache';
import type { RowProject } from './my-work-data';
import { useStableToast } from './stable-toast';

/** A change of one item from My work: its finish or its due date, shown at once and taken back if refused. */
export interface ItemChanges {
  readonly markDone: (item: WorkItem, project: RowProject | undefined) => void;
  readonly setDue: (item: WorkItem, day: string | null) => void;
}

/** Ends one item's change by its answer, `null` where it was refused; what the server held of the item before it. */
const heldBefore = (
  end: ReturnType<MineCache['begin']>,
  item: WorkItem,
  answer: WorkItem | null,
): WorkItem =>
  end(new Map(answer === null ? [] : [[item.id, (): WorkItem => answer]])).get(item.id) ?? item;

export const useMyWorkItemChanges = (naming: (item: WorkItem) => string): ItemChanges => {
  const names = useRef(naming);
  names.current = naming;
  const name = useCallback((item: WorkItem): string => names.current(item), []);
  const { t, locale } = useI18n();
  const describe = useDescribeFailure();
  const show = useStableToast();
  const undoable = useUndoable();
  const cache = useMineCache();
  const { turns } = cache;

  const change = useCallback(
    async (
      item: WorkItem,
      request: UpdateWorkItemRequest,
      failed: string,
      // An item in a project is changed only as it was read, carried on by the person's own writes since; one in no project, last
      // write wins here: a change here carries no words, and is carried on by nothing that a later write is guarded with. An Undo
      // is always guarded, and as it was answered: it takes back what was done here, never what anybody did since.
      guard: 'as-read' | 'carried-on' | 'last-write' = item.projectId === null
        ? 'last-write'
        : 'carried-on',
    ): Promise<WorkItem | null> => {
      const against = (): string | undefined => {
        if (guard === 'last-write') return undefined;
        return guard === 'as-read' ? item.updatedAt : turns.expectedAt(item.id, item.updatedAt);
      };
      try {
        return await turns.inTurn([item.id], () => turns.send(item.id, request, against()));
      } catch (failure: unknown) {
        show({
          tone: 'error',
          message: `${failed} ${describe(failure)}`,
          tag: `change:${item.id}`,
          ...requestDetail(t, failure),
        });
        return null;
      }
    },
    [turns, show, describe, t],
  );

  const markDone = useCallback(
    (item: WorkItem, project: RowProject | undefined): void => {
      const done = project?.done;
      const request: UpdateWorkItemRequest =
        item.projectId === null || done === undefined ? { state: 'done' } : { status: done.id };
      const end = cache.begin([
        {
          item,
          shown: { state: 'done', ...(done === undefined ? {} : { statusId: done.id }) },
        },
      ]);
      void asChange(
        change(item, request, t('projects.mine.doneFailed', { key: name(item) })),
        (answer) => {
          const { projectId, statusId } = heldBefore(end, item, answer);
          if (answer === null) return;
          const was: UpdateWorkItemRequest =
            projectId === null || statusId === null ? { state: 'open' } : { status: statusId };
          const failed = t('projects.mine.undoFailed', { key: name(item) });
          undoable.show(
            {
              glyph: 'check',
              message: t('projects.board.movedTo', {
                key: name(item),
                status: done?.name ?? t('projects.none.status.done'),
              }),
              tag: `change:${item.id}`,
            },
            async () => {
              const back = await change(answer, was, failed, 'as-read');
              cache.readAgain();
              return back === null ? 'said' : 'undone';
            },
          );
        },
      );
    },
    [cache, change, undoable, t, name],
  );

  const setDue = useCallback(
    (item: WorkItem, day: string | null): void => {
      if (item.dueOn === day) return;
      const end = cache.begin([{ item, shown: { dueOn: day } }]);
      void asChange(
        change(item, { dueOn: day }, t('projects.mine.dueFailed', { key: name(item) })),
        (answer) => {
          const { dueOn } = heldBefore(end, item, answer);
          if (answer === null) return;
          const failed = t('projects.mine.undoFailed', { key: name(item) });
          const words =
            day === null
              ? t('projects.list.edit.dueCleared', { key: name(item) })
              : t('projects.list.edit.dueSet', { key: name(item), value: shortDay(locale, day) });
          undoable.keep(words, async () => {
            const back = await change(answer, { dueOn }, failed, 'as-read');
            if (back !== null) cache.patch(new Map([[item.id, (): WorkItem => back]]));
            cache.readAgain();
            return back === null ? 'said' : 'undone';
          });
        },
      );
    },
    [cache, change, undoable, t, locale, name],
  );

  return useMemo(() => ({ markDone, setDue }), [markDone, setDue]);
};
