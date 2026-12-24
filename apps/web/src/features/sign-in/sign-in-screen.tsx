/**
 * Sign in. The organisation's single sign-on where a provider is connected (D-200), GitHub where the server
 * has an app connected, the address and password unless the server's administrator turned passwords off (the
 * setup's administrator has one, R30; D-239), and a link by email where the server can send one (D-138, D-179): the
 * screen offers what `/api/auth/methods` says works and nothing it assumes. Under it, "Create an
 * account" where sign-up is open and a plain "by invitation" where it is not (R51). A server with neither
 * GitHub nor mail is waiting for its setup (D-179 §4), and says so plainly above the password. When the
 * server could not be asked, the screen keeps the historical default — the GitHub button — and says so in
 * one small line with a retry: the server answers a button it should not have offered with a defined 404
 * (R45); the password form does not depend on the answer and stays. The GitHub
 * click is a full navigation — the server answers with a redirect to GitHub and the callback
 * lands back on this origin with a session cookie, none of which a router can do.
 *
 * Already signed in is not a reason to look at this page: the identity is asked for
 * quietly and a person who has one is sent on. `?reason=ended` is how the client
 * explains that it got here because the session ended, and `?error=<reason>` is how the
 * API says why the round trip through GitHub did not finish — one sentence per reason in
 * `SignInFailure` (D-121); each says what to do, none blames. `?link=<provider>` is where it sends a person whose
 * account asks for its code before that provider is linked to it (D-506).
 *
 * The server's side stands beside the steps in the navigation's own tone, with the name and the host of the server the
 * password is typed for, and becomes a row in the card's head in a narrow or a short window. The card stands at the top and
 * never re-centres (#1475).
 */
import { Icon } from '../../components/icon';
import { InstanceRules, useInstanceInfo } from '../session/admission';
import { useQueryClient } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { firstLinkIn, signInFailureIn, type MeResponse, type SignInFailure } from '@purlay/types';
import { keys } from '../../data/keys';
import { useAuthMethods, useMe } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { href, workspaceAccessHref } from '../../router/routes';
import { Link, useRoute } from '../../router/router-provider';
import { Disclosure } from '../../ui/disclosure';
import { cn } from '../../ui/cn';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { browserNativePorts, nativeAppName, pendingNativeHandoff } from '../native/pending';
import { browserSchedule } from '../../lib/schedule';
import { announce, withdraw } from '../../ui/announcer';
import { Main } from '../../ui/main';
import { frontDoorTarget, waitingInThisTab } from '../shell/front-door';
import { GitHubButton } from './github-button';
import { GoogleButton } from './google-button';
import { OidcButton } from './oidc-button';
import { handOff } from './hand-off';
import { ServerIdentity, Wordmark } from './server-identity';
import { playSignInMoment } from './sign-in-moment';
import { SignInSteps } from './sign-in-steps';
import { useReadIdentity } from './use-identity';

const CompanySignIn = lazy(async () => ({
  default: (await import('./company-sign-in')).CompanySignIn,
}));

/** The button a sign-in on the card was sent with: the first of the step shown, before the company's own form beside it. */
const PRESSED = '[data-step]:not([inert]) button[type="submit"]';

type SentenceKey =
  | 'signIn.cancelled'
  | 'signIn.expired'
  | 'signIn.emailRequired'
  | 'signIn.emailTaken'
  | 'signIn.emailTakenNoMail'
  | 'signIn.signupClosed'
  | 'signIn.domainNotAllowed'
  | 'signIn.githubUnavailable'
  | 'signIn.oidcUnavailable'
  | 'signIn.googleUnavailable'
  | 'signIn.emailUnverified'
  | 'signIn.busy'
  | 'signIn.failed';

/**
 * The sentence for a reason, given whether the email form is on the screen. A `switch` with no
 * default, so a reason added to the contract is a compile error here; and a reason whose words depend
 * on the form (`email-taken` points at it, or at an administrator where it is not) says both
 * variants in one place, never an instruction the screen contradicts.
 */
const sentenceFor = (failure: SignInFailure, mail: boolean): SentenceKey => {
  switch (failure) {
    case 'cancelled':
      return 'signIn.cancelled';
    case 'expired':
      return 'signIn.expired';
    case 'email-required':
      return 'signIn.emailRequired';
    case 'email-taken':
      return mail ? 'signIn.emailTaken' : 'signIn.emailTakenNoMail';
    case 'email-domain-not-allowed':
      return 'signIn.domainNotAllowed';
    case 'signup-closed':
      return 'signIn.signupClosed';
    case 'github-unavailable':
      return 'signIn.githubUnavailable';
    case 'oidc-unavailable':
      return 'signIn.oidcUnavailable';
    case 'google-unavailable':
      return 'signIn.googleUnavailable';
    case 'email-unverified':
      return 'signIn.emailUnverified';
    case 'busy':
      return 'signIn.busy';
    case 'failed':
      return 'signIn.failed';
  }
};

type InstanceInfo = ReturnType<typeof useInstanceInfo>;

/** What the server says about who may sign in and whom to ask; nothing where it says neither. */
const rulesOf = (instance: InstanceInfo): InstanceInfo =>
  instance !== undefined &&
  (instance.allowedEmailDomains.length > 0 ||
    instance.requireAccountApproval ||
    instance.supportUrl !== null)
    ? instance
    : undefined;

/** Whether the card has been drawn since the page was loaded. */
let arrived = false;

/** How long the hand-off's sentence stands in the page: a screen reader has taken it long before. */
const HANDOFF_HEARD_MS = 5000;

const Or = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <p aria-hidden="true" className="sign-in-or text-caption text-ink-muted">
      {t('signIn.or')}
    </p>
  );
};

export const SignInScreen = (): React.JSX.Element => {
  const { t } = useI18n();
  const { search, navigate } = useRoute();
  const me = useMe();
  const methods = useAuthMethods();
  const parameters = new URLSearchParams(search);
  const independent = parameters.get('independent') === '1';
  const workspace = parameters.get('workspace') ?? '';
  // Each is offered only once the server has said it works.
  const mail = methods.data?.email === true;
  const github = methods.data?.github === true;
  const google = methods.data?.google === true;
  const oidc = methods.data?.oidc ?? null;
  // A forgotten password (D-363 §8): a link's page where the server can mail one, one quiet sentence where it
  // cannot, and nothing where the server could not be asked or has turned passwords off.
  const forgot =
    methods.data?.password !== true
      ? undefined
      : methods.data.passwordReset === true
        ? ('reset' as const)
        : ('administrator' as const);
  // The native application sent the person here and is waiting for their answer (D-191): say so.
  const [native] = useState(() => pendingNativeHandoff(browserNativePorts(), window.location));
  const failure = signInFailureIn(search);
  const reason = new URLSearchParams(search).get('reason');
  // Why the person is here again; a password that was just changed is good news, the rest is a warning.
  const note =
    failure !== null
      ? t(sentenceFor(failure, mail))
      : reason === 'ended'
        ? t('signIn.ended')
        : reason === 'erased'
          ? t('signIn.erased')
          : null;
  const reset = failure === null && reason === 'reset';

  const noteId = useId();

  // A sign-in made on this card goes on from where it was made; the effect is for somebody who was signed in already.
  const madeHere = useRef(false);
  const client = useQueryClient();
  // Nothing of the card can be reached once it leaves.
  const [leaving, setLeaving] = useState(false);
  // A sign-in answered after the person left the card does not carry them anywhere: the page they went to has its own rule.
  const present = useRef(false);
  const handingOff = useRef(false);
  const card = useRef<HTMLDivElement>(null);
  useEffect(() => {
    present.current = true;
    return (): void => {
      present.current = false;
      // What the card said goes with it, except the hand-off's sentence, which is still being read as the workspace comes.
      announce('assertive', '');
      if (!handingOff.current) announce('polite', '');
    };
  }, []);
  const readIdentity = useReadIdentity();
  const identify = async (): Promise<boolean> => {
    madeHere.current = true;
    const known = await readIdentity();
    madeHere.current = known;
    return known;
  };
  useEffect(() => {
    if (
      me.isSuccess &&
      !madeHere.current &&
      me.data.companyWorkspaceId === undefined &&
      !independent &&
      workspace === ''
    )
      navigate(href('home'), { replace: true });
  }, [me.isSuccess, me.data?.companyWorkspaceId, independent, workspace, navigate]);

  /**
   * On from a sign-in made here: to the workspace the address names, or into the first one as one movement, named directly since
   * `/` would draw nothing on the way. Everything else that waits for a person is the front door's to say (`front-door.ts`).
   */
  const goOn = (): void => {
    if (!present.current) return;
    // Wherever it goes, from the button of the step it was made on, a password's or a code's, as it is drawn now.
    const pressed = card.current?.querySelector<HTMLElement>(PRESSED);
    if (card.current !== null && pressed != null) playSignInMoment(pressed, card.current);
    if (workspace !== '') {
      navigate(workspaceAccessHref(workspace), { replace: true });
      return;
    }
    const who = client.getQueryData<MeResponse>(keys.me);
    const target =
      who === undefined || who.mustEnrolTwoFactor || who.companyWorkspaceId !== undefined
        ? null
        : frontDoorTarget(waitingInThisTab(), who.memberships);
    if (target?.to !== 'workspace') {
      navigate(href('home'), { replace: true });
      return;
    }
    const said = t('signIn.handoff');
    handingOff.current = true;
    announce('polite', said);
    browserSchedule(() => {
      withdraw('polite', said);
    }, HANDOFF_HEARD_MS);
    flushSync(() => {
      setLeaving(true);
    });
    handOff(() => {
      navigate(target.href, { replace: true });
    });
  };

  const instance = useInstanceInfo();
  // The card rises once as a person arrives, and not again when they come back to it in the same visit.
  const [rises] = useState(() => !arrived);
  useEffect(() => {
    arrived = true;
  }, []);

  const rules = rulesOf(instance);
  const anotherWay = oidc !== null || github || google || methods.isError;

  const beside = (
    <>
      {methods.data === undefined && !methods.isError && (
        <>
          <Or />
          <LoadingStatus label={t('common.loading')} className="w-full">
            <div data-door="control">
              <Skeleton className="h-full w-full" />
            </div>
          </LoadingStatus>
        </>
      )}
      {anotherWay && (
        <>
          <Or />
          <div className="sign-in-ways">
            {oidc !== null && <OidcButton name={oidc.name} variant="secondary" />}
            {(github || methods.isError) && (
              <>
                <GitHubButton variant="secondary" />
                <p className="mt-0-5 mb-1 text-balance text-caption text-ink-muted">
                  {t('signIn.scope')}
                </p>
              </>
            )}
            {google && <GoogleButton variant="secondary" />}
          </div>
        </>
      )}
      {methods.data?.company !== undefined && !independent && (
        <div data-door="company">
          <Disclosure
            open={workspace !== ''}
            className="mt-4 w-full text-left text-label"
            summary={t('company.signIn.title')}
          >
            <Suspense
              fallback={
                <LoadingStatus label={t('common.loading')} className="w-full">
                  <Skeleton />
                </LoadingStatus>
              }
            >
              <CompanySignIn key={workspace} initialWorkspace={workspace} bare />
            </Suspense>
          </Disclosure>
        </div>
      )}
      <div className="mt-5 flex flex-col items-start gap-2 text-left text-label font-normal text-ink-muted empty:hidden">
        {methods.data !== undefined &&
          !anotherWay &&
          !mail &&
          methods.data.company === undefined && (
            <>
              <h2 className="text-label text-ink">{t('signIn.notSetUp.title')}</h2>
              <p className="text-pretty">{t('signIn.notSetUp.body')}</p>
              <a href={href('setup')} className="sign-in-link">
                {t('signIn.notSetUp.action')}
              </a>
            </>
          )}
        {methods.isError && (
          <p className="text-pretty">
            {t('signIn.methods.unchecked')}{' '}
            <button
              type="button"
              className="sign-in-link cursor-pointer"
              onClick={() => {
                void methods.refetch();
              }}
            >
              {t('signIn.methods.retry')}
            </button>
          </p>
        )}
        {methods.data?.signUp === 'open' && (
          <p className="text-pretty">
            {t('signIn.createAccount.prompt')}{' '}
            <Link to="signUp" className="sign-in-link">
              {t('signIn.createAccount.action')}
            </Link>
          </p>
        )}
        {methods.data?.signUp === 'invite-only' && (
          <p className="text-pretty">{t('signIn.byInvitation')}</p>
        )}
        {rules !== undefined && <InstanceRules info={rules} />}
      </div>
    </>
  );

  return (
    <Main className="sign-in-ground text-ink">
      <div ref={card} inert={leaving} className={cn('sign-in-card', rises && 'sign-in-enter')}>
        <div className="sign-in-brand">
          <div className="flex flex-col gap-6">
            <Wordmark />
            <ServerIdentity displayName={instance?.displayName} />
          </div>
          <p className="sign-in-lede max-w-filter-panel text-balance">{t('signIn.lede')}</p>
        </div>
        <section className="sign-in-pane">
          <div className="sign-in-compact">
            <Wordmark />
            <ServerIdentity displayName={instance?.displayName} />
          </div>
          <SignInSteps
            firstLink={firstLinkIn(search)}
            onFirstLinkLeft={() => {
              navigate(href('signIn'), { replace: true });
            }}
            withPassword={methods.data?.password !== false}
            mail={mail}
            {...(forgot === undefined ? {} : { forgot })}
            {...(note === null && !reset ? {} : { noteId })}
            note={
              (note !== null || reset) && (
                <p
                  id={noteId}
                  role="status"
                  className={cn(
                    'flex items-start gap-2 rounded-control px-3 py-2-5 text-left text-label font-normal',
                    note === null
                      ? 'bg-success-subtle text-success-text'
                      : 'bg-warning-subtle text-warning-text',
                  )}
                >
                  <span className="mt-0-5 inline-flex shrink-0">
                    <Icon name={note === null ? 'resolved' : 'warning'} />
                  </span>
                  <span className="min-w-0 text-pretty">{note ?? t('signIn.reset.signedIn')}</span>
                </p>
              )
            }
            lead={
              native !== null && (
                <p className="mt-1 text-pretty text-body text-ink-muted">
                  {t('signIn.native', { app: nativeAppName(native.platform) })}
                </p>
              )
            }
            beside={beside}
            identify={identify}
            onSignedIn={goOn}
          />
        </section>
      </div>
    </Main>
  );
};
