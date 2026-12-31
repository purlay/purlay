/**
 * The account's own cards, the same in a workspace's settings and on the page of an account that is in none (D-534):
 * the ways in, the password and the second step, the devices, signing out, the person's data, and the end of the account.
 * What only a workspace has is handed in by the page that stands in one.
 */
import { useState } from 'react';
import { useMySignIn } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { ConfirmDialog } from '../../../ui/confirm-dialog';
import { EraseAccountDialog } from '../../shell/erase-account-dialog';
import { useSignInAgain, useSignOut } from '../../shell/sign-out';
import { SettingsCard, SettingsRow } from '../page';
import { ChangePasswordCard } from './change-password-card';
import { DevicesCard } from './devices-card';
import { MyDataCard } from './export';
import { PasswordLetterCard } from './password-letter-card';
import { SetPasswordCard } from './set-password-card';
import { SignInCard } from './sign-in-card';
import { TwoFactorCard, TwoFactorWithoutPassword } from './two-factor-card';

/**
 * Only an account that has a password has one to change, or to guard with a second step (D-236). One that has none may set
 * its first where the server says so (D-481). Without one, a step that is on is still said, with whom to ask (D-504 §2);
 * nothing else is drawn, since the provider guards the way in.
 */
const PasswordSection = (): React.JSX.Element | null => {
  const signIn = useMySignIn();
  if (signIn.data === undefined) return null;
  const { email, hasPassword, canSetPassword, passwordAfterLetter } = signIn.data;
  const { passwordByLink, twoFactor, twoFactorRequired, backupCodesLeft } = signIn.data;
  return hasPassword ? (
    <>
      <ChangePasswordCard email={email} byLink={passwordByLink} />
      <TwoFactorCard
        email={email}
        enabled={twoFactor}
        required={twoFactorRequired}
        backupCodesLeft={backupCodesLeft}
      />
    </>
  ) : (
    <>
      {canSetPassword === true && <SetPasswordCard email={email} />}
      {passwordAfterLetter === true && <PasswordLetterCard email={email} />}
      {twoFactor && <TwoFactorWithoutPassword backupCodesLeft={backupCodesLeft} />}
    </>
  );
};

interface AccountCardsProps {
  /** Under the ways in: the company identities of the workspace. */
  readonly identities?: React.ReactNode;
  /** Before the person's data: what the workspace's modules keep of their account. */
  readonly connections?: React.ReactNode;
  /** First in the danger card: leaving the workspace. */
  readonly leaving?: React.ReactNode;
}

export const AccountCards = ({
  identities,
  connections,
  leaving,
}: AccountCardsProps): React.JSX.Element => {
  const { t } = useI18n();
  const leave = useSignOut();
  const signInAgain = useSignInAgain();
  const [confirming, setConfirming] = useState(false);
  const [erasing, setErasing] = useState(false);
  return (
    <>
      <SignInCard />
      {identities}
      <PasswordSection />
      <DevicesCard />
      <SettingsCard title={t('settings.account.sessions')}>
        <SettingsRow
          label={t('settings.account.here')}
          description={t('settings.account.hereHint')}
        >
          <Button
            glyph="sign-out"
            onClick={() => {
              leave('here');
            }}
          >
            {t('user.signOut')}
          </Button>
        </SettingsRow>
        <SettingsRow
          label={t('user.signOutEverywhere')}
          description={t('user.signOutEverywhere.body')}
        >
          <Button
            glyph="sign-out"
            onClick={() => {
              setConfirming(true);
            }}
          >
            {t('user.signOutEverywhere.entry')}
          </Button>
        </SettingsRow>
      </SettingsCard>
      {connections}
      <MyDataCard />
      <SettingsCard title={t('settings.account.danger')} tone="danger">
        {leaving}
        <SettingsRow label={t('erase.title')} description={t('settings.account.eraseHint')}>
          <Button
            variant="dangerQuiet"
            className="max-narrow:-ml-3"
            glyph="delete"
            onClick={() => {
              setErasing(true);
            }}
          >
            {t('erase.entry')}
          </Button>
        </SettingsRow>
      </SettingsCard>
      <EraseAccountDialog
        open={erasing}
        onOpenChange={setErasing}
        onSignOut={() => {
          signInAgain('erase');
        }}
      />
      <ConfirmDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('user.signOutEverywhere.title')}
        description={t('user.signOutEverywhere.body')}
        confirmLabel={t('user.signOutEverywhere')}
        confirmGlyph="sign-out"
        onConfirm={() => {
          leave('everywhere');
        }}
      />
    </>
  );
};
