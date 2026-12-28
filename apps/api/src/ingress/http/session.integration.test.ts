/**
 * Both doors resolve a session through the one seam (`sessionFromHeaders`, D-60, D-179): an HTTP
 * request and a socket upgrade carrying the same cookie name the same person, and once the session
 * has ended neither door lets it in — a new socket after *sign out everywhere* included.
 *
 * The functions behind each door, inside a transaction that is rolled back (D-46); then the running
 * server, on a database of its own, so the wiring is what is tested and not only what it calls.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { bundledModules } from '../../composition';
import { coreRouteFiles, httpFolderFiles } from '../../testing/route-sources';
import {
  closeIntegrationDatabase,
  cloneIntegrationDatabase,
  withRollback,
  type ClonedDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { PERSON_HEADER, SOCKET_PERSON_PARAM, type MeResponse } from '@purlay/types';
import { fixedClock } from '../../platform/clock';
import type { AppError } from '../../platform/errors';
import { SESSION_COOKIE } from '../../platform/cookies';
import { createLogger } from '../../platform/logging';
import { revokeAllSessions } from '../../modules/auth/sessions';
import { admitSocket } from '../../realtime/upgrade';
import { createSocketHub } from '../../realtime/hub';
import { aSession, aSignedInUser, aTestAuth } from '../../testing/signed-in';
import { testConfig, testDependencies } from '../../testing/doubles';
import { createApp, type HttpApplication } from './app';
import { requireSession } from './session';

const NOW = new Date('2026-09-09T12:00:00.000Z');
const clock = fixedClock(NOW);
const ORIGIN = 'https://purlay.test';

afterAll(async () => {
  await closeIntegrationDatabase();
});

describe('integration: the two doors, one seam', () => {
  // The browser's cookie is one for every tab: a page of the person before still holds what they wrote (D-82).
  test('a request that says whose it is is refused under another person’s session, by either door', async () => {
    await withRollback(async (db) => {
      const auth = aTestAuth(db);
      const alice = await aSignedInUser(db, clock, 'named-a');
      const bob = await aSignedInUser(db, clock, 'named-b');
      const asked = (cookie: string, person?: string): Request =>
        new Request(
          `${ORIGIN}/ws${person === undefined ? '' : `?${SOCKET_PERSON_PARAM}=${person}`}`,
          {
            headers: {
              cookie,
              origin: ORIGIN,
              ...(person === undefined ? {} : { [PERSON_HEADER]: person }),
            },
          },
        );
      const doors = [
        async (request: Request): Promise<string> => (await requireSession(auth, request)).userId,
        async (request: Request): Promise<string> =>
          (await admitSocket({ auth, appUrl: ORIGIN }, request)).userId,
      ];
      for (const door of doors) {
        expect(await door(asked(alice.cookie, alice.userId))).toBe(alice.userId);
        // An older client names nobody.
        expect(await door(asked(bob.cookie))).toBe(bob.userId);
        for (const named of [alice.userId, '', 'nobody']) {
          const refusal = await door(asked(bob.cookie, named)).catch(
            (error: unknown) => (error as AppError).body.code,
          );
          expect(refusal).toBe('UNAUTHENTICATED');
        }
      }
    });
  });

  test('resolves the same owner from an HTTP request and a socket upgrade', async () => {
    await withRollback(async (db) => {
      const auth = aTestAuth(db);
      const alice = await aSignedInUser(db, clock, 'seam-doors');
      const request = new Request(`${ORIGIN}/ws`, {
        headers: { cookie: alice.cookie, origin: ORIGIN },
      });
      const hub = createSocketHub(auth, clock, {
        log: createLogger({ level: 'silent' }),
        leave: () => undefined,
        listen: () => undefined,
        timers: { set: () => 0, clear: () => undefined },
      });

      expect(await requireSession(auth, request)).toEqual({
        userId: alice.userId,
        sessionId: alice.sessionId,
      });
      expect(await admitSocket({ auth, appUrl: ORIGIN }, request)).toEqual({
        userId: alice.userId,
      });
      expect(
        await hub.opened(
          's',
          { send: () => 1, buffered: () => 0, close: () => undefined },
          request,
        ),
      ).toMatchObject({ userId: alice.userId, sessionId: alice.sessionId });

      await revokeAllSessions(db, alice.userId);
      for (const door of [
        async (): Promise<unknown> => await requireSession(auth, request),
        async (): Promise<unknown> => await admitSocket({ auth, appUrl: ORIGIN }, request),
      ]) {
        const refusal = await door().catch((e: unknown) => e);
        expect((refusal as AppError).body.code).toBe('UNAUTHENTICATED');
      }
    });
  });
});

describe('integration: the two doors of a running server', () => {
  let cloned: ClonedDatabase;
  let app: HttpApplication;
  let server = '';

  beforeAll(async () => {
    cloned = await cloneIntegrationDatabase();
    app = createApp(
      testDependencies({ database: cloned.db, clock, config: testConfig({ APP_URL: ORIGIN }) }),
    );
    server = `http://localhost:${String(app.listen(0))}`;
  }, CLONE_HOOK_MS);

  afterAll(async () => {
    await app.stop(true);
    await cloned.drop();
  }, DROP_HOOK_MS);

  const upgrade = async (cookie: string, search = ''): Promise<Response> =>
    await fetch(`${server}/ws${search}`, {
      headers: {
        connection: 'Upgrade',
        upgrade: 'websocket',
        'sec-websocket-version': '13',
        'sec-websocket-key': 'dGhlIHNhbXBsZSBub25jZQ==',
        origin: ORIGIN,
        cookie,
      },
    });
  const me = async (cookie: string): Promise<Response> =>
    await app.handle(new Request(`${ORIGIN}/api/me`, { headers: { cookie } }));

  test('name the same person from the same cookie', async () => {
    const alice = await aSignedInUser(cloned.db, clock, 'doors-same');
    const overHttp = await me(alice.cookie);
    expect(overHttp.status).toBe(200);
    expect(((await overHttp.json()) as MeResponse).user.id).toBe(alice.userId);
    expect((await upgrade(alice.cookie)).status).toBe(101);
  });

  test('admit a socket only as the person it says it is', async () => {
    const alice = await aSignedInUser(cloned.db, clock, 'doors-named-a');
    const bob = await aSignedInUser(cloned.db, clock, 'doors-named-b');
    const asAlice = `?${SOCKET_PERSON_PARAM}=${alice.userId}`;
    expect((await upgrade(alice.cookie, asAlice)).status).toBe(101);
    expect((await upgrade(bob.cookie, asAlice)).status).toBe(401);
  });

  /** One of a person's page, sent under whatever session the browser has by now. */
  const changed = async (
    route: { readonly method: string; readonly path: string },
    headers: Readonly<Record<string, string>>,
  ): Promise<{ readonly status: number; readonly body: string }> => {
    const answer = await app.handle(
      new Request(`${ORIGIN}${route.path.replaceAll(/:[A-Za-z]+/g, crypto.randomUUID())}`, {
        method: route.method,
        headers: { origin: ORIGIN, 'content-type': 'application/json', ...headers },
        body: '{}',
      }),
    );
    return { status: answer.status, body: await answer.text() };
  };

  test('take no change for somebody else than the session’s person, on any route', async () => {
    const alice = await aSignedInUser(cloned.db, clock, 'doors-changes-a');
    const bob = await aSignedInUser(cloned.db, clock, 'doors-changes-b');
    // An administrator, so the server's own routes would be open to the session too.
    await cloned.db
      .updateTable('users')
      .set({ is_server_admin: true })
      .where('id', '=', bob.userId)
      .execute();
    const routes = [
      ...coreRouteFiles(),
      ...bundledModules.flatMap((module) => httpFolderFiles(module.manifest.id)),
    ]
      .flatMap((file) => [
        ...readFileSync(file, 'utf8').matchAll(/\.(post|put|patch|delete)\(\s*'(\/api\/[^']*)'/g),
      ])
      .map(([, method = '', path = '']) => ({ method: method.toUpperCase(), path }));
    expect(routes.length).toBeGreaterThan(100);
    const taken: string[] = [];
    for (const route of routes) {
      const toNobody = await changed(route, {});
      const toBob = await changed(route, { cookie: bob.cookie, [PERSON_HEADER]: alice.userId });
      if (toBob.status !== toNobody.status) {
        taken.push(`${route.method} ${route.path}: ${String(toBob.status)}`);
      }
    }
    expect(taken).toEqual([]);
  });

  test('take a change of the session’s own person, and of a client that names nobody, as before', async () => {
    const alice = await aSignedInUser(cloned.db, clock, 'doors-own-a');
    const bob = await aSignedInUser(cloned.db, clock, 'doors-own-b');
    const route = {
      method: 'POST',
      path: `/api/workspaces/:workspaceId/uploads?id=${crypto.randomUUID()}&name=a.txt`,
    };
    const upload = async (person: Readonly<Record<string, string>>): Promise<number> =>
      (
        await changed(route, {
          cookie: bob.cookie,
          'content-type': 'application/octet-stream',
          'content-length': '2',
          ...person,
        })
      ).status;
    // A workspace that is not there: past the session, and no further.
    expect(await upload({})).toBe(404);
    expect(await upload({ [PERSON_HEADER]: bob.userId })).toBe(404);
    expect(await upload({ [PERSON_HEADER]: alice.userId })).toBe(401);
  });

  test('sign out the session the browser has, whatever page asked', async () => {
    const alice = await aSignedInUser(cloned.db, clock, 'doors-out-a');
    const bob = await aSignedInUser(cloned.db, clock, 'doors-out-b');
    const out = await changed(
      { method: 'POST', path: '/auth/logout' },
      { cookie: bob.cookie, [PERSON_HEADER]: alice.userId },
    );
    expect(out.status).toBe(204);
    expect((await me(bob.cookie)).status).toBe(401);
  });

  test('rejects a new socket after sign out everywhere', async () => {
    const alice = await aSignedInUser(cloned.db, clock, 'doors-everywhere');
    const second = await aSession(cloned.db, clock, alice.userId);
    // The control: the same upgrade is switched while the session lives.
    expect((await upgrade(alice.cookie)).status).toBe(101);

    const out = await app.handle(
      new Request(`${ORIGIN}/auth/logout-all`, {
        method: 'POST',
        headers: { cookie: alice.cookie, origin: ORIGIN },
      }),
    );
    expect(out.status).toBe(204);
    for (const cookie of [alice.cookie, `${SESSION_COOKIE}=${second.token}`]) {
      const refused = await upgrade(cookie);
      expect(refused.status).toBe(401);
      // D-60: the same refusal a missing cookie gets.
      expect(await refused.json()).toMatchObject({ error: { code: 'UNAUTHENTICATED' } });
      expect((await me(cookie)).status).toBe(401);
    }
    expect(
      await cloned.db
        .selectFrom('sessions')
        .select('id')
        .where('user_id', '=', alice.userId)
        .execute(),
    ).toEqual([]);
  });
});
