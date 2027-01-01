/**
 * In the password's row, that a link of a server administrator chose it (D-503 §12): for as long as it is the account's
 * password, whether the notice was dismissed or not. Whoever used the link could have dismissed that.
 */
import type { PasswordByLink } from '@purlay/types';
import { useI18n } from '../../../i18n/i18n-provider';
import { notYouKey, ResetByMailLink } from '../../password/not-you';
import { AccountNote } from './account-row';

export const PasswordByLinkNote = ({
  use: { usedAt, madeBy, resetByMail },
}: {
  readonly use: PasswordByLink;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const when = format.absolute(usedAt);
  return (
    <>
      <AccountNote>
        {madeBy === null
          ? t('passwordLink.bodyUnnamed', { when })
          : t('settings.account.password.byLink', { when, name: madeBy })}{' '}
        {t(notYouKey(resetByMail))}
      </AccountNote>
      {resetByMail && (
        <span className="mt-2">
          <ResetByMailLink />
        </span>
      )}
    </>
  );
};
