/** One account's details, over the list: when it was made and last seen, its sessions, and the workspaces it is in. */
import { useQuery } from '@tanstack/react-query';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Dialog } from '../../ui/dialog';
import { useAdministrationClient } from './context';
import { Facts, Pagination, QueryState, usePages } from './parts';

export const UserDetail = ({
  id,
  onClose,
}: {
  readonly id: string;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t, format } = useI18n();
  const pages = usePages();
  const query = useQuery({
    queryKey: keys.serverUser(id, pages.after),
    queryFn: async ({ signal }) => await client.user(id, pages.after, signal),
    retry: false,
  });
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
      title={t('admin.details')}
      description={t('admin.users.body')}
      closeLabel={t('common.close')}
    >
      <QueryState query={query}>
        {(data) => (
          <>
            <div className="flex flex-col gap-1">
              <h3 className="text-heading text-ink break-words">{data.user.displayName}</h3>
              <p className="text-caption text-ink-muted break-all">
                @{data.user.username} · {data.user.email}
              </p>
            </div>
            <Facts
              flush
              items={[
                [t('admin.created'), format.absolute(data.user.createdAt)],
                [
                  t('admin.lastSeen'),
                  data.lastSeenAt === null
                    ? t('admin.lastSeen.unknown')
                    : t('admin.lastSeen.since', { when: format.absolute(data.lastSeenAt) }),
                ],
                [t('admin.sessions'), data.activeSessions],
              ]}
            />
            <section className="flex flex-col gap-1">
              <h3 className="text-label text-ink-muted">{t('admin.memberships')}</h3>
              {data.memberships.length === 0 ? (
                // A line, not the page's empty state: in a dialog's section a framed glyph outweighs the facts above it.
                <p role="status" className="py-2 text-body text-ink-muted">
                  {t('admin.empty')}
                </p>
              ) : (
                <ul className="divide-y-hairline divide-border-subtle">
                  {data.memberships.map((m) => (
                    <li
                      key={m.workspaceId}
                      className="flex items-baseline justify-between gap-4 py-2"
                    >
                      <span className="min-w-0 text-body text-ink break-words">
                        {m.workspaceName}
                      </span>
                      <span className="shrink-0 text-caption text-ink-muted">
                        {t(`members.role.${m.role}`)}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <Pagination pages={pages} nextCursor={data.nextCursor} busy={query.isFetching} />
          </>
        )}
      </QueryState>
    </Dialog>
  );
};
