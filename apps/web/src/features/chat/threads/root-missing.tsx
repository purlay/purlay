/** What stands in the thread panel while its root message is not there: still coming, not to be had, or not read. */
import { Icon } from '../../../components/icon';
import { useI18n } from '../../../i18n/i18n-provider';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';

export const RootMissing = ({
  failed,
  gone,
  onRetry,
}: {
  /** The read failed. */
  readonly failed: boolean;
  /** Read to the beginning, and no such message is there. */
  readonly gone: boolean;
  readonly onRetry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  if (failed) {
    return (
      <div role="alert" className="flex items-center gap-2 p-4 text-label text-danger-text">
        <Icon name="failed" size="sm" />
        {t('thread.rootError')}
        <span aria-hidden="true">·</span>
        <button type="button" className="underline" onClick={onRetry}>
          {t('common.retry')}
        </button>
      </div>
    );
  }
  if (gone) {
    return (
      <p role="status" className="p-4 text-label text-ink-muted">
        {t('thread.notHere')}
      </p>
    );
  }
  return (
    <LoadingStatus label={t('thread.loading')} className="flex flex-col gap-2 p-4">
      <Skeleton className="w-members" />
      <Skeleton className="w-sidebar" />
    </LoadingStatus>
  );
};
