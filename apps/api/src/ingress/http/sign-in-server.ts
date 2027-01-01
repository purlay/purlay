/** What this server signs people in with, as the rule about the ways in asks it (`modules/auth/ways-in.ts`). */
import type { Auth } from '../../modules/auth/better-auth';
import type { SignInServer } from '../../modules/auth/ways-in';

export const signInServerOf = (auth: Auth): SignInServer => ({
  providers: auth.providers,
  passwordSignIn: auth.signInPolicy.passwordSignIn,
  mails: auth.passwordReset !== undefined,
});
