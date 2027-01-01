/**
 * The relying party of this server's passkeys (#2517, D-566): the host of `APP_URL`, where a browser lets a passkey be used
 * there at all. That is `localhost`, or a name over https; never an IP address.
 */
import { isIP } from 'node:net';

/** The host passkeys are made for and taken from; `null` where this server offers none. */
export const passkeyHostOf = (appUrl: string): string | null => {
  const { hostname, protocol } = new URL(appUrl);
  if (hostname === 'localhost') return hostname;
  // An IPv6 address stands in brackets.
  if (hostname.startsWith('[') || isIP(hostname) !== 0) return null;
  return protocol === 'https:' ? hostname : null;
};
