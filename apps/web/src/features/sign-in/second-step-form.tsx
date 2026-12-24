/**
 * The second step of a sign-in with a password (D-236) or a mailed link (D-504), or before a provider is linked (D-506),
 * a step of its own on the card: the first was right and the account asks for a code, from the authenticator app or one of
 * the backup codes. Nothing is signed in until the code is right.
 *
 * The app's code is sent as its last digit is entered, once for each code entered; a backup code waits for its button. A
 * wrong code is one sentence and the field again. A challenge that is over — ten minutes passed, five wrong codes spent
 * it, or the step was turned off meanwhile — sends the person back to the first step, which says so (`onRestart`). Too
 * many wrong codes in a row hold the step: the field takes nothing, so no code is typed and dropped, and focus goes to
 * *Start over*, the one thing that still works.
 *
 * Beside a backup code stands what a person does who has none left: ask an administrator, or, for an administrator, the
 * server's own command.
 */
import {
  TWO_FACTOR_CODE_DIGITS,
  TWO_FACTOR_LOCK_MINUTES,
  type LinkedProvider,
} from '@purlay/types';
import { useEffect, useId, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../components/icon';
import type { Api } from '../../data/api';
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

/** The library's answers that mean this challenge is over: the first step is asked again. */
const CHALLENGE_OVER: ReadonlySet<string> = new Set([
  'INVALID_TWO_FACTOR_COOKIE',
  'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
  // Turned off since the first step: no code is asked any more, and the first step alone signs in.
  'TOTP_NOT_ENABLED',
  'BACKUP_CODES_NOT_ENABLED',
]);

type HoldReason = 'signIn.code.locked' | 'signIn.password.tooMany';

const withoutSpaces = (value: string): string => value.replace(/\s+/g, '');

const isWholeAppCode = (code: string): boolean =>
  code.length === TWO_FACTOR_CODE_DIGITS && /^\d+$/.test(code);

/** What the person checks before the code: whose sign-in it is, or what the code links to their account. */
type Whose =
  | { readonly email: string }
  | { readonly linking: LinkedProvider; readonly label: string; readonly name: string };

interface SecondStepFormProps {
  readonly whose: Whose;
  readonly identify: () => Promise<boolean>;
  readonly onSignedIn: () => void;
  /** Back to the first step: `over` when the challenge ended by itself, which that step says; not when asked. */
  readonly onRestart: (over: boolean) => void;
  readonly onOffline: () => void;
}

/** What a code is sent with: a link's says which provider its page showed, and the server compares. */
const answerWith = (
  code: string,
  kind: 'app' | 'backup',
  whose: Whose,
): Parameters<Api['verifySignInCode']>[0] =>
  'linking' in whose ? { code, kind, linking: whose.linking } : { code, kind };

/** Where the name goes in its sentence; no name holds it, so the sentence is cut at one place. */
const NAME = '\u0000';

/** The sentence about whose sign-in it is: the name stands out in it, for it is what the person checks. */
const WhoseSignIn = ({
  id,
  whose,
}: {
  readonly id: string;
  readonly whose: Whose;
}): React.JSX.Element => {
  const { t } = useI18n();
  const [before = '', after = ''] = (
    'linking' in whose
      ? t(whose.linking === 'github' ? 'signIn.firstLink.named' : 'signIn.firstLink.addressed', {
          provider: whose.label,
          name: NAME,
        })
      : t('signIn.link.as', { email: NAME })
  ).split(NAME);
  return (
    <p id={id} className="mb-5 break-words text-label font-normal text-ink-muted">
      {before}
      <b className="font-medium text-ink">{'linking' in whose ? whose.name : whose.email}</b>
      {after}
    </p>
  );
};

export const SecondStepForm = ({
  whose,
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
        onRestart(true);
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
      await api.verifySignInCode(answerWith(sent, kind, whose));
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
          onRestart(false);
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
      <WhoseSignIn id={whoseId} whose={whose} />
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
          // The button's height under it, on the link's card as on the sign-in card.
          className="h-input max-narrow:h-touch"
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
      {kind === 'backup' && (
        <p className="mt-4 text-pretty text-label font-normal text-ink-muted">
          {t('signIn.code.noneLeft')}
        </p>
      )}
    </form>
  );
};
