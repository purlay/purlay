/**
 * The form a password is chosen on by a link: the reset's (D-363 §7) and an administrator's (D-503). Two fields, the
 * policy's rules ticking as they are met, and one button that spends the link; a new person says their name first.
 *
 * A password that breaks the policy is said before the link is touched, here from the rules and by the server's own
 * `PASSWORD_REJECTED` for what only it knows, beside the field it is about. A choice that did not go through keeps what was
 * typed. The page says what the link was, and what follows once it is spent or gone.
 */
import { DISPLAY_NAME_MAX, passwordProblem } from '@purlay/types';
import { useRef, useState } from 'react';
import { Icon } from '../../components/icon';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { useI18n } from '../../i18n/i18n-provider';
import { waitMinutes } from '../../lib/wait-minutes';
import { Button } from '../../ui/button';
import { cn } from '../../ui/cn';
import { movementClass } from '../../ui/motion';
import { useReducedMotion } from '../../ui/reduced-motion';
import { TextField } from '../../ui/text-field';
import {
  isPasswordProblem,
  PASSWORD_FIELD_MAX,
  PASSWORD_PROBLEMS,
  PasswordRules,
} from '../password/password-rules';

type Field = 'name' | 'next' | 'again';

/** What is said of one field, or of the whole. */
interface Said {
  readonly field: Field | 'form';
  readonly message: string;
}

interface ChoosePasswordFormProps {
  /** What the form is called to a screen reader. */
  readonly label: string;
  readonly passwordLabel: string;
  readonly submit: string;
  /** Said before the reason, when the server refuses for one this form does not name. */
  readonly notDone: string;
  /** The account the password is for: the policy holds it apart from both, and a password manager files it by the address. */
  readonly email: string;
  readonly name: string;
  /** A new person, who says what they are called; the field begins with `name`. */
  readonly asksName?: boolean;
  /** Spends the link. A failure the page takes as its own is answered with `true` by `onRefused`. */
  readonly onChoose: (password: string, name: string) => Promise<void>;
  readonly onRefused: (caught: unknown) => boolean;
}

/** What a refusal of the spending says, and beside which field. */
const useRefusal = (notDone: string, asksName: boolean): ((caught: unknown) => Said) => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  return (caught) => {
    if (isApiError(caught)) {
      if (caught.code === 'PASSWORD_REJECTED' && isPasswordProblem(caught.reason))
        return { field: 'next', message: t(PASSWORD_PROBLEMS[caught.reason]) };
      if (caught.code === 'VALIDATION_FAILED' && asksName)
        return { field: 'name', message: t('signIn.choose.nameInvalid') };
      if (caught.code === 'RATE_LIMITED')
        return {
          field: 'form',
          message: t('signIn.reset.tooMany', { count: waitMinutes(caught.retryAfter) }),
        };
      if (caught.code === 'NETWORK')
        return { field: 'form', message: t('signIn.password.unreachable') };
    }
    return { field: 'form', message: `${notDone} ${describe(caught)}` };
  };
};

export const ChoosePasswordForm = ({
  label,
  passwordLabel,
  submit,
  notDone,
  email,
  name: known,
  asksName = false,
  onChoose,
  onRefused,
}: ChoosePasswordFormProps): React.JSX.Element => {
  const { t } = useI18n();
  const refusal = useRefusal(notDone, asksName);
  const reduced = useReducedMotion();
  const [name, setName] = useState(known);
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const fields = {
    name: useRef<HTMLInputElement>(null),
    next: useRef<HTMLInputElement>(null),
    again: useRef<HTMLInputElement>(null),
  };

  const problem = passwordProblem(password, { email, name });
  const errorOf = (field: Field): { readonly error?: string } =>
    said?.field === field ? { error: said.message } : {};
  const edited = (field: Field): void => {
    if (said?.field === field) setSaid(null);
  };
  const sayOf = (field: Field, message: string): void => {
    setSaid({ field, message });
    fields[field].current?.focus();
  };

  const choose = async (): Promise<void> => {
    if (asksName && name.trim() === '') {
      sayOf('name', t('signIn.choose.nameMissing'));
      return;
    }
    // The rules are said here, before the link is touched; the server says them again for what only it knows.
    if (problem !== undefined) {
      sayOf('next', t(PASSWORD_PROBLEMS[problem]));
      return;
    }
    if (password !== again) {
      sayOf('again', t('signIn.reset.mismatch'));
      return;
    }
    setBusy(true);
    setSaid(null);
    try {
      await onChoose(password, name.trim());
    } catch (caught) {
      if (!onRefused(caught)) setSaid(refusal(caught));
    } finally {
      setBusy(false);
    }
  };

  const secret = {
    type: shown ? 'text' : 'password',
    required: true,
    maxLength: PASSWORD_FIELD_MAX,
    autoComplete: 'new-password',
    spellCheck: false,
  } as const;

  return (
    <form
      aria-label={label}
      // Each field's own sentence, in the language of the page, not the browser's bubble.
      noValidate
      className="flex w-full flex-col gap-3 text-left"
      onSubmit={(event) => {
        event.preventDefault();
        void choose();
      }}
    >
      {/* The address the password is for, so a password manager files it under the right account. */}
      <input
        type="text"
        name="username"
        autoComplete="username"
        value={email}
        readOnly
        hidden
        aria-label={t('signIn.email.label')}
      />
      {asksName && (
        <TextField
          ref={fields.name}
          label={t('signIn.choose.name')}
          hint={t('signIn.choose.nameHint')}
          value={name}
          required
          maxLength={DISPLAY_NAME_MAX}
          autoComplete="name"
          spellCheck={false}
          {...errorOf('name')}
          onChange={(event) => {
            setName(event.target.value);
            edited('name');
          }}
        />
      )}
      <TextField
        ref={fields.next}
        label={passwordLabel}
        value={password}
        {...secret}
        {...errorOf('next')}
        onChange={(event) => {
          setPassword(event.target.value);
          edited('next');
        }}
      />
      <PasswordRules password={password} problem={problem} />
      <TextField
        ref={fields.again}
        label={t('signIn.reset.confirm')}
        value={again}
        {...secret}
        {...errorOf('again')}
        onChange={(event) => {
          setAgain(event.target.value);
          edited('again');
        }}
      />
      <Button
        variant="ghost"
        aria-pressed={shown}
        // Its glyph begins where the fields do.
        className="-ml-4 w-fit"
        onClick={() => {
          setShown(!shown);
        }}
      >
        <Icon name="preview" size="sm" />
        {t(shown ? 'signIn.reset.hide' : 'signIn.reset.show')}
      </Button>
      {said?.field === 'form' && (
        <p
          role="alert"
          className={cn('text-label text-danger-text', movementClass('rise-in', reduced))}
        >
          {said.message}
        </p>
      )}
      <Button type="submit" variant="primary" busy={busy} className="w-full">
        {submit}
      </Button>
    </form>
  );
};
