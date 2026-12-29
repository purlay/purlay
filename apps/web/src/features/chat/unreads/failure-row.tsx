/** A card's "could not be loaded" in All unreads, with its Retry (#2560). */
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { listRowClasses } from '../../../ui/list-column';
import { useHeldFocus } from './held-focus';

/** Retry keeps the focus it was pressed with, or hands it to what took the row's place (`held-focus.ts`). */
export const FailureRow = ({
  busy,
  onRetry,
}: {
  readonly busy: boolean;
  readonly onRetry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const focus = useHeldFocus('li', busy);
  return (
    <li
      className={cn(
        'flex items-center gap-3 px-5 py-3 text-label text-danger-text max-narrow:px-4',
        listRowClasses,
      )}
    >
      <span role="alert">{t('unreads.failed')}</span>
      <Button {...focus} variant="secondary" busy={busy} onClick={onRetry}>
        {t('common.retry')}
      </Button>
    </li>
  );
};
