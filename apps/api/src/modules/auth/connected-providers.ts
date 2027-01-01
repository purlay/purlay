/** The ways in that this server's settings connect, as the rule about an account's own ones asks them (`ways-in.ts`). */
import type { AuthSettings } from './better-auth';
import { accountKeyOf } from './oidc';
import { passkeyPartyOf } from './passkey-party';
import type { ConnectedProviders } from './ways-in';

export const connectedProviders = (
  { github, google, oidc }: AuthSettings,
  appUrl: string,
): ConnectedProviders => ({
  passkeyHost: passkeyPartyOf(appUrl)?.host ?? null,
  google: google !== undefined,
  singleSignOn: oidc !== undefined,
  takes: ({ provider, accountId }): boolean => {
    if (provider === 'github') return github !== undefined;
    if (provider === 'google') return google !== undefined;
    return oidc !== undefined && accountId.startsWith(accountKeyOf(oidc.issuer, ''));
  },
});
