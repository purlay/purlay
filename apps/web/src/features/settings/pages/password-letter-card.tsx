/**
 * Set a password for an account GitHub or Google made (D-540), on Sessions & account, where the server says that a letter
 * comes first (`passwordAfterLetter`). It is an option and looks like one: no colour of its own, and nowhere else in the
 * product is it spoken of. The letter goes to the account's address, and its link opens the page that takes the password.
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
import { settleArrival } from '../../shell/arrival';
import { SettingsCard } from '../page';
import { SignInAgain } from './set-password-card';

type Said = { readonly failure: string } | 'sent' | 'stale';

export const PasswordLetterCard = ({ email }: { readonly email: string }): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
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
      setSaid(refusalOf(caught));
      // Set from another device a moment ago, or no longer offered: the page says what is true now.
      if (isApiError(caught) && caught.code === 'PASSWORD_NOT_OFFERED')
        await client.invalidateQueries({ queryKey: keys.mySignIn });
    } finally {
      setBusy(false);
    }
  };

  return (
    <SettingsCard
      title={t('settings.account.firstPassword.title')}
      footer={
        <Button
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
      }
    >
      <div className="flex flex-col gap-3 px-6 py-5 max-narrow:px-4 max-narrow:py-4">
        {said === 'sent' ? (
          <p role="status" className="break-words text-body">
            {t('settings.account.passwordLetter.sent', {
              email,
              minutes: PASSWORD_RESET_TTL_MINUTES,
            })}
          </p>
        ) : (
          <p className="break-words text-body">
            {t('settings.account.passwordLetter.description', { email })}
          </p>
        )}
        {said === 'stale' && <SignInAgain />}
        {said !== null && typeof said === 'object' && (
          <p role="alert" className="text-label text-danger-text">
            {said.failure}
          </p>
        )}
      </div>
    </SettingsCard>
  );
};
