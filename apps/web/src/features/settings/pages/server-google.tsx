/**
 * Administration → Server's Google (D-251): the OAuth client this server is registered as at Google. Google's
 * address is fixed, so only the client ID and secret are asked. As the other sign-in cards are: tried with what
 * is typed before anything is kept — one call, answered with the try's outcome in words per reason — and
 * disconnected after a question that says so when it is the last way in. The secret is never shown again, and
 * one the key could not open says so on the card.
 */
import {
  GOOGLE_CLIENT_ID_MAX,
  GOOGLE_CLIENT_SECRET_MAX,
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

const GOOGLE = begunForm<{ readonly clientId: string; readonly clientSecret: string }>([
  'clientId',
]);

export const GoogleCard = ({
  view,
}: {
  readonly view: ServerSettingsAnswer;
}): React.JSX.Element => {
  const { t } = useI18n();
  const client = useServerClient();
  const google = view.settings.google;
  const lost = view.needsReentry.includes('google');
  const connection = useConnection(GOOGLE, {
    view,
    channel: 'google',
    fieldsOf: (settings) => ({ clientId: settings.google?.clientId ?? '', clientSecret: '' }),
  });
  const { begun, editing, busy, failed, failure, outcome, asking, setAsking, cancel, change } =
    connection;
  const { clientId, clientSecret } = begun.values;
  const first = useRef<HTMLInputElement>(null);

  const field = failed === null ? null : reasonWords(failed.reason, 'google').field;
  const filled = clientId.trim() !== '' && clientSecret.trim() !== '';

  const save = (): void => {
    connection.save({
      ask: async () =>
        await client.google({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
      connected: () => ({
        google: { clientId: clientId.trim(), clientSecret: { set: true } },
      }),
      words: t('settings.server.google.saved'),
    });
  };

  return (
    <SettingsCard
      title={t('settings.server.google.title')}
      description={t('settings.server.google.description')}
      footer={outcome === null ? undefined : <SaveOutcome outcome={outcome} />}
    >
      {lost && (
        <Inset>
          <Note tone="warn">{t('settings.server.reentry')}</Note>
        </Inset>
      )}
      <SettingsRow label={t('settings.server.status')}>
        {google === null ? (
          <span className="text-label font-normal text-ink-muted">
            {t('settings.server.notConnected')}
          </span>
        ) : (
          <span className="flex min-w-0 flex-col items-end gap-1 max-narrow:items-start">
            <span className="text-label text-ink">{t('settings.server.connected')}</span>
            <span className="font-mono text-caption text-ink-muted">
              {t('settings.server.google.clientId', { id: google.clientId })}
            </span>
          </span>
        )}
      </SettingsRow>
      {google === null && !lost && (
        <Inset>
          <p className="text-label font-normal text-ink-muted">
            {t('settings.server.google.empty')}
          </p>
        </Inset>
      )}
      <SettingsRow
        label={t('settings.server.google.callback')}
        description={t('settings.server.google.callbackHint')}
        wide
      >
        <CopyField label={t('settings.server.google.callback')} value={view.googleCallbackUrl} />
      </SettingsRow>
      {editing ? (
        <Inset>
          <ConnectionForm
            saveLabel={t('settings.server.google.save')}
            filled={filled}
            busy={busy}
            failed={failed}
            channel="google"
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
              label={t('settings.server.google.clientIdLabel')}
              value={clientId}
              autoComplete="off"
              spellCheck={false}
              maxLength={GOOGLE_CLIENT_ID_MAX}
              className="font-mono"
              invalid={field === 'clientId'}
              onChange={(event) => {
                change({ clientId: event.target.value });
              }}
            />
            <BegunNotice
              back={connection.begun.back}
              meanwhile={connection.begun.meanwhile.map(() =>
                t('settings.server.google.clientIdLabel'),
              )}
              onClear={() => {
                connection.clear();
                first.current?.focus();
              }}
            />
            <TextField
              readOnly={busy}
              label={t('settings.server.google.clientSecretLabel')}
              type="password"
              value={clientSecret}
              autoComplete="off"
              spellCheck={false}
              maxLength={GOOGLE_CLIENT_SECRET_MAX}
              className="font-mono"
              hint={t('settings.server.google.hint')}
              invalid={field === 'clientSecret'}
              onChange={(event) => {
                change({ clientSecret: event.target.value });
              }}
            />
            <p className="text-caption text-ink-muted">
              {t('settings.server.google.verifiedNote')}
            </p>
          </ConnectionForm>
        </Inset>
      ) : (
        <Inset className="flex-row flex-wrap items-center gap-2">
          <Button
            variant={google === null ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={connection.start}
          >
            {google === null
              ? t('settings.server.google.connect')
              : t('settings.server.google.replace')}
          </Button>
          {google !== null && (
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
        channel="google"
        view={view}
        open={asking}
        onOpenChange={setAsking}
        title={t('settings.server.google.disconnectTitle')}
        body={t('settings.server.google.disconnectBody')}
        done={() => {
          connection.disconnected(t('settings.server.google.disconnected'));
        }}
      />
    </SettingsCard>
  );
};
