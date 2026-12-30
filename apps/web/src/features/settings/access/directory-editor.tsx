/** The dialog a company's directory is added and edited in. Begun and left, it is there again (D-520), but for the leave to create accounts. */
import { keys } from '../../../data/keys';
import { useSession } from '../../session/session';
import { useRef, useState } from 'react';
import { useQuery, type UseQueryResult } from '@tanstack/react-query';
import { Value } from '@sinclair/typebox/value';
import {
  CreateWorkspaceDirectoryRequest,
  type WorkspaceDirectory,
  type DirectoryIdentityClaim,
} from '@purlay/types/workspace-directory';
import type {
  CompanyIdentityConnection,
  CompanyIdentityConnectionPage,
} from '@purlay/types/workspace-identity';
import { useApi } from '../../../data/api-provider';
import { begunForm, useBegunForm, type BegunFields } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { Link } from '../../../router/router-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button, buttonStyle } from '../../../ui/button';
import { Checkbox } from '../../../ui/checkbox';
import { Dialog } from '../../../ui/dialog';
import { Select } from '../../../ui/select';
import { TextField } from '../../../ui/text-field';
import { useWorkspace } from '../../shell/workspace';
import { AccessListState, AccessProblem, useAccessScope, useAccessTask } from './shared';

interface DirectoryFields {
  readonly name: string;
  readonly connectionId: string;
  readonly claim: DirectoryIdentityClaim;
  readonly allowCreate: boolean;
  /** Whether `allowCreate` was changed. It gives a right, so it is never kept (D-520), and the notice asks for it again. */
  readonly leaveChosen: boolean;
}
const DIRECTORY_FIELDS = ['name', 'connectionId', 'claim', 'allowCreate', 'leaveChosen'] as const;
const EDIT_DIRECTORY = begunForm<DirectoryFields>(['name', 'connectionId', 'claim', 'leaveChosen']);

const useDirectoryForm = (
  directory: WorkspaceDirectory | null,
): {
  readonly begun: BegunFields<DirectoryFields>;
  readonly opened: DirectoryFields;
  /** The leave to create accounts was changed the last time, and has to be chosen again. */
  readonly leaveDropped: boolean;
} => {
  const { workspaceId } = useAccessScope();
  const { user } = useSession();
  const opened: DirectoryFields = {
    name: directory?.name ?? '',
    connectionId: directory?.connectionId ?? '',
    claim: directory?.claim ?? 'sub',
    allowCreate: directory?.allowCreate ?? false,
    leaveChosen: false,
  };
  const begun = useBegunForm(EDIT_DIRECTORY, {
    userId: user.id,
    about: directory?.id ?? `new:${workspaceId}`,
    now: opened,
  });
  return {
    begun,
    opened,
    leaveDropped: begun.values.leaveChosen && begun.changes.allowCreate === undefined,
  };
};

export const DirectoryEditor = ({
  directory,
  close,
}: {
  readonly directory: WorkspaceDirectory | null;
  readonly close: () => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const api = useApi();
  const { workspaceId } = useAccessScope();
  const { user } = useSession();
  const { begun, opened, leaveDropped } = useDirectoryForm(directory);
  const { name, connectionId, claim, allowCreate } = begun.values;
  const nameField = useRef<HTMLInputElement>(null);
  const [invalid, setInvalid] = useState(false);
  const task = useAccessTask();
  const providers = useQuery({
    queryKey: keys.companyConnections(workspaceId, user.id),
    queryFn: async ({ signal }) => await api.companyConnections(workspaceId, signal),
    enabled: directory === null,
  });
  const choices =
    providers.data?.data.filter((connection) => connection.ready && connection.enabled) ?? [];
  const submit = (): void => {
    const input = { name: name.trim(), connectionId, claim, allowCreate };
    if (
      !Value.Check(CreateWorkspaceDirectoryRequest, input) ||
      (directory === null && choices.every((choice) => choice.id !== connectionId))
    ) {
      setInvalid(true);
      return;
    }
    const sending = begun.press()(opened);
    task.run(async () => {
      if (directory === null) await api.createWorkspaceDirectory(workspaceId, input);
      else
        await api.updateWorkspaceDirectory(workspaceId, directory.id, {
          revision: directory.revision,
          name: input.name,
          allowCreate,
        });
      sending.saved(DIRECTORY_FIELDS, { ...opened, ...input });
    }, close);
  };
  const meanwhile = [
    ...(begun.meanwhile.includes('name') ? [t('access.name')] : []),
    ...(begun.meanwhile.includes('allowCreate') ? [t('directory.allowCreate')] : []),
  ];
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open && !task.busy) close();
      }}
      title={t(directory === null ? 'directory.create' : 'directory.edit')}
      description={t('directory.mappingHint')}
      closeLabel={t('common.close')}
      footer={
        <>
          <Button
            disabled={task.busy}
            onClick={() => {
              begun.done();
              close();
            }}
          >
            {t('common.cancel')}
          </Button>
          <Button
            variant="primary"
            busy={task.busy}
            disabled={
              directory === null &&
              (providers.isError || providers.isPaused || choices.length === 0)
            }
            onClick={submit}
          >
            {t('access.save')}
          </Button>
        </>
      }
    >
      <fieldset disabled={task.busy} className="flex min-w-0 flex-col gap-4">
        <TextField
          ref={nameField}
          label={t('access.name')}
          value={name}
          maxLength={64}
          onChange={(event) => {
            begun.change({ name: event.currentTarget.value });
            setInvalid(false);
          }}
        />
        <BegunNotice
          back={begun.back}
          again={leaveDropped ? [t('directory.allowCreate')] : []}
          meanwhile={meanwhile}
          onClear={() => {
            begun.clear();
            setInvalid(false);
            task.clear();
            nameField.current?.focus();
          }}
        />
        {directory === null && (
          <ProviderFields
            providers={providers}
            choices={choices}
            connectionId={connectionId}
            claim={claim}
            change={begun.change}
          />
        )}
        <label className="flex items-start gap-3 text-body text-ink">
          <Checkbox
            checked={allowCreate}
            onChange={(event) => {
              const allowed = event.currentTarget.checked;
              begun.change({ allowCreate: allowed, leaveChosen: allowed !== opened.allowCreate });
            }}
          />
          {t('directory.allowCreate')}
        </label>
      </fieldset>
      <AccessProblem text={invalid ? t('directory.invalid') : task.problem} />
    </Dialog>
  );
};

/** Which verified connection a new directory goes with, and the claim it knows people by: neither changes once it is made. */
const ProviderFields = ({
  providers,
  choices,
  connectionId,
  claim,
  change,
}: {
  readonly providers: UseQueryResult<CompanyIdentityConnectionPage>;
  readonly choices: readonly CompanyIdentityConnection[];
  readonly connectionId: string;
  readonly claim: DirectoryIdentityClaim;
  readonly change: (patch: Partial<DirectoryFields>) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const { workspace } = useWorkspace();
  return (
    <>
      <AccessListState
        pending={providers.isPending}
        failure={providers.error}
        paused={providers.isPaused}
        empty={false}
        retry={() => {
          void providers.refetch();
        }}
      >
        <label className="flex flex-col gap-2 text-label text-ink">
          {t('directory.connection')}
          <Select
            value={connectionId}
            onChange={(event) => {
              change({ connectionId: event.currentTarget.value });
            }}
          >
            <option value="">{t('directory.chooseConnection')}</option>
            {choices.map((connection) => (
              <option key={connection.id} value={connection.id}>
                {connection.name}
              </option>
            ))}
          </Select>
        </label>
        {choices.length === 0 && (
          <Link
            to="settings"
            params={{ slug: workspace.slug, section: 'company' }}
            className={buttonStyle('secondary')}
          >
            {t('directory.configureCompany')}
          </Link>
        )}
      </AccessListState>
      <label className="flex flex-col gap-2 text-label text-ink">
        {t('directory.claim')}
        <Select
          value={claim}
          onChange={(event) => {
            change({ claim: event.currentTarget.value === 'oid' ? 'oid' : 'sub' });
          }}
        >
          <option value="sub">{t('directory.claim.sub')}</option>
          <option value="oid">{t('directory.claim.oid')}</option>
        </Select>
      </label>
    </>
  );
};
