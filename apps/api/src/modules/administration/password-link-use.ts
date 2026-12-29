/**
 * An administrator's link to choose a password, opened and used by whoever holds it (D-503): shown without spending it,
 * then spent once with the password chosen.
 *
 * - **One refusal**, `PASSWORD_LINK_NOT_FOUND`, for a link never made, used, replaced, withdrawn or expired, and for one
 *   whose maker or whose account is not what it was (`password-link-rules.ts`).
 * - **One transaction**, in the order of `auth/person-locks.ts`: the administrators' lock, so a maker who loses the role and
 *   an account that is suspended, erased or made an administrator are each before it or after it; the sessions, the native
 *   codes, the account, then the one-time rows.
 * - **It signs nobody in and leaves the second step on**: whoever only holds the link is asked for the code.
 */
import { hashPassword } from 'better-auth/crypto';
import type { Executor } from '@purlay/db';
import type { PasswordLinkConsume, PasswordLinkPreview } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { Logger } from '../../platform/logging';
import { atomicallyOn } from '../../platform/transactions';
import { recordServerAudit } from '../audit/server-audit';
import { forgetWaitingSteps } from '../auth/authentication-evidence';
import {
  ADMINISTRATOR_LINK_PREFIX,
  countedTry,
  forgetAdministratorLinks,
  requireAllowedPassword,
  storedUnder,
  writePassword,
} from '../auth/chosen-password';
import { endSessionsOf, holdSessionsOf } from '../auth/person-locks';
import { TOKEN_PREFIX } from '../auth/password-reset';
import { serializeServerAdministrators } from './changes';
import { passwordChosenLetter } from './password-link-letters';
import { openAmong, type OpenLink } from './password-link-rules';
import type { PasswordLinkDependencies } from './password-links';

export interface PasswordLinkUseDependencies extends PasswordLinkDependencies {
  readonly log: Logger;
  /** Tells the open pages of sessions that ended, once that is committed (D-85); with or without mail. */
  readonly sessionsEnded: (sessionIds: readonly string[]) => Promise<void>;
}

const notFound = (): AppError =>
  new AppError({
    code: 'PASSWORD_LINK_NOT_FOUND',
    message: 'That link does not open any more. Ask for a new one.',
  });

/** What the token opens now, or the one refusal; nothing is spent. */
const opened = async (
  executor: Executor,
  clock: Clock,
  passwordsOn: boolean,
  identifier: string,
): Promise<OpenLink> => {
  const rows = await executor
    .selectFrom('verifications')
    .select(['id', 'value', 'expires_at'])
    .where('identifier', '=', identifier)
    .where('expires_at', '>', clock.now())
    .execute();
  const [link] = await openAmong(executor, passwordsOn, rows);
  if (link === undefined) throw notFound();
  return link;
};

export const previewPasswordLink = async (
  dependencies: PasswordLinkUseDependencies,
  token: string,
  client: string,
): Promise<PasswordLinkPreview> => {
  const { database, clock, passwordsOn } = dependencies;
  await countedTry(dependencies, client);
  const identifier = await storedUnder(ADMINISTRATOR_LINK_PREFIX, token);
  const { account } = await opened(database, clock, passwordsOn, identifier);
  return { email: account.email, name: account.name, account: 'existing' };
};

export const consumePasswordLink = async (
  dependencies: PasswordLinkUseDependencies,
  input: PasswordLinkConsume,
  client: string,
): Promise<void> => {
  const { database, clock, passwordsOn, appUrl, outbox, sessionsEnded } = dependencies;
  await countedTry(dependencies, client);
  const identifier = await storedUnder(ADMINISTRATOR_LINK_PREFIX, input.token);
  const { account: holder } = await opened(database, clock, passwordsOn, identifier);
  // Before the link is touched: a password the policy refuses costs the person nothing.
  requireAllowedPassword(input.password, holder);
  const hash = await hashPassword(input.password);
  const { ended, proven } = await atomicallyOn(database)(async (transaction) => {
    await serializeServerAdministrators(transaction);
    await holdSessionsOf(transaction, holder.id);
    // A code handed to the native application is a session not made yet.
    await transaction
      .deleteFrom('native_authorizations')
      .where('user_id', '=', holder.id)
      .execute();
    await transaction
      .selectFrom('users')
      .select('id')
      .where('id', '=', holder.id)
      .forUpdate()
      .execute();
    // Everything again, now that nothing of it can change.
    const { account, kept } = await opened(transaction, clock, passwordsOn, identifier);
    const now = clock.now();
    await forgetAdministratorLinks(transaction, account);
    // A reset that waits, then every sign-in that waits for its code: found by how their identifiers begin, which the
    // index answers. The mark that a provider was removed from the account stays (`auth/removed-identity.ts`).
    await transaction
      .deleteFrom('verifications')
      .where('identifier', 'like', `${TOKEN_PREFIX}%`)
      .where('value', '=', account.id)
      .execute();
    await forgetWaitingSteps(transaction, account.id);
    await writePassword(transaction, clock, account.id, hash);
    const emailVerified = account.emailVerified || kept.delivery === 'mailed';
    await transaction
      .updateTable('users')
      .set({ email_verified: emailVerified, password_link_used_at: now, updated_at: now })
      .where('id', '=', account.id)
      .execute();
    const sessions = await endSessionsOf(transaction, account.id);
    await recordServerAudit(transaction, clock, {
      actorUserId: account.id,
      action: 'account.password_set_by_link',
      targetUserId: account.id,
    });
    return { ended: sessions, proven: emailVerified };
  });
  await sessionsEnded(ended);
  // Never to an address nobody has proved is the person's.
  if (proven)
    outbox?.post(passwordChosenLetter(holder.email, holder.locale, appUrl), 'password-link');
};
