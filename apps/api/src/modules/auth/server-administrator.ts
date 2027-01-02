/**
 * The server's administrator: the guard that proves one at the door, and the locks under which an act of theirs is done, first in
 * the order of `person-locks.ts`. What they administer is `administration/`, and `setup/` the server's settings.
 */
import { sql, type Executor, type Transaction } from '@purlay/db';
import { PERSON_HEADER } from '@purlay/types';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { currentRequest, noteSession } from '../../platform/logging';
import { isServerAdmin } from '../../platform/tenancy';
import {
  requireRecentAdministrator,
  type ActAskingRecentSignIn,
} from './administrator-recent-sign-in';
import type { Auth } from './better-auth';
import { holdSessionsWith } from './person-locks';
import { isAsPerson, sessionFromHeaders, twoFactorRequired } from './sessions';

/** Not exported: minted only by `requireServerAdmin`, with Administration → Server (D-179 §4.8). */
const serverAdmin: unique symbol = Symbol('ServerAdminSession');

/**
 * A signed-in server administrator, as the guard of Administration → Server proves one — the other
 * authority the probes take, for trying new settings after setup (D-179 §4.8). `requireServerAdmin`
 * below is the only thing that makes one; an assertion into the type is refused by lint.
 */
export interface ServerAdminSession {
  readonly userId: string;
  /** The session that asks: what an act that needs a recent sign-in weighs (D-517). */
  readonly sessionId: string;
  readonly [serverAdmin]: true;
}

/**
 * The guard of Administration → Server (D-179 §4.8): the request's own live session, whose account is
 * the server's administrator (`users.is_server_admin`) and is not erased. Nothing else decides it — not
 * a field of the request, not a workspace role: an owner of a workspace is not the server's administrator.
 *
 * **Every way of not being one is the one answer, `404 ROUTE_NOT_FOUND`** — signed out, a stale cookie,
 * a member, a workspace's owner, an erased account, a page of somebody else's (D-82): the route is shaped as absent to everybody it is
 * not for, so nobody learns from it that the server has an administration (the setup's own convention,
 * `SETUP_UNAVAILABLE`). Read from the database each time, so an administrator demoted or erased loses
 * the page with their next request, whatever session they hold.
 */
export const requireServerAdmin = async (
  auth: Auth,
  executor: Executor,
  headers: Headers,
): Promise<ServerAdminSession> => {
  const owner = await sessionFromHeaders(auth, headers);
  if (
    owner === undefined ||
    !isAsPerson(owner, headers.get(PERSON_HEADER)) ||
    !(await isServerAdmin(executor, owner))
  ) {
    throw new AppError({ code: 'ROUTE_NOT_FOUND', message: 'No such route.' });
  }
  // The administrator too is held back until their second step is on, where the server requires it (D-239):
  // asked only of the administrator, so everybody else is still the one answer above.
  if (await auth.owesTwoFactor(owner.userId)) throw twoFactorRequired();
  noteSession(owner.sessionId);
  const minted: ServerAdminSession = {
    userId: owner.userId,
    sessionId: owner.sessionId,
    [serverAdmin]: true,
  };
  return minted;
};

/** All authority changes use this lock first, then recheck the actor, before locking a target. */
export const serializeServerAdministrators = async (tx: Transaction): Promise<void> => {
  await sql`select pg_advisory_xact_lock(hashtextextended('purlay.server-administrators', 0))`.execute(
    tx,
  );
};

const noLongerOne = (): AppError =>
  new AppError({ code: 'ROUTE_NOT_FOUND', message: 'No such route.' });

/**
 * The session the trail will name, held: it may be ending at this moment. An act that takes a workspace takes this before it
 * and the administrator's account after it (`person-locks.ts`).
 */
export const holdAdministratorSession = async (tx: Transaction): Promise<void> => {
  await serializeServerAdministrators(tx);
  const sessionId = currentRequest()?.sessionId;
  if (sessionId === undefined) return;
  const session = await tx
    .selectFrom('sessions')
    .select('id')
    .where('id', '=', sessionId)
    .forKeyShare()
    .executeTakeFirst();
  if (session === undefined) throw noLongerOne();
};

/** The administrator, as they are now, held for the change: their session before their account, as everywhere. */
export const lockServerAdministrator = async (
  tx: Transaction,
  admin: ServerAdminSession,
): Promise<void> => {
  await holdAdministratorSession(tx);
  const actor = await tx
    .selectFrom('users')
    .select('id')
    .where('id', '=', admin.userId)
    .where('is_server_admin', '=', true)
    .where('deleted_at', 'is', null)
    .where('suspended_at', 'is', null)
    .forShare()
    .executeTakeFirst();
  if (actor === undefined) throw noLongerOne();
};

/**
 * The same for a change that may end every session of `userId`, all of them held first: they may be the administrator's own.
 * `rest` takes what is theirs after the sessions, their row last, and may run more than once (`holdSessionsWith`).
 */
export const lockServerAdministratorEnding = async <T>(
  tx: Transaction,
  admin: ServerAdminSession,
  userId: string,
  rest: () => Promise<T>,
): Promise<T> => {
  await serializeServerAdministrators(tx);
  const held = await holdSessionsWith(tx, userId, async () => {
    await lockServerAdministrator(tx, admin);
    return await rest();
  });
  return held.rest;
};

/**
 * The same for an act that asks for a recent sign-in (D-517): weighed again here, at the saving, and before the account is
 * held, since it holds the session.
 */
export const lockServerAdministratorFor = async (
  tx: Transaction,
  admin: ServerAdminSession,
  clock: Clock,
  act: ActAskingRecentSignIn,
): Promise<void> => {
  await serializeServerAdministrators(tx);
  await requireRecentAdministrator(tx, admin, clock.now(), act);
  await lockServerAdministrator(tx, admin);
};
