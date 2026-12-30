/**
 * The server's sign-in policy (D-239), as its administrator set it, and who it holds back until they turn on two-step
 * verification. A request asks about one person (`owesTwoFactor` of the instance), the sweep of the open sockets about
 * all of theirs in the query it already makes (`realtime/liveness.ts`): both by the one condition here.
 */
import { sql, type RawBuilder } from '@purlay/db';

/**
 * Whether an account that signs in with a password must turn on two-step verification before anything else answers it,
 * and whether a password signs in at all.
 */
export interface SignInPolicy {
  readonly requireTwoFactor: boolean;
  readonly passwordSignIn: boolean;
}

/** Neither rule on: what every server was before D-239, and what a test's instance is unless it says. */
export const NO_SIGN_IN_POLICY: SignInPolicy = { requireTwoFactor: false, passwordSignIn: true };

/** The requirement in force: on, and a password a way in for it to protect. */
export const requiresTwoFactor = (policy: SignInPolicy): boolean =>
  policy.requireTwoFactor && policy.passwordSignIn;

/**
 * The condition under which a person is held back: the requirement is in force, their account has a password, and its
 * second step is off. `person` is the id, as a value or as a column of the query it stands in; `false`, and nothing
 * read, where the policy asks nothing.
 */
export const twoFactorOwed = (
  policy: SignInPolicy,
  person: RawBuilder<string>,
): RawBuilder<boolean> =>
  requiresTwoFactor(policy)
    ? sql<boolean>`exists (
        select 1 from users owing
        join accounts on accounts.user_id = owing.id
        where owing.id = ${person}
          and not owing.two_factor_enabled
          and accounts.provider_id = 'credential'
          and accounts.password is not null
      )`
    : sql<boolean>`false`;
