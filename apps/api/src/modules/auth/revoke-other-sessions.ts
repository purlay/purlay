/**
 * "Sign out my other devices", answered by Purlay (D-179 §3).
 *
 * The library's own `/revoke-other-sessions` lists the person's sessions by user and then deletes
 * each by its token. Under the session-hash plugin (`@purlay/db`'s `sessionTokenHashing`) a row read
 * by user carries the digest, the delete hashes it again, nothing matches, and the route still
 * answers `{ status: true }` — a silent no-op on a security path, reproduced in the spike's fix
 * round. This endpoint ends the same sessions by row: the caller's user, every id but the
 * session it was called with. No token is read, so no digest can ever be taken for one.
 *
 * It is a plugin endpoint under the library's own key and path. The library builds its endpoint
 * table with the plugins' endpoints spread after its own (`api/index.mjs`, 1.7.12), so this one
 * replaces the built-in for the HTTP route and for `auth.api.revokeOtherSessions` alike; the
 * documentation (concepts/plugins) asks for unique paths and says nothing of replacing one, so a
 * test pins that the route answering is this one (`sessions.integration.test.ts`).
 *
 * `/revoke-sessions` is answered here as well: the library deletes the person's rows as they lie in the table, and beside
 * another act that ends them each can hold what the other waits for (`person-locks.ts`).
 *
 * The rows are deleted by a statement of ours, so the library's delete hooks never see them: exactly those it names are
 * told to their sockets through `ended`, as every other end is (D-85), once it has committed.
 */
import type { BetterAuthPlugin } from 'better-auth';
import { createAuthEndpoint, sensitiveSessionMiddleware } from 'better-auth/api';
import { deleteSessionCookie } from 'better-auth/cookies';
import type { Executor } from '@purlay/db';
import { endSessionsOf } from './person-locks';

/** The built-in's middleware: the session is read from the database, never a cached copy. */
const WITH_A_SESSION = {
  method: 'POST' as const,
  requireHeaders: true,
  use: [sensitiveSessionMiddleware],
};

export const revokeSessionsById = (
  database: Executor,
  ended: (sessionIds: readonly string[]) => Promise<void>,
): BetterAuthPlugin => ({
  id: 'purlay-revoke-other-sessions',
  endpoints: {
    revokeOtherSessions: createAuthEndpoint(
      '/revoke-other-sessions',
      WITH_A_SESSION,
      async (ctx) => {
        const { session } = ctx.context.session;
        await ended(await endSessionsOf(database, session.userId, session.id));
        return await ctx.json({ status: true });
      },
    ),
    revokeSessions: createAuthEndpoint('/revoke-sessions', WITH_A_SESSION, async (ctx) => {
      await ended(await endSessionsOf(database, ctx.context.session.session.userId));
      deleteSessionCookie(ctx);
      return await ctx.json({ status: true });
    }),
  },
});
