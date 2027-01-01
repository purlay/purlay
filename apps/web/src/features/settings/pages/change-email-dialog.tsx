/**
 * Another address for the account (D-565): the address, and the proof the other changes of how one signs in ask for
 * (`own-proof.tsx`). Nothing changes by it but that a letter is on its way, and the text says so. Whether somebody has the
 * address already is never said, here or by the server: the answer is the same, and so is the page after it.
 *
 * A link that did not come is asked for through the same dialog, the address filled in, since the proof is asked anew.
 */
import { EMAIL_MAX, type MySignIn } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { perOpening } from '../../../ui/per-opening';
import { TextField } from '../../../ui/text-field';
import { useToast } from '../../../ui/toast';
import { settleArrival } from '../../shell/arrival';
import {
  ProofFields,
  ProofRefused,
  useProofRefusal,
  useTypedProof,
  type ProofSaid,
} from './own-proof';

interface Said extends ProofSaid {
  readonly email?: string;
}

const NOTHING_SAID: Said = {};

interface ChangeEmailDialogProps {
  readonly signIn: MySignIn;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The link is on its way, and the row is about to be read again. */
  readonly onSent: () => void;
  /** The way to a fresh sign-in, when the session is too old for this. */
  readonly onSignOut: () => void;
  /** What takes the focus afterwards: the button that asked may have gone with its row's state. */
  readonly returnFocus: () => HTMLElement | null;
}

const ChangeEmailForm = ({
  signIn,
  open,
  onOpenChange,
  onSent,
  onSignOut,
  returnFocus,
}: ChangeEmailDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const formId = useId();
  const proof = useTypedProof(signIn);
  const proofRefusal = useProofRefusal();
  const [email, setEmail] = useState(signIn.emailChange?.email ?? '');
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<Said>(NOTHING_SAID);
  const address = email.trim();

  const unfilled = (): Said => {
    const isCurrent = address.toLowerCase() === signIn.email;
    const wrong = isCurrent ? 'settings.account.changeEmail.current' : undefined;
    const problem = address === '' ? 'settings.account.changeEmail.missing' : wrong;
    return { ...(problem === undefined ? {} : { email: t(problem) }), ...proof.missing() };
  };

  const refusalOf = (caught: unknown): Said => {
    if (isApiError(caught)) {
      if (caught.fields['email'] !== undefined)
        return { email: t('settings.account.changeEmail.invalid') };
      if (caught.code === 'EMAIL_CHANGE_NOT_OFFERED')
        return caught.reason === 'domain-not-allowed'
          ? { email: t('settings.account.changeEmail.domain') }
          : { form: t('settings.account.changeEmail.notOffered') };
    }
    return proofRefusal(caught, t('settings.account.changeEmail.failed'));
  };

  const ask = async (): Promise<void> => {
    const missing = unfilled();
    setSaid(missing);
    if (Object.keys(missing).length > 0) return;
    setBusy(true);
    try {
      await api.askEmailChange({ email: address, ...proof.sent() });
    } catch (caught) {
      setSaid(refusalOf(caught));
      // It may not be as this page has it: a password or a step set elsewhere, or an address that may not change any more.
      if (isApiError(caught) && caught.status < 500)
        await client.invalidateQueries({ queryKey: keys.mySignIn });
      setBusy(false);
      return;
    }
    settleArrival();
    onSent();
    await client.invalidateQueries({ queryKey: keys.mySignIn });
    show({ message: t('settings.account.changeEmail.sent', { email: address }) });
    onOpenChange(false);
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!busy) onOpenChange(next);
      }}
      title={t('settings.account.changeEmail.title')}
      description={t('settings.account.changeEmail.body')}
      closeLabel={t('common.close')}
      returnFocus={returnFocus}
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
          <Button type="submit" form={formId} variant="primary" busy={busy}>
            {t('settings.account.changeEmail.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label={t('settings.account.changeEmail.title')}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
        className="flex flex-col gap-4"
      >
        <TextField
          label={t('settings.account.changeEmail.new')}
          type="email"
          value={email}
          // Not the address a browser fills in by itself: that one is the account's already.
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          maxLength={EMAIL_MAX}
          {...(said.email === undefined ? {} : { error: said.email })}
          onChange={(event) => {
            setEmail(event.target.value);
            setSaid(NOTHING_SAID);
          }}
        />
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
            onOpenChange(false);
            onSignOut();
          }}
        />
      </form>
    </Dialog>
  );
};

/** Each opening starts anew, with the address that waits where there is one. */
export const ChangeEmailDialog = perOpening(ChangeEmailForm);
