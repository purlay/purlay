/**
 * The titles of a pasted list made into items (D-535), all of them or none, in one request; said with one Undo, which takes back
 * those nobody has worked on since (`unmake-list.ts`).
 *
 * The ids go with what was asked, as one item's do (`make-item.ts`): a request whose answer was lost, sent again as it was, is
 * answered with the items it made then.
 */
import { useRef } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { CreateWorkItemRequest, CreateWorkItemsRequest, WorkItem } from '@purlay/types';
import { isApiError, isUnconfirmedMutation } from '../../data/errors';
import { keys } from '../../data/keys';
import { newIdOf } from '../../data/server-time';
import { useI18n } from '../../i18n/i18n-provider';
import { useWorkspace } from '../shell/workspace';
import { underFree } from './make-item';
import { followOwnWrites, timesMade } from './own-writes';
import { duringChange, type TakeBack } from './parts/last-changes';
import { useUndoable } from './parts/undoable';
import { requestDetail, useWorkToast } from './parts/work-toast';
import { useDescribeWorkFailure, useProjectsApi } from './projects-api';
import { useUnmakeList } from './unmake-list';

type Asked = CreateWorkItemsRequest['items'];

/** The item a refusal is of, by its place in the request, and which of its fields. */
const refusedPlace = (failure: unknown): { readonly at: number; readonly field: string } | null => {
  if (!isApiError(failure)) return null;
  for (const name of Object.keys(failure.fields)) {
    const [, at, field] = /^items\/(\d+)\/(\w+)/u.exec(name) ?? [];
    if (at !== undefined && field !== undefined) return { at: Number(at), field };
  }
  return null;
};

/** Why nothing was made, or that nobody here knows. */
const useFailureWords = (): ((
  failure: unknown,
  asked: readonly CreateWorkItemRequest[],
) => string) => {
  const { t } = useI18n();
  const describe = useDescribeWorkFailure();
  return (failure, asked) => {
    if (isUnconfirmedMutation(failure)) return t('projects.lines.unknown');
    const place = refusedPlace(failure);
    const title = place === null ? undefined : asked[place.at]?.title;
    // They all go under the same one, so it is no fault of a line.
    if (place?.field === 'parentId') return t('projects.lines.placeGone');
    if (title !== undefined) return t('projects.lines.failedOn', { title });
    if (isApiError(failure) && failure.wipLimit !== null)
      return t('projects.lines.overLimit', { limit: failure.wipLimit.limit });
    return `${t('projects.lines.failed')} ${describe(failure)}`;
  };
};

/** Makes an item of each request, `made` before they are said; answers whether they are made, as far as is known. */
export const useMakeList = (): ((
  asked: readonly CreateWorkItemRequest[],
  made: (items: readonly WorkItem[]) => Promise<void>,
) => Promise<boolean>) => {
  const { t } = useI18n();
  const api = useProjectsApi();
  const client = useQueryClient();
  const { workspace } = useWorkspace();
  const { show } = useWorkToast();
  const undoable = useUndoable();
  const unmake = useUnmakeList();
  const failureWords = useFailureWords();
  // What was sent and is not known to be made, by what it said. One still on its way is not here: a list pasted twice is two.
  const unanswered = useRef(new Map<string, Asked>());
  return async (asked, made) => {
    const said = JSON.stringify(asked);
    const underNewIds = (): Asked => asked.map((each, at) => ({ ...each, id: newIdOf(at) }));
    const first = unanswered.current.get(said) ?? underNewIds();
    // One toast for however many times it is sent.
    const tag = `made:${first[0]?.id ?? ''}`;
    return await duringChange(async (change) => {
      let items: readonly WorkItem[];
      try {
        const answer = await underFree(
          first,
          async (sent) => {
            unanswered.current.delete(said);
            try {
              return await api.createWorkItems(workspace.id, { items: sent });
            } catch (failure) {
              unanswered.current.set(said, sent);
              throw failure;
            }
          },
          underNewIds,
        );
        ({ items } = answer);
      } catch (failure) {
        change.end();
        show({
          tone: 'error',
          tag,
          message: failureWords(failure, asked),
          ...requestDetail(t, failure),
        });
        // They may be there: the screen shows them if they are.
        if (isUnconfirmedMutation(failure))
          void client.invalidateQueries({ queryKey: keys.workItems(workspace.id) });
        return false;
      }
      try {
        await made(items);
      } finally {
        // They are made, whatever came of what follows on it: said, with their Undo.
        change.end(() => {
          const times = timesMade(items);
          const takeBack: TakeBack = () => unmake(items, times);
          undoable.show(
            { glyph: 'check', tag, message: t('projects.lines.made', { count: items.length }) },
            takeBack,
          );
          followOwnWrites(times, takeBack);
        });
      }
      return true;
    });
  };
};
