/** The item panel's item moved to another project (`item-panel.tsx`): the move, and the toast that says where it went. */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type SnapshotItem, type WorkItem } from '@purlay/types';
import { isUnconfirmedMutation } from '../../data/errors';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { projectItemHref } from '../../router/project-addresses';
import { useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { useLeaveItem } from './item-leaving';
import { isOnItsWay, itemMoveOf, settleItemMove, startItemMove } from './moves-under-way';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { patchSnapshot, removeFromSnapshot, snapshotItemOf } from './project-store';
import { moveRefusalWords } from './move-refusal';
import { linksOf } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import type { ProjectWork } from './views/project-views';
import type { DrawnView } from './views/view-handle';

interface Destination {
  readonly projectId: string;
  readonly name: string;
}

/**
 * Moves the panel's item to another project. While the move is on its way the item is held in its panel (`moves-under-way.ts`); once
 * made, it leaves this project's snapshot, its panel closes and the toast, which outlives it, says the move.
 */
export const useMoveToProject = (
  work: ProjectWork,
  row: SnapshotItem | undefined,
  view: DrawnView,
): ((to: Destination) => void) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();
  const leave = useLeaveItem(work, view);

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
    return t('projects.work.movedToProject', {
      key: itemKeyOf(work.project.key, item.number) || item.title,
      place: to.name,
    });
  };

  /** What the screen does with a move the server has made. */
  const land = async (item: SnapshotItem, done: WorkItem, to: Destination): Promise<void> => {
    const from = work.project.id;
    // In one turn, so the screen never draws an address that names an item it no longer holds.
    removeFromSnapshot(client, workspace.id, from, item.id);
    leave([item]);
    settleItemMove(client, from, item.id, { state: 'moved' });
    // A project seen before is held without the item, and would be taken for one that lacks it until it is read again.
    const landed = snapshotItemOf(done);
    if (landed !== null) patchSnapshot(client, workspace.id, to.projectId, landed);
    const message = await wordsOf(item, done, to);
    show({
      glyph: 'check',
      message,
      actionLabel: t('projects.newProject.open'),
      onAction: (): void => {
        navigate(projectItemHref(workspace.slug, to.projectId, item.id));
      },
    });
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };

  /**
   * A move that failed. Where its answer was lost the server may have made it all the same, so the item is read again and what
   * is said is what the server holds; where it cannot be read either, that it is not known.
   */
  const fail = async (item: SnapshotItem, failure: unknown, to: Destination): Promise<void> => {
    let words = moveRefusalWords(t, describe, failure, work.project, item, linksOf(work));
    let unknown = false;
    if (isUnconfirmedMutation(failure))
      try {
        const held = await api.workItem(workspace.id, item.id);
        if (held.projectId === to.projectId) {
          await land(item, held, to);
          return;
        }
      } catch {
        unknown = true;
        words = t('projects.panel.moveUnknown', { project: to.name });
      }
    settleItemMove(client, work.project.id, item.id, null);
    show({
      message: unknown ? words : `${t('projects.items.updateFailed')} ${words}`,
      ...requestDetail(t, failure),
    });
    await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
  };

  return (to): void => {
    const from = work.project.id;
    // Asked once: the panel, opened again while the move is on its way, still offers it.
    if (row === undefined || isOnItsWay(itemMoveOf(client, from, row.id))) return;
    startItemMove(client, from, row.id, { state: 'moving', row });
    void api.updateWorkItem(workspace.id, row.id, { projectId: to.projectId }).then(
      (done) => land(row, done, to),
      (failure: unknown) => fail(row, failure, to),
    );
  };
};
