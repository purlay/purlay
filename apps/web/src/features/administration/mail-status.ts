import type { ServerMailFailing, ServerMailStatus } from '@purlay/types';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { keys } from '../../data/keys';
import { useAdministrationClient } from './context';

/** Letters failing to leave as the status read says it; null while they go, and while it is not yet read. */
export const failingOf = (status: ServerMailStatus | undefined): ServerMailFailing | null =>
  status?.failing ?? null;

/** The state of the server's mail: the last test letter, and whether letters are failing to leave (#3045). */
export const useMailStatus = (): UseQueryResult<ServerMailStatus> => {
  const client = useAdministrationClient();
  return useQuery({
    queryKey: keys.serverMailTest,
    queryFn: async ({ signal }) => await client.mailStatus(signal),
    retry: false,
  });
};
