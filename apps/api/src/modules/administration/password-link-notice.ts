/**
 * That an administrator's link chose the password of an account there was (D-503 §12), as its person is told it: by a notice
 * until they dismiss it, and with their ways in for as long as that password is the account's, dismissed or not. Whoever used
 * the link can dismiss the notice, so a dismissal takes nothing else away.
 *
 * - **The notice** stands while the last use (`users.password_link_used_at`) is not the one dismissed
 *   (`password_link_seen_at`). The two are compared and never ordered: each use is written by the clock of the node that
 *   served it, and a later one can say an earlier time.
 * - **What stays** goes by the credential: a link writes it at the instant of its use, and every other way of choosing a
 *   password writes another, so nothing has to tell this file that the password changed.
 * - **The names** and the uses before are the trail's, whose row of a use has the maker of its link as the actor. A trail that
 *   says nothing takes the names away and never the fact.
 *
 * Somebody who made their own account by a link is told nothing: that use writes neither column (`password-link-use.ts`).
 */
import type { Executor } from '@purlay/db';
import type {
  DismissPasswordLinkNoticeRequest,
  PasswordByLink,
  PasswordLinkNotice,
} from '@purlay/types';
import type { PasswordResets } from '../auth/better-auth';
import { mayResetByMail } from '../auth/password-reset';

/** How many uses before the last the notice names; the trail has them all. */
export const PASSWORD_LINK_EARLIER_USES_MAX = 3;

/** The account's last uses, the latest first, each with who made its link. */
const lastUses = async (
  executor: Executor,
  userId: string,
): Promise<PasswordLinkNotice['earlier']> => {
  const rows = await executor
    .selectFrom('server_audit_log as used')
    .leftJoin('users as maker', (join) =>
      join.onRef('maker.id', '=', 'used.actor_user_id').on('maker.deleted_at', 'is', null),
    )
    .select(['used.created_at', 'maker.display_name'])
    .where('used.target_user_id', '=', userId)
    .where('used.action', '=', 'account.password_set_by_link')
    .orderBy('used.id', 'desc')
    .limit(1 + PASSWORD_LINK_EARLIER_USES_MAX)
    .execute();
  return rows.map((row) => ({ usedAt: row.created_at.toISOString(), madeBy: row.display_name }));
};

/** What the person is still to be told, or nothing. */
export const passwordLinkNoticeOf = async (
  executor: Executor,
  userId: string,
  resets: PasswordResets | undefined,
): Promise<PasswordLinkNotice | undefined> => {
  const person = await executor
    .selectFrom('users')
    .select(['password_link_used_at', 'password_link_seen_at'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();
  const usedAt = person.password_link_used_at?.toISOString();
  if (usedAt === undefined || person.password_link_seen_at?.toISOString() === usedAt)
    return undefined;
  const uses = await lastUses(executor, userId);
  return {
    usedAt,
    madeBy: uses.find((use) => use.usedAt === usedAt)?.madeBy ?? null,
    resetByMail: await mayResetByMail(executor, userId, resets),
    earlier: uses.filter((use) => use.usedAt !== usedAt).slice(0, PASSWORD_LINK_EARLIER_USES_MAX),
  };
};

/** The link that chose the password the account has now, or nothing where the person chose it. */
export const passwordByLinkOf = async (
  executor: Executor,
  userId: string,
  resets: PasswordResets | undefined,
): Promise<PasswordByLink | undefined> => {
  const chosen = await executor
    .selectFrom('users')
    .innerJoin('accounts', (join) =>
      join
        .onRef('accounts.user_id', '=', 'users.id')
        .on('accounts.provider_id', '=', 'credential')
        .onRef('accounts.updated_at', '=', 'users.password_link_used_at'),
    )
    .select('accounts.updated_at')
    .where('users.id', '=', userId)
    .executeTakeFirst();
  if (chosen === undefined) return undefined;
  const usedAt = chosen.updated_at.toISOString();
  const uses = await lastUses(executor, userId);
  return {
    usedAt,
    madeBy: uses.find((use) => use.usedAt === usedAt)?.madeBy ?? null,
    resetByMail: await mayResetByMail(executor, userId, resets),
  };
};

/**
 * The person has read the notice of that use. Another one still stands, and a repeat changes nothing.
 *
 * It takes the person's row alone (5 in `auth/person-locks.ts`), in a statement of its own: beside an erasure or a new
 * password it waits with nothing in its hand, and then finds the use it names, or none.
 */
export const dismissPasswordLinkNotice = async (
  executor: Executor,
  userId: string,
  { usedAt }: DismissPasswordLinkNoticeRequest,
): Promise<void> => {
  const use = new Date(usedAt);
  await executor
    .updateTable('users')
    .set({ password_link_seen_at: use })
    .where('id', '=', userId)
    .where('password_link_used_at', '=', use)
    .execute();
};
