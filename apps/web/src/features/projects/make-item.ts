/**
 * One item sent to be made, once (#2850): a request whose answer was lost, sent again as it was, goes under the id it had, so the
 * server answers with the item it made then. Asked with other words it is another item, under an id of its own: answered with the
 * first, what the person wrote since would be gone.
 */
import { useRef } from 'react';
import type { CreateWorkItemRequest, WorkItem } from '@purlay/types';
import { codeOf } from '../../data/failure';
import { newId } from '../../data/server-time';
import { useWorkspace } from '../shell/workspace';
import { useProjectsApi } from './projects-api';

export type MakeItem = (request: CreateWorkItemRequest) => Promise<WorkItem>;

/**
 * Sends it under the id, and where that is taken at once under a new one: what an earlier press had made may be in the trash by
 * now, which keeps its id, and the person asks for the item all the same.
 */
export const underFreeId = async <Made>(
  id: string,
  send: (id: string) => Promise<Made>,
  freeId: (taken: string) => string = newId,
): Promise<Made> => await underFree(id, send, freeId);

/** The same for whatever carries the ids: a list of items, each with its own. */
export const underFree = async <Asked, Made>(
  asked: Asked,
  send: (asked: Asked) => Promise<Made>,
  free: (taken: Asked) => Asked,
): Promise<Made> => {
  try {
    return await send(asked);
  } catch (failure) {
    if (codeOf(failure) !== 'WORK_ITEM_ID_REUSED') throw failure;
    return await send(free(asked));
  }
};

export const useMakeItem = (): MakeItem => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  // The ids of what was sent and not known to be made, by what was sent. One still on its way is not here: the same title typed
  // twice in a row is two items.
  const unanswered = useRef(new Map<string, string>());
  return async (request): Promise<WorkItem> => {
    const said = JSON.stringify(request);
    return await underFreeId(unanswered.current.get(said) ?? newId(), async (id) => {
      unanswered.current.delete(said);
      try {
        return await api.createWorkItem(workspace.id, { ...request, id });
      } catch (failure) {
        unanswered.current.set(said, id);
        throw failure;
      }
    });
  };
};
