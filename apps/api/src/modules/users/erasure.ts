/**
 * Erasing an account (D-27 §2, D-139 §5–§6, I-11): the person's own act, in one transaction.
 *
 * - **What is theirs goes.** The `users` columns that say who they are — the address to an
 *   unroutable placeholder, the name to `deleted-user-…`, the GitHub id and the profile cleared — every
 *   session revoked with its address and agent, the devices push reaches, the sign-in links waiting
 *   for the old address, what they saved and what they were told, and the exports of their own data they
 *   asked for, archives and all (D-241).
 * - **What the team holds stays**, under the anonymised row: their messages, reactions, memberships,
 *   incident roles and the trail. Erasure never cascades (D-9); content erasure is another act.
 * - **Asked for on purpose.** Their username, typed, and a session signed in within the last minutes:
 *   the one thing a forgotten session could do that cannot be undone.
 * - **A workspace keeps an owner who can sign in** (I-2). Each workspace they are in is locked in id order first, so
 *   two owners erasing at once cannot each count the other; the last owner who can sign in of a workspace
 *   with another live member is refused until they hand it over (`workspaces/owners.ts`).
 *
 * After the commit the caller ends their sockets and tells each workspace (the ingress), as signing out
 * everywhere does (D-11), and runs what the hooks asked to be done once the rows are gone: a call to a provider
 * that must not hold the transaction open, and whose failure must not undo the erasure (`AfterErasure`).
 */
import { sql, type Database, type SelectQueryBuilder, type Transaction } from '@purlay/db';
import {
  ERASED_USERNAME_PREFIX,
  ERASURE_SIGN_IN_MINUTES,
  OWN_EMAIL_DOMAIN,
  type UserRole,
} from '@purlay/types';
import type { Clock } from '../../platform/clock';
import type { CredentialCipher } from '../../platform/crypto';
import { AppError } from '../../platform/errors';
import type { GitHubAppApi } from '../../platform/github-app-api';
import type { Logger } from '../../platform/logging';
import type { GitHubAppSettings } from '../setup/settings';
import { recordAudit } from '../audit/audit';
import { availableUsername } from '../auth/identity';
import { endPersonalExports } from '../export/personal-requests';
import { inviterMailKey } from '../workspaces/invitation-mail';
import type { SignInServer } from '../auth/ways-in';
import { losesItsLastOwner } from '../workspaces/owners';
import { addressCounterKey } from '../auth/magic-link';
import { resetAddressCounterKey } from '../auth/password-reset';
import { passportAddressDigest } from '../workspaces/invitation-passport';
import { addressAttemptsPrefix } from '../auth/password-attempts';
import { holdSessionsWith, holdWorkspacesAlone } from '../auth/person-locks';
import { forgetSignInLetters } from '../auth/chosen-password';
import { revokeAllSessions } from '../auth/sessions';
import { requireRecentSignIn } from '../auth/recent-sign-in';
import { serializeServerAdministrators } from '../auth/server-administrator';
import {
  forgetAdministratorLinks,
  forgetLinksMadeBy,
  linksForAddressKey,
  linksMadeByKey,
} from '../auth/chosen-password';
import { firstPasswordKey, firstPasswordLetterKey } from '../auth/first-password';
import { forgetPasskeys } from '../auth/held-passkeys';
import { emailChangesOfKey, emailChangesToKey } from './email-change';
import { secondStepAttemptsKey } from '../auth/second-step-code';
import { eraseDirectoryUser } from '../workspaces/directory/erasure';
import { forgetGitHubConnectionOf } from '../github/erasure';
import type { Hooks } from '../../platform/hooks';
import { PUSH_PERSON_LOCK } from '../../platform/push-policy';

/** What the ingress tells after the commit: whose sockets end, and which workspaces read again. */
export interface Erased {
  /** Whose sockets end: every one the person has, whatever session it holds. */
  readonly userId: string;
  readonly workspaces: readonly { readonly id: string; readonly memberIds: readonly string[] }[];
  /** What the hooks asked to be done after the commit, in the order they asked. */
  readonly afterCommit: readonly AfterErasure[];
}

/** What the process holds for a task that reaches beyond the database once the erasure is committed. */
export interface ErasureServices {
  readonly log: Logger;
  readonly cipher: CredentialCipher;
  /** The GitHub App as the settings hold it now (`undefined`: none), and GitHub as the App speaks to it. */
  readonly githubApp: { readonly app: GitHubAppSettings | undefined; readonly api: GitHubAppApi };
}

/**
 * Done after the erasure commits, best effort: it must catch its own failures and say them (it is not retried, and a
 * throw is only logged by the caller). The erasure is never undone by it, nor held open while it runs.
 */
type AfterErasure = (services: ErasureServices) => Promise<void>;

const invalid = (field: string, says: string): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message: 'The request did not match the contract.',
    details: { fields: { [field]: says } },
  });

/** What runs inside the transaction of an erased account, for each module that keeps something of a person. */
export type UserErased = Hooks<[Transaction, string, (task: AfterErasure) => void]>;

/** What the person did, and what was done for them, as counted for a limit: gone with them. */
const forgetActCounters = async (
  executor: Transaction,
  person: { readonly id: string; readonly email: string },
): Promise<void> => {
  // How many invitation letters the person sent today: kept under their id.
  await executor.deleteFrom('rate_limits').where('key', '=', inviterMailKey(person.id)).execute();
  // And how many times a first password was tried for the account (D-481) and a letter asked for before one (D-540), under their id the same way.
  await executor
    .deleteFrom('rate_limits')
    .where('key', 'in', [firstPasswordKey(person.id), firstPasswordLetterKey(person.id)])
    .execute();
  // And the links to choose a password made for the address, and those the person made as an administrator (D-503).
  await executor
    .deleteFrom('rate_limits')
    .where('key', 'in', [await linksForAddressKey(person.email), linksMadeByKey(person.id)])
    .execute();
  // And the changes of address the person asked for, and the letters their address was sent by others' (D-565).
  await executor
    .deleteFrom('rate_limits')
    .where('key', 'in', [emailChangesOfKey(person.id), await emailChangesToKey(person.email)])
    .execute();
  // And the codes of the second step counted on the person's open sessions (D-504), under their id as well.
  await executor
    .deleteFrom('rate_limits')
    .where('key', '=', secondStepAttemptsKey(person.id))
    .execute();
};

/**
 * The rest of the person's one-time rows: a password reset's `value` is the user's id, and so is a second step's
 * challenge, whose proof names them in its JSON. An outside identity that waits for the second step (D-506) goes by its
 * person and by the address its provider vouched for, and an administrator's link to choose a password by both (D-503); one the person
 * made for somebody else names them too. With the person's row held: a code and a reset hold it before they
 * come to these.
 */
const forgetOneTimeRows = async (
  executor: Transaction,
  person: { readonly id: string; readonly email: string },
): Promise<void> => {
  await sql`delete from verifications
    where value = ${person.id}
       or case when identifier like 'native-primary-2fa:%' and pg_input_is_valid(value, 'jsonb')
               then (value::jsonb) ->> 'userId' = ${person.id} or lower((value::jsonb) #>> '{link,address}') = ${person.email} end`.execute(
    executor,
  );
  // The address they asked to have instead (D-565); it ends with their sessions too.
  await executor.deleteFrom('email_changes').where('user_id', '=', person.id).execute();
  await forgetAdministratorLinks(executor, person);
  await forgetLinksMadeBy(executor, person.id);
};

interface Membership {
  readonly id: string;
  readonly deleted_at: Date | null;
  readonly role: UserRole;
}

/** How often the locks are taken again for a workspace the person came into meanwhile, before the erasure is given up. */
const HOLDING_ATTEMPTS_MAX = 5;

/**
 * The workspaces that know the person: those they are in, and those they were in or a company's directory named them to,
 * which can let them in again and whose rows of theirs an erasure ends as well.
 */
const workspacesThatKnow = (
  executor: Transaction,
  userId: string,
): SelectQueryBuilder<Database, 'workspaces', { id: string }> =>
  executor
    .selectFrom('workspaces')
    .select('workspaces.id')
    .where('workspaces.id', 'in', (query) =>
      query
        .selectFrom('workspace_members')
        .select('workspace_id')
        .where('user_id', '=', userId)
        .union(
          query
            .selectFrom('workspace_admission_controls')
            .select('workspace_id')
            .where('user_id', '=', userId),
        )
        .union(
          query
            .selectFrom('workspace_directory_identity_links')
            .select('workspace_id')
            .where('user_id', '=', userId),
        ),
    )
    .orderBy('workspaces.id');

/**
 * Locks the workspaces that know the person by id and then their account, as `auth/person-locks.ts` orders them, and answers
 * their memberships as they are under the locks: read in a statement of their own, since the one that waited for a lock read
 * them as they were before it waited. With the account's row held no other workspace can come to know them. One that did
 * while the locks were waited for is not held: the locks are let go and taken again with it, never one more out of order.
 * Nothing for an account that is erased already.
 */
const holdWorkspacesAndPerson = async (
  executor: Transaction,
  userId: string,
): Promise<readonly Membership[] | undefined> => {
  await sql`savepoint before_the_workspaces`.execute(executor);
  for (let attempt = 0; attempt < HOLDING_ATTEMPTS_MAX; attempt += 1) {
    const heldIds = (await workspacesThatKnow(executor, userId).execute()).map(({ id }) => id);
    await holdWorkspacesAlone(executor, heldIds);
    const person = await executor
      .selectFrom('users')
      .select('id')
      .where('id', '=', userId)
      .where('deleted_at', 'is', null)
      .forUpdate()
      .executeTakeFirst();
    if (person === undefined) return undefined;
    const known = await workspacesThatKnow(executor, userId).execute();
    if (known.every((workspace) => heldIds.includes(workspace.id)))
      return await executor
        .selectFrom('workspace_members')
        .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
        .select(['workspaces.id', 'workspaces.deleted_at', 'workspace_members.role'])
        .where('workspace_members.user_id', '=', userId)
        .orderBy('workspaces.id')
        .execute();
    await sql`rollback to savepoint before_the_workspaces`.execute(executor);
  }
  // Nothing is changed, and it may be asked again.
  throw new AppError({
    code: 'DATABASE_UNAVAILABLE',
    message: 'The workspaces of this account keep changing. Try again shortly.',
  });
};

/**
 * The workspaces the person's going leaves with nobody live in them. Refused where it leaves other people without an owner
 * (I-2, D-139 §6). The caller holds the workspaces' rows.
 */
const leftWithNobody = async (
  executor: Transaction,
  server: SignInServer,
  userId: string,
  memberships: readonly Membership[],
): Promise<readonly string[]> => {
  const blocking: string[] = [];
  const unowned: string[] = [];
  for (const membership of memberships) {
    // One whose deletion was asked for needs no owner: it is closed to everybody, and its clean-up asks nobody.
    if (membership.role !== 'owner' || membership.deleted_at !== null) continue;
    if (!(await losesItsLastOwner(executor, server, membership.id, { leaving: [userId] })))
      continue;
    const others = await executor
      .selectFrom('workspace_members')
      .innerJoin('users', 'users.id', 'workspace_members.user_id')
      .select(sql<string>`count(*)`.as('members'))
      .where('workspace_members.workspace_id', '=', membership.id)
      .where('workspace_members.user_id', '<>', userId)
      .where('users.deleted_at', 'is', null)
      .executeTakeFirstOrThrow();
    if (Number(others.members) > 0) blocking.push(membership.id);
    else unowned.push(membership.id);
  }
  if (blocking.length > 0) {
    throw new AppError({
      code: 'LAST_OWNER',
      message:
        'You are the last owner who can sign in of a workspace with other people in it: make somebody else an owner, remove the others, or delete the workspace.',
      details: { workspaceIds: blocking },
    });
  }
  return unowned;
};

/** What the account was told by mail or on the page, and when its letters signed it in, as a new account has it. */
const NOTICES_FORGOTTEN = {
  admission_decided_at: null,
  // When a letter to the address last signed them in (D-562); the other ways go with their rows of `accounts`.
  email_sign_in_at: null,
  // Nothing is mailed to an erased account, and its address is gone (D-240).
  missed_mail_since: null,
  // When a link last gave the account a password, and when its person was told (D-503).
  password_link_used_at: null,
  password_link_seen_at: null,
  // An administrator's own letters that accounts wait, and when the last one went (D-559).
  waiting_letters: true,
  waiting_letter_at: null,
  waiting_told_until: null,
} as const;

/** What goes before the person's row is held, in the order of `auth/person-locks.ts`: what could still open a session, and the counters. */
const forgetWaysInAndCounters = async (
  executor: Transaction,
  person: { readonly id: string; readonly email: string },
): Promise<void> => {
  await forgetSignInLetters(executor, person.id);
  // And how many links the address was sent this hour, from whichever clients: kept under its digest.
  await executor
    .deleteFrom('rate_limits')
    .where('key', 'like', `${await addressCounterKey(person.email)}%`)
    .execute();
  // And how many password-reset letters it was sent this hour (D-363), under its digest the same way.
  await executor
    .deleteFrom('rate_limits')
    .where('key', 'like', `${await resetAddressCounterKey(person.email)}%`)
    .execute();
  // And the passports an invitation made for the address (D-179 §5), kept by its digest: read here, before
  // the tombstone replaces the address, or nothing could find them.
  const passportDigest = await passportAddressDigest(person.email);
  if (passportDigest !== undefined) {
    await executor
      .deleteFrom('invitation_passports')
      .where('address_digest', '=', passportDigest)
      .execute();
  }
  // And the codes that handed the person's session to the native application (D-191): by their id, since the
  // tombstone keeps the row. Digests, long since spent or expired, but theirs.
  await executor.deleteFrom('native_authorizations').where('user_id', '=', person.id).execute();
  // And the wrong passwords counted for the address, from whichever clients: kept under its digest.
  await executor
    .deleteFrom('rate_limits')
    .where('key', 'like', `${await addressAttemptsPrefix(person.email)}%`)
    .execute();
  await forgetActCounters(executor, person);
};

export const eraseAccount = async (
  executor: Transaction,
  clock: Clock,
  caller: { readonly userId: string; readonly sessionId: string },
  confirm: string,
  userErased: UserErased,
  server: SignInServer,
): Promise<Erased> => {
  // The same authority lock as a grant/demotion, before a session/workspace/user lock (D-278).
  await serializeServerAdministrators(executor);
  const now = clock.now();
  const administrator = await executor
    .selectFrom('users')
    .select('is_server_admin')
    .where('id', '=', caller.userId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  if (administrator?.is_server_admin === true) {
    const successor = await executor
      .selectFrom('users')
      .select('id')
      .where('id', '!=', caller.userId)
      .where('deleted_at', 'is', null)
      .where('suspended_at', 'is', null)
      .where('is_server_admin', '=', true)
      .limit(1)
      .executeTakeFirst();
    if (successor === undefined)
      throw new AppError({
        code: 'FORBIDDEN',
        message: 'Hand server administration to another active account before erasing yours.',
        details: { reason: 'last-administrator' },
      });
  }
  // Read first, locking nothing: the checks refuse before anything is held.
  const person = await executor
    .selectFrom('users')
    .select(['id', 'username', 'email', 'email_verified'])
    .where('id', '=', caller.userId)
    .where('deleted_at', 'is', null)
    .executeTakeFirst();
  // A session resolves only for a live account, so this is a second request racing the first: done.
  if (person === undefined) return { userId: caller.userId, workspaces: [], afterCommit: [] };
  if (confirm !== person.username) throw invalid('confirm', 'is not your username');
  // Locks from here on in the order every other writer takes them (`auth/person-locks.ts`), so none can close a cycle
  // with this: a send holds its session, then the person's row; a role change its workspace, then its actor.
  // The sessions are held now and ended last: a trail row naming a session already deleted would be
  // refused by its key. Deleting them nulls that `session_id` in this same transaction (D-116 as
  // amended by D-179), so the trail of an erasure keeps who acted, not the session.
  const { rest: memberships } = await holdSessionsWith(executor, person.id, async () => {
    // The session as it is now — live, and signed in recently enough (D-139 §5).
    await requireRecentSignIn(
      executor,
      caller,
      now,
      ERASURE_SIGN_IN_MINUTES,
      'Sign in again to erase your account: this session is not recent enough.',
    );
    await forgetWaysInAndCounters(executor, person);
    return await holdWorkspacesAndPerson(executor, person.id);
  });
  if (memberships === undefined) return { userId: person.id, workspaces: [], afterCommit: [] };
  await forgetOneTimeRows(executor, person);
  // Capture owns the workspace before this lock; claims try it and provider answers wait before
  // locking a subscription. No provider I/O holds this lock.
  // Take it before any queue/subscription erasure so their cascades share one recipient order.
  await sql`select pg_advisory_xact_lock(hashtextextended(${person.id}, ${PUSH_PERSON_LOCK}))`.execute(
    executor,
  );

  const unowned = await leftWithNobody(executor, server, caller.userId, memberships);
  // A workspace left with nobody live in it: its open links stop opening, or anyone holding one would
  // join a workspace nobody can ever own again (I-2).
  if (unowned.length > 0) {
    await executor
      .updateTable('workspace_invitations')
      .set({ revoked_at: now })
      .where('workspace_id', 'in', unowned)
      .where('revoked_at', 'is', null)
      .execute();
  }

  // Before the address is tombstoned: received invitations are personal data, including unclaimed ones.
  await executor
    .deleteFrom('workspace_invitation_recipients')
    .where((eb) =>
      eb.or([
        ...(person.email_verified ? [eb('email', '=', person.email.trim().toLowerCase())] : []),
        eb('applicant_user_id', '=', person.id),
      ]),
    )
    .execute();
  const placeholder = await availableUsername(
    executor,
    `${ERASED_USERNAME_PREFIX}${person.id.replace(/-/g, '').slice(0, 8)}`,
    person.id,
  );
  await executor
    .updateTable('users')
    .set({
      deleted_at: now,
      // One of the server's own, made now: it names nobody.
      email: `erased-${crypto.randomUUID()}@${OWN_EMAIL_DOMAIN}`,
      username: placeholder,
      display_name: placeholder,
      avatar_url: null,
      title: null,
      time_zone: null,
      status_text: null,
      status_emoji: null,
      status_until: null,
      github_id: null,
      github_login: null,
      github_connected_at: null,
      // Marks of the account that was: the verified mark says an address was proved, and the flag grants
      // server authority, which must not outlive the person (D-139 §5, D-179).
      email_verified: false,
      is_server_admin: false,
      admission_state: 'approved',
      admission_requires_verified_email: false,
      two_factor_enabled: false,
      ...NOTICES_FORGOTTEN,
      updated_at: now,
    })
    .where('id', '=', person.id)
    .execute();

  await executor.deleteFrom('push_intents').where('user_id', '=', person.id).execute();
  await executor.deleteFrom('push_notice_budgets').where('user_id', '=', person.id).execute();
  await executor.deleteFrom('push_subscriptions').where('user_id', '=', person.id).execute();
  // Native membership tombstones survive erasure; source identity and derived permissions do not.
  await executor
    .updateTable('workspace_admission_controls')
    .set((eb) => ({
      blocked_at: eb.fn.coalesce('blocked_at', eb.val(now)),
      revision: sql<string>`gen_random_uuid()`,
      updated_at: now,
    }))
    .where('user_id', '=', person.id)
    .execute();
  await executor
    .deleteFrom('workspace_member_capabilities')
    .where('user_id', '=', person.id)
    .execute();
  await executor.deleteFrom('workspace_access_sources').where('user_id', '=', person.id).execute();
  await executor
    .deleteFrom('workspace_directory_identity_links')
    .where('user_id', '=', person.id)
    .execute();
  await eraseDirectoryUser(executor, person.id);
  // What modules told them, in the core's inbox: theirs alone (D-286).
  await executor.deleteFrom('inbox_entries').where('user_id', '=', person.id).execute();
  // What the modules keep for a person — chat's saved searches and messages, followed threads, inbox and
  // missed-mail letters — forgotten by the hooks, here, in this transaction (D-250).
  const afterCommit: AfterErasure[] = [];
  const later = (task: AfterErasure): void => {
    afterCommit.push(task);
  };
  // What the GitHub App holds of them (D-246, D-461): after the `users` row took its placeholder name, which a
  // personal installation's login is replaced with, and revoked at GitHub once this has committed.
  await forgetGitHubConnectionOf(executor, person.id, later);
  await userErased.run(executor, person.id, later);
  // A copy of their own data they asked for (D-241): no longer downloadable, its archive swept.
  await endPersonalExports(executor, clock, person.id);
  // Native membership remains anonymised; its external identity must not remain recoverable.
  await executor
    .deleteFrom('workspace_identity_bindings')
    .where('user_id', '=', person.id)
    .execute();
  // Membership survives anonymisation; its scoped authenticator and offline recovery credentials do not.
  await executor
    .deleteFrom('workspace_mfa_recovery_codes')
    .where('user_id', '=', person.id)
    .execute();
  await executor.deleteFrom('workspace_mfa_factors').where('user_id', '=', person.id).execute();
  // A provider's account id is who they are on GitHub, and a credential account holds a password's hash;
  // left behind, the pair would also hand a returning GitHub sign-in the erased account (D-38, D-179).
  await executor.deleteFrom('accounts').where('user_id', '=', person.id).execute();
  // And the second step's sealed key and backup codes (D-236): a credential, with the password it guarded.
  await executor.deleteFrom('two_factors').where('user_id', '=', person.id).execute();
  // And their passkeys, with the addition that waits (D-566): the soft deletion fires no cascade.
  await forgetPasskeys(executor, person.id);
  // A link that would verify the address they had as the setup's administrator (D-179 §4.3): the row
  // outlives a soft deletion, which its key's cascade does not see.
  await executor.deleteFrom('admin_email_verification').where('user_id', '=', person.id).execute();

  const workspaces: { id: string; memberIds: string[] }[] = [];
  for (const membership of memberships) {
    await recordAudit(executor, clock, {
      workspaceId: membership.id,
      actorUserId: person.id,
      action: 'account.erased',
      targetType: 'user',
      targetId: person.id,
    });
    const members = await executor
      .selectFrom('workspace_members')
      .select('user_id')
      .where('workspace_id', '=', membership.id)
      .where('user_id', '<>', person.id)
      .execute();
    workspaces.push({ id: membership.id, memberIds: members.map((member) => member.user_id) });
  }
  // Every session of the person ends, the one that asked included, and takes its address, browser and
  // devices with its row (D-139 §5, 0024).
  await revokeAllSessions(executor, person.id);
  return { userId: person.id, workspaces, afterCommit };
};
