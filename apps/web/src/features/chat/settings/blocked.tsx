/**
 * Settings → Blocked people (D-478): whom the person blocks, in every workspace, newest first, and the way back for
 * each. Theirs alone — nobody else is shown it, whatever their role.
 */
import { useQuery } from '@tanstack/react-query';
import { useApi } from '../../../data/api-provider';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { nameOf } from '../../../lib/author';
import { Button } from '../../../ui/button';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { SettingsCard, SettingsPage, SettingsRow, cardRowClasses } from '../../settings/page';
import { useBlocking } from '../profile/block-person';
import { failureInPlace } from '../../../data/held-read';

export const BlockedPage = (): React.JSX.Element => {
  const { t, format } = useI18n();
  const api = useApi();
  const describe = useDescribeFailure();
  const { busy, unblock } = useBlocking();
  const blocks = useQuery({
    queryKey: keys.blocks,
    queryFn: async ({ signal }) => await api.blockedPeople(signal),
  });
  return (
    <SettingsPage
      title={t('settings.blocked.title')}
      description={t('settings.blocked.description')}
    >
      <SettingsCard title={t('settings.blocked.list')} description={t('settings.blocked.how')}>
        {blocks.data !== undefined ? (
          blocks.data.length === 0 ? (
            <div className={cardRowClasses}>
              <p className="text-body text-ink-muted">{t('settings.blocked.none')}</p>
            </div>
          ) : (
            blocks.data.map(({ user, blockedAt }) => {
              const name = nameOf(user, t('user.erased'));
              return (
                <SettingsRow
                  key={user.id}
                  label={name}
                  description={t('settings.blocked.since', { date: format.absolute(blockedAt) })}
                >
                  <Button
                    disabled={busy}
                    aria-label={t('settings.blocked.undoFor', { name })}
                    onClick={() => {
                      unblock(user);
                    }}
                  >
                    {t('block.undo')}
                  </Button>
                </SettingsRow>
              );
            })
          )
        ) : failureInPlace(blocks) ? (
          <div className={cardRowClasses}>
            <p role="alert" className="min-w-0 flex-1 text-body text-ink-muted">
              {describe(blocks.error)}
            </p>
            <Button
              onClick={() => {
                void blocks.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </div>
        ) : (
          <div className={cardRowClasses}>
            <LoadingStatus label={t('settings.blocked.loading')}>
              <Skeleton className="w-members" />
            </LoadingStatus>
          </div>
        )}
      </SettingsCard>
    </SettingsPage>
  );
};
