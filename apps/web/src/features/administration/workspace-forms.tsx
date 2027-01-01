/** What the console changes of a workspace: its storage quota (D-278) and the modules it may use (D-292). */
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { ServerWorkspace } from '@purlay/types';
import { keys } from '../../data/keys';
import { useModuleName } from './module-name';
import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { Dialog } from '../../ui/dialog';
import { Select } from '../../ui/select';
import { TextField } from '../../ui/text-field';
import { ChangeFailure } from '../settings/server-parts';
import { useAdministrationClient } from './context';

export const QuotaForm = ({
  workspace,
  onClose,
}: {
  readonly workspace: ServerWorkspace;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t } = useI18n();
  const queries = useQueryClient();
  const [value, setValue] = useState(workspace.quotaBytes);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const [tried, setTried] = useState(false);
  const bytes = Number(value);
  const valid = /^\d{1,16}$/.test(value) && Number.isSafeInteger(bytes) && bytes >= 0;
  const save = async (): Promise<void> => {
    setTried(true);
    if (!valid || busy) return;
    setBusy(true);
    setFailure(null);
    try {
      await client.quota(workspace.id, bytes);
      onClose();
    } catch (error) {
      setFailure(error);
    } finally {
      await queries.invalidateQueries({ queryKey: keys.server });
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t('admin.quotaEdit')}
      description={workspace.name}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            onClick={() => {
              void save();
            }}
          >
            {t('admin.save')}
          </Button>
        </>
      }
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <TextField
          label={t('admin.quotaBytes')}
          hint={t('admin.quotaHint')}
          inputMode="numeric"
          readOnly={busy}
          value={value}
          onChange={(event) => {
            setValue(event.target.value);
          }}
          {...(tried && !valid ? { error: t('admin.quotaError') } : {})}
        />
        {failure !== null && <ChangeFailure failure={failure} />}
      </form>
    </Dialog>
  );
};

type ModuleChoice = ServerWorkspace['modules'][number]['state'];

/** What the operator says of each module a workspace can be granted (D-292); only what differs from the row is sent. */
export const ModulesForm = ({
  workspace,
  onClose,
}: {
  readonly workspace: ServerWorkspace;
  readonly onClose: () => void;
}): React.JSX.Element => {
  const client = useAdministrationClient();
  const { t } = useI18n();
  const moduleName = useModuleName();
  const queries = useQueryClient();
  const [chosen, setChosen] = useState<Readonly<Record<string, ModuleChoice>>>(() =>
    Object.fromEntries(workspace.modules.map((entry) => [entry.module, entry.state])),
  );
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<unknown>(null);
  const save = async (): Promise<void> => {
    if (busy) return;
    setBusy(true);
    setFailure(null);
    try {
      for (const entry of workspace.modules) {
        const state = chosen[entry.module] ?? entry.state;
        if (state !== entry.state)
          await client.workspaceModule(workspace.id, { module: entry.module, state });
      }
      onClose();
    } catch (error) {
      setFailure(error);
    } finally {
      await queries.invalidateQueries({ queryKey: keys.server });
      setBusy(false);
    }
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={t('admin.modulesEdit')}
      description={workspace.name}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button disabled={busy} onClick={onClose}>
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            busy={busy}
            onClick={() => {
              void save();
            }}
          >
            {t('admin.modulesSave')}
          </Button>
        </>
      }
    >
      <form
        className="flex flex-col gap-3"
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        {workspace.modules.map((entry) => (
          <label key={entry.module} className="flex flex-col gap-1 text-label text-ink">
            {moduleName(entry.module)}
            <Select
              value={chosen[entry.module] ?? entry.state}
              disabled={busy}
              onChange={(event) => {
                const value = event.target.value;
                if (value === 'on' || value === 'off' || value === 'inherit')
                  setChosen({ ...chosen, [entry.module]: value });
              }}
            >
              <option value="inherit">{t('admin.moduleInherit')}</option>
              <option value="on">{t('admin.moduleOn')}</option>
              <option value="off">{t('admin.moduleOff')}</option>
            </Select>
          </label>
        ))}
        <p className="text-caption text-ink-muted">{t('admin.modulesHint')}</p>
        {failure !== null && <ChangeFailure failure={failure} />}
      </form>
    </Dialog>
  );
};
