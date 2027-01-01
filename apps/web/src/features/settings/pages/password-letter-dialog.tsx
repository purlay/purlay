/**
 * Set a password for an account GitHub or Google made (D-540), from the password's row on Sessions & account, where the
 * server says that a letter comes first (`passwordAfterLetter`). The letter goes to the account's address, and its link opens
 * the page that takes the password.
 */
import { PASSWORD_RESET_TTL_MINUTES } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { waitMinutes } from '../../../lib/wait-minutes';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { perOpening } from '../../../ui/per-opening';
import { useToast } from '../../../ui/toast';
import { settleArrival } from '../../shell/arrival';
import type { PasswordDialogProps } from './change-password-dialog';
import { SignInAgain } from './set-password-dialog';

type Said = { readonly failure: string } | 'sent' | 'stale';

const PasswordLetterForm = ({
  email,
  open,
  onOpenChange,
}: PasswordDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useToast();
  const [busy, setBusy] = useState(false);
  const [asked, setAsked] = useState(false);
  const [said, setSaid] = useState<Said | null>(null);

  const refusalOf = (caught: unknown): Said => {
    if (isApiError(caught) && caught.code === 'REAUTHENTICATION_REQUIRED') return 'stale';
    if (isApiError(caught) && caught.code === 'RATE_LIMITED')
      return {
        failure: t('settings.account.passwordLetter.tooMany', {
          count: waitMinutes(caught.retryAfter),
        }),
      };
    return { failure: `${t('settings.account.passwordLetter.failed')} ${describe(caught)}` };
  };

  const ask = async (): Promise<void> => {
    setBusy(true);
    setSaid(null);
    try {
      await api.askFirstPasswordLetter();
      settleArrival();
      setAsked(true);
      setSaid('sent');
    } catch (caught) {
      if (!isApiError(caught) || caught.code !== 'PASSWORD_NOT_OFFERED') {
        setSaid(refusalOf(caught));
        return;
      }
      // Set from another device a moment ago, or no longer offered: the page says what is true now, and this may go with it.
      show({ message: `${t('settings.account.passwordLetter.failed')} ${describe(caught)}` });
      await client.invalidateQueries({ queryKey: keys.mySignIn });
      onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog
      open={open}
      // What became of the letter is said here, so the dialog stays until that is known.
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      title={t('settings.account.firstPassword.title')}
      description={t('settings.account.passwordLetter.description', { email })}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button
            disabled={busy}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t(asked ? 'common.close' : 'common.cancel')}
          </Button>
          <Button
            {...(asked ? {} : { variant: 'primary' as const })}
            busy={busy}
            onClick={() => {
              void ask();
            }}
          >
            {t(
              asked
                ? 'settings.account.passwordLetter.again'
                : 'settings.account.passwordLetter.submit',
            )}
          </Button>
        </>
      }
    >
      {said === 'sent' && (
        <p role="status" className="text-body wrap-anywhere">
          {t('settings.account.passwordLetter.sent', {
            email,
            minutes: PASSWORD_RESET_TTL_MINUTES,
          })}
        </p>
      )}
      {said === 'stale' && <SignInAgain />}
      {said !== null && typeof said === 'object' && (
        <p role="alert" className="text-label text-danger-text">
          {said.failure}
        </p>
      )}
    </Dialog>
  );
};

/** Each opening asks anew: what an earlier one said is not repeated. */
export const PasswordLetterDialog = perOpening(PasswordLetterForm);
