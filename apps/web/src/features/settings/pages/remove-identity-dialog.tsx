/**
 * Removing GitHub or Google from the ways the account signs in (D-507): what goes, what stays, and the proof the other
 * changes of how one signs in ask for (D-504): the password where the account has one, and a code where its second step
 * is on. An account with neither is asked for a sign-in of the last minutes by the server alone, and is shown the way to
 * one.
 *
 * Each refusal is said where it belongs: a wrong password or code under its field, a wait in minutes, anything else over
 * the buttons. What was typed stays, since a code is used only by the removal it allowed. Done, the card is read again
 * before the dialog closes, so the focus has somewhere to go: the row's own button is no longer there.
 */
import type { MySignIn, RemoveIdentityRequest } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { TextField } from '../../../ui/text-field';
import { useToast } from '../../../ui/toast';
import { VisuallyHidden } from '../../../ui/visually-hidden';
import { CODE_FIELD_MAX, withoutSpaces } from '../../password/code-field';
import { PASSWORD_FIELD_MAX } from '../../password/password-rules';
import { useRuns } from '../../session/session';
import { settleArrival } from '../../shell/arrival';
import { useCreatesIssuesAsMe } from './github-issues';
import { refusedWait } from '../../sign-in/wait-words';

export type RemovableProvider = RemoveIdentityRequest['provider'];

interface Said {
  readonly password?: string;
  readonly code?: string;
  readonly form?: string;
  /** The session is too old for this: the way on is to sign in again. */
  readonly stale?: true;
}

const NOTHING_SAID: Said = {};

/** To whoever lets Purlay create issues as them: that goes on. Chat's (an issue from a thread), so drawn only where it is run. */
const IssuesStay = (): React.JSX.Element | null => {
  const { t } = useI18n();
  return useCreatesIssuesAsMe() ? <> {t('settings.account.remove.issuesStay')}</> : null;
};

/** What the server refused, said where it belongs. */
const useRefusal = (name: string): ((caught: unknown) => Said) => {
  const { t } = useI18n();
  const describe = useDescribeFailure();
  return (caught) => {
    if (isApiError(caught)) {
      if (caught.code === 'REAUTHENTICATION_REQUIRED') return { stale: true };
      if (caught.code === 'LAST_WAY_IN')
        return { form: t('settings.account.remove.lastWayIn', { provider: name }) };
      if (caught.code === 'RATE_LIMITED') {
        const { key, count } = refusedWait(caught, 'settings.account.twoFactor.tooMany');
        return { form: t(key, { count }) };
      }
      const { password: wrongPassword, code: wrongCode } = caught.fields;
      if (wrongPassword !== undefined || wrongCode !== undefined)
        return {
          ...(wrongPassword === undefined
            ? {}
            : { password: t('settings.account.twoFactor.wrongPassword') }),
          ...(wrongCode === undefined ? {} : { code: t('settings.account.twoFactor.wrongProof') }),
        };
    }
    return {
      form: `${t('settings.account.remove.failed', { provider: name })} ${describe(caught)}`,
    };
  };
};

interface ProofFieldsProps {
  readonly signIn: MySignIn;
  readonly said: Said;
  readonly password: string;
  readonly onPassword: (typed: string) => void;
  readonly code: string;
  readonly onCode: (typed: string) => void;
}

/** What the account asks for: its password, where it has one, and a code, where its second step is on. */
const ProofFields = ({
  signIn,
  said,
  password,
  onPassword,
  code,
  onCode,
}: ProofFieldsProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      {signIn.hasPassword && (
        <>
          {/* Names the account for a password manager, which offers the password filed under it. */}
          <VisuallyHidden asChild>
            <input
              type="text"
              name="username"
              autoComplete="username"
              value={signIn.email}
              readOnly
              tabIndex={-1}
              aria-hidden="true"
            />
          </VisuallyHidden>
          <TextField
            label={t('settings.account.twoFactor.password')}
            type="password"
            value={password}
            autoComplete="current-password"
            spellCheck={false}
            maxLength={PASSWORD_FIELD_MAX}
            {...(said.password === undefined ? {} : { error: said.password })}
            onChange={(event) => {
              onPassword(event.target.value);
            }}
          />
        </>
      )}
      {signIn.twoFactor && (
        <TextField
          label={t('settings.account.twoFactor.eitherCode')}
          value={code}
          autoComplete="one-time-code"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={CODE_FIELD_MAX}
          {...(said.code === undefined ? {} : { error: said.code })}
          onChange={(event) => {
            onCode(event.target.value);
          }}
        />
      )}
    </>
  );
};

interface RemoveIdentityDialogProps {
  readonly provider: RemovableProvider;
  readonly signIn: MySignIn;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The way to a fresh sign-in, when the session is too old for this. */
  readonly onSignOut: () => void;
  /** What takes the focus once the row's button is gone. */
  readonly returnFocus: () => HTMLElement | null;
}

export const RemoveIdentityDialog = ({
  provider,
  signIn,
  open,
  onOpenChange,
  onSignOut,
  returnFocus,
}: RemoveIdentityDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const chat = useRuns('chat');
  const formId = useId();
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(NOTHING_SAID);
  const { hasPassword, twoFactor } = signIn;
  const onlyEmailLink = signIn.linked?.some(
    (link) => link.provider === provider && link.leavesOnlyEmailLink,
  );
  const name = t(`settings.account.${provider}`);
  const refusalOf = useRefusal(name);

  /** Closed, with what was typed forgotten: the next question may be about the other provider. */
  const close = (): void => {
    setPassword('');
    setCode('');
    setSaid(NOTHING_SAID);
    onOpenChange(false);
  };

  /** What the account asks for and is not filled in. */
  const missing = (): Said => ({
    ...(hasPassword && password === ''
      ? { password: t('settings.account.remove.missingPassword') }
      : {}),
    ...(twoFactor && withoutSpaces(code) === ''
      ? { code: t('settings.account.twoFactor.missingCode') }
      : {}),
  });

  const remove = async (): Promise<void> => {
    const unfilled = missing();
    setSaid(unfilled);
    if (Object.keys(unfilled).length > 0) return;
    setBusy(true);
    let removedNow = true;
    try {
      await api.removeMyIdentity({
        provider,
        ...(hasPassword ? { password } : {}),
        ...(twoFactor ? { code: withoutSpaces(code) } : {}),
      });
    } catch (caught) {
      // Removed a moment ago, by an administrator or a request whose answer was lost, is what was asked for.
      if (!isApiError(caught) || caught.code !== 'IDENTITY_NOT_LINKED') {
        setSaid(refusalOf(caught));
        // It may not be as this page has it: a password or a step set elsewhere, or nothing else that signs in any more.
        if (isApiError(caught) && caught.status < 500)
          await client.invalidateQueries({ queryKey: keys.mySignIn });
        setBusy(false);
        return;
      }
      // This request signed no device out, so it does not say it did.
      removedNow = false;
    }
    settleArrival();
    await Promise.all([
      client.invalidateQueries({ queryKey: keys.mySignIn }),
      client.invalidateQueries({ queryKey: keys.mySessions }),
    ]);
    show({
      message: t(
        removedNow ? 'settings.account.remove.done' : 'settings.account.remove.notLinked',
        {
          provider: name,
        },
      ),
    });
    setBusy(false);
    close();
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && !busy) close();
      }}
      title={t('settings.account.remove.title', { provider: name })}
      description={t('settings.account.remove.body', { provider: name })}
      closeLabel={t('common.close')}
      returnFocus={returnFocus}
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="danger" busy={busy}>
            {t('settings.account.remove.submit', { provider: name })}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label={t('settings.account.remove.title', { provider: name })}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void remove();
        }}
        className="flex flex-col gap-4"
      >
        <p className="text-body text-ink-muted">
          {onlyEmailLink &&
            `${t('settings.account.remove.onlyEmailLink', { email: signIn.email })} `}
          {t('settings.account.remove.again', { provider: name })}
          {provider === 'github' && chat && <IssuesStay />}
          {hasPassword && !twoFactor && ` ${t('settings.account.remove.offerStep')}`}
        </p>
        <ProofFields
          signIn={signIn}
          said={said}
          password={password}
          onPassword={(typed) => {
            setPassword(typed);
            setSaid(NOTHING_SAID);
          }}
          code={code}
          onCode={(typed) => {
            setCode(typed);
            setSaid(NOTHING_SAID);
          }}
        />
        {said.stale === true && (
          <div role="alert" className="flex flex-col items-start gap-2">
            <p className="text-label text-danger-text">{t('erase.reauthenticate')}</p>
            <Button
              onClick={() => {
                close();
                onSignOut();
              }}
            >
              {t('erase.signOut')}
            </Button>
          </div>
        )}
        {said.form !== undefined && (
          <p role="alert" className="text-label text-danger-text">
            {said.form}
          </p>
        )}
      </form>
    </Dialog>
  );
};
