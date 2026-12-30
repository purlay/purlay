/** An item finished or given a due date from My work: shown at once, taken back if refused, and to be undone (D-530). */
import { useCallback, useMemo, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { UpdateWorkItemRequest, WorkItem } from '@purlay/types';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { useWorkspace } from '../../shell/workspace';
import { shortDay } from '../health-words';
import { asChange } from '../parts/last-changes';
import { useUndoable } from '../parts/undoable';
import { requestDetail } from '../parts/work-toast';
import { useProjectsApi } from '../projects-api';
import type { MyWorkRead, RowProject } from './my-work-data';
import { useStableToast } from './stable-toast';

/** A change of one item from My work: its finish or its due date, shown at once and taken back if refused. */
export interface ItemChanges {
  readonly markDone: (item: WorkItem, project: RowProject | undefined) => void;
  readonly setDue: (item: WorkItem, day: string | null) => void;
}

export const useMyWorkItemChanges = (naming: (item: WorkItem) => string): ItemChanges => {
  const names = useRef(naming);
  names.current = naming;
  const name = useCallback((item: WorkItem): string => names.current(item), []);
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { t, locale } = useI18n();
  const describe = useDescribeFailure();
  const show = useStableToast();
  const undoable = useUndoable();
  const key = useMemo(() => keys.myWork(workspace.id), [workspace.id]);

  const patchItem = useCallback(
    (itemId: string, patch: (item: WorkItem) => WorkItem | null): void => {
      client.setQueryData<MyWorkRead>(key, (data) => {
        if (data === undefined) return data;
        const items = data.items.flatMap((each) => {
          if (each.id !== itemId) return [each];
          const next = patch(each);
          return next === null ? [] : [next];
        });
        return { ...data, items };
      });
    },
    [client, key],
  );

  const change = useCallback(
    async (
      item: WorkItem,
      request: UpdateWorkItemRequest,
      failed: string,
      // An item in a project is changed only as it was read; one in no project, last write wins here: a change here carries no
      // words, and is carried on by nothing that a later write is guarded with. An Undo is always guarded: it takes back what
      // was done here, never what somebody did since.
      guard: 'as-read' | 'last-write' = item.projectId === null ? 'last-write' : 'as-read',
    ): Promise<WorkItem | null> => {
      const guarded =
        guard === 'last-write' ? request : { ...request, expectedUpdatedAt: item.updatedAt };
      try {
        return await api.updateWorkItem(workspace.id, item.id, guarded);
      } catch (failure: unknown) {
        show({
          tone: 'error',
          message: `${failed} ${describe(failure)}`,
          tag: `change:${item.id}`,
          ...requestDetail(t, failure),
        });
        return null;
      } finally {
        // The sidebar's count, the project's own screen, and this list from the server.
        void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      }
    },
    [api, client, workspace.id, show, describe, t],
  );

  const markDone = useCallback(
    (item: WorkItem, project: RowProject | undefined): void => {
      const done = project?.done;
      const request: UpdateWorkItemRequest =
        item.projectId === null || done === undefined ? { state: 'done' } : { status: done.id };
      const was: UpdateWorkItemRequest =
        item.projectId === null || item.statusId === null
          ? { state: 'open' }
          : { status: item.statusId };
      void client.cancelQueries({ queryKey: key });
      patchItem(item.id, (each) => ({
        ...each,
        state: 'done',
        ...(done === undefined ? {} : { statusId: done.id }),
      }));
      void asChange(
        change(item, request, t('projects.mine.doneFailed', { key: name(item) })),
        (answer) => {
          if (answer === null) {
            patchItem(item.id, () => item);
            return;
          }
          patchItem(item.id, () => null);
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
            async () =>
              (await change(answer, was, failed, 'as-read')) === null ? 'said' : 'undone',
          );
        },
      );
    },
    [client, key, patchItem, change, undoable, t, name],
  );

  const setDue = useCallback(
    (item: WorkItem, day: string | null): void => {
      if (item.dueOn === day) return;
      void client.cancelQueries({ queryKey: key });
      patchItem(item.id, (each) => ({ ...each, dueOn: day }));
      void asChange(
        change(item, { dueOn: day }, t('projects.mine.dueFailed', { key: name(item) })),
        (answer) => {
          patchItem(item.id, () => answer ?? item);
          if (answer === null) return;
          const failed = t('projects.mine.undoFailed', { key: name(item) });
          const words =
            day === null
              ? t('projects.list.edit.dueCleared', { key: name(item) })
              : t('projects.list.edit.dueSet', { key: name(item), value: shortDay(locale, day) });
          undoable.keep(words, async () => {
            const back = await change(answer, { dueOn: item.dueOn }, failed, 'as-read');
            if (back === null) return 'said';
            patchItem(item.id, () => back);
            return 'undone';
          });
        },
      );
    },
    [client, key, patchItem, change, undoable, t, locale, name],
  );

  return useMemo(() => ({ markDone, setDue }), [markDone, setDue]);
};
