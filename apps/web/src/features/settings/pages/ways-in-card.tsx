/**
 * *How you sign in* (D-176, D-507, D-562), first on Sessions & account: every way into the account on one list, each with what
 * is known of it — the address, the password, and the outside accounts linked to it, since when and when each last signed in.
 * A day that is not known is not drawn, and no other stands in for it. A provider is linked by signing in with it on an
 * address that is verified, so there is nothing here that links one.
 *
 * What may be removed is the server's answer (`removable`, by the one rule in `modules/auth/ways-in.ts`): where nothing else
 * signs in, the row says so and has no button. Single sign-on is the server's to decide (D-200 §6): its row says whom to ask.
 */
import type { LinkedIdentity, LinkedProvider, MySignIn } from '@purlay/types';
import { useId, useRef, useState } from 'react';
import type { GlyphName } from '../../../components/icon';
import { useDescribeFailure } from '../../../data/failure';
import { failureInPlace } from '../../../data/held-read';
import { useMySignIn } from '../../../data/queries';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { Button } from '../../../ui/button';
import { LoadingStatus, Skeleton } from '../../../ui/skeleton';
import { useSignInAgain } from '../../shell/sign-out';
import { SettingsCard, cardBodyClasses, cardRowClasses } from '../page';
import { AccountNote, AccountRow } from './account-row';
import { maySetPassword, PasswordRow } from './password-row';
import { RemoveIdentityDialog, type RemovableProvider } from './remove-identity-dialog';

/** What the address does for this account, by what else signs in to it. */
const emailHint = (signIn: MySignIn): PlainKey => {
  if (signIn.oidc) return 'settings.account.emailOidc';
  if (signIn.emailLinks) return 'settings.account.emailLinks';
  if (signIn.github !== null) return 'settings.account.emailGitHub';
  return signIn.google ? 'settings.account.emailGoogle' : 'settings.account.emailUnavailable';
};

const EmailRow = ({ signIn }: { readonly signIn: MySignIn }): React.JSX.Element => {
  const { t, format } = useI18n();
  const { email, emailLastSignInAt } = signIn;
  const last =
    emailLastSignInAt === undefined
      ? ''
      : ` ${t('settings.account.lastByLink', { date: format.date(emailLastSignInAt) })}`;
  return (
    <AccountRow
      glyph="mention"
      title={t('settings.account.email')}
      value={email}
      small={`${t(emailHint(signIn))}${last}`}
    />
  );
};

const GLYPHS = {
  oidc: 'lock',
  google: 'google',
  github: 'github',
} as const satisfies Record<LinkedProvider, GlyphName>;

interface ProviderRowProps {
  readonly provider: LinkedProvider;
  /** The account's own name at the provider, where Purlay keeps one. */
  readonly account?: string | undefined;
  /** Absent from a server that does not say. */
  readonly link: LinkedIdentity | undefined;
  /** Whether the person may set a password, which is then the way out of having one way in. */
  readonly maySet: boolean;
  readonly onRemove: (provider: RemovableProvider) => void;
}

/** One outside account: which it is, since when, when it last signed in, and Remove where the person may. */
const ProviderRow = ({
  provider,
  account,
  link,
  maySet,
  onRemove,
}: ProviderRowProps): React.JSX.Element => {
  const { t, format } = useI18n();
  const wordsId = useId();
  const name = t(`settings.account.${provider}`);
  const small = [
    provider === 'oidc' ? t('settings.account.oidcSignsIn') : undefined,
    link && t('settings.account.linkedOn', { date: format.date(link.linkedAt) }),
    link?.lastSignInAt === undefined
      ? undefined
      : t('settings.account.lastSignIn', { date: format.date(link.lastSignInAt) }),
  ];
  const kept =
    provider === 'oidc'
      ? t('settings.account.oidcKept')
      : `${t('settings.account.onlyWayIn')}${maySet ? ` ${t('settings.account.onlyWayInSetPassword')}` : ''}`;
  return (
    <AccountRow
      glyph={GLYPHS[provider]}
      title={name}
      value={account}
      small={small.filter((part) => part !== undefined).join(' ')}
      note={link?.removable === false && <AccountNote>{kept}</AccountNote>}
      wordsId={wordsId}
    >
      {link?.removable === true && provider !== 'oidc' ? (
        <Button
          variant="dangerQuiet"
          // Two rows can each have one: the name says which provider goes.
          aria-label={t('settings.account.remove.entryName', { provider: name })}
          aria-describedby={wordsId}
          onClick={() => {
            onRemove(provider);
          }}
        >
          {t('settings.account.remove.entry')}
        </Button>
      ) : undefined}
    </AccountRow>
  );
};

const WaysInRows = ({ signIn }: { readonly signIn: MySignIn }): React.JSX.Element => {
  const { t } = useI18n();
  const signInAgain = useSignInAgain();
  const rows = useRef<HTMLUListElement>(null);
  const [removing, setRemoving] = useState<RemovableProvider>('github');
  const [asking, setAsking] = useState(false);
  const providerRow = (provider: LinkedProvider, account?: string): React.JSX.Element => (
    <ProviderRow
      provider={provider}
      account={account}
      link={signIn.linked?.find((link) => link.provider === provider)}
      maySet={maySetPassword(signIn)}
      onRemove={(chosen) => {
        setRemoving(chosen);
        setAsking(true);
      }}
    />
  );
  return (
    <>
      {/* A button that goes with its row, or with what it did, leaves the focus to the list, which says what is so now. */}
      <ul
        ref={rows}
        tabIndex={-1}
        aria-label={t('settings.account.signIn')}
        className="flex flex-col outline-none"
      >
        <EmailRow signIn={signIn} />
        <PasswordRow signIn={signIn} />
        {signIn.oidc && providerRow('oidc')}
        {signIn.google && providerRow('google')}
        {signIn.github !== null && providerRow('github', signIn.github.login ?? undefined)}
      </ul>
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

export const WaysInCard = (): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const signIn = useMySignIn();

  return (
    <SettingsCard
      title={t('settings.account.signIn')}
      description={t('settings.account.signInHint')}
    >
      {failureInPlace(signIn) ? (
        <div className={cardRowClasses}>
          <p className="min-w-0 flex-1 text-body text-ink-muted">{describe(signIn.error)}</p>
          <Button
            onClick={() => {
              void signIn.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        </div>
      ) : signIn.data === undefined ? (
        <LoadingStatus label={t('common.loading')} className={cardBodyClasses}>
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      ) : (
        <WaysInRows signIn={signIn.data} />
      )}
    </SettingsCard>
  );
};
