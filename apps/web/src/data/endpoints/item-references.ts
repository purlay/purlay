// What a reader is told of the work items a text refers to (D-391): one resolve for every chip on the screen. The shell's,
// not the projects module's: a message draws its chips without that module's chunk.
import {
  ItemMentionPage,
  MessageMentionPage,
  ReferencedItems,
  type ReferencedItem,
} from '@purlay/types';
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
  /** The descriptions, comments and finishing reasons that refer to an item (D-391), newest first, a page from `cursor` (D-395). */
  readonly itemMentions: (
    workspaceId: string,
    itemId: string,
    page?: { readonly cursor?: string; readonly limit?: number },
    signal?: AbortSignal,
  ) => Promise<ItemMentionPage>;
  /** The messages that refer to an item, as the reader may read them, newest first, a page before `before`. */
  readonly recordMentions: (
    workspaceId: string,
    itemId: string,
    page?: { readonly before?: string; readonly limit?: number },
    signal?: AbortSignal,
  ) => Promise<MessageMentionPage>;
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
  itemMentions: (workspaceId, itemId, page, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/work-items/${at(itemId)}/mentions`,
      ItemMentionPage,
      options({ query: { cursor: page?.cursor, limit: page?.limit } }, signal),
    ),
  recordMentions: (workspaceId, itemId, page, signal) =>
    http.request(
      'GET',
      `/api/workspaces/${at(workspaceId)}/record-mentions`,
      MessageMentionPage,
      options(
        {
          query: {
            module: 'projects',
            type: 'work_item',
            id: itemId,
            before: page?.before,
            limit: page?.limit,
          },
        },
        signal,
      ),
    ),
});
