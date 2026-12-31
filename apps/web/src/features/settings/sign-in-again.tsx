/**
 * What the console says where a change asks for a recent sign-in (D-517): when the form or the question opens, before
 * anything is typed, and again where the server refuses a change because the time ran out meanwhile. Each says the way to
 * it, and what to do first when one's way of signing in does not work, since signing in again ends this session.
 */
import { SERVER_CHANGE_SIGN_IN_MINUTES } from '@purlay/types';
import { useState } from 'react';
import { useMySignIn } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { systemClock } from '../../system-clock';
import { Button } from '../../ui/button';
import { isSetupFailure } from '../setup/client';
import type { ReturnAct } from '../shell/return-place';
import { useSignInAgain } from '../shell/sign-out';

/** Not translated: it is typed as it stands, with the address after it. */
const WAY_BACK = 'bun run admin:reset-password';

type SignInAge = 'recent' | 'old' | 'unread';

/**
 * How old this session's sign-in is, asked when it matters. A server that does not say, or could not be asked, counts as
 * recent: the server refuses the change itself then.
 */
export const useSignInAge = (): (() => SignInAge) => {
  const { data, dataUpdatedAt, isPending } = useMySignIn();
  return () => {
    if (isPending) return 'unread';
    const seconds = data?.recentSignInSeconds;
    if (seconds === undefined) return 'recent';
    return systemClock.now().getTime() < dataUpdatedAt + seconds * 1000 ? 'recent' : 'old';
  };
};

/** Whether the server refused because the sign-in is too old: the same change is refused again until there is a newer one. */
export const isSignInTooOld = (failure: unknown): boolean =>
  isSetupFailure(failure) && failure.code === 'REAUTHENTICATION_REQUIRED';

/** `act`: what the person is asked for, which the page they come back to says (D-546). */
export const SignInAgainButton = ({
  act = 'change',
}: {
  readonly act?: ReturnAct;
}): React.JSX.Element => {
  const { t } = useI18n();
  const signInAgain = useSignInAgain();
  return (
    <Button
      variant="primary"
      onClick={() => {
        signInAgain(act);
      }}
    >
      {t('native.again.action')}
    </Button>
  );
};

const WayBack = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <p className="text-pretty text-caption text-ink-muted">
      {t('signInAgain.stuck')}{' '}
      <code className="font-mono text-ink">
        {WAY_BACK} {t('signInAgain.address')}
      </code>
    </p>
  );
};

/** Said before anything is typed or confirmed. */
export const SignInAgainFirst = ({
  act = 'change',
}: {
  readonly act?: ReturnAct;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div role="status" className="flex max-w-dialog flex-col gap-2">
      <p className="text-label text-ink">{t('signInAgain.title')}</p>
      <p className="text-pretty text-body text-ink-muted">
        {t(act === 'grant' ? 'signInAgain.body.grant' : 'signInAgain.body', {
          count: SERVER_CHANGE_SIGN_IN_MINUTES,
        })}
      </p>
      <WayBack />
    </div>
  );
};

/**
 * Said when the server refused the change. `typed`: it stands in a form, which keeps what the person wrote; a dialog has the
 * button at its foot instead.
 */
export const SignInAgainRefusal = ({ typed }: { readonly typed: boolean }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div role="alert" className="flex max-w-dialog flex-col items-start gap-3">
      <p className="text-pretty text-label text-danger-text">
        {t('signInAgain.refused', { count: SERVER_CHANGE_SIGN_IN_MINUTES })}
      </p>
      {typed && <p className="text-pretty text-body text-ink">{t('signInAgain.typed')}</p>}
      <WayBack />
      {typed && <SignInAgainButton />}
    </div>
  );
};

/** The same on a page, with its buttons. */
export const SignInAgainPanel = ({
  onCancel,
}: {
  /** Puts it away; absent where nothing is behind it. */
  readonly onCancel?: (() => void) | undefined;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4">
      <SignInAgainFirst />
      <div className="flex flex-wrap items-center gap-2">
        <SignInAgainButton />
        {onCancel !== undefined && (
          <Button variant="ghost" onClick={onCancel}>
            {t('common.cancel')}
          </Button>
        )}
      </div>
    </div>
  );
};

/**
 * A form that asks for a recent sign-in: said in its place when it opens to an older one, so nothing is typed in vain. Once
 * shown the form stays, whatever the time does: what is typed is the person's.
 */
export const AsksRecentSignIn = ({
  onCancel,
  children,
}: {
  /** Closes the form; absent where it stands open by itself. */
  readonly onCancel?: (() => void) | undefined;
  readonly children: React.ReactNode;
}): React.JSX.Element | null => {
  const age = useSignInAge()();
  const [shown, setShown] = useState(false);
  if (!shown && age === 'recent') setShown(true);
  if (shown) return <>{children}</>;
  if (age === 'unread') return null;
  return <SignInAgainPanel onCancel={onCancel} />;
};
