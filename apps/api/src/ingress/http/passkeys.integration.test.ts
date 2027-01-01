/**
 * A person's own passkeys through the real application (#2517, D-566): what adding one asks for and keeps, what is refused
 * and leaves nothing, the list of the keys and their names. The device is in software (`testing/software-authenticator.ts`).
 *
 * On a database of its own: the library commits through its own connection. What happens at the same moment is in
 * `passkeys-race.integration.test.ts`.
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
  type Database,
  type Executor,
  type Selectable,
} from '@purlay/db';
import {
  MySignIn,
  Passkey,
  PASSKEY_ADD_SIGN_IN_MINUTES,
  PasskeyCreationOptions,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { counted } from '../../modules/auth/counters';
import { secondStepAttemptsKey } from '../../modules/auth/second-step-code';
import { passkeyAdditionIdentifier, passkeyAdditionsKey } from '../../modules/auth/held-passkeys';
import { PASSKEY_ADDITIONS_PER_HOUR, PASSKEYS_PER_PERSON } from '../../modules/auth/passkeys';
import { SESSION_COOKIE } from '../../platform/cookies';
import { aPasskeyRow } from '../../testing/passkeys';
import { signInWith } from '../../testing/passkey-sign-in';
import { aSession } from '../../testing/signed-in';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  OLD,
  ORIGIN,
  turnSecondStepOn,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSoftwareAuthenticator, type Said } from '../../testing/software-authenticator';
import { aWrongCode, codeAt } from '../../testing/totp';

setDefaultTimeout(60_000);

const OPTIONS = '/api/me/passkeys/options';
const ADD = '/api/me/passkeys';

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

interface Owner {
  readonly server: LinkTestServer;
  readonly person: LinkPerson;
}

const anOwner = async (
  name: string,
  made: Parameters<typeof aLinkPerson>[2] = {},
  server = aLinkServer(db),
): Promise<Owner> => ({ server, person: await aLinkPerson(server, name, made) });

type Device = ReturnType<typeof aSoftwareAuthenticator>;
const aDevice = (): Device => aSoftwareAuthenticator({ origin: ORIGIN });

const askFor = async (
  { server, person }: Owner,
  body: unknown = { password: OLD },
  cookie = person.cookie,
): Promise<Response> => await call(server, 'POST', OPTIONS, { body, cookie });

type Options = Parameters<Device['register']>[0] & {
  readonly user: { readonly name: string; readonly displayName: string };
  readonly excludeCredentials: readonly { readonly id: string }[];
};

const optionsOf = async (owner: Owner, body?: unknown): Promise<Options> => {
  const response = await askFor(owner, body);
  if (response.status !== 200) throw new Error(`no options: ${await response.text()}`);
  return (await response.json()) as Options;
};

const send = async (
  { server, person }: Owner,
  body: unknown,
  cookie = person.cookie,
): Promise<Response> => await call(server, 'POST', ADD, { body, cookie });

/** Asked and answered by `device`. */
const addWith = async (
  owner: Owner,
  device: Device = aDevice(),
  said: Said = {},
): Promise<Response> => await send(owner, device.register(await optionsOf(owner), said));

/** Another session of the same person's, as a second browser holds one. */
const aSessionOf = async ({ server, person }: Owner): Promise<string> => {
  const { token } = await aSession(db, server.clock, person.userId);
  return `${SESSION_COOKIE}=${token}`;
};

const rename = async (
  { server, person }: Owner,
  passkeyId: string,
  body: unknown,
): Promise<Response> =>
  await call(server, 'PATCH', `${ADD}/${passkeyId}`, { body, cookie: person.cookie });

const signInCard = async ({ server, person }: Owner): Promise<MySignIn> => {
  const body = await (
    await call(server, 'GET', '/api/me/sign-in', { cookie: person.cookie })
  ).json();
  if (!Value.Check(MySignIn, body)) throw new Error(`no card: ${JSON.stringify(body)}`);
  return body;
};

const rowsOf = async (userId: string): Promise<Selectable<Database['passkeys']>[]> =>
  await db
    .selectFrom('passkeys')
    .selectAll()
    .where('user_id', '=', userId)
    .orderBy('created_at')
    .orderBy('id')
    .execute();

const waiting = async (userId: string): Promise<number> =>
  (
    await db
      .selectFrom('verifications')
      .select('id')
      .where('identifier', '=', passkeyAdditionIdentifier(userId))
      .execute()
  ).length;

const additionsCounted = async (userId: string): Promise<number> =>
  (
    await db
      .selectFrom('rate_limits')
      .select('count')
      .where('key', '=', passkeyAdditionsKey(userId))
      .executeTakeFirst()
  )?.count ?? 0;

const countAdditions = async (
  server: LinkTestServer,
  userId: string,
  times: number,
): Promise<void> => {
  for (let at = 0; at < times; at += 1)
    await counted(db, passkeyAdditionsKey(userId), server.clock.now(), 60 * 60 * 1000);
};

const trail = async (userId: string): Promise<number> =>
  (
    await db
      .selectFrom('server_audit_log')
      .select('id')
      .where('target_user_id', '=', userId)
      .where('action', '=', 'account.passkey_added')
      .execute()
  ).length;

const lettersTo = ({ server, person }: Owner): string[] =>
  server.letters.filter(({ to }) => to === person.email).map(({ subject }) => subject);

const expectNotAdded = async (owner: Owner, response: Response): Promise<void> => {
  expect(response.status).toBe(400);
  expect(await response.json()).toMatchObject({ error: { code: 'PASSKEY_NOT_ADDED' } });
  expect(await rowsOf(owner.person.userId)).toEqual([]);
  expect(await trail(owner.person.userId)).toBe(0);
  expect(lettersTo(owner)).toEqual([]);
};

describe('integration: adding a passkey', () => {
  test('keeps the key the device made, says so, and the key signs in', async () => {
    const owner = await anOwner('adds');
    const device = aDevice();
    const options = await optionsOf(owner);
    expect(options.rp.id).toBe('purlay.test');
    expect(options.user.name).toBe(owner.person.email);
    expect(options.user.displayName).toBe('adds');
    expect(options.excludeCredentials).toEqual([]);

    const added = await send(owner, device.register(options));
    expect(added.status).toBe(201);
    const key: unknown = await added.json();
    if (!Value.Check(Passkey, key)) throw new Error('not a passkey');
    expect(key).toMatchObject({ name: null, usable: true, removable: true });

    const [row, ...others] = await rowsOf(owner.person.userId);
    expect(others).toEqual([]);
    expect(row).toMatchObject({
      id: key.id,
      credential_id: device.credentialId,
      counter: '0',
      backup_eligible: false,
      transports: ['internal', 'hybrid'],
      rp_id: 'purlay.test',
      name: null,
      last_sign_in_at: null,
    });
    expect(row?.created_at.toISOString()).toBe(key.createdAt);
    expect(await trail(owner.person.userId)).toBe(1);
    expect(await waiting(owner.person.userId)).toBe(0);
    expect(await additionsCounted(owner.person.userId)).toBe(1);
    expect(lettersTo(owner)).toEqual(['A passkey was added to your Purlay account']);

    const card = await signInCard(owner);
    expect(card.canAddPasskey).toBe(true);
    expect(card.passkeys).toEqual([key]);
    expect((await optionsOf(owner)).excludeCredentials.map(({ id }) => id)).toEqual([
      device.credentialId,
    ]);

    expect((await signInWith(owner.server, { device })).status).toBe(200);
    expect((await signInCard(owner)).passkeys?.[0]?.lastSignInAt).toBeDefined();
  });

  test('writes the letter in the person’s language', async () => {
    const owner = await anOwner('turkish');
    await db
      .updateTable('users')
      .set({ locale: 'tr' })
      .where('id', '=', owner.person.userId)
      .execute();
    expect((await addWith(owner)).status).toBe(201);
    expect(lettersTo(owner)).toEqual(['Purlay hesabınıza bir geçiş anahtarı eklendi']);
  });

  test('adds where the server sends no mail', async () => {
    const owner = await anOwner('no-mail', {}, aLinkServer(db, { mail: false }));
    expect((await addWith(owner)).status).toBe(201);
    expect(await rowsOf(owner.person.userId)).toHaveLength(1);
  });

  test.each([
    ['none', {}, 'is needed'],
    ['a wrong one', { password: 'not it at all 1' }, 'is not your password'],
  ])('asks for the password: %s', async (_, body, said) => {
    const owner = await anOwner('no-proof');
    const response = await askFor(owner, body);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: 'VALIDATION_FAILED', details: { fields: { password: said } } },
    });
    expect(await waiting(owner.person.userId)).toBe(0);
  });

  test('asks a sign-in of the last minutes of an account with no password', async () => {
    const owner = await anOwner('no-password', { password: false });
    expect((await askFor(owner, {})).status).toBe(200);
    await db
      .deleteFrom('verifications')
      .where('identifier', '=', passkeyAdditionIdentifier(owner.person.userId))
      .execute();
    owner.server.clock.advance((PASSKEY_ADD_SIGN_IN_MINUTES + 1) * 60_000);
    const stale = await askFor(owner, {});
    expect(stale.status).toBe(403);
    expect(await errorOf(stale)).toMatchObject({ code: 'REAUTHENTICATION_REQUIRED' });
    expect(await waiting(owner.person.userId)).toBe(0);
  });

  test('asks a code where the second step is on, uses it once, and none to finish', async () => {
    const owner = await anOwner('second-step');
    const now = owner.server.clock.now().getTime();
    const key = await turnSecondStepOn(owner.server, owner.person, now);
    // Turning the step on used this period's code, so the next one's is given.
    const code = codeAt(key, now, 1);
    for (const body of [{ password: OLD }, { password: OLD, code: aWrongCode(key, now) }]) {
      const refused = await askFor(owner, body);
      expect(refused.status).toBe(400);
      expect(await waiting(owner.person.userId)).toBe(0);
    }
    const device = aDevice();
    const options = await optionsOf(owner, { password: OLD, code });
    expect((await askFor(owner, { password: OLD, code })).status).toBe(400);
    expect((await send(owner, device.register(options))).status).toBe(201);
  });

  test('takes an answer from the session that asked alone, and keeps its challenge from another’s', async () => {
    const owner = await anOwner('two-sessions');
    const other = await aSessionOf(owner);
    const answer = aDevice().register(await optionsOf(owner));
    await expectNotAdded(owner, await send(owner, answer, other));
    expect(await waiting(owner.person.userId)).toBe(1);
    expect((await send(owner, answer)).status).toBe(201);
  });

  test('takes a challenge once', async () => {
    const owner = await anOwner('replayed');
    const device = aDevice();
    const answer = device.register(await optionsOf(owner));
    expect((await send(owner, answer)).status).toBe(201);
    const again = await send(owner, answer);
    expect(await errorOf(again)).toMatchObject({ code: 'PASSKEY_NOT_ADDED' });
    expect(await rowsOf(owner.person.userId)).toHaveLength(1);
  });

  test('keeps one challenge a person: a new one takes the place of the one before', async () => {
    const owner = await anOwner('asked-twice');
    const first = aDevice().register(await optionsOf(owner));
    const second = await optionsOf(owner);
    expect(await waiting(owner.person.userId)).toBe(1);
    await expectNotAdded(owner, await send(owner, first));
    // The answer to the old challenge spent the new one: a challenge is answered once.
    await expectNotAdded(owner, await send(owner, aDevice().register(second)));
  });

  test('takes no answer after five minutes', async () => {
    const owner = await anOwner('late');
    const answer = aDevice().register(await optionsOf(owner));
    owner.server.clock.advance(5 * 60_000 + 1);
    await expectNotAdded(owner, await send(owner, answer));
  });

  test.each([
    ['no user verification', { userVerified: false }],
    ['another origin', { origin: 'https://elsewhere.test' }],
    ['another host', { rpId: 'elsewhere.test' }],
    ['another challenge', { challenge: 'c29tZXRoaW5n' }],
  ])('adds nothing for %s, and the challenge is spent', async (_, said: Said) => {
    const owner = await anOwner('bad-answer');
    await expectNotAdded(owner, await addWith(owner, aDevice(), said));
    expect(await waiting(owner.person.userId)).toBe(0);
  });

  test('answers a key that somebody holds as any addition that failed, and leaves theirs', async () => {
    const first = await anOwner('held-first');
    const device = aDevice();
    expect((await addWith(first, device)).status).toBe(201);
    const before = await rowsOf(first.person.userId);
    const second = await anOwner('held-second');
    await expectNotAdded(second, await addWith(second, device));
    expect(await rowsOf(first.person.userId)).toEqual(before);
    expect(await additionsCounted(second.person.userId)).toBe(0);
  });

  test(`takes the ${String(PASSKEYS_PER_PERSON)}th key and no more`, async () => {
    const owner = await anOwner('full');
    for (let at = 1; at < PASSKEYS_PER_PERSON; at += 1)
      await aPasskeyRow(db, owner.person.userId, { rpId: 'elsewhere.test' });
    const withRoom = await signInCard(owner);
    expect(withRoom.canAddPasskey).toBe(true);
    expect(withRoom).not.toHaveProperty('passkeyLimitReached');
    const answer = aDevice().register(await optionsOf(owner));
    // The place was taken between the two requests.
    await aPasskeyRow(db, owner.person.userId);
    const finished = await send(owner, answer);
    expect(finished.status).toBe(409);
    expect(await errorOf(finished)).toMatchObject({ code: 'PASSKEYS_LIMIT' });
    const asked = await askFor(owner);
    expect(await errorOf(asked)).toMatchObject({ code: 'PASSKEYS_LIMIT' });
    expect(await rowsOf(owner.person.userId)).toHaveLength(PASSKEYS_PER_PERSON);
    expect(await signInCard(owner)).toMatchObject({
      canAddPasskey: false,
      passkeyLimitReached: PASSKEYS_PER_PERSON,
    });
    expect(lettersTo(owner)).toEqual([]);

    // Removing one would make no room where an organisation signs the person in, so the number is not what is said.
    await db
      .insertInto('accounts')
      .values({ user_id: owner.person.userId, provider_id: 'oidc', account_id: 'issuer|full' })
      .execute();
    expect(await signInCard(owner)).not.toHaveProperty('passkeyLimitReached');
  });

  test(`takes ${String(PASSKEY_ADDITIONS_PER_HOUR)} additions an hour`, async () => {
    const owner = await anOwner('often');
    const { userId } = owner.person;
    await countAdditions(owner.server, userId, PASSKEY_ADDITIONS_PER_HOUR - 1);
    const answer = aDevice().register(await optionsOf(owner));
    await countAdditions(owner.server, userId, 1);
    const finished = await send(owner, answer);
    expect(finished.status).toBe(429);
    expect(Number(finished.headers.get('retry-after'))).toBeGreaterThan(0);
    const asked = await askFor(owner);
    expect(asked.status).toBe(429);
    expect(await rowsOf(userId)).toEqual([]);
    expect(await additionsCounted(userId)).toBe(PASSKEY_ADDITIONS_PER_HOUR);
    expect(lettersTo(owner)).toEqual([]);
    owner.server.clock.advance(60 * 60_000);
    expect((await addWith(owner)).status).toBe(201);
  });

  test('adds none to an account an organisation signs in, whenever it came to do so', async () => {
    const owner = await anOwner('organisation');
    const answer = aDevice().register(await optionsOf(owner));
    await db
      .insertInto('accounts')
      .values({ user_id: owner.person.userId, provider_id: 'oidc', account_id: 'issuer|person' })
      .execute();
    for (const response of [await send(owner, answer), await askFor(owner)]) {
      expect(response.status).toBe(403);
      expect(await errorOf(response)).toMatchObject({ code: 'PASSKEY_NOT_OFFERED' });
    }
    expect(await rowsOf(owner.person.userId)).toEqual([]);
    expect((await signInCard(owner)).canAddPasskey).toBe(false);
  });

  test.each([
    ['suspended', { suspended_at: new Date() }],
    ['pending', { admission_state: 'pending' }],
    ['denied', { admission_state: 'denied' }],
    ['erased', { deleted_at: new Date() }],
  ])('adds none to an account %s between the two requests', async (_, change) => {
    const owner = await anOwner('ended');
    const answer = aDevice().register(await optionsOf(owner));
    await db.updateTable('users').set(change).where('id', '=', owner.person.userId).execute();
    for (const response of [await send(owner, answer), await askFor(owner)])
      expect([401, 403]).toContain(response.status);
    expect(await rowsOf(owner.person.userId)).toEqual([]);
  });

  test('adds none for nobody signed in', async () => {
    const server = aLinkServer(db);
    for (const [method, path] of [
      ['POST', OPTIONS],
      ['POST', ADD],
      ['PATCH', `${ADD}/${crypto.randomUUID()}`],
    ] as const) {
      const response = await call(server, method, path, { body: { name: 'x' } });
      expect(response.status).toBe(401);
    }
  });

  test.each(['http://purlay.test', 'https://203.0.113.7'])(
    'has no such route where the server is %s',
    async (baseUrl) => {
      const server = aLinkServer(db, { auth: { baseUrl } });
      const owner = await anOwner('not-offered', {}, server);
      const key = await aPasskeyRow(db, owner.person.userId);
      for (const response of [
        await askFor(owner),
        await send(owner, {}),
        await rename(owner, key.id, { name: 'x' }),
      ]) {
        expect(response.status).toBe(404);
        expect(await errorOf(response)).toMatchObject({ code: 'ROUTE_NOT_FOUND' });
      }
    },
  );
});

describe('integration: an answer holds what the contract declares and nothing else', () => {
  test.each([
    ['beside the answer', { clientExtensionResults: {} }, {}],
    ['inside its response', {}, { publicKeyAlgorithm: -7 }],
  ])('refuses a field %s, and spends nothing', async (_, outer, inner) => {
    const owner = await anOwner('undeclared');
    const device = aSoftwareAuthenticator({ origin: ORIGIN });
    const options = (await (await askFor(owner)).json()) as Parameters<
      (typeof device)['register']
    >[0];
    const answer = device.register(options);
    const refused = await send(owner, {
      ...answer,
      ...outer,
      response: { ...answer.response, ...inner },
    });
    expect(refused.status).toBe(400);
    expect(await errorOf(refused)).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await waiting(owner.person.userId)).toBe(1);
    expect((await send(owner, answer)).status).toBe(201);
  });
});

describe('integration: the keys a person sees', () => {
  test('lists them oldest first, with what signs in and what may go', async () => {
    const owner = await anOwner('lists', { password: false }, aLinkServer(db, { mail: false }));
    const { userId } = owner.person;
    const old = await aPasskeyRow(db, userId, { rpId: 'old.test', name: 'Old laptop' });
    expect((await signInCard(owner)).passkeys).toEqual([
      expect.objectContaining({ id: old.id, usable: false, removable: false }),
    ]);
    const first = await aPasskeyRow(db, userId, { rpId: 'purlay.test' });
    expect((await signInCard(owner)).passkeys).toEqual([
      // Another way is left without the key of the old host, and without this one none is.
      expect.objectContaining({ id: old.id, name: 'Old laptop', removable: true }),
      expect.objectContaining({ id: first.id, name: null, usable: true, removable: false }),
    ]);
    await aPasskeyRow(db, userId, { rpId: 'purlay.test' });
    expect((await signInCard(owner)).passkeys?.map(({ removable }) => removable)).toEqual([
      true,
      true,
      true,
    ]);
  });

  test('shows nobody else’s, and never a key or the authenticator’s name for it', async () => {
    const owner = await anOwner('own-only');
    const other = await anOwner('somebody');
    const theirs = await aPasskeyRow(db, other.person.userId);
    expect((await signInCard(owner)).passkeys).toEqual([]);
    const said = await (
      await call(other.server, 'GET', '/api/me/sign-in', { cookie: other.person.cookie })
    ).text();
    expect(said).toContain(theirs.id);
    expect(said).not.toContain(theirs.credentialId);
    expect(said).not.toContain(theirs.publicKey.toString('base64'));
  });
});

describe('integration: naming a passkey', () => {
  const nameOf = async (passkeyId: string): Promise<string | null | undefined> =>
    (await db.selectFrom('passkeys').select('name').where('id', '=', passkeyId).executeTakeFirst())
      ?.name;

  test.each([
    ['Turkish', 'İş bilgisayarım — çöğüşı'],
    ['emoji', '🔑 laptop 👩‍💻'],
    ['64 characters', '🔑'.repeat(64)],
  ])('takes a name: %s', async (_, name) => {
    const owner = await anOwner('names');
    const key = await aPasskeyRow(db, owner.person.userId);
    expect((await rename(owner, key.id, { name: `  ${name}  ` })).status).toBe(204);
    expect(await nameOf(key.id)).toBe(name);
  });

  test.each([
    ['65 characters', { name: 'a'.repeat(65) }],
    ['nothing', { name: '' }],
    ['blanks', { name: '   ' }],
    ['two lines', { name: 'one\ntwo' }],
    ['a NUL', { name: 'one\u0000two' }],
    ['no name', {}],
    ['a field it does not know', { name: 'fine', userId: 'x' }],
  ])('refuses %s', async (_, body) => {
    const owner = await anOwner('bad-name');
    const key = await aPasskeyRow(db, owner.person.userId, { name: 'Before' });
    const response = await rename(owner, key.id, body);
    expect(response.status).toBe(400);
    expect(await errorOf(response)).toMatchObject({ code: 'VALIDATION_FAILED' });
    expect(await nameOf(key.id)).toBe('Before');
  });

  test('names a key that no longer signs in', async () => {
    const owner = await anOwner('old-host');
    const key = await aPasskeyRow(db, owner.person.userId, { rpId: 'old.test' });
    expect((await rename(owner, key.id, { name: 'Kept' })).status).toBe(204);
    expect(await nameOf(key.id)).toBe('Kept');
  });

  test('answers somebody else’s key as one that is not there, and leaves it', async () => {
    const owner = await anOwner('renamer');
    const other = await anOwner('renamed');
    const theirs = await aPasskeyRow(db, other.person.userId, { name: 'Theirs' });
    for (const id of [theirs.id, crypto.randomUUID(), 'not-an-id']) {
      const response = await rename(owner, id, { name: 'Mine now' });
      expect(response.status).toBe(404);
      expect(await errorOf(response)).toMatchObject({ code: 'PASSKEY_NOT_FOUND' });
    }
    expect(await nameOf(theirs.id)).toBe('Theirs');
  });
});

/** An addition that waits, as the asking leaves it. */
const aWaitingAddition = async ({ server, person }: Owner): Promise<void> => {
  await db
    .insertInto('verifications')
    .values({
      id: crypto.randomUUID(),
      identifier: passkeyAdditionIdentifier(person.userId),
      value: `${person.sessionId}:challenge`,
      expires_at: new Date(server.clock.now().getTime() + 60_000),
    })
    .execute();
};

describe('integration: what ends an addition that waits', () => {
  test('a password changed after the asking: nothing is added', async () => {
    const owner = await anOwner('changed-password');
    const device = aSoftwareAuthenticator({ origin: ORIGIN });
    const options = (await (await askFor(owner)).json()) as Parameters<
      (typeof device)['register']
    >[0];
    const changed = await call(owner.server, 'POST', '/auth/change-password', {
      body: { currentPassword: OLD, newPassword: 'another long passphrase 9' },
      cookie: owner.person.cookie,
    });
    expect(changed.status).toBe(200);
    const finished = await send(owner, device.register(options));
    expect(finished.status).toBe(400);
    expect(await errorOf(finished)).toMatchObject({ code: 'PASSKEY_NOT_ADDED' });
    expect(await rowsOf(owner.person.userId)).toEqual([]);
  });

  test('the second step turned on ends it', async () => {
    const owner = await anOwner('step-on');
    await aWaitingAddition(owner);
    await turnSecondStepOn(owner.server, owner.person, owner.server.clock.now().getTime());
    expect(await waiting(owner.person.userId)).toBe(0);
  });

  test('the second step turned off ends it', async () => {
    const owner = await anOwner('step-off');
    const now = owner.server.clock.now().getTime();
    const key = await turnSecondStepOn(owner.server, owner.person, now);
    await aWaitingAddition(owner);
    const off = await call(owner.server, 'POST', '/auth/two-factor/disable', {
      body: { password: OLD, code: codeAt(key, now, 1) },
      cookie: owner.person.cookie,
    });
    expect(off.status).toBe(200);
    expect(await waiting(owner.person.userId)).toBe(0);
  });

  test('the second step turned off by an administrator ends it', async () => {
    const owner = await anOwner('step-off-by-admin');
    await turnSecondStepOn(owner.server, owner.person, owner.server.clock.now().getTime());
    await aWaitingAddition(owner);
    const admin = await aLinkPerson(owner.server, 'passkey-admin', { administers: true });
    const off = await call(
      owner.server,
      'POST',
      `/api/server/users/${owner.person.userId}/two-factor/off`,
      { body: {}, cookie: admin.cookie },
    );
    expect(off.status).toBe(204);
    expect(await waiting(owner.person.userId)).toBe(0);
  });
});

describe('integration: what the asking holds to', () => {
  test('writes no letter to an address that was never proven', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'unproven', { verified: false });
    const device = aSoftwareAuthenticator({ origin: ORIGIN });
    const asked = await askFor({ server, person });
    const options = (await asked.json()) as Parameters<(typeof device)['register']>[0];
    expect((await send({ server, person }, device.register(options))).status).toBe(201);
    await server.app.settled();
    expect(lettersTo({ server, person })).toEqual([]);
  });

  test('gives back the attempt of a code that was right', async () => {
    const owner = await anOwner('code-given-back');
    const now = owner.server.clock.now().getTime();
    const key = await turnSecondStepOn(owner.server, owner.person, now);
    const asked = await askFor(owner, { password: OLD, code: codeAt(key, now, 1) });
    expect(asked.status).toBe(200);
    const left = await db
      .selectFrom('rate_limits')
      .select('count')
      .where('key', '=', secondStepAttemptsKey(owner.person.userId))
      .executeTakeFirst();
    expect(left?.count ?? 0).toBe(0);
  });

  test('tells the device of the keys of this server’s host alone', async () => {
    const owner = await anOwner('other-host');
    const here = await aPasskeyRow(db, owner.person.userId, { rpId: new URL(ORIGIN).hostname });
    await aPasskeyRow(db, owner.person.userId, { rpId: 'other.example' });
    const mine = await db
      .selectFrom('passkeys')
      .select('credential_id')
      .where('id', '=', here.id)
      .executeTakeFirstOrThrow();
    const options = (await (await askFor(owner)).json()) as {
      excludeCredentials: { id: string }[];
    };
    expect(options.excludeCredentials.map(({ id }) => id)).toEqual([mine.credential_id]);
  });

  test('says every field of its answer in the contract', async () => {
    const owner = await anOwner('contract');
    const options = (await (await askFor(owner)).json()) as Record<string, unknown>;
    expect(
      Object.keys(options).filter((key) => !(key in PasskeyCreationOptions.properties)),
    ).toEqual([]);
  });
});
