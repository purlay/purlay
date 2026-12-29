/**
 * On the password's card, that a link of a server administrator chose it (D-503 §12): for as long as it is the account's
 * password, whether the notice was dismissed or not. Whoever used the link could have dismissed that.
 */
import type { PasswordByLink } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { notYouKey, ResetByMailLink } from '../../password/not-you';

export const PasswordByLinkLine = ({
  use: { usedAt, madeBy, resetByMail },
}: {
  readonly use: PasswordByLink;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const when = format.absolute(usedAt);
  return (
    <div className="flex items-center justify-between gap-6 border-b-hairline border-border-subtle px-6 py-4 max-narrow:flex-col max-narrow:items-start max-narrow:gap-3 max-narrow:px-4">
      <p className="min-w-0 text-pretty break-words text-label font-normal text-ink-muted">
        {madeBy === null
          ? t('passwordLink.bodyUnnamed', { when })
          : t('settings.account.password.byLink', { when, name: madeBy })}{' '}
        {t(notYouKey(resetByMail))}
      </p>
      {resetByMail && (
        <div className="shrink-0">
          <ResetByMailLink />
        </div>
      )}
    </div>
  );
};
