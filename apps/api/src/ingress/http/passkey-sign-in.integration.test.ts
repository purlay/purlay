/**
 * Signing in with a passkey through the real application (#2517, D-566): what makes a session, what it leaves in the rows, and
 * every answer that makes none, which is one and the same. The device is in software (`testing/software-authenticator.ts`).
 *
 * On a database of its own: the library commits through its own connection. What happens at the same moment is in
 * `passkey-sign-in-race.integration.test.ts`.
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
  type Selectable,
  type SessionAuthenticationEvidence,
} from '@purlay/db';
import { PASSKEY_ATTEMPTS_PER_NETWORK } from '../../modules/auth/passkey-sign-in';
import { passkeyAdditionIdentifier } from '../../modules/auth/held-passkeys';
import { COMPANY_SESSION_COOKIE, PASSKEY_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import {
  ask,
  askForOptions,
  cookieOf,
  send,
  sessionCookieOf,
  signInWith,
} from '../../testing/passkey-sign-in';
import { aHeldPasskey, type HeldPasskey } from '../../testing/passkeys';
import {
  aClient,
  aLinkPerson,
  aLinkServer,
  call,
  OLD,
  ORIGIN,
  turnSecondStepOn,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import type { Said } from '../../testing/software-authenticator';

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

interface Holder {
  readonly server: LinkTestServer;
  readonly person: LinkPerson;
  readonly key: HeldPasskey;
}

const aHolder = async (
  name: string,
  made: Parameters<typeof aHeldPasskey>[3] = {},
  server = aLinkServer(db),
): Promise<Holder> => {
  const person = await aLinkPerson(server, name);
  return { server, person, key: await aHeldPasskey(db, person.userId, ORIGIN, made) };
};

const rowOf = async (
  passkeyId: string,
): Promise<{ counter: number; last_sign_in_at: Date | null } | undefined> => {
  const row = await db
    .selectFrom('passkeys')
    .select(['counter', 'last_sign_in_at'])
    .where('id', '=', passkeyId)
    .executeTakeFirst();
  return row && { counter: Number(row.counter), last_sign_in_at: row.last_sign_in_at };
};

const openings = async (userId: string): Promise<Selectable<SessionAuthenticationEvidence>[]> =>
  await db
    .selectFrom('session_authentication_evidence')
    .selectAll()
    .where('user_id', '=', userId)
    .execute();

const challenges = async (): Promise<number> =>
  (
    await db
      .selectFrom('verifications')
      .select('id')
      .where('identifier', 'like', 'passkey-sign-in:%')
      .execute()
  ).length;

const counters = async (): Promise<Record<string, number>> =>
  Object.fromEntries(
    (
      await db
        .selectFrom('rate_limits')
        .select(['key', 'count'])
        .where('key', 'like', 'purlay:passkey-sign-in:%')
        .execute()
    ).map(({ key, count }) => [key.split(':')[2] ?? '', count]),
  );

/** Everything of an answer a client can see but the day it was given on. */
const seen = async (response: Response): Promise<unknown> => ({
  status: response.status,
  headers: [...response.headers].filter(([name]) => name !== 'date' && name !== 'x-request-id'),
  body: await response.text(),
});

/** Refused as every other, and nothing opened by it. */
const expectRefused = async ({ person, server }: Holder, response: Response): Promise<void> => {
  expect(response.status).toBe(401);
  expect(await response.json()).toEqual({
    code: 'PASSKEY_REFUSED',
    message: 'That passkey did not sign in.',
  });
  expect(response.headers.getSetCookie()).toEqual([]);
  expect(await openings(person.userId)).toEqual([]);
  expect(server.logged()).not.toContain(person.email);
};

describe('integration: signing in with a passkey', () => {
  test('opens a session of the key’s person, with the second step on and no code asked', async () => {
    const holder = await aHolder('passkey-signs-in');
    const { server, person, key } = holder;
    await turnSecondStepOn(server, person, Date.now());
    const now = server.clock.now();
    const asked = await ask(server);
    const answer = await send(server, asked, key.device.answer(asked.options));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ success: true });
    expect(cookieOf(answer, TWO_FACTOR_COOKIE)).toBe('');
    expect(answer.headers.getSetCookie()).toContain(
      `${PASSKEY_COOKIE}=; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=0`,
    );
    const cookie = sessionCookieOf(answer);
    const me = await call(server, 'GET', '/api/me', { cookie });
    expect(me.status).toBe(200);
    expect(JSON.stringify(await me.json())).toContain(person.userId);

    const opened = (await openings(person.userId)).filter(({ method }) => method === 'passkey');
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatchObject({
      method: 'passkey',
      authenticated_at: now,
      // A passkey is no app's code: a workspace that asks for its second step asks for the code still.
      global_mfa_method: null,
      global_mfa_factor_id: null,
      global_mfa_verified_at: null,
    });
    expect(await rowOf(key.id)).toEqual({ counter: 1, last_sign_in_at: now });
    const places = await call(server, 'GET', '/api/me/sessions', { cookie });
    expect(JSON.stringify(await places.json())).toContain('"openedBy":"passkey"');
  });

  test('the options name nobody, are not kept by a cache, and tie the challenge to this browser', async () => {
    const { server } = await aHolder('passkey-options');
    const response = await askForOptions(server);
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    const [line, ...more] = response.headers.getSetCookie();
    expect(more).toEqual([]);
    expect(line).toMatch(
      new RegExp(
        `^${PASSKEY_COOKIE}=[0-9a-f]{64}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=300$`,
      ),
    );
    const options = (await response.json()) as Record<string, unknown>;
    expect(Object.keys(options).sort()).toEqual([
      'challenge',
      'rpId',
      'timeout',
      'userVerification',
    ]);
    const token = /=([0-9a-f]{64});/.exec(line ?? '')?.[1] ?? '';
    const kept = await db
      .selectFrom('verifications')
      .select(['identifier', 'value'])
      .where('value', '=', String(options['challenge']))
      .executeTakeFirstOrThrow();
    expect(kept.identifier).toStartWith('passkey-sign-in:');
    expect(kept.identifier).not.toContain(token);
  });

  test('a challenge is answered once: the same answer again, and another by it, open nothing', async () => {
    const { server, person, key } = await aHolder('passkey-replay');
    const asked = await ask(server);
    const answer = key.device.answer(asked.options);
    expect((await send(server, asked, answer)).status).toBe(200);
    expect((await send(server, asked, answer)).status).toBe(401);
    expect((await send(server, asked, key.device.answer(asked.options))).status).toBe(401);
    expect(await openings(person.userId)).toHaveLength(1);
  });

  test('a refused answer has spent its challenge too', async () => {
    const holder = await aHolder('passkey-spent');
    const { server, key } = holder;
    const before = await challenges();
    const asked = await ask(server);
    expect(await challenges()).toBe(before + 1);
    await expectRefused(holder, await send(server, asked, { not: 'an answer' }));
    expect(await challenges()).toBe(before);
    await expectRefused(holder, await send(server, asked, key.device.answer(asked.options)));
  });

  test.each<[string, Said]>([
    ['whose device did not verify its user', { userVerified: false }],
    ['from another page', { origin: 'https://evil.example' }],
    ['from a page in a frame of another origin', { crossOrigin: true }],
    ['for another host', { rpId: 'evil.example' }],
    ['over another challenge', { challenge: 'YW5vdGhlcg' }],
    ['that names another person', { userHandle: Buffer.alloc(16, 7).toString('base64url') }],
    ['that names nobody', { userHandle: null }],
    ['whose key can be backed up all at once', { backupEligible: true }],
    ['of the other ceremony', { type: 'webauthn.create' }],
  ])('an answer %s is refused', async (_which, said) => {
    const holder = await aHolder('passkey-refused');
    await expectRefused(holder, await signInWith(holder.server, holder.key, said));
    expect(await rowOf(holder.key.id)).toEqual({ counter: 0, last_sign_in_at: null });
    // And the key goes on signing in.
    expect((await signInWith(holder.server, holder.key)).status).toBe(200);
  });

  test('a counter that stands or falls is refused and written down, and the key stays', async () => {
    const { server, person, key } = await aHolder('passkey-counter');
    expect((await signInWith(server, key, { counter: 5 })).status).toBe(200);
    for (const counter of [5, 4, 0]) {
      expect((await signInWith(server, key, { counter })).status).toBe(401);
      expect((await rowOf(key.id))?.counter).toBe(5);
    }
    expect(await openings(person.userId)).toHaveLength(1);
    expect(server.logged()).toContain('counter that did not rise');
    expect(server.logged()).toContain(key.id);
    expect(server.logged()).not.toContain(key.credentialId);
    expect((await signInWith(server, key, { counter: 6 })).status).toBe(200);
  });

  test('a key that keeps no counter says 0 every time and signs in every time', async () => {
    const { server, person, key } = await aHolder('passkey-synced', {
      counts: false,
      backupEligible: true,
    });
    expect((await signInWith(server, key)).status).toBe(200);
    expect((await signInWith(server, key)).status).toBe(200);
    expect(await openings(person.userId)).toHaveLength(2);
  });

  test('no cookie, and the cookie of another browser, open nothing', async () => {
    const holder = await aHolder('passkey-browser');
    const { server, key } = holder;
    const mine = await ask(server);
    const other = await ask(server);
    const without = { ...mine, cookie: '' };
    await expectRefused(holder, await send(server, without, key.device.answer(mine.options)));
    await expectRefused(holder, await send(server, other, key.device.answer(mine.options)));
    // The first browser's challenge was touched by neither.
    expect((await send(server, mine, key.device.answer(mine.options))).status).toBe(200);
  });

  test('a challenge ends after five minutes', async () => {
    const holder = await aHolder('passkey-late');
    const { server, key } = holder;
    const late = await ask(server);
    server.clock.advance(5 * 60_000);
    await expectRefused(holder, await send(server, late, key.device.answer(late.options)));
    const inTime = await ask(server);
    server.clock.advance(5 * 60_000 - 1);
    expect((await send(server, inTime, key.device.answer(inTime.options))).status).toBe(200);
  });

  test('the challenge of an addition signs nobody in', async () => {
    const holder = await aHolder('passkey-addition');
    const { server, person, key } = holder;
    const challenge = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    const identifier = passkeyAdditionIdentifier(person.userId);
    await db
      .insertInto('verifications')
      .values({
        id: crypto.randomUUID(),
        identifier,
        value: challenge,
        expires_at: new Date(server.clock.now().getTime() + 60_000),
      })
      .execute();
    const cookie = `${PASSKEY_COOKIE}=${person.userId}`;
    const answer = key.device.answer({ challenge, rpId: 'purlay.test' });
    await expectRefused(holder, await send(server, { cookie, client: aClient() }, answer));
    const asked = await ask(server);
    await expectRefused(holder, await send(server, asked, answer));
    expect(
      await db
        .selectFrom('verifications')
        .select('id')
        .where('identifier', '=', identifier)
        .execute(),
    ).toHaveLength(1);
  });

  test.each([
    ['suspended', { suspended_at: new Date() }],
    ['erased', { deleted_at: new Date() }],
  ])('an account that is %s is refused, and its key has no day', async (_which, state) => {
    const holder = await aHolder('passkey-closed');
    await db.updateTable('users').set(state).where('id', '=', holder.person.userId).execute();
    await expectRefused(holder, await signInWith(holder.server, holder.key));
    expect((await rowOf(holder.key.id))?.last_sign_in_at).toBeNull();
  });

  test.each(['pending', 'denied'] as const)(
    'an account that is %s is answered as its password is',
    async (admission) => {
      const { server, person, key } = await aHolder(`passkey-${admission}`);
      await db
        .updateTable('users')
        .set({ admission_state: admission })
        .where('id', '=', person.userId)
        .execute();
      const outcome = async (signedIn: Response): Promise<unknown> => {
        const me = await call(server, 'GET', '/api/me', { cookie: sessionCookieOf(signedIn) });
        return { signedIn: signedIn.status, me: me.status, says: await me.text() };
      };
      const byPassword = await call(server, 'POST', '/auth/sign-in/email', {
        body: { email: person.email, password: OLD },
      });
      const said = (await outcome(byPassword)) as { says: string };
      const byKey = (await outcome(await signInWith(server, key))) as { says: string };
      const withoutId = (text: string): string => text.replace(/"requestId":"[^"]*"/, '');
      expect({ ...byKey, says: withoutId(byKey.says) }).toEqual({
        ...said,
        says: withoutId(said.says),
      });
    },
  );

  test.each(['oidc', 'company:a-connection'])(
    'an account %s signs in is refused, its key from before too',
    async (providerId) => {
      const holder = await aHolder('passkey-organisation');
      await db
        .insertInto('accounts')
        .values({
          user_id: holder.person.userId,
          provider_id: providerId,
          account_id: crypto.randomUUID(),
        })
        .execute();
      await expectRefused(holder, await signInWith(holder.server, holder.key));
      expect(await rowOf(holder.key.id)).toEqual({ counter: 0, last_sign_in_at: null });
    },
  );

  test('a key of the host the server had before is refused', async () => {
    const holder = await aHolder('passkey-moved');
    await db
      .updateTable('passkeys')
      .set({ rp_id: 'old.example.test' })
      .where('id', '=', holder.key.id)
      .execute();
    await expectRefused(holder, await signInWith(holder.server, holder.key));
  });

  test('an unknown key and a wrong signature are answered alike, to the last byte', async () => {
    const { server, key } = await aHolder('passkey-alike');
    const unknown = await ask(server);
    const answer = key.device.answer(unknown.options);
    const name = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    const ofNobody = await seen(await send(server, unknown, { ...answer, id: name, rawId: name }));
    const wrong = await ask(server);
    const signed = key.device.answer(wrong.options);
    const { signature } = key.device.answer(wrong.options, { counter: 99 }).response;
    const response = { ...signed.response, signature };
    const wrongly = await seen(await send(server, wrong, { ...signed, response }));
    expect(wrongly).toEqual(ofNobody);
    expect(await seen(await send(server, wrong, signed))).toEqual(ofNobody);
  });

  test('a field the contract did not declare is refused, to the byte as any other answer (D-57)', async () => {
    const holder = await aHolder('passkey-undeclared');
    const { server, key } = holder;
    const unknown = await ask(server);
    const name = Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('base64url');
    const answer = key.device.answer(unknown.options);
    const ofNobody = await seen(await send(server, unknown, { ...answer, id: name, rawId: name }));
    for (const more of [{ more: 'x' }, { clientExtensionResults: {} }]) {
      const asked = await ask(server);
      const body = { ...key.device.answer(asked.options), ...more };
      expect(await seen(await send(server, asked, body))).toEqual(ofNobody);
    }
    // The same key's sound answer signs in, so it was the field that was refused.
    expect((await signInWith(server, key)).status).toBe(200);
  });

  test.each<[string, unknown]>([
    ['nothing', undefined],
    ['null', null],
    ['a list', []],
    [
      'a NUL in the key’s name',
      { id: 'a\u0000', rawId: 'a\u0000', type: 'public-key', response: {} },
    ],
    [
      'fields of nonsense',
      {
        id: 'YQ',
        rawId: 'YQ',
        type: 'public-key',
        response: {
          clientDataJSON: 'YQ',
          authenticatorData: 'YQ',
          signature: 'YQ',
          userHandle: 'YQ',
        },
      },
    ],
  ])('%s is refused as any other answer', async (_which, body) => {
    const holder = await aHolder('passkey-shape');
    await expectRefused(holder, await send(holder.server, await ask(holder.server), body));
  });

  test('a known key with nonsense signed is refused, and the server does not fail', async () => {
    const holder = await aHolder('passkey-nonsense');
    const { server, key } = holder;
    const asked = await ask(server);
    const sound = key.device.answer(asked.options);
    const response = { ...sound.response, clientDataJSON: 'YQ', authenticatorData: 'YQ' };
    await expectRefused(holder, await send(server, asked, { ...sound, response }));
  });

  test('an answer sent from another site is refused before its challenge is spent', async () => {
    const { server, key } = await aHolder('passkey-other-site');
    const asked = await ask(server);
    const request = new Request(`${ORIGIN}/auth/sign-in/passkey`, {
      method: 'POST',
      headers: {
        origin: 'https://evil.example',
        'content-type': 'application/json',
        cookie: asked.cookie,
      },
      body: JSON.stringify(key.device.answer(asked.options)),
    });
    expect((await server.app.handle(request)).status).toBe(403);
    expect((await send(server, asked, key.device.answer(asked.options))).status).toBe(200);
  });

  test.each([
    ['a body that is no JSON', '{"id":', 400],
    ['a body past the edge’s bound', JSON.stringify({ id: 'a'.repeat(2 ** 21) }), 413],
  ])('%s is turned away and leaves the challenge', async (_which, body, status) => {
    const { server, key } = await aHolder('passkey-unread');
    const asked = await ask(server);
    const request = new Request(`${ORIGIN}/auth/sign-in/passkey`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(body)),
        cookie: asked.cookie,
      },
      body,
    });
    expect((await server.app.handle(request)).status).toBe(status);
    expect((await send(server, asked, key.device.answer(asked.options))).status).toBe(200);
  });

  test('a company’s cookie in the browser does not stand in the way and goes', async () => {
    const { server, key } = await aHolder('passkey-company');
    const asked = await ask(server);
    const cookie = `${asked.cookie}; ${COMPANY_SESSION_COOKIE}=of-a-company.signature`;
    const answer = await send(server, { ...asked, cookie }, key.device.answer(asked.options));
    expect(answer.status).toBe(200);
    expect(sessionCookieOf(answer)).not.toBe('');
    expect(
      answer.headers.getSetCookie().some((line) => line.startsWith(`${COMPANY_SESSION_COOKIE}=;`)),
    ).toBe(true);
  });

  test('a path written otherwise makes no session outside the transaction', async () => {
    const holder = await aHolder('passkey-slash');
    const { server, key } = holder;
    const asked = await ask(server);
    const response = await call(server, 'POST', '/auth/sign-in/passkey/', {
      body: key.device.answer(asked.options),
      cookie: asked.cookie,
    });
    expect(response.status).toBe(404);
    expect(await openings(holder.person.userId)).toEqual([]);
  });

  test('a server that requires the second step holds an account without one back, as after any sign-in', async () => {
    const server = aLinkServer(db, {
      auth: { signInPolicy: { requireTwoFactor: true, passwordSignIn: true } },
    });
    const { key } = await aHolder('passkey-owes', {}, server);
    const signedIn = await signInWith(server, key);
    expect(signedIn.status).toBe(200);
    const rooms = await call(server, 'GET', '/api/workspaces', {
      cookie: sessionCookieOf(signedIn),
    });
    expect(rooms.status).toBe(403);
    expect(await rooms.text()).toContain('TWO_FACTOR_REQUIRED');
  });
});

describe('integration: how often a network may try a passkey', () => {
  test('a sign-in that worked spends nothing; one that did not, a start and an answer', async () => {
    const { server, key } = await aHolder('passkey-counted');
    expect((await signInWith(server, key)).status).toBe(200);
    expect(await counters()).toEqual({ start: 0, answer: 0 });
    await sql`delete from rate_limits`.execute(db);
    expect((await signInWith(server, key, { userVerified: false })).status).toBe(401);
    expect(await counters()).toEqual({ start: 1, answer: 1 });
  });

  test('past a hundred the network waits, for either route, and another network does not', async () => {
    const holder = await aHolder('passkey-limit');
    const { server, key } = holder;
    const client = aClient();
    const asked = await ask(server, client);
    for (let more = 1; more < PASSKEY_ATTEMPTS_PER_NETWORK; more += 1)
      expect((await askForOptions(server, client)).status).toBe(200);
    const over = await askForOptions(server, client);
    expect(over.status).toBe(429);
    expect(over.headers.get('retry-after')).toBe('900');
    expect(await over.json()).toMatchObject({ code: 'RATE_LIMITED' });
    expect((await counters())['start']).toBe(PASSKEY_ATTEMPTS_PER_NETWORK);

    const nobody = { cookie: '', client };
    for (let sent = 0; sent < PASSKEY_ATTEMPTS_PER_NETWORK; sent += 1)
      expect((await send(server, nobody, {})).status).toBe(401);
    const right = key.device.answer(asked.options);
    expect((await send(server, asked, right)).status).toBe(429);
    await expectRefused(holder, await send(server, { cookie: '', client: aClient() }, {}));
    // Refused before it was read: from a network that may ask, the same answer signs in.
    expect((await send(server, { ...asked, client: aClient() }, right)).status).toBe(200);
    server.clock.advance(15 * 60_000);
    expect((await askForOptions(server, client)).status).toBe(200);
  });
});

describe('integration: a server no passkey can be made for', () => {
  test.each(['http://purlay.test', 'https://203.0.113.7'])(
    '%s has no such route',
    async (baseUrl) => {
      const server = aLinkServer(db, { auth: { baseUrl } });
      for (const path of ['/auth/sign-in/passkey/options', '/auth/sign-in/passkey']) {
        const response = await call(server, 'POST', path, { body: {} });
        expect(response.status).toBe(404);
        expect(await response.text()).toContain('ROUTE_NOT_FOUND');
      }
      const methods = (await (await call(server, 'GET', '/api/auth/methods')).json()) as object;
      expect(methods).toMatchObject({ passkey: false });
    },
  );

  test('one it can be made for says so', async () => {
    const methods = (await (
      await call(aLinkServer(db), 'GET', '/api/auth/methods')
    ).json()) as object;
    expect(methods).toMatchObject({ passkey: true });
  });
});
