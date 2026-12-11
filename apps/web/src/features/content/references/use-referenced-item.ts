/**
 * What one reference on the screen is for this reader (D-391), asked through the batch every chip shares, so the screen asks
 * once for all its ids. Each id is a query of its own under the workspace's items (`keys.referencedItem`): a sign-out or an
 * access change forgets it, a change to an item that refreshes the workspace's items refreshes it, and two chips of one id
 * share one answer.
 *
 * - **No chip, the label.** A workspace whose resolve is a route nobody has (a guest let into chat alone, D-371) answers
 *   `404 ROUTE_NOT_FOUND` once; it is remembered and never asked again, and its texts draw the labels their authors typed. A
 *   failure (the network, the server) draws the label too: it says nothing of the item, so it is never "Unavailable".
 * - **Unavailable** is an id the answer leaves out: deleted, of another workspace or not this reader's are one answer.
 */
import { skipToken, useQuery, useQueryClient, type QueryClient } from '@tanstack/react-query';
import type { ReferencedItem } from '@purlay/types';
import type { ShellApi } from '../../../data/api';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { referenceBatch, type ReferenceBatch } from './reference-batch';

export type ReferenceView =
  | { readonly kind: 'label' }
  | { readonly kind: 'loading' }
  | { readonly kind: 'unavailable' }
  | { readonly kind: 'item'; readonly item: ReferencedItem };

/** One batch per cache: a page's chips share it, and a test's own cache has its own. */
const batches = new WeakMap<QueryClient, ReferenceBatch>();

const batchOf = (client: QueryClient, api: ShellApi): ReferenceBatch => {
  const known = batches.get(client);
  if (known !== undefined) return known;
  const made = referenceBatch((workspaceId, ids) => api.referencedItems(workspaceId, ids));
  batches.set(client, made);
  return made;
};

export const useReferencedItem = (workspaceId: string, id: string): ReferenceView => {
  const client = useQueryClient();
  const api = useApi();
  const closed =
    useQuery<boolean>({ queryKey: keys.referencesClosed(workspaceId), queryFn: skipToken }).data ===
    true;
  const query = useQuery({
    queryKey: keys.referencedItem(workspaceId, id),
    queryFn: closed
      ? skipToken
      : async (): Promise<ReferencedItem | null> => {
          try {
            return await batchOf(client, api).load(workspaceId, id);
          } catch (error) {
            if (isApiError(error) && error.code === 'ROUTE_NOT_FOUND')
              client.setQueryData(keys.referencesClosed(workspaceId), true);
            throw error;
          }
        },
  });
  // An answer already drawn stays drawn through a failed refresh; with none, the label.
  if (query.data !== undefined)
    return query.data === null ? { kind: 'unavailable' } : { kind: 'item', item: query.data };
  if (closed || query.isError) return { kind: 'label' };
  return { kind: 'loading' };
};
