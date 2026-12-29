/**
 * `/sign-in/reset` — choosing a new password (D-363 §9). Without a link it is the card that asks for one; with one
 * (`/sign-in/reset#<token>`, the token in the fragment as a sign-in link's is, D-138 §4) it is the card that spends
 * it. The token has left the address by then (`link-door.tsx`).
 * A fragment that is not a token is said to be incomplete, on the card that asks for a new link.
 */
import { useI18n } from '../../i18n/i18n-provider';
import { PasswordResetAsk } from './password-reset-ask';
import { PasswordResetChoose } from './password-reset-choose';
import type { ArrivedLink } from './link-door';

export const PasswordResetScreen = ({
  link,
}: {
  readonly link: ArrivedLink;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { present, token } = link;
  if (token !== null) return <PasswordResetChoose key={token} token={token} />;
  return <PasswordResetAsk {...(present ? { note: t('signIn.reset.missing') } : {})} />;
};
