/**
 * Administration → Server's two ways in: GitHub's app and the mail relay (D-179 §4.8). Each is tried
 * with what is typed before anything is kept — one call, which the server answers with the try's
 * outcome, in the wizard's own words per reason — and each can be disconnected, after a question that
 * says so when it is the last way in. A secret is never shown; a secret the key could not open says so
 * on its card.
 */
import { NO_RELAY, relayAddress, SmtpFields, type RelayFields } from '../smtp-fields';
import { EMAIL_MAX, GITHUB_CLIENT_ID_MAX, GITHUB_CLIENT_SECRET_MAX } from '@purlay/types';
import type { ServerSettingsAnswer } from '@purlay/types';
import { useRef, useState } from 'react';
import { begunForm } from '../../../data/use-begun-form';
import { useI18n } from '../../../i18n/i18n-provider';
import { BegunNotice } from '../../../ui/begun-notice';
import { Button } from '../../../ui/button';
import { TextField } from '../../../ui/text-field';
import { REASONS } from '../../setup/errors';
import { CopyField, Note } from '../../setup/parts';
import { SaveOutcome, SettingsCard, SettingsRow } from '../page';
import { useServerClient } from '../server-context';
import { ConnectionForm } from '../connection-form';
import { DisconnectDialog, Inset } from '../server-parts';
import { useConnection } from '../use-connection';
import { Checkbox } from '../../../ui/checkbox';

const GITHUB = begunForm<{ readonly clientId: string; readonly clientSecret: string }>([
  'clientId',
]);

interface MailFields extends RelayFields {
  /** Whether there was a password. It is never kept, and it may be left empty, so the notice asks for it again. */
  readonly passwordTyped: boolean;
  readonly from: string;
  readonly allowPlaintext: boolean;
}
const MAIL = begunForm<MailFields>([
  'host',
  'port',
  'tls',
  'username',
  'passwordTyped',
  'from',
  'allowPlaintext',
]);
const MAIL_LABELS = {
  host: 'admin.smtp.host',
  port: 'admin.smtp.port',
  tls: 'admin.smtp.security',
  username: 'admin.smtp.username',
  password: 'admin.smtp.password',
  passwordTyped: 'admin.smtp.password',
  from: 'setup.email.from',
  allowPlaintext: 'setup.email.plaintext',
} as const satisfies Readonly<Record<keyof MailFields, string>>;

export const GitHubCard = ({
  view,
}: {
  readonly view: ServerSettingsAnswer;
}): React.JSX.Element => {
  const { t } = useI18n();
  const client = useServerClient();
  const github = view.settings.github;
  const lost = view.needsReentry.includes('github');
  const connection = useConnection(GITHUB, {
    view,
    channel: 'github',
    fieldsOf: (settings) => ({ clientId: settings.github?.clientId ?? '', clientSecret: '' }),
  });
  const { begun, editing, busy, failed, failure, outcome, asking, setAsking, cancel, change } =
    connection;
  const { clientId, clientSecret } = begun.values;
  const first = useRef<HTMLInputElement>(null);

  const field = failed === null ? null : REASONS[failed.reason].field;
  const filled = clientId.trim() !== '' && clientSecret.trim() !== '';

  const save = (): void => {
    connection.save({
      ask: async () =>
        await client.github({ clientId: clientId.trim(), clientSecret: clientSecret.trim() }),
      connected: () => ({
        github: { clientId: clientId.trim(), clientSecret: { set: true } },
      }),
      words: t('settings.server.github.saved'),
    });
  };

  return (
    <SettingsCard
      title={t('settings.server.github.title')}
      description={t('settings.server.github.description')}
      footer={outcome === null ? undefined : <SaveOutcome outcome={outcome} />}
    >
      {lost && (
        <Inset>
          <Note tone="warn">{t('settings.server.reentry')}</Note>
        </Inset>
      )}
      <SettingsRow label={t('settings.server.status')}>
        {github === null ? (
          <span className="text-label font-normal text-ink-muted">
            {t('settings.server.notConnected')}
          </span>
        ) : (
          <span className="flex flex-col items-end gap-1 max-narrow:items-start">
            <span className="text-label text-ink">{t('settings.server.connected')}</span>
            <span className="font-mono text-caption text-ink-muted">
              {t('settings.server.github.clientId', { id: github.clientId })}
            </span>
          </span>
        )}
      </SettingsRow>
      {github === null && !lost && (
        <Inset>
          <p className="text-label font-normal text-ink-muted">
            {t('settings.server.github.empty')}
          </p>
        </Inset>
      )}
      <SettingsRow
        label={t('settings.server.github.callback')}
        description={t('settings.server.github.callbackHint')}
        wide
      >
        <CopyField label={t('settings.server.github.callback')} value={view.githubCallbackUrl} />
      </SettingsRow>
      {editing ? (
        <Inset>
          <ConnectionForm
            saveLabel={t('settings.server.github.save')}
            filled={filled}
            busy={busy}
            failed={failed}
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
              label={t('setup.github.clientId')}
              value={clientId}
              autoComplete="off"
              spellCheck={false}
              maxLength={GITHUB_CLIENT_ID_MAX}
              className="font-mono"
              invalid={field === 'clientId'}
              onChange={(event) => {
                change({ clientId: event.target.value });
              }}
            />
            <BegunNotice
              back={connection.begun.back}
              meanwhile={connection.begun.meanwhile.map(() => t('setup.github.clientId'))}
              onClear={() => {
                connection.clear();
                first.current?.focus();
              }}
            />
            <TextField
              readOnly={busy}
              label={t('setup.github.clientSecret')}
              type="password"
              value={clientSecret}
              autoComplete="off"
              spellCheck={false}
              maxLength={GITHUB_CLIENT_SECRET_MAX}
              className="font-mono"
              hint={t('settings.server.github.hint')}
              invalid={field === 'clientSecret'}
              onChange={(event) => {
                change({ clientSecret: event.target.value });
              }}
            />
          </ConnectionForm>
        </Inset>
      ) : (
        <Inset className="flex-row flex-wrap items-center gap-2">
          <Button
            variant={github === null ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={connection.start}
          >
            {github === null
              ? t('settings.server.github.connect')
              : t('settings.server.github.replace')}
          </Button>
          {github !== null && (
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
        channel="github"
        view={view}
        open={asking}
        onOpenChange={setAsking}
        title={t('settings.server.github.disconnectTitle')}
        body={t('settings.server.github.disconnectBody')}
        done={() => {
          connection.disconnected(t('settings.server.github.disconnected'));
        }}
      />
    </SettingsCard>
  );
};

export const EmailCard = ({ view }: { readonly view: ServerSettingsAnswer }): React.JSX.Element => {
  const { t } = useI18n();
  const client = useServerClient();
  const smtp = view.settings.smtp;
  const lost = view.needsReentry.includes('smtp');
  const connection = useConnection(MAIL, {
    view,
    channel: 'smtp',
    fieldsOf: (settings) => ({
      ...NO_RELAY,
      passwordTyped: false,
      from: settings.smtp?.from ?? '',
      allowPlaintext: settings.smtp?.allowPlaintext ?? false,
    }),
  });
  const { begun, editing, busy, failed, failure, outcome, asking, setAsking, cancel } = connection;
  const { from, allowPlaintext, passwordTyped, ...relay } = begun.values;
  // An address pasted whole, while the form is in that way of typing it: the password is in it, so it is this form's alone.
  const [pasted, setPasted] = useState<string | null>(null);
  const smtpUrl = pasted ?? relayAddress(relay) ?? '';
  const first = useRef<HTMLInputElement>(null);

  const field = failed === null ? null : REASONS[failed.reason].field;
  const filled = smtpUrl.trim() !== '' && from.trim() !== '';

  const save = (): void => {
    connection.save({
      ask: async () =>
        await client.smtp({ smtpUrl: smtpUrl.trim(), from: from.trim(), allowPlaintext }),
      connected: () => {
        const address = new URL(smtpUrl.trim());
        setPasted(null);
        return {
          smtp: {
            address: { set: true, host: `${address.protocol}//${address.host}` },
            from: from.trim(),
            allowPlaintext,
          },
        };
      },
      words: t('settings.server.email.saved'),
    });
  };
  const clear = (): void => {
    setPasted(null);
    connection.clear();
  };

  return (
    <SettingsCard
      title={t('settings.server.email.title')}
      description={t('settings.server.email.description')}
      footer={outcome === null ? undefined : <SaveOutcome outcome={outcome} />}
    >
      {lost && (
        <Inset>
          <Note tone="warn">{t('settings.server.reentry')}</Note>
        </Inset>
      )}
      <SettingsRow label={t('settings.server.status')}>
        {smtp === null ? (
          <span className="text-label font-normal text-ink-muted">
            {t('settings.server.notConnected')}
          </span>
        ) : (
          <span className="flex flex-col items-end gap-1 max-narrow:items-start">
            <span className="text-label text-ink">{t('settings.server.connected')}</span>
            <span className="font-mono text-caption text-ink-muted">
              {t('settings.server.email.relay', { host: smtp.address.host })}
            </span>
          </span>
        )}
      </SettingsRow>
      {smtp !== null && (
        <SettingsRow label={t('settings.server.email.sender')}>
          <span className="text-label font-normal text-ink">{smtp.from}</span>
        </SettingsRow>
      )}
      {smtp === null && !lost && (
        <Inset>
          <p className="text-label font-normal text-ink-muted">
            {t('settings.server.email.empty')}
          </p>
        </Inset>
      )}
      {editing ? (
        <Inset>
          <ConnectionForm
            saveLabel={t('settings.server.email.save')}
            filled={filled}
            busy={busy}
            failed={failed}
            failure={failure}
            onSave={save}
            onCancel={
              cancel === null
                ? null
                : (): void => {
                    setPasted(null);
                    cancel();
                  }
            }
            onDisconnect={() => {
              setAsking(true);
            }}
          >
            <SmtpFields
              first={first}
              readOnly={busy}
              invalid={field === 'smtpUrl'}
              relay={relay}
              onRelay={(patch) => {
                connection.change({
                  ...patch,
                  ...(patch.password === undefined ? {} : { passwordTyped: patch.password !== '' }),
                });
              }}
              pasted={pasted}
              onPasted={(address) => {
                setPasted(address);
                connection.change({});
              }}
              notice={
                <BegunNotice
                  back={begun.back}
                  notKept={
                    passwordTyped && relay.password === '' ? t('admin.smtp.passwordNotKept') : null
                  }
                  meanwhile={begun.meanwhile.map((name) => t(MAIL_LABELS[name]))}
                  onClear={() => {
                    clear();
                    first.current?.focus();
                  }}
                />
              }
            />
            <TextField
              readOnly={busy}
              label={t('setup.email.from')}
              hint={t('setup.email.fromHint')}
              value={from}
              autoComplete="off"
              spellCheck={false}
              maxLength={EMAIL_MAX}
              invalid={field === 'from'}
              onChange={(event) => {
                connection.change({ from: event.target.value });
              }}
            />
            <label className="flex items-start gap-3">
              <Checkbox
                disabled={busy}
                checked={allowPlaintext}
                onChange={(event) => {
                  begun.change({ allowPlaintext: event.target.checked });
                }}
              />
              <span className="flex flex-col">
                <span className="text-label text-ink">{t('setup.email.plaintext')}</span>
                <span className="text-caption text-ink-muted">
                  {t('setup.email.plaintextHint')}
                </span>
              </span>
            </label>
            <p className="text-body text-ink">
              {t('settings.server.email.testNote', { email: view.adminEmail })}
            </p>
          </ConnectionForm>
        </Inset>
      ) : (
        <Inset className="flex-row flex-wrap items-center gap-2">
          <Button
            variant={smtp === null ? 'primary' : 'secondary'}
            disabled={busy}
            onClick={connection.start}
          >
            {smtp === null
              ? t('settings.server.email.connect')
              : t('settings.server.email.replace')}
          </Button>
          {smtp !== null && (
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
        channel="smtp"
        view={view}
        open={asking}
        onOpenChange={setAsking}
        title={t('settings.server.email.disconnectTitle')}
        body={t('settings.server.email.disconnectBody')}
        done={() => {
          setPasted(null);
          connection.disconnected(t('settings.server.email.disconnected'));
        }}
      />
    </SettingsCard>
  );
};
