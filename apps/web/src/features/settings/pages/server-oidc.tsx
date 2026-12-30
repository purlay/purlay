/**
 * Administration → Server's single sign-on (D-200): the organisation's OpenID Connect provider, its issuer,
 * the client this server is registered as, and the label of the sign-in button. As GitHub's card is: tried
 * with what is typed before anything is kept — one call, answered with the try's outcome in words per reason —
 * and disconnected after a question that says so when it is the last way in. The secret is never shown again,
 * and one the key could not open says so on the card.
 */
import {
  OIDC_CLIENT_ID_MAX,
  OIDC_CLIENT_SECRET_MAX,
  OIDC_ISSUER_MAX,
  OIDC_NAME_MAX,
  type ServerSettingsAnswer,
} from '@purlay/types';
import { useRef } from 'react';
import { begunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/text-field';
import { reasonWords } from '../../setup/errors';
import { CopyField, Note } from '../../setup/parts';
import { SaveOutcome, SettingsCard, SettingsRow } from '../page';
import { useServerClient } from '../server-context';
import { ConnectionForm } from '../connection-form';
import { DisconnectDialog, Inset } from '../server-parts';
import { useConnection } from '../use-connection';

interface OidcFields {
  readonly issuer: string;
  readonly clientId: string;
  readonly clientSecret: string;
  readonly name: string;
}
const OIDC = begunForm<OidcFields>(['issuer', 'clientId', 'name']);
const LABELS = {
  issuer: 'settings.server.oidc.issuerLabel',
  clientId: 'settings.server.oidc.clientIdLabel',
  clientSecret: 'settings.server.oidc.clientSecretLabel',
  name: 'settings.server.oidc.nameLabel',
} as const satisfies Readonly<Record<keyof OidcFields, string>>;

export const OidcCard = ({ view }: { readonly view: ServerSettingsAnswer }): React.JSX.Element => {
  const { t } = useI18n();
  const client = useServerClient();
  const oidc = view.settings.oidc;
  const lost = view.needsReentry.includes('oidc');
  const connection = useConnection(OIDC, {
    view,
    channel: 'oidc',
    fieldsOf: ({ oidc: saved }) => ({
      issuer: saved?.issuer ?? '',
      clientId: saved?.clientId ?? '',
      clientSecret: '',
      name: saved?.name ?? '',
    }),
  });
  const { begun, editing, busy, failed, failure, outcome, asking, setAsking, cancel, change } =
    connection;
  const { issuer, clientId, clientSecret, name } = begun.values;
  const first = useRef<HTMLInputElement>(null);

  const field = failed === null ? null : reasonWords(failed.reason, 'oidc').field;
  const filled = issuer.trim() !== '' && clientId.trim() !== '' && clientSecret.trim() !== '';

  const save = (): void => {
    connection.save({
      ask: async () =>
        await client.oidc({
          issuer: issuer.trim(),
          clientId: clientId.trim(),
          clientSecret: clientSecret.trim(),
          name: name.trim(),
        }),
      connected: () => ({
        oidc: {
          issuer: issuer.trim(),
          clientId: clientId.trim(),
          clientSecret: { set: true },
          name: name.trim() === '' ? null : name.trim(),
        },
      }),
      words: t('settings.server.oidc.saved'),
    });
  };

  return (
    <SettingsCard
      title={t('settings.server.oidc.title')}
      description={t('settings.server.oidc.description')}
      footer={outcome === null ? undefined : <SaveOutcome outcome={outcome} />}
    >
      {lost && (
        <Inset>
          <Note tone="warn">{t('settings.server.reentry')}</Note>
        </Inset>
      )}
      <SettingsRow label={t('settings.server.status')}>
        {oidc === null ? (
          <span className="text-label font-normal text-ink-muted">
            {t('settings.server.notConnected')}
          </span>
        ) : (
          <span className="flex min-w-0 flex-col items-end gap-1 max-narrow:items-start">
            <span className="text-label text-ink">{t('settings.server.connected')}</span>
            <span className="max-w-full truncate font-mono text-caption text-ink-muted">
              {t('settings.server.oidc.issuer', { issuer: oidc.issuer })}
            </span>
            <span className="font-mono text-caption text-ink-muted">
              {t('settings.server.oidc.clientId', { id: oidc.clientId })}
            </span>
          </span>
        )}
      </SettingsRow>
      {view.channels.oidc && oidc !== null && !lost && (
        <SettingsRow label={t('settings.server.oidc.nameLabel')}>
          <span className="break-words text-label text-ink">
            {t('signIn.oidc', { name: oidc.name ?? t('signIn.oidc.default') })}
          </span>
        </SettingsRow>
      )}
      {oidc === null && !lost && (
        <Inset>
          <p className="text-label font-normal text-ink-muted">{t('settings.server.oidc.empty')}</p>
        </Inset>
      )}
      <SettingsRow
        label={t('settings.server.oidc.callback')}
        description={t('settings.server.oidc.callbackHint')}
        wide
      >
        <CopyField label={t('settings.server.oidc.callback')} value={view.oidcCallbackUrl} />
      </SettingsRow>
      {editing ? (
        <Inset>
          <ConnectionForm
            saveLabel={t('settings.server.oidc.save')}
            filled={filled}
            busy={busy}
            failed={failed}
            channel="oidc"
            failure={failure}
            onSave={save}
            onCancel={cancel}
            onDisconnect={() => {
              setAsking(true);
            }}
          >
            <TextField
              ref={first}
              readOnly={busy}
              label={t('settings.server.oidc.issuerLabel')}
              hint={t('settings.server.oidc.issuerHint')}
              value={issuer}
              type="url"
              autoComplete="off"
              spellCheck={false}
              maxLength={OIDC_ISSUER_MAX}
              className="font-mono"
              invalid={field === 'issuer'}
              onChange={(event) => {
                change({ issuer: event.target.value });
              }}
            />
            <BegunNotice
              back={connection.begun.back}
              meanwhile={connection.begun.meanwhile.map((each) => t(LABELS[each]))}
              onClear={() => {
                connection.clear();
                first.current?.focus();
              }}
            />
            <TextField
              readOnly={busy}
              label={t('settings.server.oidc.clientIdLabel')}
              value={clientId}
              autoComplete="off"
              spellCheck={false}
              maxLength={OIDC_CLIENT_ID_MAX}
              className="font-mono"
              invalid={field === 'clientId'}
              onChange={(event) => {
                change({ clientId: event.target.value });
              }}
            />
            <TextField
              readOnly={busy}
              label={t('settings.server.oidc.clientSecretLabel')}
              type="password"
              value={clientSecret}
              autoComplete="off"
              spellCheck={false}
              maxLength={OIDC_CLIENT_SECRET_MAX}
              className="font-mono"
              hint={t('settings.server.oidc.hint')}
              invalid={field === 'clientSecret'}
              onChange={(event) => {
                change({ clientSecret: event.target.value });
              }}
            />
            <TextField
              readOnly={busy}
              label={t('settings.server.oidc.nameLabel')}
              hint={t('settings.server.oidc.nameHint')}
              value={name}
              autoComplete="off"
              maxLength={OIDC_NAME_MAX}
              onChange={(event) => {
                begun.change({ name: event.target.value });
              }}
            />
            <p className="text-caption text-ink-muted">{t('settings.server.oidc.verifiedNote')}</p>
          </ConnectionForm>
        </Inset>
      ) : (
        <Inset className="flex-row flex-wrap items-center gap-2">
          <Button
            variant={oidc === null ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={connection.start}
          >
            {oidc === null ? t('settings.server.oidc.connect') : t('settings.server.oidc.replace')}
          </Button>
          {oidc !== null && (
            <Button
              variant="dangerQuiet"
              onClick={() => {
                setAsking(true);
              }}
            >
              {t('settings.server.disconnect')}
            </Button>
          )}
        </Inset>
      )}
      <DisconnectDialog
        channel="oidc"
        view={view}
        open={asking}
        onOpenChange={setAsking}
        title={t('settings.server.oidc.disconnectTitle')}
        body={t('settings.server.oidc.disconnectBody')}
        done={() => {
          connection.disconnected(t('settings.server.oidc.disconnected'));
        }}
      />
    </SettingsCard>
  );
};
