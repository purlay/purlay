/**
 * The way out for somebody whose password a link chose without them (D-503 §12), said by the notice and by the account's page
 * alike. They do not know the password and cannot change it by it: a reset is mailed to them, or where none would be, they are
 * sent to the people who run the server.
 */
import { useI18n } from '../../i18n/i18n-provider';
import type { PlainKey } from '../../i18n/types';
import { Link } from '../../router/router-provider';
import { buttonStyle } from '../../ui/button';
import { useSession } from '../session/session';
import { holdAddress } from '../sign-in/reset-handoff';

export const notYouKey = (resetByMail: boolean): PlainKey =>
  resetByMail ? 'passwordLink.notYou' : 'passwordLink.notYouNoMail';

/** To the reset, their address filled in. */
export const ResetByMailLink = (): React.JSX.Element => {
  const { t } = useI18n();
  const { user } = useSession();
  return (
    <Link
      to="signInReset"
      className={buttonStyle('secondary')}
      onClick={() => {
        holdAddress(user.email);
      }}
    >
      {t('passwordLink.reset')}
    </Link>
  );
};
