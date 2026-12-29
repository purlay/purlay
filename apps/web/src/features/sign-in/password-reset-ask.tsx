/**
 * Asking for a password-reset link (D-363 §2, §9): an address, and the same answer whatever it is — a link is on its
 * way *if* a password belongs to it, which is all anybody is told. The card that says so keeps the address, a
 * cooldown before another can be asked for (the server counts too; this is the courtesy that keeps a person from
 * pressing a disabled-looking button), and a way to use another address.
 *
 * Each refusal has its own sentence and its own next step: a wait is told in minutes, an unreachable server is
 * retried with the typing kept, a server that cannot send mail names its administrator, and one that no longer takes
 * passwords says so and goes back to the other ways in. Focus follows every card that replaces another (`UX.md` §7).
 */
import { EMAIL_MAX, PASSWORD_RESET_TTL_MINUTES } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { keys } from '../../data/keys';
import { useAuthMethods } from '../../data/queries';
import { useI18n } from '../../i18n/i18n-provider';
import { waitMinutes } from '../../lib/wait-minutes';
import { href } from '../../router/routes';
import { useRoute } from '../../router/router-provider';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { movementClass } from '../../ui/motion';
import { LogoMark } from '../../ui/notice';
import { useReducedMotion } from '../../ui/reduced-motion';
import { LoadingStatus, Skeleton } from '../../ui/skeleton';
import { TextField } from '../../ui/text-field';
import { looksLikeAddress } from './email-sign-in-form';
import { DoorCard, DoorMark, DoorNotice } from './door-card';
import { heldAddress, releaseAddress } from './reset-handoff';
import { useCountdown } from './use-countdown';

/** How long before another letter may be asked for from this card. */
const RESEND_COOLDOWN_SECONDS = 30;

interface Failure {
  readonly field: 'email' | 'form';
  readonly message: string;
}

const Reading = (): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <DoorCard>
      <LoadingStatus label={t('common.loading')} className="flex w-full flex-col gap-3">
        <Skeleton />
        <Skeleton />
      </LoadingStatus>
    </DoorCard>
  );
};

/** The address typed on the card before. What was carried here is used; it is not kept for the next visit. */
const useCarriedAddress = (): [string, React.Dispatch<React.SetStateAction<string>>] => {
  useEffect(() => {
    releaseAddress();
  }, []);
  return useState(heldAddress);
};

/** Focus goes where the person is wanted when one card replaces the other, never as the page opens. */
const useAskFocus = ({
  sent,
  switched,
  arrived,
}: {
  readonly sent: boolean;
  /** Whether this page has gone from one of its cards to the other. */
  readonly switched: boolean;
  /** Whether it is drawn in place of the card of a link. */
  readonly arrived: boolean;
}): {
  readonly field: React.RefObject<HTMLInputElement | null>;
  readonly leave: React.RefObject<HTMLButtonElement | null>;
  readonly said: React.RefObject<HTMLParagraphElement | null>;
} => {
  const field = useRef<HTMLInputElement>(null);
  const leave = useRef<HTMLButtonElement>(null);
  const said = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    if (!switched) return;
    if (sent) said.current?.focus();
    else field.current?.focus();
  }, [sent, switched]);
  useEffect(() => {
    // A server that cannot mail has no field to offer, only the way back.
    if (arrived) (field.current ?? leave.current)?.focus();
  }, [arrived]);
  return { field, leave, said };
};

export const PasswordResetAsk = ({
  note,
  replacesCard = false,
}: {
  readonly note?: string;
  /** It took another card's place on the page, so the focus is its own to take. */
  readonly replacesCard?: boolean;
}): React.JSX.Element => {
  const { t, locale } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const methods = useAuthMethods();
  const { navigate } = useRoute();
  const reduced = useReducedMotion();
  const [email, setEmail] = useCarriedAddress();
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [remaining, startCountdown] = useCountdown();
  const [switched, setSwitched] = useState(false);
  const reading = methods.data === undefined && !methods.isError;
  const { field, leave, said } = useAskFocus({
    sent: sentTo !== null,
    switched,
    arrived: replacesCard && !reading,
  });

  const back = (
    <Button
      ref={leave}
      variant="ghost"
      className="w-full"
      onClick={() => {
        navigate(href('signIn'));
      }}
    >
      {t('signIn.link.back')}
    </Button>
  );

  if (reading) return <Reading />;

  // The server said it has no reset to offer: nothing to ask for, and one sentence on why. Not when the
  // question could not be asked — the server answers the request itself, and a person is never locked out of it.
  if (methods.data !== undefined && methods.data.passwordReset !== true) {
    return (
      <DoorNotice
        glyph="warning"
        title={t('signIn.reset.title')}
        body={t(methods.data.password ? 'signIn.reset.unavailable' : 'signIn.reset.off')}
        action={back}
      />
    );
  }

  const refusal = (caught: unknown): Failure => {
    if (isApiError(caught)) {
      if (caught.code === 'VALIDATION_FAILED') {
        return { field: 'email', message: t('signIn.email.invalid') };
      }
      if (caught.code === 'RATE_LIMITED') {
        return {
          field: 'form',
          message: t('signIn.reset.tooMany', { count: waitMinutes(caught.retryAfter) }),
        };
      }
      if (caught.code === 'NETWORK') {
        return { field: 'form', message: t('signIn.password.unreachable') };
      }
      if (caught.code === 'PASSWORD_RESET_UNAVAILABLE') {
        // The methods the page read are out of date: ask again, and the card says what is true now.
        void client.invalidateQueries({ queryKey: keys.authMethods });
        return { field: 'form', message: t('signIn.reset.unavailable') };
      }
    }
    return { field: 'form', message: t('signIn.reset.failed') };
  };

  const ask = async (): Promise<void> => {
    const address = email.trim();
    if (!looksLikeAddress(address)) {
      setFailure({ field: 'email', message: t('signIn.email.invalid') });
      field.current?.focus();
      return;
    }
    setBusy(true);
    setFailure(null);
    try {
      await api.requestPasswordReset({ email: address, locale });
      setSentTo(address);
      setSwitched(true);
      startCountdown(RESEND_COOLDOWN_SECONDS);
    } catch (caught) {
      setFailure(refusal(caught));
    } finally {
      setBusy(false);
    }
  };

  const problem = failure?.field === 'form' && (
    <p
      role="alert"
      className={cn('w-full text-label text-danger-text', movementClass('rise-in', reduced))}
    >
      {failure.message}
    </p>
  );

  if (sentTo !== null) {
    return (
      <DoorCard view="sent">
        <DoorMark glyph="inbox" tone="accent" />
        <div className="flex flex-col items-center gap-2">
          <h1 className="text-balance text-display">{t('signIn.reset.sentTitle')}</h1>
          <p
            ref={said}
            tabIndex={-1}
            role="status"
            className="text-balance text-body text-ink-muted"
          >
            {t('signIn.reset.sent', { email: sentTo, minutes: PASSWORD_RESET_TTL_MINUTES })}
          </p>
        </div>
        {problem}
        <div className="flex w-full flex-col gap-2">
          <Button
            variant="secondary"
            busy={busy}
            disabled={remaining > 0}
            className="w-full"
            onClick={() => {
              void ask();
            }}
          >
            {t('signIn.reset.resend')}
          </Button>
          {remaining > 0 && (
            <p className="text-caption text-ink-muted">
              {t('signIn.reset.resendIn', { count: remaining })}
            </p>
          )}
          <Button
            variant="ghost"
            className="w-full"
            onClick={() => {
              setSentTo(null);
              setFailure(null);
            }}
          >
            {t('signIn.reset.another')}
          </Button>
          {back}
        </div>
      </DoorCard>
    );
  }

  return (
    <DoorCard view="ask" back={switched}>
      <LogoMark />
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-balance text-display">{t('signIn.reset.title')}</h1>
        <p className="text-balance text-body text-ink-muted">{t('signIn.reset.lede')}</p>
      </div>
      {note !== undefined && (
        <p
          role="status"
          className="w-full text-pretty rounded-md bg-warning-subtle px-3 py-2 text-left text-label font-normal text-warning-text"
        >
          {note}
        </p>
      )}
      <form
        aria-label={t('signIn.reset.form')}
        // Our own sentence for an address that is not one, in the language of the page, not the browser's bubble.
        noValidate
        className="flex w-full flex-col gap-3 text-left"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <TextField
          ref={field}
          label={t('signIn.email.label')}
          type="email"
          value={email}
          required
          maxLength={EMAIL_MAX}
          autoComplete="username"
          spellCheck={false}
          {...(failure?.field === 'email' ? { error: failure.message } : {})}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        {problem}
        <Button type="submit" variant="primary" busy={busy} className="w-full">
          {t('signIn.reset.submit')}
        </Button>
      </form>
      {back}
    </DoorCard>
  );
};
