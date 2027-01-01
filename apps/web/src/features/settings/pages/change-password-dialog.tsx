/**
 * Change password (D-179 §4), from the password's row on Sessions & account — only for an account that has one
 * (`hasPassword`); one that has none may set its first (`set-password-dialog.tsx`). The new password is read against the
 * policy as it is typed (`passwordProblem`, `@purlay/types`, the same function the server runs); the server says it again, by
 * rule name. A success ends every other session of the person, says so and closes; this session stays. A wrong current
 * password is one sentence; a wait is told in minutes.
 */
import { passwordProblem, type PasswordProblem } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isLibraryFailure } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import type { PlainKey } from '../../../i18n/types';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { perOpening } from '../../../ui/per-opening';
import { TextField } from '../../../ui/text-field';
import { useToast } from '../../../ui/toast';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import {
  isPasswordProblem,
  PASSWORD_FIELD_MAX,
  PASSWORD_PROBLEMS,
  PasswordRules,
} from '../../password/password-rules';
import { useSession } from '../../session/session';
import { refusedWait, type WaitWords } from '../../sign-in/wait-words';

type Said =
  | { readonly field: 'current' | 'next' | 'form'; readonly key: PlainKey }
  /** Too many tries, or many people at once: how long `Retry-After` asked for. */
  | { readonly field: 'form'; readonly wait: WaitWords };

/** The library's own codes for a length it refuses, by the policy's names. */
const LENGTH_CODES: Readonly<Record<string, PasswordProblem>> = {
  PASSWORD_TOO_SHORT: 'too-short',
  PASSWORD_TOO_LONG: 'too-long',
};

const refusalOf = (caught: unknown): Said => {
  if (!isLibraryFailure(caught)) return { field: 'form', key: 'settings.account.password.failed' };
  if (caught.status === 429) {
    return { field: 'form', wait: refusedWait(caught, 'settings.account.password.tooMany') };
  }
  if (caught.code === 'INVALID_PASSWORD') {
    return { field: 'current', key: 'settings.account.password.wrong' };
  }
  const length = LENGTH_CODES[caught.code];
  if (length !== undefined) return { field: 'next', key: PASSWORD_PROBLEMS[length] };
  if (caught.code === 'PASSWORD_TOO_WEAK' && isPasswordProblem(caught.reason)) {
    return { field: 'next', key: PASSWORD_PROBLEMS[caught.reason] };
  }
  if (caught.code === 'NETWORK') {
    return { field: 'form', key: 'settings.account.password.unreachable' };
  }
  return { field: 'form', key: 'settings.account.password.failed' };
};

export interface PasswordDialogProps {
  readonly email: string;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

const ChangePasswordForm = ({
  email,
  open,
  onOpenChange,
}: PasswordDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const { user } = useSession();
  const formId = useId();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);

  const problem = passwordProblem(next, { email, name: user.displayName });
  const sentence = (one: Said): string =>
    'wait' in one ? t(one.wait.key, { count: one.wait.count }) : t(one.key);
  const words = (about: Said['field']): { error: string } | Record<string, never> =>
    said?.field === about ? { error: sentence(said) } : {};

  const submit = async (): Promise<void> => {
    if (problem !== undefined) {
      setSaid({ field: 'next', key: PASSWORD_PROBLEMS[problem] });
      return;
    }
    setBusy(true);
    setSaid(null);
    try {
      await api.changePassword({ currentPassword: current, newPassword: next });
    } catch (caught) {
      setSaid(refusalOf(caught));
      setBusy(false);
      return;
    }
    // The password is their own now, and no link's: what the row says of the one before goes, and so do the other sessions.
    void client.invalidateQueries({ queryKey: keys.mySignIn });
    void client.invalidateQueries({ queryKey: keys.mySessions });
    show({ message: t('settings.account.password.done') });
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      title={t('settings.account.password.submit')}
      description={t('settings.account.password.description')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button
            disabled={busy}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button variant="primary" busy={busy} type="submit" form={formId}>
            {t('settings.account.password.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label={t('settings.account.password.submit')}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
        className="flex flex-col gap-4"
      >
        {/* Names the account for a password manager, which files the new password under it. */}
        <VisuallyHidden asChild>
          <input
            type="text"
            name="username"
            autoComplete="username"
            value={email}
            readOnly
            tabIndex={-1}
            aria-hidden="true"
          />
        </VisuallyHidden>
        <TextField
          label={t('settings.account.password.current')}
          type="password"
          value={current}
          autoComplete="current-password"
          spellCheck={false}
          maxLength={PASSWORD_FIELD_MAX}
          {...words('current')}
          onChange={(event) => {
            setCurrent(event.target.value);
            setSaid(null);
          }}
        />
        <TextField
          label={t('settings.account.password.new')}
          type="password"
          value={next}
          autoComplete="new-password"
          spellCheck={false}
          maxLength={PASSWORD_FIELD_MAX}
          {...words('next')}
          onChange={(event) => {
            setNext(event.target.value);
            setSaid(null);
          }}
        />
        <PasswordRules password={next} problem={problem} />
        {said?.field === 'form' && (
          <p role="alert" className="text-label text-danger-text">
            {sentence(said)}
          </p>
        )}
      </form>
    </Dialog>
  );
};

/** Each opening starts empty: what was typed in one that was closed is forgotten. */
export const ChangePasswordDialog = perOpening(ChangePasswordForm);
