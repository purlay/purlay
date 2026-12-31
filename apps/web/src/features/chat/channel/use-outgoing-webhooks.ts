import { useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';
import type { OutgoingWebhook } from '@purlay/types';
import { useApi } from '../../../data/api-provider';
import { acceptWebhook } from './webhook-cache';

/** A channel's outgoing webhooks, and how the list is read again: with the row that was accepted, without one revoked, or as it is. */
export const useOutgoingWebhooks = (
  channelId: string,
): {
  readonly query: UseQueryResult<OutgoingWebhook[]>;
  readonly reread: (id: string, row: OutgoingWebhook | 'revoke' | undefined) => Promise<void>;
} => {
  const api = useApi();
  const client = useQueryClient();
  const query = useQuery({
    queryKey: ['outgoing-webhooks', channelId],
    queryFn: async ({ signal }) => await api.outgoingWebhooks(channelId, signal),
  });
  const reread = async (id: string, row: OutgoingWebhook | 'revoke' | undefined): Promise<void> => {
    if (row === undefined)
      await client.invalidateQueries({ queryKey: ['outgoing-webhooks', channelId] });
    else
      await acceptWebhook(
        client,
        ['outgoing-webhooks', channelId],
        id,
        row === 'revoke' ? null : row,
      );
  };
  return { query, reread };
};
