/**
 * `/sign-in/password#<token>`: the page an administrator's link opens (D-503). A new person says their name and chooses the
 * password that makes their account; the holder of an account chooses the password it will have. Only the form's button
 * spends the link, so a scanner that opens the page changes nothing.
 *
 * The page says for which address and on which server, since the link may have come by hand. A link that does not open, or
 * stopped while the page was open, says so on one card with whom to ask, and is told apart only where the server takes no
 * passwords at all, which it says of itself. No session is opened: the last card goes on to sign-in with the address.
 */
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import type { PasswordLinkPreview } from '@purlay/types';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { failureInPlace } from '../../data/held-read';
import { keys } from '../../data/keys';
import { useAuthMethods, useMe } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { LogoMark } from '../../ui/notice';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { useInstanceInfo } from '../session/admission';
import { ChoosePasswordForm } from './choose-password-form';
import { DoorCard, DoorMark, DoorNotice } from './door-card';
import { readFragmentToken, type ArrivedLink } from './link-door';
import { holdAddress } from './reset-handoff';
import {
  EndsSomebodyElse,
  SomebodyElse,
  useOtherSession,
  type OtherSession,
} from './other-session';
import { UNNAMED_SERVER } from './server-identity';
import { useCardFocus, type LinkCard } from './use-card-focus';

const gone = (failure: unknown): boolean =>
  isApiError(failure) && failure.code === 'PASSWORD_LINK_NOT_FOUND';

export const PasswordLinkScreen = ({ link }: { readonly link: ArrivedLink }): React.JSX.Element => {
  const { t } = useI18n();
  const { navigate } = useRoute();
  const token = readFragmentToken(link.hash);
  if (token !== null) return <PasswordLinkCard token={token} />;
  return (
    <DoorNotice
      glyph="warning"
      title={t('signIn.choose.incomplete')}
      body={t('signIn.choose.incompleteBody')}
      action={
        <Button
          variant="primary"
          onClick={() => {
            navigate(href('signIn'), { replace: true });
          }}
        >
          {t('signIn.choose.toSignIn')}
        </Button>
      }
    />
  );
};

const PasswordLinkCard = ({ token }: { readonly token: string }): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const methods = useAuthMethods();
  // Held here: signing somebody else out of the browser forgets every read of the page's.
  const [link, setLink] = useState<PasswordLinkPreview>();
  const [spent, setSpent] = useState(false);
  const [ended, setEnded] = useState(false);

  const preview = useQuery({
    queryKey: keys.passwordLink(token),
    queryFn: async ({ signal }) => await api.previewPasswordLink(token, signal),
    // A refusal is an answer; anything else the person retries by hand.
    retry: false,
    enabled: link === undefined,
  });
  if (link === undefined && preview.data !== undefined) setLink(preview.data);

  const session = useOtherSession(link?.email);

  const kind = ((): LinkCard => {
    if (spent) return 'done';
    // Whether the server takes passwords at all is told apart on that card, so it waits for the answer.
    if (ended || (link === undefined && gone(preview.error)))
      return methods.isPending ? 'reading' : 'gone';
    if (link !== undefined) return 'ready';
    return failureInPlace(preview) ? 'failed' : 'reading';
  })();
  const { action, heading } = useCardFocus(kind);

  const toSignIn = (): void => {
    navigate(href('signIn'), { replace: true });
  };

  if (kind === 'gone') {
    const off = methods.data?.password === false;
    return (
      <DoorNotice
        glyph="warning"
        title={t(off ? 'signIn.choose.off' : 'signIn.choose.gone')}
        body={t(off ? 'signIn.choose.offBody' : 'signIn.choose.goneBody')}
        action={
          <Button ref={action} variant="primary" onClick={toSignIn}>
            {t('signIn.choose.toSignIn')}
          </Button>
        }
      />
    );
  }

  if (kind === 'failed') {
    return (
      <DoorNotice
        glyph="failed"
        title={t('signIn.reset.unreadable')}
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

  if (kind === 'reading' || link === undefined) {
    return (
      <DoorCard>
        <LoadingStatus label={t('common.loading')} className="flex w-full flex-col gap-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      </DoorCard>
    );
  }

  if (kind === 'done')
    return <Done spent={link} session={session} action={action} toSignIn={toSignIn} />;

  const made = link.account === 'new';
  return (
    <DoorCard view="ready">
      <LogoMark />
      <Whose link={link} session={session} heading={heading} />
      <ChoosePasswordForm
        label={t(made ? 'signIn.choose.newTitle' : 'signIn.choose.title')}
        passwordLabel={t(made ? 'signIn.password.label' : 'signIn.reset.new')}
        submit={t(made ? 'signIn.choose.create' : 'signIn.choose.save')}
        notDone={t(made ? 'signIn.choose.notMade' : 'signIn.reset.notChanged')}
        email={link.email}
        name={link.name ?? ''}
        asksName={made}
        onChoose={async (password, name) => {
          await api.consumePasswordLink({ token, password, ...(made ? { name } : {}) });
          // Every session of the account ended with the password, this page's included if it was theirs.
          void client.invalidateQueries({ queryKey: keys.me });
          setSpent(true);
        }}
        onRefused={(caught) => {
          if (!gone(caught)) return false;
          setEnded(true);
          return true;
        }}
      />
    </DoorCard>
  );
};

/** The password is chosen: the way on is sign-in, with the address. */
const Done = ({
  spent,
  session,
  action,
  toSignIn,
}: {
  readonly spent: PasswordLinkPreview;
  readonly session: OtherSession;
  readonly action: React.Ref<HTMLButtonElement>;
  readonly toSignIn: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const made = spent.account === 'new';
  const goOn = async (): Promise<void> => {
    // The sign-in page of a browser still signed in goes home, in the other person's session.
    if (!(await session.end())) return;
    holdAddress(spent.email);
    toSignIn();
  };
  return (
    <DoorCard view="done">
      <DoorMark glyph="resolved" tone="success" />
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-balance text-display">
          {t(made ? 'signIn.choose.madeTitle' : 'signIn.choose.setTitle')}
        </h1>
        <p role="status" className="text-balance break-words text-body text-ink-muted">
          {made ? t('signIn.choose.madeBody', { email: spent.email }) : t('signIn.choose.setBody')}
        </p>
        <EndsSomebodyElse here={session.here} />
      </div>
      <Button
        ref={action}
        variant="primary"
        className="w-full"
        busy={session.busy}
        onClick={() => {
          void goOn();
        }}
      >
        {t('signIn.reset.doneAction')}
      </Button>
    </DoorCard>
  );
};

/** What is being made or changed: for whom, and on which server. */
const Whose = ({
  link,
  session,
  heading,
}: {
  readonly link: PasswordLinkPreview;
  readonly session: OtherSession;
  readonly heading: React.Ref<HTMLHeadingElement>;
}): React.JSX.Element => {
  const { t } = useI18n();
  const me = useMe();
  const named = useInstanceInfo()?.displayName;
  const server = named === undefined || named === UNNAMED_SERVER ? window.location.host : named;
  const made = link.account === 'new';
  return (
    <div className="flex w-full flex-col items-center gap-2">
      <h1 ref={heading} tabIndex={-1} className="text-balance text-display">
        {t(made ? 'signIn.choose.newTitle' : 'signIn.choose.title')}
      </h1>
      <p className="max-w-full text-balance break-words text-body text-ink-muted">
        {t(made ? 'signIn.choose.newLede' : 'signIn.choose.lede', { email: link.email, server })}
      </p>
      {!made &&
        (me.data?.user.email === link.email ? (
          <p role="note" className="text-balance text-label text-warning-text">
            {t('signIn.reset.endsHere', { email: link.email })}
          </p>
        ) : (
          <p className="text-balance text-caption text-ink-muted">{t('signIn.choose.signsOut')}</p>
        ))}
      <SomebodyElse session={session} />
    </div>
  );
};
