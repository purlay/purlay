/** The sign-in card's one sentence for somebody who has no account yet: how one is made on this server. */
import type { AuthMethods } from '@purlay/types';
import { useI18n } from '../../i18n/i18n-provider';
import { Link } from '../../router/router-provider';
import { administratorAdds } from './administrator-adds';

export const AccountLine = ({ methods }: { readonly methods: AuthMethods }): React.JSX.Element => {
  const { t } = useI18n();
  if (administratorAdds(methods))
    return <p className="text-pretty">{t('signIn.byAdministrator')}</p>;
  if (methods.signUp === 'invite-only')
    return <p className="text-pretty">{t('signIn.byInvitation')}</p>;
  return (
    <p className="text-pretty">
      {t('signIn.createAccount.prompt')}{' '}
      <Link to="signUp" className="sign-in-link">
        {t('signIn.createAccount.action')}
      </Link>
    </p>
  );
};
