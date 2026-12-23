/**
 * Sessions & account (D-146): how the person signs in, leaving, and ending the account.
 *
 * *Two-step verification* (D-236) sits under the password it guards, for an account that has one; an account that has
 * none is offered *Set a password* there, where it may (D-481).
 *
 * *How you sign in* (D-176, D-179 §5) names the address, a password that signs in with it, and the accounts
 * linked to it, and only names them: GitHub is linked by signing in with it on an address that is verified, so there is
 * nothing here to press.
 *
 * *Where you are signed in* (D-193) lists each session and signs out any but this one; its own card
 * says how (`devices-card.tsx`).
 *
 * *Your data* (D-241) is a copy of what the server holds about the person, asked for and downloaded once,
 * as an owner's export of the workspace is (`export.tsx`) — just before the card that erases it.
 *
 * *Sign out everywhere* ends every session the person holds, this one with them (D-11); it asks first,
 * because it signs out devices that are not in front of them. *Delete my account* is the dialog it has
 * always been (D-139 §5) — typing the username is the confirmation — opened from a card drawn in the
 * danger tone, so what cannot be undone looks it and sits apart from what can. *Leave <workspace>*
 * (D-152) sits there too: it asks first, and the last owner is told to hand the workspace on.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Icon } from '../../../components/icon';
import { useMySignIn } from '../../../data/queries';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { href } from '../../../router/routes';
import { useRoute } from '../../../router/router-provider';
import { useWorkspace } from '../../shell/workspace';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { EraseAccountDialog } from '../../shell/erase-account-dialog';
import { useSignOut } from '../../shell/sign-out';
import { SettingsCard, SettingsPage, SettingsRow } from '../page';
import { ChangePasswordCard } from './change-password-card';
import { DevicesCard } from './devices-card';
import { MyDataCard } from './export';
import { GitHubWriteCard } from './github-issues';
import { SetPasswordCard } from './set-password-card';
import { TwoFactorCard, TwoFactorWithoutPassword } from './two-factor-card';
import { useRuns, useSession } from '../../session/session';
import { CompanyIdentitiesCard } from './company-identities';
import { CompanySessionNotice } from './company-parts';
import { ConfirmDialog } from '../../../ui/confirm-dialog';

const SignInCard = (): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const signIn = useMySignIn();

  return (
    <SettingsCard title={t('settings.account.signIn')}>
      {signIn.isError ? (
        <SettingsRow label={t('settings.account.signIn')}>
          <span className="flex items-center gap-3">
            <span className="text-label text-ink-muted">{describe(signIn.error)}</span>
            <Button
              onClick={() => {
                void signIn.refetch();
              }}
            >
              {t('common.retry')}
            </Button>
          </span>
        </SettingsRow>
      ) : signIn.data === undefined ? (
        <SettingsRow label={t('settings.account.signIn')}>
          <LoadingStatus label={t('common.loading')} className="w-full">
            <Skeleton />
          </LoadingStatus>
        </SettingsRow>
      ) : (
        <>
          <SettingsRow
            label={t('settings.account.email')}
            description={
              signIn.data.oidc
                ? t('settings.account.emailOidc')
                : signIn.data.emailLinks
                  ? t('settings.account.emailLinks')
                  : signIn.data.github === null && signIn.data.google
                    ? t('settings.account.emailGoogle')
                    : t(
                        signIn.data.github !== null
                          ? 'settings.account.emailGitHub'
                          : 'settings.account.emailUnavailable',
                      )
            }
          >
            <span className="min-w-0 truncate text-label text-ink">{signIn.data.email}</span>
          </SettingsRow>
          {signIn.data.passwordSignIn === true && (
            <SettingsRow
              label={t('settings.account.password.title')}
              description={t('settings.account.passwordSignsIn')}
            >
              <span className="flex min-w-0 items-center gap-2 text-label text-ink">
                <Icon name="lock" />
                <span className="truncate">{t('settings.account.passwordSet')}</span>
              </span>
            </SettingsRow>
          )}
          {signIn.data.oidc && (
            <SettingsRow
              label={t('settings.account.oidc')}
              description={t('settings.account.oidcSignsIn')}
            >
              <span className="flex min-w-0 items-center gap-2 text-label text-ink">
                <Icon name="lock" />
                <span className="truncate">{t('settings.account.oidcLinked')}</span>
              </span>
            </SettingsRow>
          )}
          {signIn.data.google && (
            <SettingsRow
              label={t('settings.account.google')}
              description={t('settings.account.googleSignsIn')}
            >
              <span className="flex min-w-0 items-center gap-2 text-label text-ink">
                <Icon name="google" />
                <span className="truncate">{t('settings.account.googleLinked')}</span>
              </span>
            </SettingsRow>
          )}
          {signIn.data.github !== null && (
            <SettingsRow
              label={t('settings.account.github')}
              description={t('settings.account.githubSignsIn')}
            >
              <span className="flex min-w-0 items-center gap-2 text-label text-ink">
                <Icon name="github" />
                <span className="truncate">
                  {signIn.data.github.login ?? t('settings.account.githubLinked')}
                </span>
              </span>
            </SettingsRow>
          )}
        </>
      )}
    </SettingsCard>
  );
};

/**
 * Only an account that has a password has one to change, or to guard with a second step (D-236). One that has none may set
 * its first where the server says so (D-481). Without one, a step that is on is still said, with whom to ask (D-504 §2);
 * nothing else is drawn, since the provider guards the way in.
 */
const PasswordSection = (): React.JSX.Element | null => {
  const signIn = useMySignIn();
  if (signIn.data === undefined) return null;
  const { email, hasPassword, canSetPassword, twoFactor, twoFactorRequired } = signIn.data;
  return hasPassword ? (
    <>
      <ChangePasswordCard email={email} />
      <TwoFactorCard email={email} enabled={twoFactor} required={twoFactorRequired} />
    </>
  ) : (
    <>
      {canSetPassword === true && <SetPasswordCard email={email} />}
      {twoFactor && <TwoFactorWithoutPassword />}
    </>
  );
};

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
  const leaveHint = t(chat ? 'settings.account.leaveHint' : 'settings.account.leaveHint.noChat');
  const leave = useSignOut();
  const [confirming, setConfirming] = useState(false);
  const [erasing, setErasing] = useState(false);
  const [leavingAsk, setLeavingAsk] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [leaveProblem, setLeaveProblem] = useState<string | null>(null);
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { workspace } = useWorkspace();
  const { navigate } = useRoute();

  const leaveWorkspace = async (): Promise<void> => {
    setLeaving(true);
    setLeaveProblem(null);
    try {
      await api.leaveWorkspace(workspace.id);
    } catch (failure) {
      setLeaving(false);
      setLeaveProblem(
        isApiError(failure) && failure.code === 'LAST_OWNER'
          ? t('settings.account.leaveLastOwner')
          : `${t('settings.account.leaveFailed')} ${describe(failure)}`,
      );
      return;
    }
    // Out: the memberships are read again, and the front door takes them to what is left.
    setLeavingAsk(false);
    await client.invalidateQueries({ queryKey: keys.me });
    navigate(href('home'), { replace: true });
  };
  return (
    <SettingsPage
      title={t('settings.account.title')}
      description={t('settings.account.description')}
    >
      <SignInCard />
      <CompanyIdentitiesCard />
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
      {/* Writing to GitHub as the person is an issue from a thread: chat's, and asked of nothing where chat is not run. */}
      {chat && <GitHubWriteCard />}
      <MyDataCard />
      <SettingsCard title={t('settings.account.danger')} tone="danger">
        <SettingsRow
          label={t('settings.account.leave', { workspace: workspace.name })}
          description={leaveProblem ?? leaveHint}
        >
          <Button
            variant="dangerQuiet"
            // Under the words on a phone, a fill-less button's words line up with them, not its edge.
            className="max-narrow:-ml-3"
            glyph="sign-out"
            onClick={() => {
              setLeaveProblem(null);
              setLeavingAsk(true);
            }}
          >
            {t('settings.account.leaveEntry')}
          </Button>
        </SettingsRow>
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
      <Dialog
        open={leavingAsk}
        onOpenChange={(next) => {
          if (!leaving) setLeavingAsk(next);
        }}
        title={t('settings.account.leaveTitle', { workspace: workspace.name })}
        description={leaveHint}
        closeLabel={t('common.close')}
        footer={
          <>
            <Button
              disabled={leaving}
              onClick={() => {
                setLeavingAsk(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button
              variant="danger"
              glyph="sign-out"
              busy={leaving}
              onClick={() => {
                void leaveWorkspace();
              }}
            >
              {t('settings.account.leaveConfirm', { workspace: workspace.name })}
            </Button>
          </>
        }
      >
        {leaveProblem !== null && (
          <p role="alert" className="text-label text-danger-text">
            {leaveProblem}
          </p>
        )}
      </Dialog>
      <EraseAccountDialog
        open={erasing}
        onOpenChange={setErasing}
        onSignOut={() => {
          leave('here');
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
    </SettingsPage>
  );
};
