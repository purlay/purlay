import { useEffect, useId, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { InstanceInfo, OwnAdmission } from '@purlay/types';
import { useApi } from '../../data/api-provider';
import { useI18n } from '../../i18n/i18n-provider';
import { Button, buttonStyle } from '../../ui/button';
import { useRoute } from '../../router/router-provider';
import { href } from '../../router/routes';
import { LogoMark } from '../../ui/notice';
import { DoorCard, DoorMark } from '../sign-in/door-card';

const OWN_ADMISSION = ['own-admission'];

/** Whether the server's answer is one that holds the account at the door: every state but let in, and nothing said. */
export const heldAtTheDoor = (
  state: OwnAdmission['state'] | undefined,
): state is 'pending' | 'denied' | 'verify-email' =>
  state === 'pending' || state === 'denied' || state === 'verify-email';

/**
 * Where an account that is let in nowhere stands: asked while the page is signed out, and forgotten only once it is `letIn`.
 * Between the two, while the identity is read again, what was said still holds.
 */
export const useOwnAdmission = ({
  enabled,
  letIn,
}: {
  readonly enabled: boolean;
  readonly letIn: boolean;
}): ReturnType<typeof useQuery<OwnAdmission>> => {
  const api = useApi();
  const queries = useQueryClient();
  // By this page or another: what was said of an earlier session is not said of the next.
  useEffect(() => {
    if (letIn) queries.removeQueries({ queryKey: OWN_ADMISSION });
  }, [letIn, queries]);
  return useQuery({
    queryKey: OWN_ADMISSION,
    queryFn: async ({ signal }) => {
      // A session that a denial ended is told so once (D-559): asked again, the server would say nothing of it.
      const held = queries.getQueryData<OwnAdmission>(OWN_ADMISSION);
      const said = await api.ownAdmission(signal);
      // Nobody's again: it stands. Somebody else who waits, signed in from another tab: it is not theirs.
      return held?.sessionEnded === true && said.state === null ? held : said;
    },
    enabled,
    // Gone with the gate: said to nobody, it would otherwise be read for whoever signs in next.
    gcTime: 0,
    retry: false,
    // Query pauses its interval while hidden/offline and cancels it with the observer.
    // Poll only the restricted status; private reads resume once the existing gate sees approval.
    refetchInterval: (query) => (query.state.data?.state === 'pending' ? 5_000 : false),
  });
};

/**
 * Whether the page is about the account's admission: while it is signed out, and, once a denial has ended the session (D-559),
 * also while the identity is read again, since the server says that only once and nothing but a sign-in ends it.
 */
export const admissionStands = ({
  signedOut,
  letIn,
  said,
}: {
  readonly signedOut: boolean;
  readonly letIn: boolean;
  readonly said: OwnAdmission | undefined;
}): boolean => signedOut || (said?.sessionEnded === true && !letIn);

/** This server's public identity, or `undefined` until it has answered, or where it could not. */
export const useInstanceInfo = (): InstanceInfo | undefined => {
  const api = useApi();
  return useQuery({
    queryKey: ['instance'],
    queryFn: async ({ signal }) => await api.instanceInfo(signal),
    retry: false,
  }).data;
};

/** What an account here takes, and who to ask: nothing where the server asks nothing. */
export const InstanceRules = ({ info }: { readonly info: InstanceInfo }): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {info.allowedEmailDomains.length > 0 && (
        <p className="text-caption text-ink-muted break-words">
          {t('admission.domains', { domains: info.allowedEmailDomains.join(', ') })}
        </p>
      )}
      {info.requireAccountApproval && (
        <p className="text-caption text-ink-muted">{t('admission.notice')}</p>
      )}
      {info.supportUrl !== null && (
        <a className="text-label text-accent-text underline" href={info.supportUrl}>
          {t('admission.support')}
        </a>
      )}
    </>
  );
};

export const InstanceIdentity = (): React.JSX.Element | null => {
  const info = useInstanceInfo();
  if (info === undefined) return null;
  if (
    info.displayName === 'Purlay' &&
    info.allowedEmailDomains.length === 0 &&
    !info.requireAccountApproval &&
    info.supportUrl === null
  )
    return null;
  return (
    <div className="flex flex-col items-center gap-2 text-center">
      {info.displayName !== 'Purlay' && (
        <p className="text-title text-ink break-words">{info.displayName}</p>
      )}
      <InstanceRules info={info} />
    </div>
  );
};
export const AdmissionScreen = ({
  state,
  refresh,
  refreshing,
}: {
  readonly state: 'pending' | 'denied' | 'verify-email';
  readonly refresh: () => void;
  readonly refreshing: boolean;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const { navigate } = useRoute();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const bodyId = useId();
  // The page came to it by itself, from a sign-in's button or a provider's round trip: focus goes to what it says.
  useEffect(() => {
    heading.current?.focus();
  }, [state]);
  const leave = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailed(false);
    try {
      await api.signOut();
      navigate(href('signIn'), { replace: true });
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <DoorCard>
      <LogoMark />
      <div className="flex flex-col items-center gap-2">
        <h1
          ref={heading}
          tabIndex={-1}
          aria-describedby={bodyId}
          className="text-balance text-display"
        >
          {t(`admission.${state}.title`)}
        </h1>
        <p id={bodyId} className="text-balance text-body text-ink-muted">
          {t(`admission.${state}.body`)}
        </p>
      </div>
      <InstanceIdentity />
      {failed && (
        <p role="alert" className="text-balance text-label text-danger-text">
          {t('admission.signOutFailed')}
        </p>
      )}
      <div className="flex flex-wrap justify-center gap-2">
        <Button busy={refreshing} disabled={busy} onClick={refresh}>
          {t('admin.refresh')}
        </Button>
        <Button
          busy={busy}
          disabled={refreshing}
          onClick={() => {
            void leave();
          }}
        >
          {t('user.signOut')}
        </Button>
      </div>
    </DoorCard>
  );
};

/**
 * The page that waited, once a denial ended its session (D-559): what happened and when, and only then the way to sign in.
 * The page came to it by itself, so a screen reader is told.
 */
const EndedByDenial = ({ decidedAt }: { readonly decidedAt: string }): React.JSX.Element => {
  const { t, format } = useI18n();
  const { navigate } = useRoute();
  const queries = useQueryClient();
  const info = useInstanceInfo();
  const support = info?.supportUrl ?? null;
  return (
    <DoorCard>
      <DoorMark glyph="person" tone="accent" />
      <div role="alert" className="flex flex-col items-center gap-3">
        <h1 className="text-balance text-display">{t('admission.ended.title')}</h1>
        <p className="text-balance text-body text-ink-muted break-words">
          {t('admission.ended.body', {
            server: info?.displayName ?? 'Purlay',
            date: format.date(decidedAt),
          })}
        </p>
        {support !== null && (
          <p className="text-balance text-body text-ink-muted">{t('admission.ended.mistake')}</p>
        )}
      </div>
      <div className="flex flex-wrap justify-center gap-2 max-narrow:w-full max-narrow:flex-col">
        {support !== null && (
          <a className={buttonStyle('primary')} href={support}>
            {t('admission.support')}
          </a>
        )}
        <Button
          variant={support === null ? 'primary' : 'secondary'}
          onClick={() => {
            navigate(href('signIn'), { replace: true });
            queries.removeQueries({ queryKey: OWN_ADMISSION });
          }}
        >
          {t('admission.ended.signIn')}
        </Button>
      </div>
    </DoorCard>
  );
};

/** What the account is told while it is let in nowhere: where it stands, or that the session is over because it was denied. */
export const AdmissionAnswer = ({
  ended,
  ...standing
}: React.ComponentProps<typeof AdmissionScreen> & {
  readonly ended: OwnAdmission | undefined;
}): React.JSX.Element =>
  ended?.sessionEnded === true && ended.decidedAt !== undefined ? (
    <EndedByDenial decidedAt={ended.decidedAt} />
  ) : (
    <AdmissionScreen {...standing} />
  );
