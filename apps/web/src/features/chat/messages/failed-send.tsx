/** Under a message that was not sent: that it failed, why, and the two ways out (`UX.md` §3.1). */
import { useLayoutEffect, useRef } from 'react';
import { Icon } from '../../../components/icon';
import { failureKey, UNREACHED, type FailureCode } from '../../../data/failure';
import { useI18n } from '../../../i18n/i18n-provider';
import { ROW } from './active-row';

export const FailedSend = ({
  reason,
  forbiddenWord,
  onRetry,
  onDiscard,
}: {
  readonly reason: FailureCode | null;
  readonly forbiddenWord: string | undefined;
  readonly onRetry: () => void;
  readonly onDiscard: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const line = useRef<HTMLDivElement>(null);
  // The line goes when the send mends by itself or is tried again. Focus on one of its buttons goes to the
  // message, where the arrow keys go on; asked while the line is still drawn, so only its own focus is moved.
  useLayoutEffect(() => {
    const going = line.current;
    return (): void => {
      if (going?.contains(document.activeElement) === true)
        going.closest<HTMLElement>(ROW)?.focus({ preventScroll: true });
    };
  }, []);
  return (
    <div ref={line} className="mt-1 flex flex-wrap items-center gap-2 text-label text-danger-text">
      <Icon name="failed" size="sm" />
      <span>{t('delivery.failed')}</span>
      {reason !== null && (
        <span className="text-caption text-ink-muted">
          {UNREACHED.has(reason)
            ? t('delivery.unreached')
            : forbiddenWord === undefined
              ? t(failureKey(reason))
              : t('failure.forbiddenWordNamed', { word: forbiddenWord })}
        </span>
      )}
      <span aria-hidden="true">·</span>
      <button type="button" onClick={onRetry} className="underline">
        {t('delivery.retry')}
      </button>
      <span aria-hidden="true">·</span>
      <button type="button" onClick={onDiscard} className="underline">
        {t('delivery.delete')}
      </button>
    </div>
  );
};
