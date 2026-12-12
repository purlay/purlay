/**
 * How a pasted item's address becomes its chip in the formatted editor (D-393): only an address of this workspace on this site,
 * and only once the server says the author may see the item; its key is the label written. Where projects is not offered to
 * the reader nothing is read, and an address stays the link it was.
 */
import { skipToken, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { useApi } from '../../../data/api-provider';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { itemIdOfAddress } from '../../../router/project-addresses';
import { useRunsIfAny } from '../../session/session';
import { useWorkspaceIfAny } from '../../shell/workspace';
import type { ItemLinks } from '../editing/rich-editor';

export const useItemLinks = (): ItemLinks | undefined => {
  const api = useApi();
  const client = useQueryClient();
  const { t } = useI18n();
  const scope = useWorkspaceIfAny();
  const runs = useRunsIfAny('projects');
  const workspaceId = scope?.workspace.id ?? null;
  const slug = scope?.workspace.slug ?? null;
  const closed =
    useQuery<boolean>({
      queryKey: keys.referencesClosed(workspaceId ?? ''),
      queryFn: skipToken,
    }).data === true;
  const noKey = t('picker.itemLabel');
  return useMemo(() => {
    if (workspaceId === null || slug === null || !runs || closed) return undefined;
    return {
      idOf: (words): string | null => itemIdOfAddress(words, slug, window.location.origin),
      labelOf: async (id): Promise<string | null> => {
        try {
          const [item] = await api.referencedItems(workspaceId, [id]);
          if (item === undefined) return null;
          client.setQueryData(keys.referencedItem(workspaceId, id), item);
          return item.key ?? noKey;
        } catch {
          // Not known: the address stays the link it was pasted as.
          return null;
        }
      },
    };
  }, [api, client, workspaceId, slug, runs, closed, noKey]);
};
