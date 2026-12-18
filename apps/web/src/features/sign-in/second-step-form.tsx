/**
 * The second step of a password sign-in (D-236), a step of its own on the card: the password was right and the account asks
 * for a code, from the authenticator app or one of the backup codes. Nothing is signed in until the code is right.
 *
 * The app's code is sent as its last digit is entered, once for each code entered; a backup code waits for its button. A
 * wrong code is one sentence and the field again. A challenge that is over — ten minutes passed, or five wrong codes spent
 * it — sends the person back to the password with a sentence that says so (`onRestart`). Too many wrong codes in a row hold
 * the step: the field takes nothing, so no code is typed and dropped, and focus goes to *Start over*, the one thing that
 * still works.
 */
import { TWO_FACTOR_CODE_DIGITS, TWO_FACTOR_LOCK_MINUTES } from '@purlay/types';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { isLibraryFailure } from '../../data/errors';
import { useI18n } from '../../i18n/i18n-provider';
import { announce } from '../../ui/announcer';
import { Button } from '../../ui/button';
import { isOnline } from '../../ui/online';
import { SubmitButton, type SubmitPhase } from '../../ui/submit-button';
import { TextField } from '../../ui/text-field';
import { AnswerLine } from './answer-line';
import { useWait } from './use-wait';

/**
 * What either field takes: a backup code is ten letters and digits in two halves, an app's code six digits that
 * some apps show in two groups; room for the spaces a person or a paste puts in, which are taken out.
 */
const CODE_FIELD_MAX = 32;
const SECONDS_IN_MINUTE = 60;

/** The library's answers that mean this challenge is over: the password is asked again. */
const CHALLENGE_OVER: ReadonlySet<string> = new Set([
  'INVALID_TWO_FACTOR_COOKIE',
  'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
]);

type HoldReason = 'signIn.code.locked' | 'signIn.password.tooMany';

const withoutSpaces = (value: string): string => value.replace(/\s+/g, '');

const isWholeAppCode = (code: string): boolean =>
  code.length === TWO_FACTOR_CODE_DIGITS && /^\d+$/.test(code);

interface SecondStepFormProps {
  readonly email: string;
  readonly identify: () => Promise<boolean>;
  readonly onSignedIn: () => void;
  /** Back to the password: with a sentence when the challenge ended by itself, without one when asked. */
  readonly onRestart: (said: string | null) => void;
  readonly onOffline: () => void;
}

export const SecondStepForm = ({
  email,
  identify,
  onSignedIn,
  onRestart,
  onOffline,
}: SecondStepFormProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const answerId = useId();
  const hintId = useId();
  const whoseId = useId();
  const field = useRef<HTMLInputElement>(null);
  const restart = useRef<HTMLButtonElement>(null);
  const [kind, setKind] = useState<'app' | 'backup'>('app');
  const [code, setCode] = useState('');
  const [phase, setPhase] = useState<SubmitPhase>('idle');
  const working = useRef(false);
  const [refusal, setRefusal] = useState<{
    readonly words: string;
    readonly wrong: boolean;
  } | null>(null);
  const [reason, setReason] = useState<HoldReason>('signIn.code.locked');
  const wait = useWait();
  const held = wait.minutes !== null;
  // The field is where the person is wanted, when the step opens and when the kind of code changes.
  useEffect(() => {
    field.current?.focus();
  }, [kind]);

  const refuse = (words: string, wrong: boolean): void => {
    flushSync(() => {
      setRefusal({ words, wrong });
    });
    if (document.activeElement === field.current) announce('assertive', words);
    else field.current?.focus();
  };

  const hold = (why: HoldReason, seconds: number | null): void => {
    setReason(why);
    announce('polite', t(why, { count: wait.start(seconds) }));
    restart.current?.focus();
  };

  const refused = (caught: unknown): void => {
    if (isLibraryFailure(caught)) {
      if (CHALLENGE_OVER.has(caught.code)) {
        onRestart(t('signIn.code.expired'));
        return;
      }
      if (caught.code === 'ACCOUNT_TEMPORARILY_LOCKED') {
        hold('signIn.code.locked', TWO_FACTOR_LOCK_MINUTES * SECONDS_IN_MINUTE);
        return;
      }
      if (caught.status === 429) {
        hold('signIn.password.tooMany', caught.retryAfter);
        return;
      }
      if (caught.code === 'INVALID_CODE' || caught.code === 'INVALID_BACKUP_CODE') {
        // A wrong code is emptied for the next; any other answer keeps it, to be sent again.
        setCode('');
        refuse(t('signIn.code.wrong'), true);
        return;
      }
      if (caught.code === 'NETWORK') {
        refuse(t('signIn.password.unreachable'), false);
        return;
      }
    }
    refuse(t('signIn.password.failed'), false);
  };

  const verify = async (entered: string): Promise<void> => {
    if (working.current || held) return;
    announce('assertive', '');
    setRefusal(null);
    const sent = withoutSpaces(entered);
    if (sent === '') {
      refuse(t('signIn.code.missing'), true);
      return;
    }
    if (!isOnline()) {
      onOffline();
      return;
    }
    working.current = true;
    setPhase('busy');
    announce('polite', t('signIn.code.busy'));
    try {
      await api.verifySignInCode({ code: sent, kind });
      setPhase('done');
      if (await identify()) {
        onSignedIn();
        return;
      }
      setPhase('idle');
      announce('polite', '');
      refuse(t('signIn.password.failed'), false);
    } catch (caught) {
      flushSync(() => {
        setPhase('idle');
      });
      // "Verifying" is over: the answer is what is said now.
      announce('polite', '');
      refused(caught);
    }
    working.current = false;
  };

  // The address stands out in the sentence: it is what the person checks.
  const [before = '', after = ''] = t('signIn.link.as', { email }).split(email);
  return (
    <form
      noValidate
      aria-label={t('signIn.code.form')}
      onSubmit={(event) => {
        event.preventDefault();
        void verify(code);
      }}
      className="flex w-full min-w-0 flex-col text-left"
    >
      <button
        ref={restart}
        type="button"
        aria-disabled={phase !== 'idle' || undefined}
        data-door="back"
        className="-mt-1-5 mb-3 -ml-2 inline-flex min-h-8 w-fit cursor-pointer items-center gap-1-5 rounded-sm px-2 text-label text-ink-muted transition-colors duration-hover ease-standard hover:bg-surface-200 hover:text-ink aria-disabled:cursor-progress"
        onClick={() => {
          if (working.current) return;
          onRestart(null);
        }}
      >
        <Icon name="back" />
        {t('signIn.code.restart')}
      </button>
      <h1 className="sign-in-title">{t('signIn.code.form')}</h1>
      <p id={hintId} className="my-1 text-pretty text-body text-ink-muted">
        {kind === 'app'
          ? t('signIn.code.appHint', { digits: TWO_FACTOR_CODE_DIGITS })
          : t('signIn.code.backupHint')}
      </p>
      <p id={whoseId} className="mb-5 break-words text-label font-normal text-ink-muted">
        {before}
        <b className="font-medium text-ink">{email}</b>
        {after}
      </p>
      <div className={kind === 'app' ? 'sign-in-code' : undefined}>
        <TextField
          ref={field}
          label={t(kind === 'app' ? 'signIn.code.appLabel' : 'signIn.code.backupLabel')}
          name="code"
          value={code}
          required
          // The app's code is digits, and the phone's own suggestion of one is welcome; a backup code is not.
          {...(kind === 'app'
            ? { inputMode: 'numeric' as const, autoComplete: 'one-time-code' }
            : { autoComplete: 'off' })}
          maxLength={CODE_FIELD_MAX}
          autoCapitalize="none"
          spellCheck={false}
          enterKeyHint="done"
          readOnly={held}
          aria-disabled={held || undefined}
          invalid={refusal?.wrong === true}
          describedBy={`${hintId} ${whoseId} ${answerId}`}
          onChange={(event) => {
            const entered = event.target.value;
            setCode(entered);
            if (refusal !== null) setRefusal(null);
            if (kind === 'app' && isWholeAppCode(withoutSpaces(entered))) void verify(entered);
          }}
        />
      </div>
      <AnswerLine
        id={answerId}
        tone={held ? 'wait' : 'refused'}
        words={
          wait.minutes === null ? (refusal?.words ?? null) : t(reason, { count: wait.minutes })
        }
      />
      <div data-glides="">
        <SubmitButton
          phase={phase}
          held={held}
          busyLabel={t('signIn.code.busy')}
          doneLabel={t('signIn.password.done')}
        >
          {t('signIn.code.submit')}
        </SubmitButton>
      </div>
      <Button
        variant="ghost"
        aria-disabled={phase !== 'idle' || undefined}
        data-glides=""
        data-door="control"
        className="mt-2 w-full aria-disabled:cursor-progress"
        onClick={() => {
          if (working.current) return;
          setKind(kind === 'app' ? 'backup' : 'app');
          setCode('');
          setRefusal(null);
        }}
      >
        {t(kind === 'app' ? 'signIn.code.useBackup' : 'signIn.code.useApp')}
      </Button>
    </form>
  );
};
