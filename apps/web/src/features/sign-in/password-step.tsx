/**
 * The first step of the sign-in card: the address and the password, and a link by email instead where the server sends mail.
 *
 * **The password** is the library's route, answered in one sentence that never says whether the address exists: a wrong
 * address, a wrong password and an account with no password are the same "wrong email or password". Too many attempts are a
 * wait, not an error: told in minutes, or in seconds below one, from `Retry-After`, counted down, and the form is held until it is over or the address
 * changes, since the allowance is the address's. **Where passwords are off** (D-239) the address asks for a link alone, and
 * with no mail either there is no form.
 *
 * **What is read, once.** A refusal about a field is the field's description, and focus moves there; when focus is there
 * already nothing would be read, so the live region says it. Both inputs keep their own values (no `value`): a password
 * manager may fill them before the page listens, and they are read when the form is sent.
 */
import { EMAIL_MAX } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useApi } from '../../data/api-provider';
import { isLibraryFailure } from '../../data/errors';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Icon } from '../../components/icon';
import { Link } from '../../router/router-provider';
import { announce } from '../../ui/announcer';
import { SubmitButton, type SubmitPhase } from '../../ui/submit-button';
import { TextField } from '../../ui/text-field';
import { AnswerLine } from './answer-line';
import { looksLikeAddress } from './email-sign-in-form';
import { takenToSend, useWay } from './one-way';
import { PasswordField } from './password-field';
import { pointsFinely } from './pointer';
import { holdAddress } from './reset-handoff';
import { useLinkRequest } from './use-link-request';
import { useWait } from './use-wait';
import { waitedFor } from './wait-words';

/** What was typed, kept while another step is on the card. */
export interface Typed {
  readonly email: string;
  readonly password: string;
}

type FieldName = 'email' | 'password';

interface Refusal {
  readonly field: FieldName | null;
  readonly words: string;
}

interface PasswordStepProps {
  readonly typed: Typed;
  /** The field focus goes to as the step opens, or `null` to leave it where it is. */
  readonly focus: FieldName | null;
  /** Why the person is back at this step, when the second one ended by itself. */
  readonly said: string | null;
  readonly withPassword: boolean;
  readonly mail: boolean;
  readonly forgot?: 'reset' | 'administrator';
  /** The id of the note that says why the person is here; the address is read with it. */
  readonly noteId?: string;
  readonly identify: () => Promise<boolean>;
  readonly onSignedIn: () => void;
  readonly onSecondStep: (typed: Typed) => void;
  readonly onLinkSent: (typed: Typed) => void;
  /** Moves focus to the sentence that says there is no connection. */
  readonly onOffline: () => void;
}

/** The link by email beside the password: its own row under Sign in. */
const LinkInstead = ({
  asking,
  stopped,
  held,
  onAsk,
}: {
  /** The link is on its way. */
  readonly asking: boolean;
  /** The password is. */
  readonly stopped: boolean;
  /** Another way of signing in has the card. */
  readonly held: boolean;
  readonly onAsk: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div data-glides="" className="mt-3">
      <button
        type="button"
        aria-disabled={asking || stopped || held || undefined}
        data-waiting={held ? '' : undefined}
        className="sign-in-link cursor-pointer text-left text-label font-normal aria-disabled:cursor-progress data-waiting:cursor-not-allowed data-waiting:text-ink-muted"
        onClick={onAsk}
      >
        {/* Its own row, so the ring keeps its place beside the words where a finger makes the link a block. */}
        <span className="flex items-center gap-1-5">
          {asking && (
            <span aria-hidden="true" className="action-spin inline-flex">
              <Icon name="working" />
            </span>
          )}
          {t(asking ? 'signIn.email.busy' : 'signIn.email.linkInstead')}
        </span>
      </button>
    </div>
  );
};

export const PasswordStep = ({
  typed,
  focus,
  said,
  withPassword,
  mail,
  forgot,
  noteId,
  identify,
  onSignedIn,
  onSecondStep,
  onLinkSent,
  onOffline,
}: PasswordStepProps): React.JSX.Element | null => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const requestLink = useLinkRequest();
  const answerId = useId();
  const email = useRef<HTMLInputElement>(null);
  const password = useRef<HTMLInputElement>(null);
  const [phase, setPhase] = useState<SubmitPhase>('idle');
  const [asking, setAsking] = useState(false);
  // Read by the next press in the same frame, before the button is drawn again.
  const working = useRef(false);
  const way = useWay();
  const [refusal, setRefusal] = useState<Refusal | null>(
    said === null ? null : { field: null, words: said },
  );
  const wait = useWait();
  const [shown, setShown] = useState(false);
  const [capsLock, setCapsLock] = useState(false);

  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (focus !== null) (focus === 'email' ? email : password).current?.focus();
  }, [focus]);

  const read = (): Typed => ({
    email: (email.current?.value ?? '').trim(),
    password: password.current?.value ?? '',
  });

  /** Says what a field is wrong about, with focus on it: by its description, or aloud when focus is there already. */
  const refuse = (name: FieldName, words: string): void => {
    flushSync(() => {
      setRefusal({ field: name, words });
    });
    const input = (name === 'email' ? email : password).current;
    if (input === null) return;
    if (document.activeElement === input) announce('assertive', words);
    else input.focus();
  };

  const say = (words: string): void => {
    setRefusal({ field: null, words });
    announce('assertive', words);
  };

  const addressOf = ({ email: address }: Typed): string | null => {
    if (looksLikeAddress(address)) return address;
    refuse('email', t(address === '' ? 'signIn.email.missing' : 'signIn.email.invalid'));
    return null;
  };

  const passwordRefused = (caught: unknown, address: string): void => {
    if (isLibraryFailure(caught)) {
      if (caught.status === 429) {
        const what = waitedFor(caught);
        // The allowance is the address's: one typed while this was asked is not held by it. A full line is everybody's.
        if (what === 'attempts' && read().email !== address) return;
        const { key, count } = wait.start(what, caught.retryAfter);
        announce('polite', t(key, { count }));
        return;
      }
      if (caught.code === 'NETWORK') {
        say(t('signIn.password.unreachable'));
        return;
      }
      // The administrator turned password sign-in off since this page asked how to sign in (D-239).
      if (caught.code === 'PASSWORD_SIGN_IN_DISABLED') {
        void client.invalidateQueries({ queryKey: keys.authMethods });
        say(t('signIn.password.off'));
        return;
      }
      // One sentence for an address nobody has, a wrong password and a password the address has none
      // of; a shape the library would not read is no more telling.
      if (caught.status === 401 || caught.status === 400) {
        refuse('password', t('signIn.password.wrong'));
        password.current?.select();
        return;
      }
    }
    say(t('signIn.password.failed'));
  };

  const signIn = async (): Promise<void> => {
    if (working.current || wait.told !== null) return;
    announce('assertive', '');
    setRefusal(null);
    const sent = read();
    const address = addressOf(sent);
    if (address === null) return;
    if (sent.password === '') {
      refuse('password', t('signIn.password.missing'));
      return;
    }
    // Known before asking: no request that cannot leave, and the sentence is on the card already.
    if (!takenToSend(way, onOffline)) return;
    working.current = true;
    // Drawn before the request leaves: the field is a password again when a manager looks at it.
    flushSync(() => {
      setShown(false);
      setPhase('busy');
    });
    announce('polite', t('signIn.password.busy'));
    try {
      if (
        (await api.signInWithPassword({ email: address, password: sent.password })) ===
        'second-step'
      ) {
        announce('polite', '');
        onSecondStep({ email: address, password: '' });
        return;
      }
      setPhase('done');
      if (await identify()) {
        onSignedIn();
        return;
      }
      setPhase('idle');
      announce('polite', '');
      say(t('signIn.password.failed'));
    } catch (caught) {
      flushSync(() => {
        setPhase('idle');
      });
      // "Signing in" is over: the answer is what is said now.
      announce('polite', '');
      passwordRefused(caught, address);
    }
    way.free();
    working.current = false;
  };

  const askForLink = async (): Promise<void> => {
    if (working.current) return;
    announce('assertive', '');
    setRefusal(null);
    const now = read();
    const address = addressOf(now);
    if (address === null) return;
    if (!takenToSend(way, onOffline)) return;
    working.current = true;
    setAsking(true);
    announce('polite', t('signIn.email.busy'));
    const answer = await requestLink(address);
    way.free();
    working.current = false;
    setAsking(false);
    announce('polite', '');
    // The password was not what was used: it is not kept while the link is on its way.
    if (answer === 'sent') onLinkSent({ email: address, password: '' });
    else if (answer !== 'stopped') {
      if (answer.field === 'email') refuse('email', answer.message);
      else say(answer.message);
    }
  };

  // A refusal while a wait holds the step is said before it, and the wait stays in view, since Sign in is still held.
  const words =
    [refusal?.words, wait.told === null ? undefined : t(wait.told.key, { count: wait.told.count })]
      .filter((sentence) => sentence !== undefined)
      .join(' ') || null;
  const answer = (
    <AnswerLine
      id={answerId}
      tone={refusal === null && wait.told !== null ? 'wait' : 'refused'}
      words={words}
      capsLock={capsLock ? t('signIn.capsLock') : null}
    />
  );
  if (!withPassword && !mail) return words === null ? null : answer;

  const emailRefused = refusal?.field === 'email';
  const emailReadWith = [noteId, emailRefused || !withPassword ? answerId : undefined]
    .filter((id) => id !== undefined)
    .join(' ');
  return (
    <form
      noValidate
      aria-label={t(withPassword ? 'signIn.password.form' : 'signIn.email.label')}
      onSubmit={(event) => {
        event.preventDefault();
        void (withPassword ? signIn() : askForLink());
      }}
      className="flex w-full min-w-0 flex-col text-left"
    >
      <div className="sign-in-fields">
        <TextField
          ref={email}
          label={t('signIn.email.label')}
          name="email"
          type="email"
          inputMode="email"
          defaultValue={typed.email}
          required
          maxLength={EMAIL_MAX}
          autoComplete={withPassword ? 'username' : 'email'}
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint={withPassword ? 'next' : 'go'}
          invalid={emailRefused}
          onKeyDown={(event) => {
            // On touch the key says Next: with the password still to type it goes there, and nothing is refused yet.
            if (event.key !== 'Enter' || !withPassword || pointsFinely()) return;
            if (password.current?.value !== '') return;
            event.preventDefault();
            password.current.focus();
          }}
          {...(emailReadWith === '' ? {} : { describedBy: emailReadWith })}
          onChange={() => {
            if (emailRefused) setRefusal(null);
            // The allowance is the address's: another one is asked again.
            wait.clear();
          }}
        />
        {withPassword && (
          <PasswordField
            field={password}
            defaultValue={typed.password}
            describedBy={answerId}
            invalid={refusal?.field === 'password'}
            shown={shown}
            onShow={setShown}
            onEdit={() => {
              if (refusal?.field === 'password') setRefusal(null);
            }}
            onCapsLock={setCapsLock}
            labelEnd={
              forgot === 'reset' ? (
                <Link
                  to="signInReset"
                  data-door="forgot"
                  className="sign-in-link text-caption"
                  onClick={() => {
                    holdAddress(read().email);
                  }}
                >
                  {t('signIn.password.forgot')}
                </Link>
              ) : undefined
            }
          />
        )}
      </div>
      {answer}
      {withPassword ? (
        <>
          <div data-glides="">
            <SubmitButton
              phase={phase}
              held={wait.told !== null || asking || way.held}
              busyLabel={t('signIn.password.busy')}
              doneLabel={t('signIn.password.done')}
            >
              {t('signIn.password.submit')}
            </SubmitButton>
          </div>
          {mail && (
            <LinkInstead
              asking={asking}
              stopped={phase !== 'idle'}
              held={way.held}
              onAsk={() => {
                void askForLink();
              }}
            />
          )}
          {forgot === 'administrator' && (
            <p data-glides="" className="mt-3 text-pretty text-caption text-ink-muted">
              {t('signIn.password.forgotAdmin')}
            </p>
          )}
        </>
      ) : (
        <div data-glides="">
          <SubmitButton
            phase={asking ? 'busy' : 'idle'}
            held={way.held}
            busyLabel={t('signIn.email.busy')}
            doneLabel={t('signIn.email.submit')}
          >
            {t('signIn.email.submit')}
          </SubmitButton>
        </div>
      )}
    </form>
  );
};
