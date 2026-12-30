/**
 * What a form that connects this server or a company to another service keeps of what was typed in it and left (D-520, rule 12).
 *
 * Such a form is filled by pasting, and a whole address with a password in it goes into the wrong field as easily as into the
 * right one. So the form says of **every** field what it is, and what may be kept is asked of the value here, in one place: a new
 * field does not compile until it is named, and one that holds anything else than what it is for is not kept but asked for again.
 */
import { begunForm, type BegunForm } from '../../data/use-begun-form';
import { isMailHost } from './smtp-fields';

/**
 * - `text`: a name or an id. `address`: a web address. `host` and `port`: of a mail server.
 * - `choice`: ticked or picked, never typed.
 * - `secret`: a password, a key, a token, and a user name or an address that may be one or hold one. Never kept.
 */
export type ConnectionFieldKind = 'text' | 'address' | 'host' | 'port' | 'choice' | 'secret';

const MAY_KEEP: Readonly<Record<ConnectionFieldKind, (value: string) => boolean>> = {
  // An address, or a user and a password without the rest of one.
  text: (value) => !/:\/\/|:\S*@/.test(value),
  // No user, no password, no token in a query; an issuer has none of them.
  address: (value) => !/[@?#]/.test(value),
  host: (value) => isMailHost(value.trim()),
  port: (value) => /^\d{1,5}$/.test(value),
  choice: () => true,
  secret: () => false,
};

export const connectionForm = <Fields extends object>(
  kinds: Readonly<Record<keyof Fields & string, ConnectionFieldKind>>,
): BegunForm<Fields> =>
  begunForm<Fields>(
    Object.keys(kinds) as (keyof Fields & string)[],
    {},
    (name, value) => typeof value !== 'string' || value === '' || MAY_KEEP[kinds[name]](value),
  );
