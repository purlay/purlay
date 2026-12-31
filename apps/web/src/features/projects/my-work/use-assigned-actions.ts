/** What a row of the assigned work does, one object for every row, so the rows' memo holds. */
import { useMemo } from 'react';
import type { WorkItem } from '@purlay/types';
import { useRoute } from '../../../router/router-provider';
import { NO_PROJECT_ID, projectItemHref } from '../../../router/project-addresses';
import { useWorkspace } from '../../shell/workspace';
import { useMyWorkItemChanges } from './item-changes';
import type { MyWorkMoves } from './my-work-data';
import type { RowActions } from './my-work-row';
import { menuMove } from './model';
import type { AssignedItems } from './use-assigned-items';
import type { RowFlip } from './use-row-flip';

export const useAssignedActions = ({
  items: { nameOf, projectOf },
  flip: { drawnData },
  move,
  choose,
  focusRow,
  remind,
  sheet,
}: {
  readonly items: AssignedItems;
  readonly flip: RowFlip;
  readonly move: MyWorkMoves['move'];
  readonly choose: (itemId: string, range?: boolean) => void;
  readonly focusRow: (itemId: string) => void;
  readonly remind: (item: WorkItem) => void;
  readonly sheet: (itemId: string) => void;
}): RowActions => {
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();
  const changes = useMyWorkItemChanges(nameOf);
  return useMemo(
    (): RowActions => ({
      open: (item): void => {
        navigate(projectItemHref(workspace.slug, item.projectId ?? NO_PROJECT_ID, item.id));
      },
      remind,
      choose: (itemId, range): void => {
        choose(itemId, range);
      },
      markDone: (item): void => {
        changes.markDone(item, projectOf(item));
      },
      setDue: (item, day): void => {
        changes.setDue(item, day);
      },
      move: (item, to): void => {
        const placed = menuMove(drawnData.current, item.id, to);
        if (placed !== null) move(placed);
      },
      sheet: (item): void => {
        sheet(item.id);
      },
      focusRow,
    }),
    [
      navigate,
      workspace.slug,
      remind,
      choose,
      changes,
      projectOf,
      move,
      sheet,
      focusRow,
      drawnData,
    ],
  );
};
