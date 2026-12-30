/**
 * A password chosen as the link makes the account (D-540 §9): the card behind **Choose a password too**. A choice, so there is
 * always the way on without one. The link signs the person in first and the new session sets the password: a password that is
 * refused after that leaves them in, the form asks again without the link, and going on is one press.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { LogoMark } from '../../ui/notice';
import { ChoosePasswordForm } from './choose-password-form';
import { DoorCard } from './door-card';

export const PasswordBesideLink = ({
  email,
  spendLink,
  onSecondStep,
  onLinkGone,
  onBack,
  onSignedIn,
}: {
  readonly email: string;
  readonly spendLink: () => Promise<'signed-in' | 'second-step'>;
  /** Somebody made the account meanwhile, and it has a password and a second step of its own. */
  readonly onSecondStep: () => void;
  /** The link was used or ran out before the form was sent; with the refusal. */
  readonly onLinkGone: (caught: unknown) => void;
  /** Back to the link's card, nothing spent. */
  readonly onBack: () => void;
  /** On into the app, with a password or without; with the form's button, as it is drawn. */
  readonly onSignedIn: (pressed: HTMLElement | null) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const card = useRef<HTMLDivElement>(null);
  const [signedIn, setSignedIn] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    card.current?.querySelector<HTMLInputElement>('input[type="password"]')?.focus();
  }, []);

  const goOn = (): void => {
    onSignedIn(card.current?.querySelector<HTMLElement>('button[type="submit"]') ?? null);
  };

  const choose = async (password: string): Promise<void> => {
    setBusy(true);
    try {
      if (!signedIn) {
        if ((await spendLink()) === 'second-step') {
          onSecondStep();
          return;
        }
        setSignedIn(true);
      }
      await api.setFirstPassword(password);
    } finally {
      setBusy(false);
    }
    // A server that requires a second step of an account with a password holds this one from now on.
    void client.invalidateQueries({ queryKey: keys.me });
    goOn();
  };

  const refused = (caught: unknown): boolean => {
    if (!isApiError(caught)) return false;
    if (caught.code === 'SIGN_IN_LINK_NOT_FOUND') {
      onLinkGone(caught);
      return true;
    }
    // Set by a press whose answer was lost: there is nothing left to do here.
    if (caught.code === 'PASSWORD_NOT_OFFERED' && caught.reason === 'already-set') {
      goOn();
      return true;
    }
    return false;
  };

  return (
    <DoorCard view="password">
      <LogoMark />
      <div className="flex w-full flex-col items-center gap-2">
        <h1 className="text-balance text-display">{t('settings.account.firstPassword.title')}</h1>
        <p role="status" className="max-w-full text-balance break-words text-body text-ink-muted">
          {t(signedIn ? 'signIn.link.passwordLeft' : 'signIn.link.passwordFor', { email })}
        </p>
      </div>
      <div ref={card} className="flex w-full flex-col gap-2">
        <ChoosePasswordForm
          label={t('settings.account.firstPassword.title')}
          passwordLabel={t('signIn.reset.new')}
          submit={t(
            signedIn ? 'settings.account.firstPassword.submit' : 'signIn.link.setAndSignIn',
          )}
          notDone={t('settings.account.firstPassword.failed')}
          email={email}
          name=""
          onChoose={choose}
          onRefused={refused}
        />
        <Button
          variant="ghost"
          className="w-full"
          disabled={busy}
          onClick={signedIn ? goOn : onBack}
        >
          {t(signedIn ? 'signIn.link.goOn' : 'signIn.link.passwordBack')}
        </Button>
      </div>
    </DoorCard>
  );
};
