/**
 * `/sign-in/first-password#<token>`: the page of the letter before the first password of an account GitHub or Google made
 * (D-540). The letter proves the mailbox and the browser's own session says whose account it is, so the page asks for both:
 * without a session it says to sign in and to open the link once more. Only the form's button spends the link.
 *
 * What the account itself says is read before the form is drawn, so nobody types a password for nothing: one that has a
 * password already, as after the link was used, says so, and one that needs no letter is not the one the link was sent for.
 * The session stays; the person goes on to their account. Each card that is no form names who is signed in and the way on.
 */
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { failureInPlace } from '../../data/held-read';
import { keys } from '../../data/keys';
import { useMe, useMySignIn } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { useRoute } from '../../router/router-provider';
import { href } from '../../router/routes';
import { Button } from '../../ui/button';
import { LogoMark } from '../../ui/notice';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { useSignOut } from '../shell/sign-out';
import { ChoosePasswordForm } from './choose-password-form';
import { DoorCard, DoorMark, DoorNotice } from './door-card';
import { readFragmentToken, type ArrivedLink } from './link-door';
import { isSignedOut } from './other-session';
import { useCardFocus, type LinkCard } from './use-card-focus';

/** Why the form is gone, or never was: each has its own sentence and its own way on. */
type Stop = 'incomplete' | 'ended' | 'already' | 'signedOut' | 'stale';

interface StopWords {
  readonly title: string;
  readonly body: string;
  readonly way: string;
}

const useStopWords = (email: string): ((stop: Stop) => StopWords) => {
  const { t } = useI18n();
  const toAccount = t('signIn.first.toAccount');
  const words: Readonly<Record<Stop, StopWords>> = {
    incomplete: {
      title: t('signIn.choose.incomplete'),
      body: t('signIn.first.incompleteBody'),
      way: toAccount,
    },
    ended: {
      title: t('signIn.choose.gone'),
      body: t('signIn.first.goneBody', { email }),
      way: toAccount,
    },
    already: {
      title: t('signIn.first.already'),
      body: t('signIn.first.alreadyBody', { email }),
      way: toAccount,
    },
    signedOut: {
      title: t('signIn.first.signedOut'),
      body: t('signIn.first.signedOutBody'),
      way: t('signIn.choose.toSignIn'),
    },
    stale: {
      title: t('signIn.first.stale'),
      body: t('signIn.first.staleBody'),
      way: t('erase.signOut'),
    },
  };
  return (stop) => words[stop];
};

export const FirstPasswordScreen = ({
  link,
}: {
  readonly link: ArrivedLink;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const signOut = useSignOut();
  const describe = useDescribeFailure();
  const token = readFragmentToken(link.hash);
  const me = useMe();
  const signIn = useMySignIn();
  const [refused, setRefused] = useState<Stop>();
  // Held here: the reads of the page begin again once the password is there.
  const [saved, setSaved] = useState<string>();
  const user = me.data?.user;
  const wordsOf = useStopWords(user?.email ?? '');

  const stop = ((): Stop | undefined => {
    if (token === null) return 'incomplete';
    if (refused !== undefined) return refused;
    if (isSignedOut(me.error) || isSignedOut(signIn.error)) return 'signedOut';
    if (signIn.data === undefined) return undefined;
    if (signIn.data.hasPassword) return 'already';
    return signIn.data.passwordAfterLetter === true ? undefined : 'ended';
  })();
  const kind = ((): LinkCard => {
    if (saved !== undefined) return 'done';
    if (stop !== undefined) return 'gone';
    if (failureInPlace(me) || failureInPlace(signIn)) return 'failed';
    return user === undefined || signIn.data === undefined ? 'reading' : 'ready';
  })();
  const { action, heading } = useCardFocus(kind, token === null);
  const goTo = (route: 'account' | 'signIn'): void => {
    navigate(href(route), { replace: true });
  };

  if (kind === 'done') {
    return (
      <DoorCard view="done">
        <DoorMark glyph="resolved" tone="success" />
        <div className="flex flex-col items-center gap-2">
          <h1 className="text-balance text-display">{t('signIn.first.doneTitle')}</h1>
          <p role="status" className="max-w-full text-balance break-words text-body text-ink-muted">
            {t('signIn.first.doneBody', { email: saved ?? '' })}
          </p>
        </div>
        <Button
          ref={action}
          variant="primary"
          className="w-full"
          onClick={() => {
            goTo('account');
          }}
        >
          {t('signIn.first.toAccount')}
        </Button>
      </DoorCard>
    );
  }

  if (stop !== undefined) {
    const said = wordsOf(stop);
    return (
      <DoorNotice
        glyph="warning"
        title={said.title}
        body={said.body}
        action={
          <Button
            ref={action}
            variant="primary"
            onClick={() => {
              if (stop === 'stale') signOut('here');
              else goTo(stop === 'signedOut' ? 'signIn' : 'account');
            }}
          >
            {said.way}
          </Button>
        }
      />
    );
  }

  if (kind === 'failed') {
    return (
      <DoorNotice
        glyph="failed"
        title={t('signIn.first.unreadable')}
        body={describe(me.error ?? signIn.error)}
        action={
          <Button
            ref={action}
            onClick={() => {
              void Promise.all([me.refetch(), signIn.refetch()]);
            }}
          >
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  if (kind === 'reading' || user === undefined || token === null) {
    return (
      <DoorCard>
        <LoadingStatus label={t('common.loading')} className="flex w-full flex-col gap-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      </DoorCard>
    );
  }

  return (
    <DoorCard view="ready">
      <LogoMark />
      <div className="flex w-full flex-col items-center gap-2">
        <h1 ref={heading} tabIndex={-1} className="text-balance text-display">
          {t('settings.account.firstPassword.title')}
        </h1>
        <p className="max-w-full text-balance break-words text-body text-ink-muted">
          {t('signIn.first.lede', { email: user.email })}
        </p>
        <p className="text-balance text-caption text-ink-muted">{t('signIn.first.signsOut')}</p>
      </div>
      <ChoosePasswordForm
        label={t('settings.account.firstPassword.title')}
        passwordLabel={t('signIn.reset.new')}
        submit={t('settings.account.firstPassword.submit')}
        notDone={t('settings.account.firstPassword.failed')}
        email={user.email}
        name={user.displayName}
        onChoose={async (password) => {
          await api.setFirstPassword(password, token);
          setSaved(user.email);
          // `me` too: a server that requires a second step of an account with a password holds this one from now on.
          for (const queryKey of [keys.me, keys.mySignIn, keys.mySessions])
            void client.invalidateQueries({ queryKey });
        }}
        onRefused={(caught) => {
          if (isSignedOut(caught)) setRefused('signedOut');
          else if (!isApiError(caught)) return false;
          else if (caught.code === 'PASSWORD_NOT_OFFERED')
            setRefused(caught.reason === 'already-set' ? 'already' : 'ended');
          else if (caught.code === 'REAUTHENTICATION_REQUIRED') setRefused('stale');
          else return false;
          return true;
        }}
      />
    </DoorCard>
  );
};
