/** A card's "could not be loaded" in All unreads, with its Retry (#2560). */
import { useLayoutEffect, useRef } from 'react';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { cn } from '../../../ui/cn';
import { listRowClasses } from '../../../ui/list-column';

const isNowhere = (): boolean =>
  document.activeElement === null || document.activeElement === document.body;

const FOCUSABLE = 'a[href], button:not(:disabled)';

/**
 * Retry keeps the focus it was pressed with: a busy button cannot hold it, so it is given back when the answer failed again,
 * and goes to what stands in the row's place when the row went. Focus the person moved meanwhile is not taken back.
 */
export const FailureRow = ({
  busy,
  onRetry,
}: {
  readonly busy: boolean;
  readonly onRetry: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const row = useRef<HTMLLIElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const held = useRef(false);
  useLayoutEffect(() => {
    if (!busy && held.current && isNowhere()) button.current?.focus({ preventScroll: true });
  }, [busy]);
  useLayoutEffect(() => {
    const gone = row.current;
    const list = gone?.parentElement;
    const main = gone?.closest('main');
    return (): void => {
      if (!held.current || gone == null || list == null) return;
      const place = [...list.children].indexOf(gone);
      // Once what replaces the row is drawn.
      queueMicrotask(() => {
        if (gone.isConnected || !isNowhere()) return;
        const successor = list.isConnected
          ? (list.children[place] ?? list.lastElementChild)?.querySelector<HTMLElement>(FOCUSABLE)
          : main?.querySelector<HTMLElement>('h1');
        successor?.focus({ preventScroll: true });
      });
    };
  }, []);
  return (
    <li
      ref={row}
      className={cn(
        'flex items-center gap-3 px-5 py-3 text-label text-danger-text max-narrow:px-4',
        listRowClasses,
      )}
    >
      <span role="alert">{t('unreads.failed')}</span>
      <Button
        ref={button}
        variant="secondary"
        busy={busy}
        onFocus={() => {
          held.current = true;
        }}
        onBlur={(event) => {
          // Turned busy it loses the focus by itself; that is not the person leaving it.
          if (!event.currentTarget.disabled) held.current = false;
        }}
        onClick={onRetry}
      >
        {t('common.retry')}
      </Button>
    </li>
  );
};
