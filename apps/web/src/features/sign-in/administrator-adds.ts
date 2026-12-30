/**
 * Whether an account is made here by the server's administrator alone (D-503): a password signs in, no provider is connected
 * and no mail is sent, so neither an invitation nor a sign-up makes one. A server that does not say whether it resets
 * passwords by mail is older than an administrator's link, and nothing is said of it.
 */
import type { AuthMethods } from '@purlay/types';

export const administratorAdds = (methods: AuthMethods | undefined): boolean =>
  methods?.passwordReset === false &&
  methods.password &&
  !methods.email &&
  !methods.github &&
  !methods.google &&
  methods.oidc === null;
