/**
 * `/sign-in/email#<token>` — a sign-in link opened (D-138 §4). The token leaves the address as the page
 * reads it, as an invitation's does (D-115); the page shows the address the link was sent to, and only
 * **Sign in** spends it, so a mail scanner that opens the page signs nobody in, and somebody sent a link
 * they did not ask for sees whose it is before using it.
 *
 * An invitation that rode in the link (`<token>.<invitation>`) is kept for this tab once the person is
 * in, and the home screen takes them to it, as after a GitHub sign-in. Somebody already signed in on
 * this page is told the link signs them in as someone else, and what the page kept of them is
 * forgotten as on sign-out. Each card that replaces another puts focus on its button (`UX.md` §7).
 *
 * An account with two-step verification is asked for its code here, after **Sign in** (D-504): the link is
 * spent by then, so what it carried waits on this page, and a step that is over or left asks for a new link.
 */
import { useQuery } from '@tanstack/react-query';
import {
  NATIVE_CHALLENGE_PATTERN,
  NATIVE_STATE_PATTERN,
  type NativeSignInHandoff,
} from '@purlay/types';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useActions } from '../../data/actions-provider';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMe } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { movementClass } from '../../ui/motion';
import { useOnline } from '../../ui/online';
import { useReducedMotion } from '../../ui/reduced-motion';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { LogoMark } from '../../ui/notice';
import {
  browserInvitationPorts,
  keepInvitation,
  type InvitationPorts,
} from '../invitations/pending';
import { browserNativePorts, keepNativeHandoff, nativePlatformIn } from '../native/pending';
import { DoorCard, DoorNotice } from './door-card';
import { OfflineLine } from './offline-line';
import { SecondStepForm } from './second-step-form';
import { playSignInMoment } from './sign-in-moment';
import { useReadIdentity } from './use-identity';
import { failureInPlace } from '../../data/held-read';

// `<token>`, then `.<invitation>` if one rode along, then `~<challenge>~<state>` if the native application
// asked (D-191). The pair is written by the server with the contract's patterns and read with the same.
const FRAGMENT = new RegExp(
  `^#([0-9a-f]{64})(?:\\.([0-9a-f]{64}))?(?:~(${NATIVE_CHALLENGE_PATTERN.slice(1, -1)})~(${NATIVE_STATE_PATTERN.slice(1, -1)}))?$`,
);

interface SignInLink {
  readonly token: string;
  readonly invitation: string | null;
  readonly native: NativeSignInHandoff | null;
}

/**
 * The link's token, the invitation it carried and the native application's pair — or nothing, for a
 * fragment that is not one. A pair is both words or neither: half of one is not a link.
 */
export const readSignInLink = (hash: string, search = ''): SignInLink | null => {
  const match = FRAGMENT.exec(hash);
  if (match?.[1] === undefined) return null;
  const [, token, invitation, challenge, state] = match;
  const platform = nativePlatformIn(new URLSearchParams(search));
  return {
    token,
    invitation: invitation ?? null,
    native:
      challenge !== undefined && state !== undefined
        ? { challenge, state, ...(platform === undefined ? {} : { platform }) }
        : null,
  };
};

const notFound = (failure: unknown): boolean =>
  isApiError(failure) && failure.code === 'SIGN_IN_LINK_NOT_FOUND';

/** The second step on the link's card, and the sentence that there is no connection, which a press on it goes to. */
const CodeStep = ({
  email,
  onSignedIn,
  onRestart,
}: {
  readonly email: string;
  /** With the button of the step, as it is drawn as the code was right. */
  readonly onSignedIn: (pressed: HTMLElement | null) => void;
  readonly onRestart: (over: boolean) => void;
}): React.JSX.Element => {
  const online = useOnline();
  const readIdentity = useReadIdentity();
  const step = useRef<HTMLDivElement>(null);
  const offline = useRef<HTMLParagraphElement>(null);
  const backFromOffline = useCallback((): void => {
    step.current?.querySelector('input')?.focus();
  }, []);
  return (
    <DoorCard view="code">
      <div ref={step} className="flex w-full flex-col gap-4">
        {!online && <OfflineLine line={offline} onGone={backFromOffline} />}
        <SecondStepForm
          whose={{ email }}
          identify={readIdentity}
          onSignedIn={() => {
            onSignedIn(step.current?.querySelector<HTMLElement>('button[type="submit"]') ?? null);
          }}
          onRestart={onRestart}
          onOffline={() => {
            offline.current?.focus();
          }}
        />
      </div>
    </DoorCard>
  );
};

/** Whose link it is, and the one button that spends it. */
const LinkCard = ({
  action,
  email,
  signedInAs,
  failed,
  busy,
  onSignIn,
}: {
  readonly action: React.Ref<HTMLButtonElement>;
  readonly email: string;
  /** The address this page is signed in as already, if it is. */
  readonly signedInAs: string | undefined;
  /** What the last press was refused with, or null. */
  readonly failed: unknown;
  readonly busy: boolean;
  readonly onSignIn: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  const reduced = useReducedMotion();
  return (
    <DoorCard>
      <LogoMark />
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-balance text-display">{t('signIn.title')}</h1>
        <p className="text-balance text-body text-ink-muted">{t('signIn.link.as', { email })}</p>
        {signedInAs !== undefined && signedInAs !== email && (
          <p role="note" className="text-balance text-label text-warning-text">
            {t('signIn.link.replaces', { current: signedInAs })}
          </p>
        )}
      </div>
      {failed !== null && (
        <p
          role="alert"
          className={cn('text-label text-danger-text', movementClass('rise-in', reduced))}
        >
          {`${t('signIn.link.failed')} ${describe(failed)}`}
        </p>
      )}
      <Button ref={action} variant="primary" busy={busy} className="w-full" onClick={onSignIn}>
        {t('signIn.link.submit')}
      </Button>
    </DoorCard>
  );
};

/** Where a sign-in by `link` goes on to, with what the link carried kept for this tab. */
const onFrom = (link: SignInLink, ports: InvitationPorts): string => {
  if (link.invitation !== null) keepInvitation(link.invitation, ports);
  // The link was asked for by the native application, and may have opened in another browser than the one
  // the application's session is waiting in: what it carried is this tab's now, and home goes on to the consent.
  // A tab that cannot keep it carries it in the address to the consent instead, where it is read from.
  if (link.native !== null && !keepNativeHandoff(link.native, browserNativePorts())) {
    const query = new URLSearchParams({
      challenge: link.native.challenge,
      state: link.native.state,
      ...(link.native.platform === undefined ? {} : { platform: link.native.platform }),
    });
    return `${href('signInNative')}?${query.toString()}`;
  }
  return href('home');
};

export const EmailSignInScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const { signInByLink } = useActions();
  // Held on every card, not the first alone: the code's step reads the identity again, and only one in use is read.
  const me = useMe();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const [link] = useState(() => readSignInLink(window.location.hash, window.location.search));
  const [signingIn, setSigningIn] = useState(false);
  const [failed, setFailed] = useState<unknown>(null);
  // Set once the link is spent on an account that asks for its second step: whose code is asked, and whether that is over.
  const [code, setCode] = useState<{ readonly email: string; readonly over: boolean } | null>(null);
  const ports = useMemo(browserInvitationPorts, []);
  // The button of whichever card is showing; focused when one card replaces another.
  const action = useRef<HTMLButtonElement>(null);

  // The secret leaves the address bar, the history and any screen being shared.
  useEffect(() => {
    if (window.location.hash !== '') ports.replace(href('signInEmail'));
  }, [ports]);

  const preview = useQuery({
    queryKey: keys.emailSignIn(link?.token ?? ''),
    queryFn: async ({ signal }) => await api.previewEmailSignIn(link?.token ?? '', signal),
    // Not once it is spent: there is nothing left to read, and the code's step stands on what was read.
    enabled: link !== null && code === null,
    // A refusal is an answer; anything else the person retries by hand.
    retry: false,
  });

  const kind =
    code !== null
      ? code.over
        ? 'over'
        : 'code'
      : link === null || notFound(preview.error) || notFound(failed)
        ? 'gone'
        : failureInPlace(preview)
          ? 'failed'
          : preview.data === undefined
            ? 'reading'
            : 'ready';
  const shown = useRef(kind);
  useEffect(() => {
    // Not as the page opens on a card: only when one replaces another, or a failure is said.
    if (shown.current === kind && failed === null) return;
    shown.current = kind;
    action.current?.focus();
  }, [kind, failed]);

  const toSignIn = (): void => {
    navigate(href('signIn'), { replace: true });
  };
  const back = (
    <Button ref={action} variant="primary" onClick={toSignIn}>
      {t('signIn.link.back')}
    </Button>
  );

  /** On from a sign-in made here, under its moment: from the button it was made with, as it is drawn now. */
  const goOn = (pressed: HTMLElement | null): void => {
    const card = pressed?.closest('section');
    if (pressed !== null && card != null) playSignInMoment(pressed, card);
    if (link === null) return;
    navigate(onFrom(link, ports), { replace: true });
  };

  if (code !== null) {
    return code.over ? (
      <DoorNotice
        glyph="warning"
        title={t('signIn.title')}
        body={t('signIn.link.codeOver')}
        action={back}
      />
    ) : (
      <CodeStep
        email={code.email}
        onSignedIn={goOn}
        onRestart={(over) => {
          if (over) setCode({ ...code, over });
          else toSignIn();
        }}
      />
    );
  }

  if (kind === 'gone') {
    return (
      <DoorNotice
        glyph="warning"
        title={t('signIn.title')}
        body={link === null ? t('signIn.link.missing') : t('signIn.link.notFound')}
        action={back}
      />
    );
  }

  if (kind === 'failed') {
    return (
      <DoorNotice
        glyph="failed"
        title={t('signIn.link.failed')}
        body={describe(preview.error)}
        action={
          <Button
            ref={action}
            onClick={() => {
              void preview.refetch();
            }}
          >
            {t('common.retry')}
          </Button>
        }
      />
    );
  }

  const read = preview.data;
  if (read === undefined) {
    return (
      <DoorCard>
        <LoadingStatus label={t('common.loading')} className="flex w-full flex-col gap-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      </DoorCard>
    );
  }

  const signIn = async (): Promise<void> => {
    // Unreachable — the card with this button needs a link — but the compiler cannot see the card.
    if (link === null) return;
    setSigningIn(true);
    setFailed(null);
    try {
      if ((await signInByLink(link.token, link.invitation ?? undefined)) === 'second-step') {
        setCode({ email: read.email, over: false });
        return;
      }
      goOn(action.current);
    } catch (failure) {
      setSigningIn(false);
      setFailed(failure);
    }
  };

  return (
    <LinkCard
      action={action}
      email={read.email}
      signedInAs={me.data?.user.email}
      failed={failed}
      busy={signingIn}
      onSignIn={() => {
        void signIn();
      }}
    />
  );
};
