/** A workspace made for somebody (D-567): whose it is to be is named by the address of their account. */
import { useId, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { WORKSPACE_NAME_MAX, WORKSPACE_SLUG_MAX, type ServerWorkspace } from '@purlay/types';
import { keys } from '../../data/keys';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { Dialog } from '../../ui/dialog';
import { TextField } from '../../ui/text-field';
import { isSetupFailure } from '../setup/client';
import { ChangeFailure } from '../settings/server-parts';
import { SLUG, slugOf } from '../shell/workspace-slug';
import { useAdministrationClient } from './context';

type Field = 'name' | 'slug' | 'ownerEmail';
type Refusal = { readonly field: Field; readonly message: string } | { readonly failure: unknown };

export const CreateWorkspaceDialog = ({
  onClose,
  onMade,
}: {
  readonly onClose: () => void;
  readonly onMade: (workspace: ServerWorkspace) => void;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t } = useI18n();
  const queries = useQueryClient();
  // Only a server that sends mail writes to the new owner, and only it is said to (D-567).
  const mail = useQuery({
    queryKey: keys.serverWaitingLetters,
    queryFn: async ({ signal }) => await client.waitingLetters(signal),
  });
  const formId = useId();
  const [name, setName] = useState('');
  const [slug, setSlug] = useState<string | null>(null);
  const [email, setEmail] = useState('');
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [busy, setBusy] = useState(false);
  // The short name follows the name until somebody writes one of their own.
  const address = slug ?? slugOf(name);
  const errorOf = (field: Field): { error: string } | Record<string, never> =>
    refusal !== null && 'field' in refusal && refusal.field === field
      ? { error: refusal.message }
      : {};

  const refused = (failure: unknown): Refusal => {
    if (!isSetupFailure(failure)) return { failure };
    if (failure.code === 'WORKSPACE_SLUG_TAKEN')
      return { field: 'slug', message: t('admin.workspace.create.slugTaken') };
    if (failure.code === 'USER_NOT_FOUND')
      return { field: 'ownerEmail', message: t('admin.workspace.create.nobody') };
    if (failure.reason === 'owner-unavailable')
      return { field: 'ownerEmail', message: t('admin.workspace.create.unavailable') };
    if (failure.reason === 'no-way-in')
      return { field: 'ownerEmail', message: t('admin.workspace.create.noWayIn') };
    if (failure.code === 'VALIDATION_FAILED') {
      if ('name' in failure.fields)
        return { field: 'name', message: t('workspace.nameInvalid', { max: WORKSPACE_NAME_MAX }) };
      if ('ownerEmail' in failure.fields)
        return { field: 'ownerEmail', message: t('admin.addPerson.notAnAddress') };
    }
    return { failure };
  };

  const submit = async (): Promise<void> => {
    if (busy) return;
    const wrong: Refusal | null =
      name.trim() === ''
        ? { field: 'name', message: t('workspace.nameInvalid', { max: WORKSPACE_NAME_MAX }) }
        : !SLUG.test(address)
          ? { field: 'slug', message: t('workspace.create.invalid') }
          : email.trim() === ''
            ? { field: 'ownerEmail', message: t('admin.addPerson.notAnAddress') }
            : null;
    setRefusal(wrong);
    if (wrong !== null) return;
    setBusy(true);
    try {
      const made = await client.makeWorkspace({
        name: name.trim(),
        slug: address,
        ownerEmail: email.trim(),
      });
      void queries.invalidateQueries({ queryKey: keys.server });
      onMade(made);
    } catch (failure) {
      setRefusal(refused(failure));
      setBusy(false);
    }
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t('admin.workspace.create.title')}
      description={t(
        mail.data?.sendsMail === true
          ? 'admin.workspace.create.bodyMailed'
          : 'admin.workspace.create.body',
      )}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={formId} variant="primary" busy={busy}>
            {t('admin.workspace.create.submit')}
          </Button>
        </>
      }
    >
      <form
        id={formId}
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => {
          event.preventDefault();
          void submit();
        }}
      >
        <TextField
          label={t('admin.workspace.create.name')}
          value={name}
          maxLength={WORKSPACE_NAME_MAX}
          autoComplete="off"
          readOnly={busy}
          {...errorOf('name')}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
        <TextField
          label={t('admin.workspace.create.slug')}
          hint={t('admin.workspace.create.slugHint', { slug: address })}
          value={address}
          maxLength={WORKSPACE_SLUG_MAX}
          autoComplete="off"
          spellCheck={false}
          readOnly={busy}
          {...errorOf('slug')}
          onChange={(event) => {
            setSlug(event.target.value);
          }}
        />
        <TextField
          type="email"
          label={t('admin.workspace.create.email')}
          hint={t('admin.workspace.create.emailHint')}
          value={email}
          autoComplete="off"
          spellCheck={false}
          readOnly={busy}
          {...errorOf('ownerEmail')}
          onChange={(event) => {
            setEmail(event.target.value);
          }}
        />
        {refusal !== null && 'failure' in refusal && (
          <ChangeFailure failure={refusal.failure} typed />
        )}
      </form>
    </Dialog>
  );
};
