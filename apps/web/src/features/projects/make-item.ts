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

export const useMakeItem = (): MakeItem => {
  const api = useProjectsApi();
  const { workspace } = useWorkspace();
  // The ids of what was sent and not known to be made, by what was sent. One still on its way is not here: the same title typed
  // twice in a row is two items.
  const unanswered = useRef(new Map<string, string>());
  return async (request): Promise<WorkItem> => {
    const said = JSON.stringify(request);
    const id = unanswered.current.get(said) ?? newId();
    unanswered.current.delete(said);
    try {
      return await api.createWorkItem(workspace.id, { ...request, id });
    } catch (failure) {
      // An id that is taken makes nothing, however often it is sent.
      if (codeOf(failure) !== 'WORK_ITEM_ID_REUSED') unanswered.current.set(said, id);
      throw failure;
    }
  };
};
