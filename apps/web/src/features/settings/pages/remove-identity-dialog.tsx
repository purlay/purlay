/**
 * Removing GitHub or Google from the ways the account signs in (D-507): what goes, what stays, and the proof the other
 * changes of how one signs in ask for (`own-proof.tsx`). An account with neither a password nor a second step is asked for a
 * sign-in of the last minutes by the server alone, and is shown the way to one.
 *
 * Done, the card is read again before the dialog closes, so the focus has somewhere to go: the row's own button is no longer
 * there.
 */
import type { MySignIn, RemoveIdentityRequest } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { useToast } from '../../../ui/toast';
import { useRuns } from '../../session/session';
import { settleArrival } from '../../shell/arrival';
import { useCreatesIssuesAsMe } from './github-issues';
import {
  ProofFields,
  ProofRefused,
  useProofRefusal,
  useTypedProof,
  type ProofSaid,
} from './own-proof';

export type RemovableProvider = RemoveIdentityRequest['provider'];

const NOTHING_SAID: ProofSaid = {};

/** To whoever lets Purlay create issues as them: that goes on. Chat's (an issue from a thread), so drawn only where it is run. */
const IssuesStay = (): React.JSX.Element | null => {
  const { t } = useI18n();
  return useCreatesIssuesAsMe() ? <> {t('settings.account.remove.issuesStay')}</> : null;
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
  const proof = useTypedProof(signIn);
  const proofRefusal = useProofRefusal();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<ProofSaid>(NOTHING_SAID);
  const { hasPassword, twoFactor } = signIn;
  const onlyEmailLink = signIn.linked?.some(
    (link) => link.provider === provider && link.leavesOnlyEmailLink,
  );
  const name = t(`settings.account.${provider}`);

  const refusalOf = (caught: unknown): ProofSaid =>
    isApiError(caught) && caught.code === 'LAST_WAY_IN'
      ? { form: t('settings.account.remove.lastWayIn', { provider: name }) }
      : proofRefusal(caught, t('settings.account.remove.failed', { provider: name }));

  /** Closed, with what was typed forgotten: the next question may be about the other provider. */
  const close = (): void => {
    proof.forget();
    setSaid(NOTHING_SAID);
    onOpenChange(false);
  };

  const remove = async (): Promise<void> => {
    const unfilled = proof.missing();
    setSaid(unfilled);
    if (Object.keys(unfilled).length > 0) return;
    setBusy(true);
    let removedNow = true;
    try {
      await api.removeMyIdentity({ provider, ...proof.sent() });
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
          proof={proof}
          onTyped={() => {
            setSaid(NOTHING_SAID);
          }}
        />
        <ProofRefused
          said={said}
          onSignOut={() => {
            close();
            onSignOut();
          }}
        />
      </form>
    </Dialog>
  );
};
