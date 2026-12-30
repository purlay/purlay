import { useI18n } from '../../i18n/i18n-provider';
import { Button } from '../../ui/button';
import { Select } from '../../ui/select';
import { TextField } from '../../ui/text-field';
import { MailServerField } from '../setup/parts';

/** Form state, not a second wire contract: the existing SMTP request still carries one URL. */
export interface RelayFields {
  readonly host: string;
  readonly port: string;
  readonly tls: boolean;
  readonly username: string;
  readonly password: string;
}
/** What the fields open with. */
export const NO_RELAY: RelayFields = {
  host: '',
  port: '587',
  tls: false,
  username: '',
  password: '',
};
const addressOf = (host: string, tls: boolean): URL | null => {
  if (host === '' || /[\s/?#@\\]/.test(host)) return null;
  try {
    const address = new URL(`${tls ? 'smtps' : 'smtp'}://${host}`);
    return address.hostname === '' || address.port !== '' ? null : address;
  } catch {
    return null;
  }
};
/** The server of an address, as an answer names it: neither its user nor its password. Empty where it is no address. */
export const serverOf = (smtpUrl: string): string => {
  try {
    const { protocol, host } = new URL(smtpUrl);
    return `${protocol}//${host}`;
  } catch {
    return '';
  }
};
/** Whether it is a host and nothing more: no scheme, no port, no user, no path. */
export const isMailHost = (host: string): boolean => addressOf(host, false) !== null;

export const relayAddress = (fields: RelayFields): string | null => {
  const port = Number(fields.port);
  if (!/^\d{1,5}$/.test(fields.port) || port < 1 || port > 65535) return null;
  const address = addressOf(fields.host.trim(), fields.tls);
  if (address === null) return null;
  address.port = String(port);
  address.username = fields.username;
  address.password = fields.password;
  return address.toString();
};
/** An address in its fields; one that is not read whole (a `/` in its password) leaves nothing in them, or a part of the password would stand as the port. */
const split = (value: string): RelayFields => {
  try {
    const address = new URL(value);
    if (!/^\/?$/.test(address.pathname) || address.search !== '' || address.hash !== '')
      return NO_RELAY;
    return {
      host: address.hostname,
      port: address.port || (address.protocol === 'smtps:' ? '465' : '587'),
      tls: address.protocol === 'smtps:',
      username: decodeURIComponent(address.username),
      password: decodeURIComponent(address.password),
    };
  } catch {
    return NO_RELAY;
  }
};

/** The mail server, in fields of its own or as one address pasted whole: `pasted` is that address, and null in the fields. */
export const SmtpFields = ({
  relay: fields,
  onRelay: change,
  pasted,
  onPasted,
  readOnly,
  invalid,
  first,
  notice,
}: {
  readonly relay: RelayFields;
  readonly onRelay: (patch: Partial<RelayFields>) => void;
  readonly pasted: string | null;
  readonly onPasted: (address: string | null) => void;
  readonly readOnly: boolean;
  readonly invalid: boolean;
  /** The first of the fields, for the focus. */
  readonly first?: React.Ref<HTMLInputElement>;
  /** Under the first of the fields. */
  readonly notice?: React.ReactNode;
}): React.JSX.Element => {
  const { t } = useI18n();
  return (
    <div className="flex flex-col gap-4">
      {pasted !== null ? (
        <>
          <MailServerField
            ref={first}
            value={pasted}
            onChange={onPasted}
            readOnly={readOnly}
            invalid={invalid}
          />
          {notice}
        </>
      ) : (
        <>
          <TextField
            ref={first}
            label={t('admin.smtp.host')}
            hint={t('admin.smtp.hostHint')}
            autoComplete="off"
            spellCheck={false}
            value={fields.host}
            readOnly={readOnly}
            invalid={invalid}
            onChange={(event) => {
              change({ host: event.target.value });
            }}
          />
          {notice}
          <TextField
            label={t('admin.smtp.port')}
            inputMode="numeric"
            value={fields.port}
            readOnly={readOnly}
            onChange={(event) => {
              change({ port: event.target.value });
            }}
          />
          <label className="flex flex-col gap-1 text-label text-ink">
            {t('admin.smtp.security')}
            <Select
              value={fields.tls ? 'tls' : 'starttls'}
              disabled={readOnly}
              onChange={(event) => {
                const tls = event.target.value === 'tls';
                change({ tls, port: tls ? '465' : '587' });
              }}
            >
              <option value="starttls">STARTTLS</option>
              <option value="tls">TLS</option>
            </Select>
          </label>
          <TextField
            label={t('admin.smtp.username')}
            hint={t('admin.smtp.optional')}
            autoComplete="off"
            value={fields.username}
            readOnly={readOnly}
            onChange={(event) => {
              change({ username: event.target.value });
            }}
          />
          <TextField
            label={t('admin.smtp.password')}
            type="password"
            autoComplete="new-password"
            value={fields.password}
            readOnly={readOnly}
            onChange={(event) => {
              change({ password: event.target.value });
            }}
          />
        </>
      )}
      <Button
        variant="ghost"
        disabled={readOnly}
        onClick={() => {
          if (pasted === null) {
            onPasted(relayAddress(fields) ?? '');
            return;
          }
          change(split(pasted));
          onPasted(null);
        }}
      >
        {t(pasted !== null ? 'admin.smtp.fields' : 'admin.smtp.url')}
      </Button>
    </div>
  );
};
