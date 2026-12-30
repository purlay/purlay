/** The edit is tied to its observed revision; secrets remain in this mounted form only. */
import { useEffect, useId, useRef } from 'react';
import {
  OIDC_NAME_MAX,
  OIDC_ISSUER_MAX,
  OIDC_CLIENT_ID_MAX,
  OIDC_CLIENT_SECRET_MAX,
} from '@purlay/types';
import {
  type CompanyIdentityConnection,
  type CompanyIdentityDomain,
  type CreateCompanyConnectionRequest,
  type UpdateCompanyConnectionRequest,
} from '@purlay/types/workspace-identity';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/text-field';
import { Select } from '../../../ui/select';
import { useWorkspace } from '../../shell/workspace';
import { SettingsCard } from '../page';
import {
  CONNECTION_FIELDS,
  useCompanyConnectionForm,
  type ConnectionFields,
} from './company-connection-form';

/** Each field as its own label says it; that a secret was typed is no field of the screen. */
const LABELS = {
  name: 'company.connection.name',
  issuer: 'company.connection.issuer',
  domainId: 'company.connection.verifiedDomain',
  clientId: 'company.connection.clientId',
  clientSecret: 'company.connection.secret',
  secretTyped: 'company.connection.secret',
} as const satisfies Readonly<Record<keyof ConnectionFields, string>>;

export const CompanyConnectionEditor = ({
  initial,
  current,
  domains,
  busy,
  problem,
  save,
  cancel,
  reload,
}: {
  readonly initial: CompanyIdentityConnection | null;
  readonly current: CompanyIdentityConnection | undefined;
  readonly domains: readonly CompanyIdentityDomain[];
  readonly busy: boolean;
  readonly problem: string | null;
  /** `taken` is called as the server takes it, though the page was left by then. */
  readonly save: (
    input: CreateCompanyConnectionRequest | UpdateCompanyConnectionRequest,
    taken: () => void,
  ) => Promise<void>;
  readonly cancel: () => void;
  readonly reload: (connection: CompanyIdentityConnection) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const first = useRef<HTMLInputElement>(null);
  useEffect(() => {
    first.current?.focus();
  }, []);
  const verified = domains.filter((domain) => domain.state === 'verified');
  const { workspace } = useWorkspace();
  const { begun, opened } = useCompanyConnectionForm(initial, {
    workspaceId: workspace.id,
    firstDomain: verified[0]?.id ?? '',
  });
  const { name, issuer, domainId, clientId, clientSecret: secret, secretTyped } = begun.values;
  const stale = initial !== null && current?.revision !== initial.revision;
  const validDomain = verified.some((domain) => domain.id === domainId);
  const changed =
    name.trim() !== initial?.name ||
    issuer.trim() !== initial.issuer ||
    domainId !== initial.domainId ||
    clientId.trim() !== initial.clientId ||
    secret !== '';
  const valid =
    name.trim() !== '' &&
    issuer.trim() !== '' &&
    clientId.trim() !== '' &&
    validDomain &&
    (initial !== null || secret !== '');
  const submit = async (event: React.SyntheticEvent): Promise<void> => {
    event.preventDefault();
    if (!valid || !changed || stale || busy) return;
    const fields = {
      name: name.trim(),
      issuer: issuer.trim(),
      domainId,
      clientId: clientId.trim(),
    };
    const input =
      initial === null
        ? { ...fields, clientSecret: secret }
        : {
            ...fields,
            revision: initial.revision,
            ...(secret === '' ? {} : { clientSecret: secret }),
          };
    const sending = begun.press()(opened);
    await save(input, () => {
      sending.saved(CONNECTION_FIELDS, { ...opened, ...fields });
    });
  };
  return (
    <form
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <SettingsCard
        title={t(initial === null ? 'company.connection.add' : 'company.connection.edit')}
        description={t('company.connection.secretChange')}
        footer={
          <div className="flex w-full flex-col gap-3">
            {problem !== null && (
              <p role="alert" className="text-label text-danger-text">
                {problem}
              </p>
            )}
            <div className="flex justify-end gap-3">
              <Button
                type="button"
                disabled={busy}
                onClick={() => {
                  begun.done();
                  cancel();
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button
                type="submit"
                variant="primary"
                busy={busy}
                disabled={busy || stale || !valid || !changed}
              >
                {t('company.save')}
              </Button>
            </div>
          </div>
        }
      >
        <div className="grid grid-cols-1 gap-4 px-6 py-5 max-narrow:px-4">
          {stale && (
            <ChangedElsewhere
              current={current}
              reload={(connection) => {
                begun.done();
                reload(connection);
              }}
            />
          )}
          <TextField
            ref={first}
            label={t('company.connection.name')}
            value={name}
            required
            maxLength={OIDC_NAME_MAX}
            disabled={busy}
            onChange={(event) => {
              begun.change({ name: event.currentTarget.value });
            }}
          />
          <BegunNotice
            back={begun.back}
            notKept={secretTyped && secret === '' ? t('company.connection.secretNotKept') : null}
            meanwhile={initial === null ? [] : begun.meanwhile.map((field) => t(LABELS[field]))}
            onClear={() => {
              begun.clear();
              first.current?.focus();
            }}
          />
          <VerifiedDomain
            verified={verified}
            value={validDomain ? domainId : ''}
            disabled={busy}
            onChange={(chosen) => {
              begun.change({ domainId: chosen });
            }}
          />
          <TextField
            label={t('company.connection.issuer')}
            hint={t('company.connection.issuerHint')}
            type="url"
            pattern="https://.*"
            value={issuer}
            required
            maxLength={OIDC_ISSUER_MAX}
            disabled={busy}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => {
              begun.change({ issuer: event.currentTarget.value });
            }}
          />
          <TextField
            label={t('company.connection.clientId')}
            value={clientId}
            required
            maxLength={OIDC_CLIENT_ID_MAX}
            disabled={busy}
            autoCapitalize="none"
            spellCheck={false}
            onChange={(event) => {
              begun.change({ clientId: event.currentTarget.value });
            }}
          />
          <TextField
            label={t('company.connection.secret')}
            hint={t('company.connection.secretHint')}
            type="password"
            autoComplete="new-password"
            value={secret}
            required={initial === null}
            maxLength={OIDC_CLIENT_SECRET_MAX}
            disabled={busy}
            onChange={(event) => {
              const typed = event.currentTarget.value;
              begun.change({ clientSecret: typed, secretTyped: typed !== '' });
            }}
          />
        </div>
      </SettingsCard>
    </form>
  );
};

/** The connection was saved by somebody else since this form was opened over it. */
const ChangedElsewhere = ({
  current,
  reload,
}: {
  readonly current: CompanyIdentityConnection | undefined;
  readonly reload: (connection: CompanyIdentityConnection) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div className="flex flex-wrap items-center gap-3">
      <p role="alert" className="text-label text-danger-text">
        {t('company.connection.changed')}
      </p>
      {current !== undefined && (
        <Button
          type="button"
          onClick={() => {
            reload(current);
          }}
        >
          {t('company.connection.reload')}
        </Button>
      )}
    </div>
  );
};

const VerifiedDomain = ({
  verified,
  value,
  disabled,
  onChange,
}: {
  readonly verified: readonly CompanyIdentityDomain[];
  readonly value: string;
  readonly disabled: boolean;
  readonly onChange: (domainId: string) => void;
}): React.JSX.Element => {
  const { t } = useI18n();
  const domainControl = useId();
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={domainControl} className="text-label text-ink">
        {t('company.connection.verifiedDomain')}
      </label>
      <Select
        id={domainControl}
        value={value}
        disabled={disabled}
        required
        onChange={(event) => {
          onChange(event.currentTarget.value);
        }}
      >
        <option value="">{t('company.connection.chooseDomain')}</option>
        {verified.map((domain) => (
          <option key={domain.id} value={domain.id}>
            {domain.domain}
          </option>
        ))}
      </Select>
    </div>
  );
};
