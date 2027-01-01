/**
 * Sessions & account (D-146, D-562): how the person signs in, where they are signed in, leaving, and ending the account.
 *
 * *How you sign in* (`ways-in-card.tsx`) is one list of the ways in: the address, the password, and the accounts linked to
 * it, which can be removed (D-507). *Two-step verification* (D-236) sits under it, for an account that has the password it
 * guards.
 *
 * *Where you are signed in* (D-193, `devices-card.tsx`) lists each session, this one first, and signs out any of them, or
 * all of them at once (D-11), which asks first, because it signs out devices that are not in front of them.
 *
 * *Your data* (D-241) is a copy of what the server holds about the person, asked for and downloaded once,
 * as an owner's export of the workspace is (`export.tsx`) — just before the card that erases it.
 *
 * *Delete my account* is the dialog it has always been (D-139 §5) — typing the username is the confirmation — opened from a
 * card drawn in the danger tone, so what cannot be undone looks it and sits apart from what can. *Leave <workspace>*
 * (D-152) sits there too: it asks first, and the last owner is told to hand the workspace on.
 */
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { useRuns, useSession } from '../../session/session';
import { useSignOut } from '../../shell/sign-out';
import { SettingsCard, SettingsPage, SettingsRow } from '../page';
import { AccountCards } from './account-cards';
import { CompanyIdentitiesCard } from './company-identities';
import { CompanySessionNotice } from './company-parts';
import { GitHubWriteCard } from './github-issues';
import { LeaveWorkspaceRow } from './leave-workspace-row';

export const AccountPage = (): React.JSX.Element => {
  const { companyWorkspaceId } = useSession();
  return companyWorkspaceId === undefined ? <IndependentAccountPage /> : <CompanyAccountPage />;
};

const CompanyAccountPage = (): React.JSX.Element => {
  const { t } = useI18n();
  const signOut = useSignOut();
  return (
    <SettingsPage
      title={t('settings.account.title')}
      description={t('settings.account.description')}
    >
      <CompanySessionNotice />
      <CompanyIdentitiesCard />
      <SettingsCard title={t('settings.account.sessions')}>
        <SettingsRow
          label={t('settings.account.here')}
          description={t('settings.account.hereHint')}
        >
          <Button
            glyph="sign-out"
            onClick={() => {
              signOut('here');
            }}
          >
            {t('user.signOut')}
          </Button>
        </SettingsRow>
      </SettingsCard>
    </SettingsPage>
  );
};

const IndependentAccountPage = (): React.JSX.Element => {
  const { t } = useI18n();
  const chat = useRuns('chat');
  return (
    <SettingsPage
      title={t('settings.account.title')}
      description={t('settings.account.description')}
    >
      <AccountCards
        identities={<CompanyIdentitiesCard />}
        // Writing to GitHub as the person is an issue from a thread: chat's, and asked of nothing where chat is not run.
        connections={chat && <GitHubWriteCard />}
        leaving={<LeaveWorkspaceRow />}
      />
    </SettingsPage>
  );
};
