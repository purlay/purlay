/**
 * A change of address beside what happens at the same moment (D-565): the link opened twice at once, two accounts that take
 * one address, a second request as the first is confirmed, and a change given up as it is confirmed. Each pair meets at a row
 * the test holds, never by the clock, and exactly one end is true after it. And a sign-in under way by the address that is
 * left, by every way that goes by an address.
 *
 * On a database of its own with real connections. Beside an erasure, a password reset and a suspension:
 * `erasure-order.integration.test.ts`.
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
  createDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { EMAIL_CHANGE_TTL_MINUTES } from '@purlay/types';
import { hashPassword } from 'better-auth/crypto';
import type { AuthDependencies } from '../../modules/auth/better-auth';
import { holdPersonRow } from '../../modules/auth/person-locks';
import { SESSION_COOKIE } from '../../platform/cookies';
import { randomToken, tokenDigest } from '../../platform/tokens';
import {
  aGitHubFor,
  aGitHubPerson,
  cookiesFrom,
  returnFromGitHub,
  startGitHubSignIn,
  type GitHubStub,
} from '../../testing/github-sign-in';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { aGoogleStub, returnFromGoogle, startGoogleSignIn } from '../../testing/google-sign-in';
import { returnFromOidc, startOidcSignIn } from '../../testing/oidc-sign-in';
import { anOidcStub, OIDC_STUB_CREDENTIALS, type OidcStub } from '../../testing/oidc-stub';
import {
  aLinkPerson,
  aLinkServer,
  call,
  NEW,
  OLD,
  ORIGIN,
  trailOf,
  turnSecondStepOn,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';
import { codeAt } from '../../testing/totp';

setDefaultTimeout(60_000);

let cloned: ClonedDatabase;
let db: Executor;
/** The server's own connections, beside the one that holds the row. */
let pool: ReturnType<typeof createDatabase>;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 8 });
}, CLONE_HOOK_MS);
afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`delete from rate_limits`.execute(db);
});

const aNewAddress = (): string => `race-${crypto.randomUUID()}@example.test`;

const ask = async (
  server: LinkTestServer,
  { cookie }: LinkPerson,
  email: string,
): Promise<Response> => {
  const answer = await call(server, 'POST', '/api/me/email-change', {
    cookie,
    body: { email, password: OLD },
  });
  await server.app.settled();
  return answer;
};

const aChange = async (
  server: LinkTestServer,
  person: LinkPerson,
  email: string,
): Promise<string> => {
  expect((await ask(server, person, email)).status).toBe(202);
  const letter = server.letters.findLast(({ to }) => to === email);
  const token = /\/sign-in\/address#([0-9a-f]{64})/.exec(letter?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no link in a letter to the new address');
  return token;
};

/** The token of a change the person's other device asked for, written as the asking does: the proof has tests of its own. */
const aTokenFor = async (
  server: LinkTestServer,
  person: LinkPerson,
  { sessionId }: { readonly sessionId: string },
): Promise<string> => {
  const token = randomToken();
  const now = server.clock.now();
  await db
    .insertInto('email_changes')
    .values({
      user_id: person.userId,
      session_id: sessionId,
      email: aNewAddress(),
      token_digest: await tokenDigest(token),
      requested_at: now,
      expires_at: new Date(now.getTime() + EMAIL_CHANGE_TTL_MINUTES * 60_000),
    })
    .execute();
  return token;
};

/** The first steps of the person that wait for a code. */
const stepsOf = async (userId: string): Promise<{ identifier: string }[]> =>
  await db
    .selectFrom('verifications')
    .select('identifier')
    .where('identifier', 'like', 'native-primary-2fa:%')
    .where('value', 'like', `%${userId}%`)
    .execute();

const identitiesOf = async (userId: string): Promise<string[]> =>
  (
    await db.selectFrom('accounts').select('provider_id').where('user_id', '=', userId).execute()
  ).map((account) => account.provider_id);

const confirm = async (
  server: LinkTestServer,
  token: string,
  { cookie }: Pick<LinkPerson, 'cookie'>,
): Promise<Response> =>
  await call(server, 'POST', '/api/auth/email-change/confirm', { body: { token }, cookie });

/** Another session of the person: one that did not ask for the change. */
const anotherDevice = async (
  server: LinkTestServer,
  userId: string,
): Promise<{ readonly cookie: string; readonly sessionId: string }> => {
  const { token, sessionId } = await aSession(db, server.clock, userId);
  return { cookie: `${SESSION_COOKIE}=${token}`, sessionId };
};

const sessionsOf = async (userId: string): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', userId).execute()).map(
    (session) => session.id,
  );

const emailOf = async (userId: string): Promise<string> =>
  (await db.selectFrom('users').select('email').where('id', '=', userId).executeTakeFirstOrThrow())
    .email;

/** Both sent while the rows of these people are held, so both have begun before either can end. */
const answersAtOnce = async (
  people: readonly LinkPerson[],
  acts: readonly (() => Promise<Response>)[],
): Promise<Response[]> => {
  const sent: Promise<Response>[] = [];
  await db.transaction().execute(async (holding) => {
    await holding
      .selectFrom('users')
      .select('id')
      .where(
        'id',
        'in',
        people.map((person) => person.userId),
      )
      .orderBy('id')
      .forUpdate()
      .execute();
    for (const act of acts) {
      sent.push(act());
      await waitingFor(db, sent.length);
    }
  });
  return await Promise.all(sent);
};

const atOnce = async (...of: Parameters<typeof answersAtOnce>): Promise<number[]> =>
  (await answersAtOnce(...of)).map((answer) => answer.status);

describe('integration: a change of address beside another act', () => {
  test('the link opened twice at once: it is done once, and one letter says so', async () => {
    const server = aLinkServer(pool);
    const person = await aLinkPerson(server, 'ecr');
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    const before = server.letters.length;
    const spend = async (): Promise<Response> => await confirm(server, token, person);
    const answers = await atOnce([person], [spend, spend]);
    expect(answers.toSorted()).toEqual([204, 404]);
    expect(await emailOf(person.userId)).toBe(address);
    expect(server.letters.length - before).toBe(1);
    expect((await trailOf(db, person.userId)).map(({ action }) => action)).toEqual([
      'account.email_change_asked',
      'account.email_changed',
    ]);
  });

  test.each([
    [
      'the password',
      'password',
      async (holding: Executor, userId: string): Promise<void> => {
        await holding
          .updateTable('accounts')
          .set({ password: await hashPassword(NEW) })
          .where('user_id', '=', userId)
          .execute();
      },
    ],
    [
      'the second step',
      'code',
      async (holding: Executor, userId: string): Promise<void> => {
        await holding
          .updateTable('users')
          .set({ two_factor_enabled: true })
          .where('id', '=', userId)
          .execute();
      },
    ],
  ] as const)(
    '%s changed while the address is asked for: what was proved is asked for again',
    async (_what, field, change) => {
      const server = aLinkServer(pool);
      const person = await aLinkPerson(server, 'ecr');
      const sent = await db.transaction().execute(async (holding) => {
        await holdPersonRow(holding, person.userId);
        const asking = ask(server, person, aNewAddress());
        await waitingFor(db, 1);
        await change(holding, person.userId);
        return { asking };
      });
      const answer = await sent.asking;
      const { error } = (await answer.json()) as {
        error: { details: { fields: Record<string, string> } };
      };
      expect([answer.status, Object.keys(error.details.fields)]).toEqual([400, [field]]);
      expect(server.letters).toEqual([]);
      expect(await trailOf(db, person.userId)).toEqual([]);
    },
  );

  test('two accounts that take one address at once: one has it, the other keeps its own', async () => {
    const server = aLinkServer(pool);
    const people = [await aLinkPerson(server, 'ecr-one'), await aLinkPerson(server, 'ecr-two')];
    const address = aNewAddress();
    const acts: (() => Promise<Response>)[] = [];
    for (const person of people) {
      const token = await aChange(server, person, address);
      acts.push(async () => await confirm(server, token, person));
    }
    const answers = await atOnce(people, acts);
    expect(answers.toSorted()).toEqual([204, 404]);
    for (const [index, person] of people.entries())
      expect(await emailOf(person.userId)).toBe(answers[index] === 204 ? address : person.email);
  });

  test('another address asked for as the first is confirmed on another device: the second finds its session gone', async () => {
    const server = aLinkServer(pool);
    const person = await aLinkPerson(server, 'ecr');
    const device = await anotherDevice(server, person.userId);
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    const answers = await atOnce(
      [person],
      [
        async (): Promise<Response> => await confirm(server, token, device),
        async (): Promise<Response> => await ask(server, person, aNewAddress()),
      ],
    );
    expect(answers).toEqual([204, 401]);
    expect(await emailOf(person.userId)).toBe(address);
    expect(
      await db
        .selectFrom('email_changes')
        .select('user_id')
        .where('user_id', '=', person.userId)
        .execute(),
    ).toEqual([]);
  });

  test('the session it is confirmed in signed out at the same moment: nothing is done, and the link is not spent', async () => {
    const server = aLinkServer(pool);
    const person = await aLinkPerson(server, 'ecr');
    const device = await anotherDevice(server, person.userId);
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    const sent = await db.transaction().execute(async (holding) => {
      await holding.deleteFrom('sessions').where('id', '=', device.sessionId).execute();
      const confirming = confirm(server, token, device);
      await waitingFor(db, 1);
      return { confirming };
    });
    expect((await sent.confirming).status).toBe(403);
    expect(await emailOf(person.userId)).toBe(person.email);
    expect((await confirm(server, token, person)).status).toBe(204);
    expect(await emailOf(person.userId)).toBe(address);
  });

  test.each([true, false])(
    'given up as it is confirmed, given up first: %p',
    async (givenUpFirst) => {
      const server = aLinkServer(pool);
      const person = await aLinkPerson(server, 'ecr');
      const address = aNewAddress();
      const token = await aChange(server, person, address);
      const spend = async (): Promise<Response> => await confirm(server, token, person);
      const giveUp = async (): Promise<Response> =>
        await call(server, 'DELETE', '/api/me/email-change', { cookie: person.cookie });
      const answers = await atOnce([person], givenUpFirst ? [giveUp, spend] : [spend, giveUp]);
      // Nothing to give up any more is as good.
      expect(answers).toEqual(givenUpFirst ? [204, 404] : [204, 204]);
      expect(await emailOf(person.userId)).toBe(givenUpFirst ? person.email : address);
    },
  );
});

/** A server and a person on it, and a sign-in of theirs by the address they have now, one request from its end. */
interface UnderWay {
  readonly server: LinkTestServer;
  readonly person: LinkPerson;
  readonly signIn: () => Promise<Response>;
}

const byPassword = async (): Promise<UnderWay> => {
  const server = aLinkServer(pool);
  const person = await aLinkPerson(server, 'ecw');
  return {
    server,
    person,
    signIn: async () =>
      await call(server, 'POST', '/auth/sign-in/email', {
        body: { email: person.email, password: OLD },
      }),
  };
};

const byLetter = async (secondStep = false): Promise<UnderWay> => {
  const server = aLinkServer(pool);
  const person = await aLinkPerson(server, 'ecw');
  if (secondStep) await turnSecondStepOn(server, person, Date.now());
  await call(server, 'POST', '/auth/email', { body: { email: person.email, locale: 'en' } });
  await server.app.settled();
  const token = /\/sign-in\/email#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no link to sign in');
  return {
    server,
    person,
    signIn: async () => await call(server, 'POST', '/auth/email/consume', { body: { token } }),
  };
};

const byCode = async (): Promise<UnderWay> => {
  const server = aLinkServer(pool);
  const person = await aLinkPerson(server, 'ecw');
  const now = Date.now();
  const key = await turnSecondStepOn(server, person, now);
  const first = await call(server, 'POST', '/auth/sign-in/email', {
    body: { email: person.email, password: OLD },
  });
  const waiting = cookiesFrom(first);
  return {
    server,
    person,
    signIn: async () =>
      await call(server, 'POST', '/auth/two-factor/verify-totp', {
        cookie: waiting,
        body: { code: codeAt(key, now, 1) },
      }),
  };
};

const NO_PROVIDER = {
  github: undefined,
  google: undefined,
  oidc: undefined,
  signUp: 'open',
} as const;

const byGitHub = async (): Promise<UnderWay> => {
  const { promise: github, resolve } = Promise.withResolvers<GitHubStub>();
  const server = aLinkServer(pool, {
    auth: {
      settings: { ...NO_PROVIDER, github: GITHUB_STUB_CREDENTIALS },
      fetch: async (...asked) => await (await github).fetch(...asked),
    },
  });
  const person = await aLinkPerson(server, 'ecw');
  const stub = aGitHubFor(aGitHubPerson(undefined, { email: person.email }));
  resolve(stub);
  const started = await startGitHubSignIn(server.app, ORIGIN, stub);
  return {
    server,
    person,
    signIn: async () => await returnFromGitHub(server.app, ORIGIN, started),
  };
};

/** Google and the company's single sign-on speak one protocol: the double is told whom it signs in once the person is there. */
const byOpenId = async (
  startedWith: (stub: OidcStub) => Pick<AuthDependencies, 'settings'> & Partial<AuthDependencies>,
  stubFor: (email: string) => Promise<OidcStub>,
  start: (server: LinkTestServer, stub: OidcStub) => Promise<() => Promise<Response>>,
): Promise<UnderWay> => {
  const person = await aLinkPerson(aLinkServer(pool), 'ecw');
  const stub = await stubFor(person.email);
  const server = aLinkServer(pool, { auth: { ...startedWith(stub), fetch: stub.fetch } });
  return { server, person, signIn: await start(server, stub) };
};

const byGoogle = async (): Promise<UnderWay> =>
  await byOpenId(
    (stub) => ({
      settings: { ...NO_PROVIDER, google: OIDC_STUB_CREDENTIALS },
      googleIssuer: stub.issuer(),
    }),
    // Google's own say on an address is taken for its organisation's domain.
    async (email) => await aGoogleStub({ sub: email, email, hd: email.split('@')[1] }),
    async ({ app }, stub) => {
      const started = await startGoogleSignIn(app, ORIGIN, stub);
      return async () => await returnFromGoogle(app, ORIGIN, started);
    },
  );

const bySingleSignOn = async (): Promise<UnderWay> =>
  await byOpenId(
    (stub) => ({
      settings: {
        ...NO_PROVIDER,
        oidc: { issuer: stub.issuer(), ...OIDC_STUB_CREDENTIALS, name: undefined },
      },
    }),
    async (email) => await anOidcStub({ sub: email, email }),
    async ({ app }, stub) => {
      const started = await startOidcSignIn(app, ORIGIN, stub);
      return async () => await returnFromOidc(app, ORIGIN, started);
    },
  );

const WAYS = [
  ['a password', byPassword, false],
  ['a letter', async (): Promise<UnderWay> => await byLetter(), false],
  ['a letter before its code', async (): Promise<UnderWay> => await byLetter(true), false],
  ['the code after a password', byCode, false],
  ['GitHub, not linked yet', byGitHub, true],
  ['Google, not linked yet', byGoogle, true],
  ['single sign-on, not linked yet', bySingleSignOn, true],
] as const;

describe('integration: a sign-in under way by the address that is left', () => {
  test.each(WAYS)(
    '%s: confirmed first, it opens no session and writes no identity',
    async (_way, begin, links) => {
      const { server, person, signIn } = await begin();
      const asking = await anotherDevice(server, person.userId);
      const token = await aTokenFor(server, person, asking);
      const [done, refused] = await answersAtOnce(
        [person],
        [async (): Promise<Response> => await confirm(server, token, asking), signIn],
      );
      expect(done?.status).toBe(204);
      expect(cookiesFrom(refused ?? new Response())).not.toContain(`${SESSION_COOKIE}=`);
      if (links) {
        expect(refused?.headers.get('location')).toContain('error=expired');
        expect(await identitiesOf(person.userId)).toEqual(['credential']);
      } else expect([401, 404]).toContain(refused?.status ?? 0);
      expect(await sessionsOf(person.userId)).toEqual([asking.sessionId]);
    },
  );

  test.each(WAYS.filter(([, begin]) => begin !== bySingleSignOn))(
    '%s: signed in first, its session ends with the others',
    async (_way, begin, links) => {
      const { server, person, signIn } = await begin();
      const asking = await anotherDevice(server, person.userId);
      const token = await aTokenFor(server, person, asking);
      const [first, done] = await answersAtOnce(
        [person],
        [signIn, async (): Promise<Response> => await confirm(server, token, asking)],
      );
      expect([first?.ok, done?.status]).toEqual([!links, 204]);
      expect(await sessionsOf(person.userId)).toEqual([asking.sessionId]);
      // An identity whose address was the account's as it was written is the person's, and stays.
      expect(await identitiesOf(person.userId)).toHaveLength(links ? 2 : 1);
    },
  );

  // Not the code after a password: it goes by the step that waits, which the change deletes.
  test.each(WAYS.filter(([, begin]) => begin !== byCode))(
    '%s: the address another one as its last step waits for the person',
    async (_way, begin, links) => {
      const { person, signIn } = await begin();
      const sessions = await sessionsOf(person.userId);
      const sent = await db.transaction().execute(async (holding) => {
        await holdPersonRow(holding, person.userId);
        const signing = signIn();
        await waitingFor(pool, 1);
        await holding
          .updateTable('users')
          .set({ email: aNewAddress() })
          .where('id', '=', person.userId)
          .execute();
        return { signing };
      });
      const answer = await sent.signing;
      expect(answer.ok).toBe(false);
      expect(cookiesFrom(answer)).not.toContain(`${SESSION_COOKIE}=`);
      // Nor does it wait for a code.
      expect(await stepsOf(person.userId)).toEqual([]);
      if (links) expect(await identitiesOf(person.userId)).toEqual(['credential']);
      expect(await sessionsOf(person.userId)).toEqual(sessions);
    },
  );

  test('between the question whose the address is and the identity written, the address cannot change', async () => {
    const { server, person, signIn } = await byGitHub();
    const asking = await anotherDevice(server, person.userId);
    const token = await aTokenFor(server, person, asking);
    const sent = await db.transaction().execute(async (holding) => {
      // Lets the identity be asked about, and not be written.
      await sql`lock table accounts in share mode`.execute(holding);
      const linking = signIn();
      await waitingFor(pool, 1);
      const confirming = confirm(server, token, asking);
      await waitingFor(pool, 2);
      return { linking, confirming };
    });
    await sent.linking;
    expect((await sent.confirming).status).toBe(204);
    expect(await sessionsOf(person.userId)).toEqual([asking.sessionId]);
  });

  test('single sign-on linked first: the account is the organisation’s by then, and its address stays', async () => {
    const { server, person, signIn } = await bySingleSignOn();
    const asking = await anotherDevice(server, person.userId);
    const token = await aTokenFor(server, person, asking);
    const [, refused] = await answersAtOnce(
      [person],
      [signIn, async (): Promise<Response> => await confirm(server, token, asking)],
    );
    expect(refused?.status).toBe(404);
    expect(await emailOf(person.userId)).toBe(person.email);
  });
});
