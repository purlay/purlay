/**
 * A project's items that repeat, as their window reads them (D-521): read as it opens, nothing older shown meanwhile, and again once a
 * lost connection is back. No event tells of a change, so what somebody else did is met by the next read or by a refused write.
 */
import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { ItemRepeat } from '@purlay/types';
import type { ListedRepeat, ListedRepeats } from '../../../data/endpoints/projects-item-repeats';
import { codeOf } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useWorkspace } from '../../shell/workspace';
import { useProjectsApi } from '../projects-api';
import { useItemsReadAgain, type RepeatReads } from './repeat-query';

export const useRepeats = (projectId: string): UseQueryResult<ListedRepeats> => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  return useQuery({
    queryKey: keys.projectItemRepeats(workspace.id, projectId),
    queryFn: ({ signal }) => api.itemRepeats(workspace.id, projectId, signal),
    gcTime: 0,
  });
};

export interface ListedReads {
  /** Reads one whole now, and puts it in the list; one that is no more leaves it, and is null. */
  readonly readOne: (repeatId: string) => Promise<ItemRepeat | null>;
  /** What a repeat of the list reads again and holds as it is written. */
  readonly readsOf: (repeatId: string) => RepeatReads;
  readonly readAgain: () => Promise<void>;
}

export const useListedReads = (projectId: string): ListedReads => {
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const itemsChanged = useItemsReadAgain();
  const queryKey = keys.projectItemRepeats(workspace.id, projectId);
  const change = async (
    to: (repeats: readonly ListedRepeat[]) => readonly ListedRepeat[],
  ): Promise<void> => {
    // A read already on its way would draw the older list over it.
    await client.cancelQueries({ queryKey });
    client.setQueryData<ListedRepeats>(queryKey, (was) =>
      was === undefined ? was : { ...was, repeats: [...to(was.repeats)] },
    );
  };
  const hold = (repeat: ItemRepeat): Promise<void> =>
    change((was) => was.map((each) => (each.id === repeat.id ? repeat : each)));
  const takeOut = (repeatId: string): Promise<void> =>
    change((was) => was.filter(({ id }) => id !== repeatId));
  const readOne = async (repeatId: string): Promise<ItemRepeat | null> => {
    try {
      const repeat = await api.itemRepeat(workspace.id, projectId, repeatId);
      await hold(repeat);
      return repeat;
    } catch (failure) {
      if (codeOf(failure) !== 'ITEM_REPEAT_NOT_FOUND') throw failure;
      await takeOut(repeatId);
      return null;
    }
  };
  return {
    readOne,
    readsOf: (repeatId) => ({
      readAgain: () => readOne(repeatId),
      hold,
      gone: () => takeOut(repeatId),
      itemsChanged,
    }),
    readAgain: () => client.invalidateQueries({ queryKey }),
  };
};
