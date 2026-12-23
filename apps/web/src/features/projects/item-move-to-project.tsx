/** The item panel's item moved to another project (`item-panel.tsx`): the move, and the toast that says where it went. */
import { useQueryClient } from '@tanstack/react-query';
import { itemKeyOf, type SnapshotItem, type WorkItem } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { itemInSearch, projectItemHref, withoutItem } from '../../router/project-addresses';
import { useLocationNow, useRoute } from '../../router/router-provider';
import { useWorkspace } from '../shell/workspace';
import { itemMoveOf, setItemMove } from './moves-under-way';
import { focusAfterClosing } from './panel-focus';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { patchSnapshot, removeFromSnapshot, snapshotItemOf } from './project-store';
import { ancestorsOf, linksOf, moveRefusalWords, takingItsPlace } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import type { ProjectWork, WorkActions } from './views/project-views';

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
  focusItem: WorkActions['focusItem'],
): ((to: Destination) => void) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const { navigate, pathname } = useRoute();
  const locationNow = useLocationNow();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const { show } = useWorkToast();

  /**
   * Closes the moved item's panel, whichever one shows it now: the person may have closed it, opened it again or gone on to
   * another item since the move was asked, so it is the address that tells. In place of the address that named the item, so Back
   * goes to where the person was before it (#2475).
   */
  const leave = (item: SnapshotItem): void => {
    const here = locationNow();
    if (here.pathname !== pathname || itemInSearch(here.search) !== item.id) return;
    navigate(`${pathname}${withoutItem(here.search)}`, { replace: true });
    const parents = ancestorsOf(work.items, item).map((each) => each.id);
    void focusAfterClosing(focusItem, [
      ...takingItsPlace(work.items, item),
      ...parents.toReversed(),
    ]);
  };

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
    const from = work.project.id;
    // Asked once: the panel, opened again while the move is on its way, still offers it.
    if (row === undefined || itemMoveOf(client, from, row.id)?.state === 'moving') return;
    void (async (): Promise<void> => {
      let done: WorkItem;
      setItemMove(client, from, row.id, { state: 'moving', row });
      try {
        done = await api.updateWorkItem(workspace.id, row.id, { projectId: to.projectId });
      } catch (failure) {
        setItemMove(client, from, row.id, null);
        show({
          message: `${t('projects.items.updateFailed')} ${moveRefusalWords(t, describe, failure, work.project, row, linksOf(work))}`,
          ...requestDetail(t, failure),
        });
        return;
      }
      // In one turn, so the screen never draws an address that names an item it no longer holds.
      removeFromSnapshot(client, workspace.id, from, row.id);
      leave(row);
      setItemMove(client, from, row.id, { state: 'moved' });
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
