import { useI18n } from '../i18n/i18n-provider';
import { cn } from './cn';
import { Icon } from '../components/icon';

/**
 * A list that is shown but could not be brought up to date: said above it, with Retry — whether it
 * holds something or nothing, since an empty list may be the one that is behind. Where it stands, and so its side room, is
 * its place's to say (`className`).
 */
export const StaleBanner = ({
  message,
  onRetry,
  className,
}: {
  readonly className?: string;
  readonly message: string;
  readonly onRetry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <p
      role="alert"
      className={cn('flex items-center gap-2 py-3 text-label text-danger-text', className)}
    >
      <Icon name="failed" size="sm" />
      {message}
      <span aria-hidden="true" data-separator="">
        ·
      </span>
      <button type="button" className="underline" onClick={onRetry}>
        {t('common.retry')}
      </button>
    </p>
  );
};
