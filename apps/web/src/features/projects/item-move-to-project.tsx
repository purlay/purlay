/** The item panel's item moved to another project (`item-panel.tsx`): the move, and the toast that says where it went. */
import { useEffect, useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type SnapshotItem, type WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { projectItemHref } from '../../router/project-addresses';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { patchSnapshot, removeFromSnapshot, snapshotItemOf } from './project-store';
import { linksOf, moveRefusalWords, takingItsPlace } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import type { ProjectWork } from './views/project-views';

interface Destination {
  readonly projectId: string;
  readonly name: string;
}

/**
 * Moves the panel's item to another project. The item leaves this project's snapshot, and the screen draws no panel for an item
 * it does not hold: `onLeft` closes it, told the siblings that may take the focus, and the toast, which outlives it, says the
 * move.
 */
export const useMoveToProject = (
  work: ProjectWork,
  row: SnapshotItem | undefined,
  onLeft: (siblings: readonly string[]) => void,
): ((to: Destination) => void) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  // The person may close the panel or go on to another item while the move is on its way: only the moved item's panel closes.
  const shown = useRef<string | null>(null);
  const itemId = row?.id ?? null;
  useEffect(() => {
    shown.current = itemId;
    return (): void => {
      shown.current = null;
    };
  }, [itemId]);

  /** Where it went, in words: with its type and status there, or the project alone when that cannot be read. */
  const wordsOf = async (item: SnapshotItem, done: WorkItem, to: Destination): Promise<string> => {
    try {
      const there = await api.project(workspace.id, to.projectId);
      const type = there.types.find((each) => each.id === done.typeId);
      const status = there.statuses.find((each) => each.id === done.statusId);
      if (type !== undefined && status !== undefined)
        return t('projects.panel.moved', {
          project: to.name,
          type: type.name,
          status: status.name,
        });
    } catch {
      // The move is made whether or not the project it went to can be read: said below with less.
    }
    return t('projects.work.movedOut', {
      key: itemKeyOf(work.project.key, item.number) || item.title,
      place: to.name,
    });
  };

  return (to): void => {
    if (row === undefined) return;
    void (async (): Promise<void> => {
      let done: WorkItem;
      try {
        done = await api.updateWorkItem(workspace.id, row.id, { projectId: to.projectId });
      } catch (failure) {
        show({
          message: `${t('projects.items.updateFailed')} ${moveRefusalWords(t, describe, failure, work.project, row, linksOf(work))}`,
          ...requestDetail(t, failure),
        });
        return;
      }
      // In one turn, so the screen never draws an address that names an item it no longer holds.
      removeFromSnapshot(client, workspace.id, work.project.id, row.id);
      if (shown.current === row.id) onLeft(takingItsPlace(work.items, row));
      // A project seen before is held without the item, and would be taken for one that lacks it until it is read again.
      const landed = snapshotItemOf(done);
      if (landed !== null) patchSnapshot(client, workspace.id, to.projectId, landed);
      const message = await wordsOf(row, done, to);
      show({
        glyph: 'check',
        message,
        actionLabel: t('projects.newProject.open'),
        onAction: (): void => {
          navigate(projectItemHref(workspace.slug, to.projectId, row.id));
        },
      });
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
    })();
  };
};
