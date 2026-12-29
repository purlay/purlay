import { useI18n } from '../i18n/i18n-provider';
import { Icon } from '../components/icon';

/**
 * A list that is shown but could not be brought up to date: said above it, with Retry — whether it
 * holds something or nothing, since an empty list may be the one that is behind.
 */
export const StaleBanner = ({
  message,
  onRetry,
}: {
  readonly message: string;
  readonly onRetry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <p role="alert" className="flex items-center gap-2 px-4 py-3 text-label text-danger-text">
      <Icon name="failed" size="sm" />
      {message}
      <span aria-hidden="true">·</span>
      <button type="button" className="underline" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </p>
  );
};
