/**
 * `/sign-in/reset` — choosing a new password (D-363 §9). Without a link it is the card that asks for one; with one
 * (`/sign-in/reset#<token>`, the token in the fragment as a sign-in link's is, D-138 §4) it is the card that spends
 * it. The token leaves the address as the page reads it, so it is in no history, no screen being shared and no log.
 * A fragment that is not a token is said to be incomplete, on the card that asks for a new link.
 */
import { useEffect, useMemo, useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { browserInvitationPorts } from '../invitations/pending';
import { PasswordResetAsk } from './password-reset-ask';
import { PasswordResetChoose } from './password-reset-choose';

const FRAGMENT = /^#([0-9a-f]{64})$/;

/** The token a reset link carried, or nothing for a fragment that is not one. */
export const readResetToken = (hash: string): string | null => FRAGMENT.exec(hash)?.[1] ?? null;

export const PasswordResetScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const [arrived, setArrived] = useState(() => ({
    hash: window.location.hash,
    token: readResetToken(window.location.hash),
  }));
  const ports = useMemo(browserInvitationPorts, []);

  // The secret leaves the address bar, the history and any screen being shared.
  useEffect(() => {
    if (window.location.hash !== '') ports.replace(href('signInReset'));
  }, [ports]);

  // A link pasted into the tab that already shows this page changes only the fragment: the page is not loaded again.
  useEffect(() => {
    const read = (): void => {
      if (window.location.hash === '') return;
      setArrived({ hash: window.location.hash, token: readResetToken(window.location.hash) });
      ports.replace(href('signInReset'));
    };
    window.addEventListener('hashchange', read);
    return (): void => {
      window.removeEventListener('hashchange', read);
    };
  }, [ports]);

  if (arrived.token !== null)
    return <PasswordResetChoose key={arrived.token} token={arrived.token} />;
  return <PasswordResetAsk {...(arrived.hash === '' ? {} : { note: t('signIn.reset.missing') })} />;
};
