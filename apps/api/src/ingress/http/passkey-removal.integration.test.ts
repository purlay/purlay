/**
 * A person removes a passkey of theirs through the real application (#2517, D-566): what it asks for, what goes with it,
 * who is told, and that the last way in stays. What happens at the same moment is in
 * `passkey-removal-race.integration.test.ts`.
 *
 * On a database of its own: the library commits through its own connection.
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
import { MySignIn, PASSKEY_REMOVAL_SIGN_IN_MINUTES, RemovedPasskey } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { counted } from '../../modules/auth/counters';
import { passkeyAdditionIdentifier } from '../../modules/auth/held-passkeys';
import { removePasskey } from '../../modules/auth/remove-passkey';
import { secondStepAttemptsKey } from '../../modules/auth/second-step-code';
import type { Network } from '../../platform/client-key';
import { SESSION_COOKIE } from '../../platform/cookies';
import { sessionTopic, type EventBus } from '../../platform/events';
import { aRecordingLogger, aRecordingOutbox } from '../../testing/doubles';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import { signInWith } from '../../testing/passkey-sign-in';
import { aHeldPasskey, aPasskeyRow, type PasskeyRow } from '../../testing/passkeys';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  OLD,
  ORIGIN,
  trailOf,
  turnSecondStepOn,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';
import { aWrongCode, codeAt } from '../../testing/totp';
import { signInServerOf } from './sign-in-server';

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

interface Owner {
  readonly server: LinkTestServer;
  readonly person: LinkPerson;
}

const nobodyListening: EventBus = {
  publish: () => Promise.resolve(),
  subscribe: () => false,
  unsubscribe: () => undefined,
  forget: () => undefined,
};

const anOwner = async (
  name: string,
  made: Parameters<typeof aLinkPerson>[2] = {},
  server = aLinkServer(db),
): Promise<Owner> => ({ server, person: await aLinkPerson(server, name, made) });

/** A key made for this server's host, which signs in here. */
const aKeyHere = async (userId: string): Promise<PasskeyRow> =>
  await aPasskeyRow(db, userId, { rpId: new URL(ORIGIN).hostname });

const remove = async (
  { server, person }: Owner,
  passkeyId: string,
  body: unknown = { password: OLD },
  cookie = person.cookie,
): Promise<Response> =>
  await call(server, 'POST', `/api/me/passkeys/${passkeyId}/remove`, { body, cookie });

const keyIdsOf = async ({ person }: Owner): Promise<string[]> =>
  (
    await db
      .selectFrom('passkeys')
      .select('id')
      .where('user_id', '=', person.userId)
      .orderBy('created_at')
      .execute()
  ).map(({ id }) => id);

const sessionsOf = async ({ person }: Owner): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', person.userId).execute()).map(
    ({ id }) => id,
  );

const removalsWritten = async ({ person }: Owner): Promise<number> =>
  (await trailOf(db, person.userId)).filter(({ action }) => action === 'account.passkey_removed')
    .length;

const lettersTo = ({ server, person }: Owner): string[] =>
  server.letters.filter(({ to }) => to === person.email).map(({ subject }) => subject);

const REMOVED_SUBJECT = 'A passkey was removed from your Purlay account';

/** Another session of the same person's. */
const aSessionOf = async ({ server, person }: Owner): Promise<{ id: string; cookie: string }> => {
  const { token, sessionId } = await aSession(db, server.clock, person.userId);
  return { id: sessionId, cookie: `${SESSION_COOKIE}=${token}` };
};

const linkGitHub = async ({ person }: Owner): Promise<void> => {
  await db
    .insertInto('accounts')
    .values({ user_id: person.userId, provider_id: 'github', account_id: person.userId })
    .execute();
};

/** A server with no mail and GitHub connected: a provider and a key are then all an account without a password has. */
const aServerWithGitHub = (): LinkTestServer =>
  aLinkServer(db, {
    mail: false,
    auth: {
      settings: {
        github: GITHUB_STUB_CREDENTIALS,
        google: undefined,
        oidc: undefined,
        signUp: 'invite-only',
      },
    },
  });

const nothingChanged = async (owner: Owner, keys: readonly string[]): Promise<void> => {
  expect(await keyIdsOf(owner)).toEqual([...keys]);
  expect(await removalsWritten(owner)).toBe(0);
  expect(lettersTo(owner)).not.toContain(REMOVED_SUBJECT);
  expect(owner.server.published.filter(([, frame]) => frame.event === 'SESSION_ENDED')).toEqual([]);
};

const signInCard = async ({ server, person }: Owner): Promise<MySignIn> => {
  const body = await (
    await call(server, 'GET', '/api/me/sign-in', { cookie: person.cookie })
  ).json();
  if (!Value.Check(MySignIn, body)) throw new Error(`no card: ${JSON.stringify(body)}`);
  return body;
};

describe('integration: a passkey is removed', () => {
  test('goes, is answered by what the device knows it as, is written down and told, and signs nobody in', async () => {
    const owner = await anOwner('removes');
    const key = await aHeldPasskey(db, owner.person.userId, ORIGIN);
    const stays = await aKeyHere(owner.person.userId);
    const removed = await remove(owner, key.id);
    expect(removed.status).toBe(200);
    const body = await removed.json();
    if (!Value.Check(RemovedPasskey, body)) throw new Error(JSON.stringify(body));
    expect(body).toEqual({ rpId: 'purlay.test', credentialId: key.credentialId });
    expect(await keyIdsOf(owner)).toEqual([stays.id]);
    expect(await removalsWritten(owner)).toBe(1);
    expect(lettersTo(owner)).toEqual([REMOVED_SUBJECT]);
    expect((await signInWith(owner.server, key)).status).toBe(401);
  });

  test('ends the person’s other sessions, those the key opened included, and tells their sockets', async () => {
    const owner = await anOwner('ends');
    const other = await aSessionOf(owner);
    const key = await aHeldPasskey(db, owner.person.userId, ORIGIN);
    const opened = await signInWith(owner.server, key);
    expect(opened.status).toBe(200);
    const byKey = (await sessionsOf(owner)).filter(
      (id) => id !== owner.person.sessionId && id !== other.id,
    );
    expect(byKey).toHaveLength(1);
    const bystander = await anOwner('bystander', {}, owner.server);

    expect((await remove(owner, key.id)).status).toBe(200);

    expect(await sessionsOf(owner)).toEqual([owner.person.sessionId]);
    expect(await sessionsOf(bystander)).toHaveLength(1);
    const told = owner.server.published
      .filter(([, frame]) => frame.event === 'SESSION_ENDED')
      .map(([topic]) => topic);
    expect(told.toSorted()).toEqual([other.id, ...byKey].map((id) => sessionTopic(id)).toSorted());
  });

  test('takes the native application’s codes, the sign-in letters and the addition that waits', async () => {
    const owner = await anOwner('takes');
    const key = await aKeyHere(owner.person.userId);
    await db
      .insertInto('native_authorizations')
      .values({
        id: crypto.randomUUID(),
        user_id: owner.person.userId,
        code_digest: 'a'.repeat(64),
        challenge: 'b'.repeat(43),
        created_at: new Date(),
        expires_at: new Date(Date.now() + 60_000),
      })
      .execute();
    await db
      .insertInto('verifications')
      .values([
        {
          id: crypto.randomUUID(),
          identifier: `magic-link:${owner.person.userId}`,
          value: JSON.stringify({ email: owner.person.email }),
          expires_at: new Date(Date.now() + 60_000),
        },
        {
          id: crypto.randomUUID(),
          identifier: passkeyAdditionIdentifier(owner.person.userId),
          value: `${owner.person.sessionId}:challenge`,
          expires_at: new Date(Date.now() + 60_000),
        },
      ])
      .execute();

    expect((await remove(owner, key.id)).status).toBe(200);

    expect(
      await db
        .selectFrom('native_authorizations')
        .select('id')
        .where('user_id', '=', owner.person.userId)
        .execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom('verifications')
        .select('identifier')
        .where('identifier', 'in', [
          `magic-link:${owner.person.userId}`,
          passkeyAdditionIdentifier(owner.person.userId),
        ])
        .execute(),
    ).toEqual([]);
  });

  test('a server that sends no mail removes it all the same, and so does one whose outbox fails', async () => {
    const silent = await anOwner('silent', {}, aLinkServer(db, { mail: false }));
    const key = await aKeyHere(silent.person.userId);
    expect((await remove(silent, key.id)).status).toBe(200);
    expect(await keyIdsOf(silent)).toEqual([]);

    const outbox = aRecordingOutbox();
    const broken = await anOwner(
      'broken-mail',
      {},
      aLinkServer(db, {
        auth: {
          mailer: {
            ...outbox,
            post: () => {
              throw new Error('the relay is down');
            },
          },
        },
      }),
    );
    const other = await aKeyHere(broken.person.userId);
    expect((await remove(broken, other.id)).status).toBe(200);
    expect(await keyIdsOf(broken)).toEqual([]);
  });

  test('tells the person in their language', async () => {
    const owner = await anOwner('turkish');
    await db
      .updateTable('users')
      .set({ locale: 'tr' })
      .where('id', '=', owner.person.userId)
      .execute();
    const key = await aKeyHere(owner.person.userId);
    expect((await remove(owner, key.id)).status).toBe(200);
    expect(lettersTo(owner)).toEqual(['Purlay hesabınızdan bir geçiş anahtarı kaldırıldı']);
  });

  test('is removed on a server that takes no passkeys any more, where another way is left', async () => {
    const owner = await anOwner('moved');
    const old = await aPasskeyRow(db, owner.person.userId, { rpId: 'old.example' });
    const server = aLinkServer(db, { auth: { baseUrl: 'https://203.0.113.9' } });
    const removed = await remove({ ...owner, server }, old.id);
    expect(removed.status).toBe(200);
    // What the client's signal to the device is given: the key's own host, not this server's.
    expect(await removed.json()).toEqual({ rpId: 'old.example', credentialId: old.credentialId });
    expect(await keyIdsOf(owner)).toEqual([]);
  });
});

describe('integration: somebody else’s key, one that is not there and an id that is none', () => {
  test('are one 404, before any proof is weighed, and nothing changes', async () => {
    const owner = await anOwner('mine');
    const theirs = await anOwner('theirs', {}, owner.server);
    const key = await aKeyHere(theirs.person.userId);
    const answers = await Promise.all(
      [key.id, crypto.randomUUID(), 'not-an-id'].map(async (id) => {
        const response = await remove(owner, id, {});
        return [response.status, await response.text()];
      }),
    );
    expect(answers[0]?.[0]).toBe(404);
    expect(answers[0]?.[1]).toContain('PASSKEY_NOT_FOUND');
    expect(
      new Set(answers.map(([, text]) => String(text).replaceAll(/"requestId":"[^"]*"/g, ''))),
    ).toHaveProperty('size', 1);
    expect(await keyIdsOf(theirs)).toEqual([key.id]);
    expect(await removalsWritten(theirs)).toBe(0);
  });

  test('a key removed already is not there', async () => {
    const owner = await anOwner('twice');
    const key = await aKeyHere(owner.person.userId);
    expect((await remove(owner, key.id)).status).toBe(200);
    const again = await remove(owner, key.id);
    expect(again.status).toBe(404);
    expect(await removalsWritten(owner)).toBe(1);
  });

  test('nobody signed in, a suspended account and an erased one remove nothing', async () => {
    const owner = await anOwner('out');
    const key = await aKeyHere(owner.person.userId);
    expect((await remove(owner, key.id, { password: OLD }, '')).status).toBe(401);
    for (const change of [{ suspended_at: new Date() }, { deleted_at: new Date() }]) {
      await db.updateTable('users').set(change).where('id', '=', owner.person.userId).execute();
      expect((await remove(owner, key.id)).status).toBe(401);
    }
    await nothingChanged(owner, [key.id]);
  });
});

describe('integration: the last way in is never removed', () => {
  test('a key that is all the account has stays, and the list says so', async () => {
    const owner = await anOwner('only', { password: false }, aLinkServer(db, { mail: false }));
    const key = await aKeyHere(owner.person.userId);
    expect((await signInCard(owner)).passkeys).toMatchObject([{ id: key.id, removable: false }]);
    const refused = await remove(owner, key.id, {});
    expect(refused.status).toBe(409);
    expect(await errorOf(refused)).toMatchObject({ code: 'LAST_WAY_IN' });
    await nothingChanged(owner, [key.id]);
  });

  test('of two that are all it has, one may go and the other then stays', async () => {
    const owner = await anOwner('pair', { password: false }, aLinkServer(db, { mail: false }));
    const first = await aKeyHere(owner.person.userId);
    const second = await aKeyHere(owner.person.userId);
    expect((await remove(owner, first.id, {})).status).toBe(200);
    expect((await remove(owner, second.id, {})).status).toBe(409);
    expect(await keyIdsOf(owner)).toEqual([second.id]);
  });

  test('a key of another host is no way in: it goes where another way is left', async () => {
    const owner = await anOwner('old-host', { password: false }, aLinkServer(db, { mail: false }));
    const old = await aPasskeyRow(db, owner.person.userId, { rpId: 'old.example' });
    const here = await aKeyHere(owner.person.userId);
    const listed = (await signInCard(owner)).passkeys ?? [];
    expect(listed.map(({ id, removable }) => [id, removable])).toEqual([
      [old.id, true],
      [here.id, false],
    ]);
    expect((await remove(owner, here.id, {})).status).toBe(409);
    expect((await remove(owner, old.id, {})).status).toBe(200);
  });

  test('a mailed link is a way that is left', async () => {
    const owner = await anOwner('mailed', { password: false });
    const key = await aKeyHere(owner.person.userId);
    expect((await signInCard(owner)).passkeys).toMatchObject([{ id: key.id, removable: true }]);
    expect((await remove(owner, key.id, {})).status).toBe(200);
  });

  test('a provider that this server takes is a way that is left', async () => {
    const owner = await anOwner('hubbed', { password: false }, aServerWithGitHub());
    await linkGitHub(owner);
    const key = await aKeyHere(owner.person.userId);
    expect((await remove(owner, key.id, {})).status).toBe(200);
  });
});

describe('integration: a removal whose asker is no longer there', () => {
  test('whoever hung up is given no turn: no password is weighed and the key stays', async () => {
    const owner = await anOwner('hung-up');
    const key = await aKeyHere(owner.person.userId);
    const body = JSON.stringify({ password: OLD });
    const answer = await owner.server.app.handle(
      new Request(`${ORIGIN}/api/me/passkeys/${key.id}/remove`, {
        method: 'POST',
        headers: {
          origin: ORIGIN,
          cookie: owner.person.cookie,
          'content-type': 'application/json',
          'content-length': String(Buffer.byteLength(body)),
        },
        body,
        signal: AbortSignal.abort(),
      }),
    );
    expect(answer.status).toBe(429);
    await nothingChanged(owner, [key.id]);
  });

  test('an account erased since its session was read is answered as signed out', async () => {
    const owner = await anOwner('gone');
    const { userId, sessionId } = owner.person;
    const key = await aKeyHere(userId);
    await db
      .updateTable('users')
      .set({ deleted_at: new Date() })
      .where('id', '=', userId)
      .execute();
    const { auth, clock } = owner.server;
    // Called past the route, whose own reading of the session would answer first.
    const asked = removePasskey(
      {
        database: db,
        clock,
        log: aRecordingLogger().log,
        bus: nobodyListening,
        server: signInServerOf(auth),
        secret: auth.librarySecret,
        turns: auth.passwordTurns,
        trail: () => Promise.resolve(),
        tell: () => Promise.resolve(),
      },
      { userId, sessionId, network: '127.0.0.1' as Network },
      key.id,
      { password: OLD },
    );
    const refused = await asked.catch((error: unknown) => error);
    expect(refused).toMatchObject({ status: 401, body: { code: 'UNAUTHENTICATED' } });
    expect(await keyIdsOf(owner)).toEqual([key.id]);
  });
});

describe('integration: the proof a passkey’s removal asks for', () => {
  test('the password: missing, wrong or longer than any is said on its field, and nothing changes', async () => {
    const owner = await anOwner('password');
    const key = await aKeyHere(owner.person.userId);
    for (const [body, said] of [
      [{}, 'is needed'],
      [{ password: 'not it at all' }, 'is not your password'],
      [{ password: 'x'.repeat(1000) }, 'is not your password'],
    ] as const) {
      const refused = await remove(owner, key.id, body);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: { code: 'VALIDATION_FAILED', details: { fields: { password: said } } },
      });
    }
    await nothingChanged(owner, [key.id]);
  });

  test('a body with a field the request does not have is refused as sent', async () => {
    const owner = await anOwner('extra');
    const key = await aKeyHere(owner.person.userId);
    expect((await remove(owner, key.id, { password: OLD, userId: 'x' })).status).toBe(400);
    await nothingChanged(owner, [key.id]);
  });

  test('the code, where the step is on: missing, wrong or used already; a right one is used and not counted', async () => {
    const owner = await anOwner('coded');
    const now = owner.server.clock.now().getTime();
    const secret = await turnSecondStepOn(owner.server, owner.person, now);
    const key = await aKeyHere(owner.person.userId);
    const second = await aKeyHere(owner.person.userId);
    // Turning the step on used this period's code, so the next one's is given.
    const code = codeAt(secret, now, 1);
    for (const body of [
      { password: OLD },
      { password: OLD, code: aWrongCode(secret, now) },
      { password: OLD, code: codeAt(secret, now) },
    ]) {
      const refused = await remove(owner, key.id, body);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({ error: { code: 'VALIDATION_FAILED' } });
    }
    expect(await keyIdsOf(owner)).toEqual([key.id, second.id]);
    await sql`delete from rate_limits`.execute(db);

    expect((await remove(owner, key.id, { password: OLD, code })).status).toBe(200);

    const counter = await db
      .selectFrom('rate_limits')
      .select('count')
      .where('key', '=', secondStepAttemptsKey(owner.person.userId))
      .executeTakeFirst();
    expect(counter?.count ?? 0).toBe(0);
    const reused = await remove(owner, second.id, { password: OLD, code });
    expect(reused.status).toBe(400);
    expect(await keyIdsOf(owner)).toEqual([second.id]);
  });

  test('wrong codes are counted for the account, and then a right one waits too', async () => {
    const owner = await anOwner('guessed');
    const now = owner.server.clock.now().getTime();
    const secret = await turnSecondStepOn(owner.server, owner.person, now);
    const key = await aKeyHere(owner.person.userId);
    for (let at = 0; at < 100; at += 1)
      await counted(
        db,
        secondStepAttemptsKey(owner.person.userId),
        owner.server.clock.now(),
        60_000,
      );
    const refused = await remove(owner, key.id, { password: OLD, code: codeAt(secret, now, 1) });
    expect(refused.status).toBe(429);
    await nothingChanged(owner, [key.id]);
  });

  test('without a password, a sign-in of the last minutes', async () => {
    const owner = await anOwner('recent', { password: false });
    const key = await aKeyHere(owner.person.userId);
    owner.server.clock.advance((PASSKEY_REMOVAL_SIGN_IN_MINUTES + 1) * 60_000);
    const refused = await remove(owner, key.id, {});
    expect(refused.status).toBe(403);
    expect(await errorOf(refused)).toMatchObject({ code: 'REAUTHENTICATION_REQUIRED' });
    await nothingChanged(owner, [key.id]);
    const fresh = await aSessionOf(owner);
    expect((await remove(owner, key.id, {}, fresh.cookie)).status).toBe(200);
  });
});

describe('integration: a removal the database breaks midway', () => {
  test('leaves all as it was, says nothing to anybody, and the code can be given again', async () => {
    const owner = await anOwner('midway');
    const now = owner.server.clock.now().getTime();
    const secret = await turnSecondStepOn(owner.server, owner.person, now);
    const key = await aKeyHere(owner.person.userId);
    const other = await aSessionOf(owner);
    const published = owner.server.published.length;
    const code = codeAt(secret, now, 1);
    await sql`
      create function break_the_removal() returns trigger language plpgsql as
      $$ begin raise exception 'broken midway'; end $$`.execute(db);
    await sql`
      create trigger break_the_removal before insert on server_audit_log for each row
      when (new.action = 'account.passkey_removed') execute function break_the_removal()`.execute(
      db,
    );
    const failed = await remove(owner, key.id, { password: OLD, code });
    await sql`drop trigger break_the_removal on server_audit_log`.execute(db);
    await sql`drop function break_the_removal`.execute(db);

    expect(failed.status).toBe(500);
    expect(await keyIdsOf(owner)).toEqual([key.id]);
    expect((await sessionsOf(owner)).toSorted()).toEqual(
      [owner.person.sessionId, other.id].toSorted(),
    );
    expect(lettersTo(owner).filter((subject) => subject === REMOVED_SUBJECT)).toEqual([]);
    expect(owner.server.published).toHaveLength(published);
    expect((await remove(owner, key.id, { password: OLD, code })).status).toBe(200);
  });
});
