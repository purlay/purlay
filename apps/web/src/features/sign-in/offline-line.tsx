/**
 * The sentence that there is no connection. It goes when the connection comes back; focus that was on it then goes back to the
 * step (`onGone`), never to the page. Looked at before the sentence leaves the page, which is when it still has the focus.
 */
import { useLayoutEffect } from 'react';
import { Icon } from '../../components/icon';
import { useI18n } from '../../i18n/i18n-provider';

export const OfflineLine = ({
  line,
  onGone,
}: {
  readonly line: React.RefObject<HTMLParagraphElement | null>;
  readonly onGone: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  useLayoutEffect(() => {
    const element = line.current;
    return (): void => {
      if (element !== null && document.activeElement === element) onGone();
    };
  }, [line, onGone]);
  return (
    <p
      ref={line}
      tabIndex={-1}
      className="flex items-start gap-2 text-left text-label text-ink-muted"
    >
      <span className="mt-0-5 inline-flex shrink-0">
        <Icon name="info" />
      </span>
      {t('signIn.offline')}
    </p>
  );
};
