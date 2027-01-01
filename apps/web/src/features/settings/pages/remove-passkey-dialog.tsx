/**
 * Removing a passkey from the ways the account signs in (#2517, D-566): what goes, what stays, and the proof the other changes
 * of how one signs in ask for (`own-proof.tsx`). Done, the device is told the key is gone, and nothing waits for what it says.
 */
import type { MySignIn, Passkey, RemovedPasskey } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { keys } from '../../../data/keys';
import { forgetPasskey } from '../../../data/webauthn';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { perOpening } from '../../../ui/per-opening';
import { useToast } from '../../../ui/toast';
import { settleArrival } from '../../shell/arrival';
import {
  ProofFields,
  ProofRefused,
  useProofRefusal,
  useTypedProof,
  type ProofSaid,
} from './own-proof';
import { usePasskeyName } from './passkey-name';

const NOTHING_SAID: ProofSaid = {};

interface RemovePasskeyDialogProps {
  readonly passkey: Passkey;
  readonly signIn: MySignIn;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The way to a fresh sign-in, when the session is too old for this. */
  readonly onSignOut: () => void;
  /** What takes the focus once the key's row is gone. */
  readonly listFocus: () => HTMLElement | null;
}

const RemovePasskeyForm = ({
  passkey,
  signIn,
  open,
  onOpenChange,
  onSignOut,
  listFocus,
}: RemovePasskeyDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const { show } = useToast();
  const nameOf = usePasskeyName();
  const formId = useId();
  const proof = useTypedProof(signIn);
  const proofRefusal = useProofRefusal();
  const [busy, setBusy] = useState(false);
  const [said, setSaid] = useState<ProofSaid>(NOTHING_SAID);
  /** The key's row is gone, and its menu button with it. */
  const rowGone = useRef(false);
  const title = t('settings.account.passkeys.remove.title', { name: nameOf(passkey) });

  const refusalOf = (caught: unknown): ProofSaid =>
    isApiError(caught) && caught.code === 'LAST_WAY_IN'
      ? { form: t('settings.account.onlyWayIn') }
      : proofRefusal(caught, t('settings.account.passkeys.remove.failed'));

  const close = (): void => {
    proof.forget();
    onOpenChange(false);
  };

  const remove = async (): Promise<void> => {
    const unfilled = proof.missing();
    setSaid(unfilled);
    if (Object.keys(unfilled).length > 0) return;
    setBusy(true);
    let removed: RemovedPasskey | undefined;
    try {
      removed = await api.removePasskey(passkey.id, proof.sent());
    } catch (caught) {
      // Removed a moment ago, elsewhere or by a request whose answer was lost, is what was asked for.
      if (!isApiError(caught) || caught.code !== 'PASSKEY_NOT_FOUND') {
        setSaid(refusalOf(caught));
        if (isApiError(caught) && caught.status < 500)
          await client.invalidateQueries({ queryKey: keys.mySignIn });
        setBusy(false);
        return;
      }
    }
    if (removed !== undefined) forgetPasskey(removed);
    rowGone.current = true;
    settleArrival();
    await Promise.all([
      client.invalidateQueries({ queryKey: keys.mySignIn }),
      client.invalidateQueries({ queryKey: keys.mySessions }),
    ]);
    // A request that removed nothing signed no device out, so it does not say it did.
    show({
      message: t(
        removed === undefined
          ? 'settings.account.passkeys.remove.gone'
          : 'settings.account.passkeys.remove.done',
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
      title={title}
      description={t('settings.account.passkeys.remove.body')}
      descriptionNote={t('settings.account.passkeys.remove.manager')}
      closeLabel={t('common.close')}
      returnFocus={() => (rowGone.current ? listFocus() : null)}
      footer={
        <>
          <Button disabled={busy} onClick={close}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="danger" busy={busy}>
            {t('settings.account.passkeys.remove.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        aria-label={title}
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          void remove();
        }}
        className="flex flex-col gap-4 empty:hidden"
      >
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

/** Each opening starts anew, with nothing typed. */
export const RemovePasskeyDialog = perOpening(RemovePasskeyForm);
