// What a reader is told of the work items a text refers to (D-391): one resolve for every chip on the screen. The shell's,
// not the projects module's: a message draws its chips without that module's chunk.
import { ReferencedItems, type ReferencedItem } from '@purlay/types';
import type { Http } from '../http';
import { at, options } from './request';

export interface ItemReferencesApi {
  /** The items of these ids the reader may see, in the order asked; any other id is absent (at most 100). */
  readonly referencedItems: (
    workspaceId: string,
    ids: readonly string[],
    signal?: AbortSignal,
  ) => Promise<readonly ReferencedItem[]>;
  /** What the item picker offers for the words typed (D-393): at most 8 items of the workspace the reader may see. */
  readonly referenceCandidates: (
    workspaceId: string,
    words: string,
    signal?: AbortSignal,
  ) => Promise<readonly ReferencedItem[]>;
}

export const createItemReferencesApi = (http: Http): ItemReferencesApi => ({
  referencedItems: async (workspaceId, ids, signal) =>
    (
      await http.request(
        'GET',
        `/api/workspaces/${at(workspaceId)}/work-item-references`,
        ReferencedItems,
        options({ query: { ids: ids.join(',') } }, signal),
      )
    ).data,
  referenceCandidates: async (workspaceId, words, signal) =>
    (
      await http.request(
        'GET',
        `/api/workspaces/${at(workspaceId)}/work-item-reference-candidates`,
        ReferencedItems,
        options({ query: { q: words } }, signal),
      )
    ).data,
});
