/**
 * What a person calls a passkey of theirs (#2517, D-566): the field, which the end of an addition and *Rename* both show, and
 * the dialog of the second. A key that was never named is called *Passkey*, and its row says since when.
 */
import { PASSKEY_NAME_MAX, type Passkey } from '@purlay/types';
import { useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { useApi } from '../../../data/api-provider';
import { isApiError } from '../../../data/errors';
import { useDescribeFailure } from '../../../data/failure';
import { keys } from '../../../data/keys';
import { useI18n } from '../../../i18n/i18n-provider';
import { Button } from '../../../ui/button';
import { Dialog } from '../../../ui/dialog';
import { perOpening } from '../../../ui/per-opening';
import { useToast } from '../../../ui/toast';
import { TextField } from '../../../ui/text-field';
import { settleArrival } from '../../shell/arrival';

export const usePasskeyName = (): ((passkey: Passkey) => string) => {
  const { t } = useI18n();
  return (passkey) => passkey.name ?? t('settings.account.passkeys.unnamed');
};

interface Naming {
  readonly name: string;
  readonly busy: boolean;
  /** What is wrong with the name, under the field. */
  readonly error: string | undefined;
  /** What kept it from being saved, over the buttons. */
  readonly refused: string | undefined;
  readonly type: (typed: string) => void;
  /** Whether the dialog is done with: the name is saved, or the key is gone, which a toast says. */
  readonly save: (passkeyId: string) => Promise<boolean>;
  /** The key was removed elsewhere: its row and menu are gone, so the focus has no way back to them. */
  readonly wentAway: () => boolean;
}

export const useNaming = (initial: string): Naming => {
  const { t } = useI18n();
  const api = useApi();
  const client = useQueryClient();
  const describe = useDescribeFailure();
  const { show } = useToast();
  const gone = useRef(false);
  const [name, setName] = useState(initial);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const [refused, setRefused] = useState<string>();

  return {
    name,
    busy,
    error,
    refused,
    type: (typed): void => {
      setName(typed);
      setError(undefined);
      setRefused(undefined);
    },
    wentAway: (): boolean => gone.current,
    save: async (passkeyId): Promise<boolean> => {
      if (name.trim() === '') {
        setError(t('settings.account.passkeys.name.missing'));
        return false;
      }
      setBusy(true);
      try {
        await api.renamePasskey(passkeyId, name.trim());
      } catch (caught) {
        if (!isApiError(caught) || caught.code !== 'PASSKEY_NOT_FOUND') {
          if (isApiError(caught) && caught.fields['name'] !== undefined)
            setError(t('settings.account.passkeys.name.invalid'));
          else setRefused(`${t('settings.account.passkeys.name.failed')} ${describe(caught)}`);
          setBusy(false);
          return false;
        }
        gone.current = true;
        show({ message: t('settings.account.passkeys.remove.gone') });
      }
      settleArrival();
      await client.invalidateQueries({ queryKey: keys.mySignIn });
      setBusy(false);
      return true;
    },
  };
};

interface NameFieldsProps {
  readonly naming: Naming;
  readonly ref?: React.Ref<HTMLInputElement>;
}

export const NameFields = ({ naming, ref }: NameFieldsProps): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <>
      <TextField
        ref={ref}
        label={t('settings.account.passkeys.name.label')}
        hint={t('settings.account.passkeys.name.hint')}
        value={naming.name}
        autoComplete="off"
        maxLength={PASSKEY_NAME_MAX}
        {...(naming.error === undefined ? {} : { error: naming.error })}
        onChange={(event) => {
          naming.type(event.target.value);
        }}
      />
      {naming.refused !== undefined && (
        <p role="alert" className="text-label text-danger-text">
          {naming.refused}
        </p>
      )}
    </>
  );
};

interface RenamePasskeyDialogProps {
  readonly passkey: Passkey;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** The card's list, which takes the focus where the key has gone. */
  readonly listFocus: () => HTMLElement | null;
}

const RenameForm = ({
  passkey,
  open,
  onOpenChange,
  listFocus,
}: RenamePasskeyDialogProps): React.JSX.Element => {
  const { t } = useI18n();
  const formId = useId();
  const naming = useNaming(passkey.name ?? '');
  const title = t('settings.account.passkeys.renameTitle');

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!naming.busy) onOpenChange(next);
      }}
      title={title}
      description={t('settings.account.passkeys.added.body')}
      closeLabel={t('common.close')}
      returnFocus={() => (naming.wentAway() ? listFocus() : null)}
      footer={
        <>
          <Button
            disabled={naming.busy}
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" busy={naming.busy}>
            {t('settings.account.passkeys.name.save')}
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
          void naming.save(passkey.id).then((done) => {
            if (done) onOpenChange(false);
          });
        }}
        className="flex flex-col gap-4"
      >
        <NameFields naming={naming} />
      </form>
    </Dialog>
  );
};

/** Each opening starts anew, with the name the key has. */
export const RenamePasskeyDialog = perOpening(RenameForm);
