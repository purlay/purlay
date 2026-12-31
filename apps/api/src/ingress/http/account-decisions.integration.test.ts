/**
 * What a person is told when an administrator decides about their account, and how many wait (D-560): one letter for
 * each change and none for a change already made, never a failed act for a failed letter.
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
import type { MeResponse, ServerBatchApprovalResponse } from '@purlay/types';
import {
  aLinkPerson,
  aLinkServer,
  call,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';

setDefaultTimeout(60_000);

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

let people = 0;
const anApplicant = async (
  server: LinkTestServer,
  { locale = 'en', verified = true }: { locale?: 'en' | 'tr'; verified?: boolean } = {},
): Promise<{ id: string; email: string }> => {
  people += 1;
  const person = await aLinkPerson(server, `applicant-${String(people)}`, { verified });
  const { email } = await db
    .updateTable('users')
    .set({ admission_state: 'pending', locale })
    .where('id', '=', person.userId)
    .returning('email')
    .executeTakeFirstOrThrow();
  return { id: person.userId, email };
};

const anAdmin = async (server: LinkTestServer): Promise<LinkPerson> => {
  people += 1;
  return await aLinkPerson(server, `decider-${String(people)}`, { administers: true });
};

const lettersTo = (server: LinkTestServer, email: string): LinkTestServer['letters'] =>
  server.letters.filter((letter) => letter.to === email);

describe('integration: letters about an administrator’s decision', () => {
  test.each([
    ['approved', 'en', 'Your Purlay account was approved'],
    ['approved', 'tr', 'Purlay hesabınız onaylandı'],
    ['denied', 'en', 'Your Purlay account was not approved'],
    ['denied', 'tr', 'Purlay hesabınız onaylanmadı'],
  ] as const)('%s is told once, in %s', async (decision, locale, subject) => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await anApplicant(server, { locale });
    const decide = async (): Promise<number> =>
      (
        await call(server, 'POST', `/api/server/users/${person.id}/admission`, {
          body: { decision },
          cookie: admin.cookie,
        })
      ).status;
    expect(await Promise.all([decide(), decide()])).toEqual([204, 204]);
    expect(await decide()).toBe(204);
    const letters = lettersTo(server, person.email);
    expect(letters.map((letter) => letter.subject)).toEqual([subject]);
    const word = letters[0]?.text ?? '';
    expect(word).not.toContain('decider-');
    expect(word).toContain('https://purlay.test');
    expect(letters[0]?.html.split('display:inline-block').length).toBe(
      decision === 'denied' ? 1 : 2,
    );
  });

  test('a batch tells each account it approved, and one already approved nothing', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const first = await anApplicant(server);
    const second = await anApplicant(server, { locale: 'tr' });
    const approve = async (userIds: string[]): Promise<ServerBatchApprovalResponse> =>
      (await (
        await call(server, 'POST', '/api/server/users/approve', {
          body: { userIds },
          cookie: admin.cookie,
        })
      ).json()) as ServerBatchApprovalResponse;
    await approve([first.id]);
    const both = await approve([first.id, second.id]);
    expect(both.results.map((result) => result.outcome)).toEqual(['approved', 'approved']);
    expect(lettersTo(server, first.email)).toHaveLength(1);
    expect(lettersTo(server, second.email)).toHaveLength(1);
  });

  test('the role given and taken back is told, a repeat is not', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'role-taker', {});
    const { email } = await db
      .selectFrom('users')
      .select('email')
      .where('id', '=', person.userId)
      .executeTakeFirstOrThrow();
    for (const isServerAdmin of [true, true, false, false]) {
      const response = await call(server, 'POST', `/api/server/users/${person.userId}/admin`, {
        body: { isServerAdmin },
        cookie: admin.cookie,
      });
      expect(response.status).toBe(204);
    }
    expect(lettersTo(server, email).map((letter) => letter.subject)).toEqual([
      'You are now an administrator of your Purlay server',
      'You are no longer an administrator of your Purlay server',
    ]);
  });

  test('a suspended account is told nothing: it could not open what the letter offers', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await anApplicant(server);
    await db
      .updateTable('users')
      .set({ suspended_at: new Date() })
      .where('id', '=', person.id)
      .execute();
    const response = await call(server, 'POST', `/api/server/users/${person.id}/admission`, {
      body: { decision: 'approved' },
      cookie: admin.cookie,
    });
    expect(response.status).toBe(204);
    expect(lettersTo(server, person.email)).toEqual([]);
  });

  test('a decision that no longer stands when its letter is made is not sent', async () => {
    const server = aLinkServer(db);
    const person = await anApplicant(server);
    const tell = async (decision: 'approved' | 'denied' | 'admin-granted'): Promise<void> => {
      await server.auth.tellDecision(person.id, decision);
    };
    await db
      .updateTable('users')
      .set({ admission_state: 'approved' })
      .where('id', '=', person.id)
      .execute();
    await tell('denied');
    await tell('admin-granted');
    expect(lettersTo(server, person.email)).toEqual([]);
    await tell('approved');
    expect(lettersTo(server, person.email)).toHaveLength(1);
  });

  test('without mail, and to an address nobody proved, the decision stands and nothing is sent', async () => {
    const silent = aLinkServer(db, { mail: false });
    const spoken = aLinkServer(db);
    for (const [server, verified] of [
      [silent, true],
      [spoken, false],
    ] as const) {
      const admin = await anAdmin(server);
      const person = await anApplicant(server, { verified });
      const response = await call(server, 'POST', `/api/server/users/${person.id}/admission`, {
        body: { decision: 'approved' },
        cookie: admin.cookie,
      });
      expect(response.status).toBe(204);
      expect(server.letters).toEqual([]);
    }
  });

  test('a letter that fails to be made never undoes the act', async () => {
    const server = aLinkServer(db, {
      auth: {
        mailer: {
          post: () => {
            throw new Error('the queue is gone');
          },
        } as never,
      },
    });
    const admin = await anAdmin(server);
    const person = await anApplicant(server);
    const response = await call(server, 'POST', `/api/server/users/${person.id}/admission`, {
      body: { decision: 'approved' },
      cookie: admin.cookie,
    });
    expect(response.status).toBe(204);
    const row = await db
      .selectFrom('users')
      .select('admission_state')
      .where('id', '=', person.id)
      .executeTakeFirstOrThrow();
    expect(row.admission_state).toBe('approved');
    expect(server.logged()).toContain('an administrator’s decision could not be told by mail');
  });
});

describe('integration: how many wait', () => {
  test('an administrator still owing the second step is not told', async () => {
    const server = aLinkServer(db, {
      auth: { signInPolicy: { requireTwoFactor: true, passwordSignIn: true } },
    });
    const admin = await anAdmin(server);
    const response = await call(server, 'GET', '/api/me', { cookie: admin.cookie });
    const me = (await response.json()) as MeResponse;
    expect(me.mustEnrolTwoFactor).toBe(true);
    expect('waitingAccounts' in me).toBe(false);
  });

  test('an administrator reads it with who they are, nobody else does, and a decision lowers it', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const other = await aLinkPerson(server, 'not-an-admin', {});
    const me = async (cookie: string): Promise<MeResponse> =>
      (await (await call(server, 'GET', '/api/me', { cookie })).json()) as MeResponse;
    const before = (await me(admin.cookie)).waitingAccounts ?? 0;
    const person = await anApplicant(server);
    expect((await me(admin.cookie)).waitingAccounts).toBe(before + 1);
    expect('waitingAccounts' in (await me(other.cookie))).toBe(false);
    await call(server, 'POST', `/api/server/users/${person.id}/admission`, {
      body: { decision: 'denied' },
      cookie: admin.cookie,
    });
    expect((await me(admin.cookie)).waitingAccounts).toBe(before);
  });
});
