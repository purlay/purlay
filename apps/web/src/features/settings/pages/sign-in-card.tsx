/**
 * *How you sign in* (D-176, D-179 §5, D-507), on Sessions & account: the address, a password that signs in with it, and
 * the outside accounts linked to it, each with the day it was. A provider is linked by signing in with it on an address
 * that is verified, so there is nothing here that links one.
 *
 * GitHub and Google can be removed (`remove-identity-dialog.tsx`) while something else signs in; where nothing else does,
 * the row says so and has no button. Single sign-on is the server's to decide (D-200 §6): its row says whom to ask. A
 * server that does not say what is linked gets the rows without days and buttons.
 */
import type { LinkedIdentity, LinkedProvider, MySignIn } from '@purlay/types';
import { useId, useRef, useState } from 'react';
import { Icon, type GlyphName } from '../../../components/icon';
import { useDescribeFailure } from '../../../data/failure';
import { useMySignIn } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { Button } from '../../../ui/button';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { useSignInAgain } from '../../shell/sign-out';
import { SettingsCard, SettingsRow } from '../page';
import { RemoveIdentityDialog, type RemovableProvider } from './remove-identity-dialog';

/** What the address does for this account, by what else signs in to it. */
const emailHint = (signIn: MySignIn): PlainKey => {
  if (signIn.oidc) return 'settings.account.emailOidc';
  if (signIn.emailLinks) return 'settings.account.emailLinks';
  if (signIn.github !== null) return 'settings.account.emailGitHub';
  return signIn.google ? 'settings.account.emailGoogle' : 'settings.account.emailUnavailable';
};

const PROVIDERS = {
  oidc: { glyph: 'lock', signsIn: 'settings.account.oidcSignsIn' },
  google: { glyph: 'google', signsIn: 'settings.account.googleSignsIn' },
  github: { glyph: 'github', signsIn: 'settings.account.githubSignsIn' },
} as const satisfies Record<LinkedProvider, { glyph: GlyphName; signsIn: PlainKey }>;

/** One outside account: which it is, since when, and Remove where the person may. */
const ProviderRow = ({
  provider,
  account,
  link,
  onRemove,
}: {
  readonly provider: LinkedProvider;
  /** The account's own name at the provider, where Purlay keeps one. */
  readonly account: string | null;
  /** Absent from a server that does not say. */
  readonly link: LinkedIdentity | undefined;
  readonly onRemove: (provider: RemovableProvider) => void;
}): React.JSX.Element => {
  const { t, format } = useI18n();
  const descriptionId = useId();
  const { glyph, signsIn } = PROVIDERS[provider];
  const name = t(`settings.account.${provider}`);
  const sentences = [t(signsIn)];
  if (link !== undefined) {
    sentences.push(t('settings.account.linkedOn', { date: format.date(link.linkedAt) }));
    if (!link.removable)
      sentences.push(
        t(provider === 'oidc' ? 'settings.account.oidcKept' : 'settings.account.onlyWayIn'),
      );
  }
  return (
    <SettingsRow label={name} description={sentences.join(' ')} descriptionId={descriptionId}>
      <span className="flex min-w-0 flex-1 items-center gap-2 text-label text-ink">
        <Icon name={glyph} />
        <span className="truncate">{account ?? t('settings.account.linked')}</span>
      </span>
      {link?.removable === true && provider !== 'oidc' && (
        <Button
          variant="dangerQuiet"
          // Two rows can each have one: the name says which provider goes.
          aria-label={t('settings.account.remove.entryName', { provider: name })}
          aria-describedby={descriptionId}
          onClick={() => {
            onRemove(provider);
          }}
        >
          {t('settings.account.remove.entry')}
        </Button>
      )}
    </SettingsRow>
  );
};

const SignInRows = ({ signIn }: { readonly signIn: MySignIn }): React.JSX.Element => {
  const { t } = useI18n();
  const signInAgain = useSignInAgain();
  const rows = useRef<HTMLDivElement>(null);
  const [removing, setRemoving] = useState<RemovableProvider>('github');
  const [asking, setAsking] = useState(false);
  const linkOf = (provider: LinkedProvider): LinkedIdentity | undefined =>
    signIn.linked?.find((link) => link.provider === provider);
  const providerRow = (provider: LinkedProvider, account: string | null): React.JSX.Element => (
    <ProviderRow
      provider={provider}
      account={account}
      link={linkOf(provider)}
      onRemove={(chosen) => {
        setRemoving(chosen);
        setAsking(true);
      }}
    />
  );
  return (
    <>
      {/* A provider removed takes its button with it: the focus goes to the rows, which say what is left. */}
      <div
        ref={rows}
        role="group"
        tabIndex={-1}
        aria-label={t('settings.account.signIn')}
        className="flex flex-col outline-none"
      >
        <SettingsRow label={t('settings.account.email')} description={t(emailHint(signIn))}>
          <span className="min-w-0 truncate text-label text-ink">{signIn.email}</span>
        </SettingsRow>
        {signIn.passwordSignIn === true && (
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
        {signIn.oidc && providerRow('oidc', null)}
        {signIn.google && providerRow('google', null)}
        {signIn.github !== null && providerRow('github', signIn.github.login)}
      </div>
      <RemoveIdentityDialog
        provider={removing}
        signIn={signIn}
        open={asking}
        onOpenChange={setAsking}
        onSignOut={() => {
          signInAgain('identity');
        }}
        returnFocus={() => rows.current}
      />
    </>
  );
};

export const SignInCard = (): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const signIn = useMySignIn();

  return (
    <SettingsCard title={t('settings.account.signIn')}>
      {signIn.data !== undefined ? (
        <SignInRows signIn={signIn.data} />
      ) : signIn.isError ? (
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
      ) : (
        <SettingsRow label={t('settings.account.signIn')}>
          <LoadingStatus label={t('common.loading')} className="w-full">
            <Skeleton />
          </LoadingStatus>
        </SettingsRow>
      )}
    </SettingsCard>
  );
};
