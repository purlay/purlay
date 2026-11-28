/**
 * The page a reset link opens (D-363 §5–§7, §9): the address it was made for, two fields for the new password, the
 * policy's rules ticking as they are met, and one button that spends the link. Only that button spends it, so a mail
 * scanner that opens the page changes nothing.
 *
 * A password that breaks the policy is said before the link is touched — here from the rules, and by the server's
 * own `PASSWORD_REJECTED` for what only it knows (the person's name) — beside the field it is about. A link that
 * stopped working while the page was open is the same card as one that never did. A change that did not go through
 * keeps what was typed. A change that did goes to its own card and on to sign-in: it opens no session, and the page
 * says so, since a person who expected to be let in is told why they are not.
 */
import { passwordProblem, type PasswordProblem } from '@purlay/types';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { Icon } from '../../components/icon';
import { useApi } from '../../data/api-provider';
import { isApiError } from '../../data/errors';
import { useDescribeFailure } from '../../data/failure';
import { keys } from '../../data/keys';
import { useMe } from '../../data/queries';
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
import { PASSWORD_FIELD_MAX, PASSWORD_PROBLEMS, PasswordRules } from '../password/password-rules';
import { DoorCard, DoorMark, DoorNotice } from './door-card';
import { holdAddress } from './reset-handoff';

/** What is said of one field, or of the pair. */
type Said =
  | { readonly field: 'next' | 'again'; readonly message: string }
  | { readonly field: 'form'; readonly message: string };

const isProblem = (word: string | null): word is PasswordProblem =>
  word !== null && Object.hasOwn(PASSWORD_PROBLEMS, word);

const gone = (failure: unknown): boolean =>
  isApiError(failure) && failure.code === 'PASSWORD_RESET_NOT_FOUND';

export const PasswordResetChoose = ({ token }: { readonly token: string }): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const me = useMe();
  const { navigate } = useRoute();
  const describe = useDescribeFailure();
  const reduced = useReducedMotion();
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [shown, setShown] = useState(false);
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const [spent, setSpent] = useState(false);
  const [spentGone, setSpentGone] = useState(false);
  // The button of whichever card is showing; focused when one card replaces another.
  const action = useRef<HTMLButtonElement>(null);
  const first = useRef<HTMLInputElement>(null);

  const preview = useQuery({
    queryKey: keys.passwordReset(token),
    queryFn: async ({ signal }) => await api.previewPasswordReset(token, signal),
    // A refusal is an answer; anything else the person retries by hand.
    retry: false,
  });

  const kind = spent
    ? 'done'
    : gone(preview.error) || spentGone
      ? 'gone'
      : preview.isError
        ? 'failed'
        : preview.data === undefined
          ? 'reading'
          : 'ready';
  const shownKind = useRef(kind);
  useEffect(() => {
    // Not as the page opens on a card: only when one replaces another.
    if (shownKind.current === kind) return;
    shownKind.current = kind;
    action.current?.focus();
  }, [kind]);

  const toSignIn = (): void => {
    navigate(`${href('signIn')}?reason=reset`, { replace: true });
  };

  if (kind === 'gone') {
    return (
      <DoorNotice
        glyph="warning"
        title={t('signIn.reset.title')}
        body={t('signIn.reset.gone')}
        action={
          <Button
            ref={action}
            variant="primary"
            onClick={() => {
              navigate(href('signInReset'), { replace: true });
            }}
          >
            {t('signIn.reset.goneAsk')}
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

  if (kind === 'reading' || preview.data === undefined) {
    return (
      <DoorCard>
        <LoadingStatus label={t('common.loading')} className="flex w-full flex-col gap-3">
          <Skeleton />
          <Skeleton />
        </LoadingStatus>
      </DoorCard>
    );
  }

  const email = preview.data.email;

  if (kind === 'done') {
    return (
      <DoorCard view="done">
        <DoorMark glyph="resolved" tone="success" />
        <div className="flex flex-col items-center gap-2">
          <h1 className="text-balance text-display">{t('signIn.reset.doneTitle')}</h1>
          <p role="status" className="text-balance text-body text-ink-muted">
            {t('signIn.reset.doneBody')}
          </p>
        </div>
        <Button
          ref={action}
          variant="primary"
          className="w-full"
          onClick={() => {
            holdAddress(email);
            toSignIn();
          }}
        >
          {t('signIn.reset.doneAction')}
        </Button>
      </DoorCard>
    );
  }

  const refusal = (caught: unknown): Said => {
    if (isApiError(caught)) {
      if (caught.code === 'PASSWORD_REJECTED' && isProblem(caught.reason)) {
        return { field: 'next', message: t(PASSWORD_PROBLEMS[caught.reason]) };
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
    }
    return { field: 'form', message: `${t('signIn.reset.notChanged')} ${describe(caught)}` };
  };

  const problem = passwordProblem(password, { email, name: '' });

  const change = async (): Promise<void> => {
    // The rules are said here, before the link is touched; the server says them again for what only it knows.
    if (problem !== undefined) {
      setSaid({ field: 'next', message: t(PASSWORD_PROBLEMS[problem]) });
      first.current?.focus();
      return;
    }
    if (password !== again) {
      setSaid({ field: 'again', message: t('signIn.reset.mismatch') });
      return;
    }
    setBusy(true);
    setSaid(null);
    try {
      await api.consumePasswordReset(token, password);
      // Every session of the account ended with the password, this page's included if it was theirs.
      void client.invalidateQueries({ queryKey: keys.me });
      setPassword('');
      setAgain('');
      setSpent(true);
    } catch (caught) {
      if (gone(caught)) {
        setSpentGone(true);
        return;
      }
      setSaid(refusal(caught));
    } finally {
      setBusy(false);
    }
  };

  const fieldType = shown ? 'text' : 'password';

  return (
    <DoorCard view="ready">
      <LogoMark />
      <div className="flex flex-col items-center gap-2">
        <h1 className="text-balance text-display">{t('signIn.reset.chooseTitle')}</h1>
        <p className="text-balance text-body text-ink-muted">{t('signIn.reset.as', { email })}</p>
        {me.data?.user.email === email && (
          <p role="note" className="text-balance text-label text-warning-text">
            {t('signIn.reset.endsHere', { email })}
          </p>
        )}
      </div>
      <form
        aria-label={t('signIn.reset.chooseForm')}
        className="flex w-full flex-col gap-3 text-left"
        onSubmit={(event) => {
          event.preventDefault();
          void change();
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
        <TextField
          ref={first}
          label={t('signIn.reset.new')}
          type={fieldType}
          value={password}
          required
          maxLength={PASSWORD_FIELD_MAX}
          autoComplete="new-password"
          spellCheck={false}
          {...(said?.field === 'next' ? { error: said.message } : {})}
          onChange={(event) => {
            setPassword(event.target.value);
            if (said?.field === 'next') setSaid(null);
          }}
        />
        <PasswordRules password={password} problem={problem} />
        <TextField
          label={t('signIn.reset.confirm')}
          type={fieldType}
          value={again}
          required
          maxLength={PASSWORD_FIELD_MAX}
          autoComplete="new-password"
          spellCheck={false}
          {...(said?.field === 'again' ? { error: said.message } : {})}
          onChange={(event) => {
            setAgain(event.target.value);
            if (said?.field === 'again') setSaid(null);
          }}
        />
        <Button
          variant="ghost"
          aria-pressed={shown}
          className="-ml-2 w-fit px-2"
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
          {t('signIn.reset.choose')}
        </Button>
      </form>
    </DoorCard>
  );
};
