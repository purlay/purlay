/**
 * A server that signs people in by their passwords and nothing else, for a test that calls a membership change
 * itself: the rule that the last owner stays asks what signs people in (`modules/workspaces/owners.ts`, D-567).
 */
import type { SignInServer } from '../modules/auth/ways-in';

export const PASSWORDS_ONLY: SignInServer = {
  providers: { google: false, singleSignOn: false, takes: () => false, passkeyHost: null },
  passwordSignIn: true,
  mails: false,
};

/** The same, where a dependency asks for it when a change is made. */
export const passwordsOnly = (): SignInServer => PASSWORDS_ONLY;
