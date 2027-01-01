/**
 * The relying party of this server's passkeys (#2517, D-566): the host of `APP_URL`, where a browser lets a passkey be used
 * there at all. That is `localhost`, or a name over https; never an IP address.
 */
import { isIP } from 'node:net';

/** Whom a passkey is made for, and the one page its answer may come from. */
export interface PasskeyParty {
  readonly host: string;
  readonly origin: string;
}

/** The party passkeys are made for and taken from; `null` where this server offers none. */
export const passkeyPartyOf = (appUrl: string): PasskeyParty | null => {
  const { hostname, origin, protocol } = new URL(appUrl);
  const party: PasskeyParty = { host: hostname, origin };
  if (hostname === 'localhost') return party;
  // An IPv6 address stands in brackets.
  if (hostname.startsWith('[') || isIP(hostname) !== 0) return null;
  return protocol === 'https:' ? party : null;
};
