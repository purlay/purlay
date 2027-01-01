/**
 * The account's own cards, the same in a workspace's settings and on the page of an account that is in none (D-534):
 * the ways in, the second step, the places it is signed in, the person's data, and the end of the account (D-562).
 * What only a workspace has is handed in by the page that stands in one.
 */
import { useState } from 'react';
import { useMySignIn } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { EraseAccountDialog } from '../../shell/erase-account-dialog';
import { useSignInAgain } from '../../shell/sign-out';
import { SettingsCard, SettingsRow } from '../page';
import { DevicesCard } from './devices-card';
import { MyDataCard } from './export';
import { TwoFactorCard, TwoFactorWithoutPassword } from './two-factor-card';
import { WaysInCard } from './ways-in-card';

/**
 * Only an account that has a password has a second step to guard it with (D-236). Without one, a step that is on is still
 * said, with whom to ask (D-504 §2); nothing else is drawn, since the provider guards the way in.
 */
const SecondStep = (): React.JSX.Element | null => {
  const signIn = useMySignIn();
  if (signIn.data === undefined) return null;
  const { email, hasPassword, twoFactor, twoFactorRequired, backupCodesLeft } = signIn.data;
  if (!hasPassword)
    return twoFactor ? <TwoFactorWithoutPassword backupCodesLeft={backupCodesLeft} /> : null;
  return (
    <TwoFactorCard
      email={email}
      enabled={twoFactor}
      required={twoFactorRequired}
      backupCodesLeft={backupCodesLeft}
    />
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
  const signInAgain = useSignInAgain();
  const [erasing, setErasing] = useState(false);
  return (
    <>
      <WaysInCard />
      {identities}
      <SecondStep />
      <DevicesCard />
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
    </>
  );
};
