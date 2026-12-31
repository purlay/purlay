/** An item made at a column's head of a Board of bands (D-542): it may land in a band far below, or a folded one. */
import { useCallback, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { WorkItem } from '@purlay/types';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { RevealCreatedItem } from '../made-item';
import type { ProjectWork, WorkActions } from './project-views';

/** The items read again, then the one made shown in its band, once they hold it: before, there is no card to bring into sight. */
export const useMadeHere = (
  work: ProjectWork,
  actions: WorkActions,
): { readonly onMade: (item: WorkItem) => Promise<void>; readonly reveal: React.ReactNode } => {
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const [item, setItem] = useState<WorkItem | null>(null);
  const shown = useCallback((): void => {
    setItem(null);
  }, []);
  // The same function however often the Board is drawn: each band is given it.
  const onMade = useCallback(
    async (made: WorkItem): Promise<void> => {
      await client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
      setItem(made);
    },
    [client, workspace.id],
  );
  const landed = item !== null && work.items.some((each) => each.id === item.id);
  return {
    onMade,
    reveal: landed ? <RevealCreatedItem item={item} view={actions.view} onShown={shown} /> : null,
  };
};
