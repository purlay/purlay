/**
 * How often a request of a company's session asks for the company's proof, and that a withdrawal committed at any point of the
 * request is seen by the read after it (#2796, D-309): once where the session is resolved, and once more in the statement of the
 * membership guard, which nothing read earlier in the request stands in for.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId, type ProjectDetail } from '@purlay/types';
import { compositionFor } from '../../composition';
import { sessionFromHeaders } from '../../modules/auth/sessions';
import { systemClock } from '../../platform/clock';
import { withoutRequest } from '../../platform/logging';
import { companyNativeHeaders, signInCompanyNative } from '../../testing/company-native-auth';
import { testDependencies } from '../../testing/doubles';
import { watchStatements } from '../../testing/statement-counter';
import { createApp } from './app';

let clone: ClonedDatabase;
beforeAll(async () => {
  clone = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** The three statements of a request a withdrawal can fall beside. */
const isLibraryRead = (text: string): boolean => text.includes('"_joined_users_email"');
const isProof = (text: string): boolean => text.includes('workspace_identity_sessions');
const isGuard = (text: string): boolean =>
  isProof(text) && text.includes('from "workspace_members"');
const isStanding = (text: string): boolean => isProof(text) && !isGuard(text);

/** A server, a person signed in through their company, and a project they lead. */
interface World {
  readonly company: Awaited<ReturnType<typeof signInCompanyNative>>;
  readonly workspaceId: string;
  readonly userId: string;
  readonly sessionId: string;
  readonly fields: string;
  readonly call: (
    method: string,
    path: string,
    cookie: string,
    body?: unknown,
  ) => Promise<Response>;
  /** Every statement `work` had answered, in order. */
  readonly statementsOf: (work: () => Promise<unknown>) => Promise<readonly string[]>;
  /** Does `act` on another connection as soon as the first statement of that kind is answered. */
  readonly onceAnswered: (which: (text: string) => boolean, act: () => Promise<unknown>) => void;
}

const aWorld = async (): Promise<World> => {
  let sent: string[] = [];
  let after:
    { readonly which: (text: string) => boolean; readonly act: () => Promise<unknown> } | undefined;
  const database = watchStatements(clone.db, async (text) => {
    sent.push(text);
    if (after?.which(text) !== true) return;
    const { act } = after;
    after = undefined;
    await act();
  });
  const company = await signInCompanyNative(database);
  const app = createApp(
    testDependencies({
      database,
      auth: company.auth,
      clock: systemClock,
      composition: compositionFor(undefined, 'open'),
    }),
  );
  const workspaceId = company.fixture.member.context.workspaceId;
  const { userId, sessionId } = company.companySession;
  const call: World['call'] = async (method, path, cookie, body) =>
    // A request enters its scope in the flow that made it: the next one, and the fixture of the next world, are not of it.
    await withoutRequest(
      async () =>
        await app.handle(
          new Request(`https://purlay.test${path}`, {
            method,
            headers: companyNativeHeaders(cookie),
            ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          }),
        ),
    );
  const made = await call('POST', `/api/workspaces/${workspaceId}/projects`, company.ownerCookie, {
    templateId: 'simple-list',
    name: 'İzmir',
    leadId: userId,
  });
  expect(made.status).toBe(201);
  const project = ((await made.json()) as ProjectDetail).id;
  return {
    company,
    workspaceId,
    userId,
    sessionId,
    call,
    fields: `/api/workspaces/${workspaceId}/projects/${project}/fields`,
    statementsOf: async (work): Promise<readonly string[]> => {
      sent = [];
      await work();
      return sent;
    },
    onceAnswered: (which, act): void => {
      after = { which, act };
    },
  };
};
const WITHDRAWALS: readonly {
  readonly what: string;
  readonly act: (world: World) => Promise<unknown>;
  /** What the guard answers where the session was still good when it was resolved. */
  readonly atTheGuard: number;
}[] = [
  {
    what: 'the person removed from the workspace',
    act: async ({ workspaceId, userId }) =>
      await clone.db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', userId)
        .execute(),
    atTheGuard: 404,
  },
  {
    what: 'the connection turned off',
    act: async ({ workspaceId }) =>
      await clone.db
        .updateTable('workspace_identity_connections')
        .set({ enabled: false })
        .where('workspace_id', '=', workspaceId)
        .execute(),
    atTheGuard: 404,
  },
  {
    what: 'the proof revoked',
    act: async ({ sessionId }) =>
      await clone.db
        .updateTable('workspace_identity_sessions')
        .set({ revoked_at: systemClock.now() })
        .where('session_id', '=', sessionId)
        .execute(),
    atTheGuard: 404,
  },
  {
    what: 'the session ended',
    act: async ({ sessionId }) =>
      await clone.db.deleteFrom('sessions').where('id', '=', sessionId).execute(),
    atTheGuard: 404,
  },
];

describe('integration: the company’s proof in a request', () => {
  test('a read asks it once for the session and once in the guard, a write twice more in its transaction', async () => {
    const world = await aWorld();
    const read = await world.statementsOf(async () => {
      expect((await world.call('GET', world.fields, world.company.cookie)).status).toBe(200);
    });
    expect(read.filter(isProof).map((text) => (isGuard(text) ? 'guard' : 'session'))).toEqual([
      'session',
      'guard',
    ]);
    // The cookie, the library's read, the session's origin, its proof, the guard and the fields.
    expect(read).toHaveLength(6);
    const write = await world.statementsOf(async () => {
      const field = { id: messageId(systemClock.now()), name: 'Aşama', kind: 'text' };
      expect((await world.call('POST', world.fields, world.company.cookie, field)).status).toBe(
        201,
      );
    });
    // The first is the rate limit's own look at who is asking.
    expect(write.filter(isProof).map((text) => (isGuard(text) ? 'guard' : 'session'))).toEqual([
      'session',
      'session',
      'guard',
      'session',
      'guard',
    ]);
  });

  test('the library’s own route, and every call but that one, has it asked in the hook', async () => {
    const world = await aWorld();
    const { auth, cookie } = world.company;
    const headers = companyNativeHeaders(cookie);
    const native = await auth.sessionHeaders(headers);
    if (native === undefined) throw new Error('the company cookie was not accepted');
    const proofs = async (work: () => Promise<unknown>): Promise<number> =>
      (await world.statementsOf(work)).filter(isProof).length;
    const route = async (): Promise<Response> =>
      await world.call('GET', '/auth/get-session', cookie);
    expect(await proofs(route)).toBe(1);
    expect(await proofs(async () => await auth.api.getSession({ headers: native }))).toBe(1);
    // After the resolution's call, in the same flow, on the very headers it was made with.
    expect(
      await proofs(async () => {
        expect(await sessionFromHeaders(auth, headers)).toBeDefined();
        expect(await auth.api.getSession({ headers: native })).not.toBeNull();
        await route();
      }),
    ).toBe(3);
    // And inside it: while the library is still answering.
    expect(
      await proofs(async () => {
        world.onceAnswered(isLibraryRead, async () => {
          expect(await auth.api.getSession({ headers: native })).not.toBeNull();
        });
        expect(await sessionFromHeaders(auth, headers)).toBeDefined();
      }),
    ).toBe(2);
    await clone.db
      .updateTable('workspace_identity_connections')
      .set({ enabled: false })
      .where('workspace_id', '=', world.workspaceId)
      .execute();
    expect((await route()).status).toBe(401);
    expect(await sessionFromHeaders(auth, headers)).toBeUndefined();
  });

  for (const { what, act, atTheGuard } of WITHDRAWALS) {
    test(`${what}: refused before the request, beside the library’s read and beside the guard`, async () => {
      const before = await aWorld();
      await act(before);
      expect((await before.call('GET', before.fields, before.company.cookie)).status).toBe(401);
      const between = await aWorld();
      between.onceAnswered(isLibraryRead, async () => await act(between));
      expect((await between.call('GET', between.fields, between.company.cookie)).status).toBe(401);
      const late = await aWorld();
      late.onceAnswered(isStanding, async () => await act(late));
      expect((await late.call('GET', late.fields, late.company.cookie)).status).toBe(atTheGuard);
      // The other order: the guard had answered, so this request was let in, and the next is not.
      const after = await aWorld();
      after.onceAnswered(isGuard, async () => await act(after));
      expect((await after.call('GET', after.fields, after.company.cookie)).status).toBe(200);
      expect((await after.call('GET', after.fields, after.company.cookie)).status).toBe(401);
    });
  }
});
