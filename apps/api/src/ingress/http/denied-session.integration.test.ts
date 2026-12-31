/**
 * The session a denial ended (D-559): it learns once that it was denied, from `GET /api/admission` alone, and reaches nothing
 * else, ever; a session that ended for another reason learns nothing, nor does anybody who holds none.
 */
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { OwnAdmission } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { sweepEmailSignIns } from '../../modules/jobs/jobs';
import { COMPANY_SESSION_COOKIE, SESSION_COOKIE } from '../../platform/cookies';
import { DAY_MS } from '../../platform/clock';
import {
  aLinkPerson,
  aLinkServer,
  call,
  OLD,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { servedRoutes } from '../../testing/route-sources';
import { aSession } from '../../testing/signed-in';

setDefaultTimeout(120_000);

let cloned: ClonedDatabase;
let db: Executor;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`delete from rate_limits`.execute(db);
});

interface World {
  readonly server: LinkTestServer;
  readonly admin: LinkPerson;
  readonly waiting: LinkPerson;
}

const aWaitingPerson = async (server: LinkTestServer, name: string): Promise<LinkPerson> => {
  const person = await aLinkPerson(server, name);
  await db
    .updateTable('users')
    .set({ admission_state: 'pending' })
    .where('id', '=', person.userId)
    .execute();
  return person;
};

const aWorld = async (): Promise<World> => {
  const server = aLinkServer(db);
  return {
    server,
    admin: await aLinkPerson(server, 'admin', { administers: true }),
    waiting: await aWaitingPerson(server, 'waiting'),
  };
};

const decide = async (
  { server, admin }: World,
  person: LinkPerson,
  decision: 'approved' | 'denied',
): Promise<void> => {
  const answer = await call(server, 'POST', `/api/server/users/${person.userId}/admission`, {
    cookie: admin.cookie,
    body: { decision },
  });
  expect(answer.status).toBe(204);
};

const admissionOf = async (server: LinkTestServer, cookie?: string): Promise<OwnAdmission> => {
  const response = await call(
    server,
    'GET',
    '/api/admission',
    cookie === undefined ? {} : { cookie },
  );
  expect(response.status).toBe(200);
  const answer: unknown = await response.json();
  if (!Value.Check(OwnAdmission, answer)) throw new Error('not an admission');
  return answer;
};

const NOTHING: OwnAdmission = { state: null };

describe('integration — the session a denial ended', () => {
  test('it learns that it was denied and when, once', async () => {
    const world = await aWorld();
    expect(await admissionOf(world.server, world.waiting.cookie)).toEqual({ state: 'pending' });
    await decide(world, world.waiting, 'denied');
    expect(await admissionOf(world.server, world.waiting.cookie)).toEqual({
      state: 'denied',
      sessionEnded: true,
      decidedAt: world.server.clock.now().toISOString(),
    });
    expect(await admissionOf(world.server, world.waiting.cookie)).toEqual(NOTHING);
  });

  test('a HEAD, which has no body to say it in, leaves the answer for the page', async () => {
    const world = await aWorld();
    await decide(world, world.waiting, 'denied');
    const { cookie } = world.waiting;
    expect((await call(world.server, 'HEAD', '/api/admission', { cookie })).status).toBe(200);
    expect((await admissionOf(world.server, cookie)).state).toBe('denied');
  });

  test('two requests at once: one is told', async () => {
    const world = await aWorld();
    await decide(world, world.waiting, 'denied');
    const told = await Promise.all(
      Array.from({ length: 8 }, async () => await admissionOf(world.server, world.waiting.cookie)),
    );
    expect(told.filter(({ state }) => state === 'denied')).toHaveLength(1);
    expect(told.filter(({ state }) => state === null)).toHaveLength(7);
  });

  test('each session the person had is told for itself', async () => {
    const world = await aWorld();
    const { token } = await aSession(db, world.server.clock, world.waiting.userId);
    await decide(world, world.waiting, 'denied');
    expect((await admissionOf(world.server, world.waiting.cookie)).state).toBe('denied');
    expect((await admissionOf(world.server, `${SESSION_COOKIE}=${token}`)).state).toBe('denied');
  });

  test('every other route answers it as it answers nobody, before it is told and after', async () => {
    const world = await aWorld();
    await decide(world, world.waiting, 'denied');
    const { routes, unread } = servedRoutes();
    expect(unread).toEqual([]);
    const asked = routes
      .map(({ route }) => route)
      .filter((route) => route !== 'GET /api/admission');
    expect(asked.length).toBeGreaterThan(200);
    const answered = async (route: string, cookie?: string): Promise<string> => {
      const [method = '', template = ''] = route.split(' ');
      const path = template
        .replaceAll('*', 'nothing')
        .replaceAll(/:[A-Za-z]+/g, world.waiting.userId);
      const response = await call(world.server, method, path, {
        ...(cookie === undefined ? {} : { cookie }),
        ...(method === 'GET' ? {} : { body: {} }),
      });
      const text = await response.text();
      const code = /"code":"([A-Z_]+)"/.exec(text)?.[1] ?? '';
      return `${String(response.status)} ${code}`;
    };
    const differing: string[] = [];
    const compare = async (): Promise<void> => {
      for (const route of asked) {
        const [ended, nobody] = [
          await answered(route, world.waiting.cookie),
          await answered(route),
        ];
        if (ended !== nobody) differing.push(`${route}: ${ended}, and ${nobody} for nobody`);
      }
    };
    await compare();
    expect((await admissionOf(world.server, world.waiting.cookie)).state).toBe('denied');
    await compare();
    expect(differing).toEqual([]);
    expect(
      (await call(world.server, 'GET', '/api/me', { cookie: world.waiting.cookie })).status,
    ).toBe(401);
    const library = await call(world.server, 'GET', '/auth/get-session', {
      cookie: world.waiting.cookie,
    });
    expect(await library.text()).not.toContain(world.waiting.email);
    // Being told makes no session.
    expect(
      await db
        .selectFrom('sessions')
        .select('id')
        .where('user_id', '=', world.waiting.userId)
        .execute(),
    ).toEqual([]);
  });

  test('a person approved after the denial is not told of it', async () => {
    const world = await aWorld();
    await decide(world, world.waiting, 'denied');
    await decide(world, world.waiting, 'approved');
    expect(await admissionOf(world.server, world.waiting.cookie)).toEqual(NOTHING);
  });

  test('what nobody came for is swept once the session would have expired', async () => {
    const world = await aWorld();
    await decide(world, world.waiting, 'denied');
    const kept = async (): Promise<number> =>
      (
        await db
          .selectFrom('verifications')
          .select('id')
          .where('value', '=', world.waiting.userId)
          .execute()
      ).length;
    expect(await kept()).toBe(1);
    world.server.clock.advance(31 * DAY_MS);
    expect(await admissionOf(world.server, world.waiting.cookie)).toEqual(NOTHING);
    await sweepEmailSignIns({ database: db, clock: world.server.clock });
    expect(await kept()).toBe(0);
  });
});

describe('integration — who is told nothing of a denial', () => {
  test('a session that ended before it: signed out by the person, or ended by an administrator', async () => {
    const world = await aWorld();
    const { token, sessionId } = await aSession(db, world.server.clock, world.waiting.userId);
    await db.deleteFrom('sessions').where('id', '=', sessionId).execute();
    await decide(world, world.waiting, 'denied');
    expect(await admissionOf(world.server, `${SESSION_COOKIE}=${token}`)).toEqual(NOTHING);
    // And the one the denial ended is still told: the other did not use its answer up.
    expect((await admissionOf(world.server, world.waiting.cookie)).state).toBe('denied');
  });

  test('a session of a person nobody denied, ended by an administrator', async () => {
    const world = await aWorld();
    const member = await aLinkPerson(world.server, 'member');
    const ended = await call(
      world.server,
      'POST',
      `/api/server/users/${member.userId}/revoke-sessions`,
      { cookie: world.admin.cookie, body: {} },
    );
    expect(ended.status).toBeLessThan(300);
    expect(await admissionOf(world.server, member.cookie)).toEqual(NOTHING);
  });

  test('nobody signed in, a token this server never signed, and the right token under another signature', async () => {
    const world = await aWorld();
    await decide(world, world.waiting, 'denied');
    const signed = decodeURIComponent(world.waiting.cookie.slice(SESSION_COOKIE.length + 1));
    const token = signed.slice(0, signed.lastIndexOf('.'));
    const forged = encodeURIComponent(`${token}.${'A'.repeat(43)}=`);
    const digest = 'f'.repeat(64);
    for (const cookie of [
      undefined,
      `${SESSION_COOKIE}=${forged}`,
      `${SESSION_COOKIE}=${token}`,
      `${SESSION_COOKIE}=`,
      `${SESSION_COOKIE}=%E0%A4%A`,
      `${SESSION_COOKIE}=${digest}.${digest}`,
      `${COMPANY_SESSION_COOKIE}=${forged}`,
    ])
      expect(await admissionOf(world.server, cookie)).toEqual(NOTHING);
    // None of them used the answer up.
    expect((await admissionOf(world.server, world.waiting.cookie)).state).toBe('denied');
  });

  test('a stranger who tries the address at sign-in is answered as for any other', async () => {
    const world = await aWorld();
    await decide(world, world.waiting, 'denied');
    const tried = async (email: string, path: string, body: object): Promise<string> => {
      const response = await call(world.server, 'POST', path, { body: { email, ...body } });
      return `${String(response.status)} ${await response.text()} ${response.headers.get('set-cookie') ?? ''}`;
    };
    const unknown = 'nobody-here@example.test';
    for (const [path, body] of [
      ['/auth/sign-in/email', { password: `${OLD} and wrong` }],
      ['/auth/email', { locale: 'en' }],
      ['/auth/password-reset', { locale: 'en' }],
    ] as const)
      expect(await tried(world.waiting.email, path, body)).toBe(await tried(unknown, path, body));
  });
});
