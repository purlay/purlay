/**
 * Signing in with a link by email and nothing else (D-138): the form of the sign-up screen and of an invitation. It is
 * offered only where the server can send mail. The answer is the same whatever the address (§1), so the screen says the same
 * thing too: a link is on its way if the address can use one. The invitation page's `beforeLink` asks for its passport first.
 * The sign-in card's own form, with a password, is `password-step.tsx`.
 */
import { EMAIL_MAX, SIGN_IN_LINK_TTL_MINUTES } from '@purlay/types';
import { useEffect, useRef, useState } from 'react';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { movementClass } from '../../ui/motion';
import { useReducedMotion } from '../../ui/reduced-motion';
import { TextField } from '../../ui/text-field';
import { LinkSentRule } from './link-sent-rule';
import { heldAddress, releaseAddress } from './reset-handoff';
import { useLinkRequest, type BeforeLink, type LinkRefusal } from './use-link-request';

interface EmailSignInFormProps {
  /** No GitHub button above it: the form is the card's only way in, so it has no rule to hang from. */
  readonly alone?: boolean;
  /** What the invitation page does before a link is asked for: its passport for this address. */
  readonly beforeLink?: BeforeLink;
  /**
   * Whether this server can send a link, as the page's own read of `/api/auth/methods` says: asked once,
   * there, never again by a form that mounts under an answer that failed (it would ask by itself).
   */
  readonly mail: boolean;
}

export const looksLikeAddress = (value: string): boolean => /^[^\s@]+@[^\s@]+$/.test(value);

export const EmailSignInForm = ({
  alone = false,
  beforeLink,
  mail,
}: EmailSignInFormProps): React.JSX.Element | null => {
  const { t } = useI18n();
  const requestLink = useLinkRequest();
  // An address carried from the reset card, when a person came back from it (`reset-handoff.ts`).
  const [email, setEmail] = useState(heldAddress);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [failure, setFailure] = useState<LinkRefusal | null>(null);
  // Where focus goes when one view replaces the other: the sentence that was sent, or the field again.
  const said = useRef<HTMLParagraphElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const [switched, setSwitched] = useState(false);
  const reduced = useReducedMotion();
  // What was carried here is used; it is not kept for the next visit.
  useEffect(() => {
    releaseAddress();
  }, []);
  useEffect(() => {
    if (!switched) return;
    if (sentTo === null) field.current?.focus();
    else said.current?.focus();
  }, [sentTo, switched]);

  if (!mail) return null;
  // Under the GitHub button a rule parts the two ways in; with no button there is nothing to part.
  const ruled = alone ? '' : 'border-t-hairline border-border-subtle pt-6';

  // A view that replaces another steps in, and one that comes back steps back in (`ui/motion.ts`); the one a
  // person arrives on does not move.
  const enter = switched ? movementClass('step-in', reduced) : '';
  const enterBack = switched ? movementClass('step-back', reduced) : '';

  if (sentTo !== null) {
    return (
      <section className={cn('flex w-full flex-col items-center gap-3', ruled, enter)}>
        <p ref={said} tabIndex={-1} role="status" className="text-body text-ink">
          {t('signIn.email.sent', { email: sentTo, minutes: SIGN_IN_LINK_TTL_MINUTES })}
        </p>
        <LinkSentRule email={sentTo} />
        <Button
          variant="ghost"
          onClick={() => {
            setSentTo(null);
            setSwitched(true);
          }}
        >
          {t('signIn.email.another')}
        </Button>
      </section>
    );
  }

  const refuse = (refusal: LinkRefusal): void => {
    setFailure(refusal);
    if (refusal.field === 'email') field.current?.focus();
  };

  const askForLink = async (): Promise<void> => {
    const address = email.trim();
    if (!looksLikeAddress(address)) {
      refuse({
        field: 'email',
        message: t(address === '' ? 'signIn.email.missing' : 'signIn.email.invalid'),
      });
      return;
    }
    setBusy(true);
    setFailure(null);
    const answer = await requestLink(address, beforeLink);
    setBusy(false);
    if (answer === 'stopped') return;
    if (answer !== 'sent') {
      refuse(answer);
      return;
    }
    setSentTo(address);
    setSwitched(true);
  };

  return (
    <form
      // The words of a refusal are this page's, in its language, not the browser's.
      noValidate
      aria-label={t('signIn.email.label')}
      onSubmit={(event) => {
        event.preventDefault();
        void askForLink();
      }}
      className={cn('flex w-full flex-col gap-3 text-left', ruled, enterBack)}
    >
      <TextField
        ref={field}
        label={t('signIn.email.label')}
        type="email"
        value={email}
        required
        maxLength={EMAIL_MAX}
        autoComplete="email"
        spellCheck={false}
        {...(failure?.field === 'email' ? { error: failure.message } : {})}
        onChange={(event) => {
          setEmail(event.target.value);
        }}
      />
      {failure?.field === 'form' && (
        <p
          role="alert"
          className={cn('text-label text-danger-text', movementClass('rise-in', reduced))}
        >
          {failure.message}
        </p>
      )}
      <Button
        type="submit"
        variant={alone ? 'primary' : 'secondary'}
        busy={busy}
        className="w-full"
      >
        {t('signIn.email.submit')}
      </Button>
    </form>
  );
};
