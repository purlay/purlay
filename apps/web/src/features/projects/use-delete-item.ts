/**
 * Deletes an item, one way for the panel, the List and the Board (D-508): at once, into the trash with everything under it, with
 * Undo in the toast that says so and nothing asked first, as it can be put back. It leaves the screen once the server has
 * answered; until then it is on its way out (`moves-under-way.ts`), so a read that comes back without it does not say it is missing,
 * and it is not deleted twice.
 */
import { useQueryClient } from '@tanstack/react-query';
import type { SnapshotItem } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkspace } from '../shell/workspace';
import { deleteOutcomeOf, type DeleteOutcome } from './delete-outcome';
import { useLeaveItem } from './item-leaving';
import { isOnItsWay, itemMoveOf, settleItemMove, startItemMove } from './moves-under-way';
import { focusAfterClosing } from './panel-focus';
import { duringChange } from './parts/last-changes';
import { removeFromSnapshot } from './project-store';
import { branchOf, deleteRefusalWords, linksOf } from './project-work';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import { useReadItemsAgain, useSayDeleteOutcome } from './trash-acts';
import type { ProjectWork } from './views/project-views';
import type { DrawnView } from './views/view-handle';

/** Deletes the item given, resolving with what became of it; null where its delete is on its way already. */
export const useDeleteItem = (
  work: ProjectWork,
  view: DrawnView,
): ((item: SnapshotItem) => Promise<DeleteOutcome['state'] | null>) => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  const api = useProjectsApi();
  const client = useQueryClient();
  const describe = useDescribeWorkFailure();
  const leave = useLeaveItem(work, view);
  const say = useSayDeleteOutcome();
  const readAgain = useReadItemsAgain();
  return async (item) => {
    const from = work.project.id;
    // Asked once: the panel, opened again while the delete is on its way, still offers it.
    if (isOnItsWay(itemMoveOf(client, from, item.id))) return null;
    const all = work.allItems ?? work.items;
    const branch = branchOf(all, item.id);
    const taken = all.filter((each) => branch.has(each.id));
    return await duringChange(async (change) => {
      for (const row of taken) startItemMove(client, from, row.id, { state: 'deleting', row });
      const settle = (): void => {
        for (const row of taken) settleItemMove(client, from, row.id, null);
      };
      const outcome = await deleteOutcomeOf(api, workspace.id, item.id);
      const sayIt = (): void => {
        change.end(() => {
          say(
            outcome,
            item,
            (failure) =>
              deleteRefusalWords(t, describe, failure, work.project, item, linksOf(work)),
            () => {
              // Only a focus that has nowhere to be: the toast gives it back to where it came from, the row beside (`toast-round.ts`).
              void focusAfterClosing(view, [item.id], null);
            },
          );
        });
      };
      if (outcome.state === 'refused' || outcome.state === 'unsure') {
        settle();
        sayIt();
        return outcome.state;
      }
      // In one turn, so the screen never draws an address that names an item it no longer holds.
      for (const id of branch) removeFromSnapshot(client, workspace.id, from, id);
      leave(taken);
      settle();
      sayIt();
      await readAgain();
      return outcome.state;
    });
  };
};
