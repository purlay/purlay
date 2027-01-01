/**
 * Set a password (D-481), from the password's row on Sessions & account of an account that has none, and only where the
 * server says it may choose one (`canSetPassword`). The new password is read against the policy as it is typed, as on the
 * change; the server says it again. It asks for a sign-in from the last minutes, made since GitHub or Google was last
 * removed from the account (D-507): any other session is told to sign in again, with the way to it. Set, the page reads
 * again how the person signs in, and the row says the password is set — or, where the server requires a second step of such
 * an account (D-239), the card that turns it on takes the page's place.
 */
import { passwordProblem } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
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
import { settleArrival } from '../../shell/arrival';
import { useSignInAgain } from '../../shell/sign-out';
import { refusedWait } from '../../sign-in/wait-words';
import type { PasswordDialogProps } from './change-password-dialog';

type Said = { readonly field: 'next' | 'form'; readonly message: string } | 'stale';

/** A sign-in too long ago for a password: said, with the way to a fresh one. */
export const SignInAgain = (): React.JSX.Element => {
  const { t } = useI18n();
  const signInAgain = useSignInAgain();
  return (
    <div role="alert" className="flex flex-col items-start gap-2">
      <p className="text-label text-danger-text">
        {t('settings.account.firstPassword.signInAgain')}
      </p>
      <Button
        onClick={() => {
          signInAgain('password');
        }}
      >
        {t('erase.signOut')}
      </Button>
    </div>
  );
};

const SetPasswordForm = ({ email, open, onOpenChange }: PasswordDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useToast();
  const { user } = useSession();
  const formId = useId();
  const [next, setNext] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);
  const problem = passwordProblem(next, { email, name: user.displayName });

  const refusalOf = (caught: unknown): Said => {
    if (isApiError(caught)) {
      if (caught.code === 'REAUTHENTICATION_REQUIRED') return 'stale';
      if (caught.code === 'PASSWORD_REJECTED' && isPasswordProblem(caught.reason))
        return { field: 'next', message: t(PASSWORD_PROBLEMS[caught.reason]) };
      if (caught.code === 'RATE_LIMITED') {
        const { key, count } = refusedWait(caught, 'settings.account.password.tooMany');
        return { field: 'form', message: t(key, { count }) };
      }
    }
    return {
      field: 'form',
      message: `${t('settings.account.firstPassword.failed')} ${describe(caught)}`,
    };
  };

  const submit = async (): Promise<void> => {
    if (problem !== undefined) {
      setSaid({ field: 'next', message: t(PASSWORD_PROBLEMS[problem]) });
      return;
    }
    setBusy(true);
    setSaid(null);
    try {
      await api.setFirstPassword(next);
      settleArrival();
      show({ message: t('settings.account.firstPassword.done') });
    } catch (caught) {
      if (!isApiError(caught) || caught.code !== 'PASSWORD_NOT_OFFERED') {
        setSaid(refusalOf(caught));
        setBusy(false);
        return;
      }
      // Set from another device a moment ago, or no longer offered: the page says what is true now, and this may go with it.
      show({ message: `${t('settings.account.firstPassword.failed')} ${describe(caught)}` });
    }
    void client.invalidateQueries({ queryKey: keys.mySessions });
    // `me` too: a server that requires a second step of an account with a password holds this one from now on.
    await Promise.all([
      client.invalidateQueries({ queryKey: keys.mySignIn }),
      client.invalidateQueries({ queryKey: keys.me }),
    ]);
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      title={t('settings.account.firstPassword.title')}
      description={t('settings.account.firstPassword.description')}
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
            {t('settings.account.firstPassword.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label={t('settings.account.firstPassword.title')}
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
          label={t('settings.account.password.new')}
          type="password"
          value={next}
          autoComplete="new-password"
          spellCheck={false}
          maxLength={PASSWORD_FIELD_MAX}
          {...(said !== null && said !== 'stale' && said.field === 'next'
            ? { error: said.message }
            : {})}
          onChange={(event) => {
            setNext(event.target.value);
            setSaid(null);
          }}
        />
        <PasswordRules password={next} problem={problem} />
        {said === 'stale' && <SignInAgain />}
        {said !== null && said !== 'stale' && said.field === 'form' && (
          <p role="alert" className="text-label text-danger-text">
            {said.message}
          </p>
        )}
      </form>
    </Dialog>
  );
};

/** Each opening starts empty: what was typed in one that was closed is forgotten. */
export const SetPasswordDialog = perOpening(SetPasswordForm);
