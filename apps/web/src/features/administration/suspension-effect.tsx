/** What suspending an account leaves behind, said before it is done: the workspaces nobody else who can sign in owns. */
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import type { ServerUser, ServerUserDetail } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { useAdministrationClient } from './context';

/** How long a suspension waits to learn what it leaves behind: it may be urgent, and a slow server must not hold it. */
const SUSPENSION_CHECK_MAX_MS = 5_000;

const SuspensionEffect = ({
  name,
  query,
}: {
  readonly name: string;
  readonly query: UseQueryResult<ServerUserDetail>;
}): React.JSX.Element | null => {
  const { t, format } = useI18n();
  if (query.isFetching)
    return (
      <p role="status" className="text-body text-ink-muted">
        {t('admin.suspendEffect.checking')}
      </p>
    );
  if (query.data === undefined || query.isError)
    return (
      <p role="alert" className="text-body text-danger-text">
        {t('admin.suspendEffect.unknown', { name })}
      </p>
    );
  const { count, workspaceNames } = query.data.soleOwnerships;
  if (count === 0) return null;
  const more = count - workspaceNames.length;
  return (
    <p role="status" className="text-body text-ink break-words">
      {t('admin.suspendEffect.ownerless', {
        workspaces: format.list([
          ...workspaceNames,
          ...(more > 0 ? [t('admin.suspendEffect.more', { count: more })] : []),
        ]),
      })}
    </p>
  );
};

/**
 * For the dialog that asks before `user` is suspended; `null` while it asks about nothing of the kind.
 * Read as it opens, never from what was held: another owner may have gone meanwhile.
 */
export const useSuspensionEffect = (
  user: ServerUser | null,
): { readonly checking: boolean; readonly said: React.JSX.Element | null } => {
  const client = useAdministrationClient();
  const query = useQuery({
    queryKey: keys.serverUser(user?.id ?? '', undefined),
    queryFn: async ({ signal }) =>
      await client.user(
        user?.id ?? '',
        undefined,
        AbortSignal.any([signal, AbortSignal.timeout(SUSPENSION_CHECK_MAX_MS)]),
      ),
    enabled: user !== null,
    staleTime: 0,
    retry: false,
  });
  return {
    checking: user !== null && query.isFetching,
    said: user === null ? null : <SuspensionEffect name={user.displayName} query={query} />,
  };
};
