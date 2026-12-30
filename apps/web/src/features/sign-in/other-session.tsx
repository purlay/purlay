/**
 * Another account signed in on the browser that opened an administrator's link (D-503). The password chosen there changes
 * nothing of it, so it is named, and ended only by a press that names it: who is signed in is read again at the press, since
 * another tab may have changed it, and somebody the page has not named is named and asked about anew.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useActions } from '../../data/actions-provider';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMe } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { useToast } from '../../ui/toast';

export const isSignedOut = (failure: unknown): boolean =>
  isApiError(failure) && failure.status === 401;

export interface OtherSession {
  /** Who is signed in here, where that is not the account the link is for. */
  readonly here: string | undefined;
  /** Who was, once this page signed them out. */
  readonly left: string | undefined;
  readonly busy: boolean;
  /** Ends the session of whoever is named; answers whether nobody else is signed in now. */
  readonly end: () => Promise<boolean>;
}

export const useOtherSession = (account: string | undefined): OtherSession => {
  const { t } = useI18n();
  const api = useApi();
  const { signOut } = useActions();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useToast();
  const me = useMe();
  const [left, setLeft] = useState<string>();
  const [busy, setBusy] = useState(false);
  // A read that failed keeps what it held, and "signed out" is such a failure.
  const signedIn = isSignedOut(me.error) ? undefined : me.data?.user.email;
  const here = account === undefined || signedIn === account ? undefined : signedIn;

  const readNow = async (): Promise<string | undefined> => {
    try {
      return (await api.me()).user.email;
    } catch (caught) {
      if (isSignedOut(caught)) return undefined;
      throw caught;
    }
  };
  const endNamed = async (): Promise<boolean> => {
    const now = await readNow();
    if (now !== signedIn) await client.invalidateQueries({ queryKey: keys.me });
    if (now !== undefined && now !== account) {
      if (now !== here) return false;
      await signOut('here');
    }
    setLeft(here);
    return true;
  };
  return {
    here,
    left: here === undefined ? left : undefined,
    busy,
    end: async (): Promise<boolean> => {
      setBusy(true);
      try {
        return await endNamed();
      } catch (caught) {
        const why = describe(caught);
        show({ message: here === undefined ? why : `${t('failure.signOut')} ${why}` });
        return false;
      } finally {
        setBusy(false);
      }
    },
  };
};

/** Said above the form, with the way out of that session. The page stays, with its link and what was typed. */
export const SomebodyElse = ({
  session,
}: {
  readonly session: OtherSession;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  const said = useRef<HTMLParagraphElement>(null);
  const { here, left, busy, end } = session;
  useEffect(() => {
    // The button that was pressed is gone.
    if (left !== undefined) said.current?.focus();
  }, [left]);
  if (left !== undefined)
    return (
      <p
        ref={said}
        role="status"
        tabIndex={-1}
        className="text-balance break-words text-caption text-ink-muted"
      >
        {t('signIn.choose.left', { email: left })}
      </p>
    );
  if (here === undefined) return null;
  return (
    <div className="flex flex-col items-center">
      <Named>{t('signIn.choose.somebodyElse', { email: here })}</Named>
      <Button
        variant="ghost"
        busy={busy}
        onClick={() => {
          void end();
        }}
      >
        {t('signIn.choose.leave')}
      </Button>
    </div>
  );
};

/** Said on the last card, whose own button ends that session on the way to sign-in. */
export const EndsSomebodyElse = ({
  here,
}: {
  readonly here: string | undefined;
}): React.JSX.Element | null => {
  const { t } = useI18n();
  return here === undefined ? null : <Named>{t('signIn.choose.endsOther', { email: here })}</Named>;
};

/** Live, since a press may find that somebody else is signed in by then. */
const Named = ({ children }: { readonly children: string }): React.JSX.Element => (
  <p
    role="note"
    aria-live="polite"
    className="text-balance break-words text-label text-warning-text"
  >
    {children}
  </p>
);
