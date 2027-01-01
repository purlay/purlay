/**
 * A person changes the address of their own account (D-565), through the real application: what it asks for, that nobody
 * learns whose an address is, what ends a change that waits, what goes with the old address once it is done, and who is
 * written to. What happens at once is `email-change-race.integration.test.ts`.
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
import {
  EMAIL_CHANGE_SIGN_IN_MINUTES,
  EMAIL_CHANGE_TTL_MINUTES,
  EmailChangePreview,
  MySignIn,
  type PendingEmailChange,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { PASSWORD_LINK_TRIES_PER_CLIENT } from '../../modules/auth/chosen-password';
import { secondStepAttemptsKey } from '../../modules/auth/second-step-code';
import {
  EMAIL_CHANGES_PER_ADDRESS,
  EMAIL_CHANGES_PER_PERSON,
  emailChangesOfKey,
  emailChangesToKey,
} from '../../modules/users/email-change';
import { SESSION_COOKIE } from '../../platform/cookies';
import { limitKeyFor } from '../../platform/client-key';
import { tokenDigest } from '../../platform/tokens';
import { aRecordingLogger, testConfig } from '../../testing/doubles';
import { GITHUB_STUB_CREDENTIALS } from '../../testing/github-stub';
import {
  aClient,
  aLinkPerson,
  aLinkServer,
  call,
  NEW,
  OLD,
  ORIGIN,
  signsIn,
  trailOf,
  turnSecondStepOn,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aSession } from '../../testing/signed-in';
import { aWrongCode, codeAt } from '../../testing/totp';
import { askForEmailChange } from './email-change';

setDefaultTimeout(60_000);

const CHANGE = '/api/me/email-change';
const PREVIEW = '/api/auth/email-change/preview';
const CONFIRM = '/api/auth/email-change/confirm';
const MINUTE_MS = 60_000;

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
  await sql`delete from server_settings`.execute(db);
});

const aNewAddress = (): string => `new-${crypto.randomUUID()}@example.test`;

const ask = async (
  server: LinkTestServer,
  { cookie }: Pick<LinkPerson, 'cookie'>,
  email: unknown,
  proof: { readonly password?: string; readonly code?: string } = { password: OLD },
): Promise<Response> => {
  const answer = await call(server, 'POST', CHANGE, { cookie, body: { email, ...proof } });
  await server.app.settled();
  return answer;
};

const tokenOf = (server: LinkTestServer, to: string): string | undefined =>
  server.letters
    .filter((letter) => letter.to === to)
    .map((letter) => /\/sign-in\/address#([0-9a-f]{64})/.exec(letter.text)?.[1])
    .findLast((token) => token !== undefined);

/** The token of a change asked for now, read where the person reads it. */
const aChange = async (
  server: LinkTestServer,
  person: Pick<LinkPerson, 'cookie'>,
  email: string,
  proof?: { readonly password?: string },
): Promise<string> => {
  expect((await ask(server, person, email, proof)).status).toBe(202);
  const token = tokenOf(server, email);
  if (token === undefined) throw new Error('no link in a letter to the new address');
  return token;
};

const confirm = async (server: LinkTestServer, token: string, cookie?: string): Promise<Response> =>
  await call(server, 'POST', CONFIRM, {
    body: { token },
    ...(cookie === undefined ? {} : { cookie }),
  });

const preview = async (server: LinkTestServer, token: string, cookie?: string): Promise<Response> =>
  await call(server, 'POST', PREVIEW, {
    body: { token },
    ...(cookie === undefined ? {} : { cookie }),
  });

/** The status and code of a refusal, its reason, and the names of the fields it is about. */
const refusal = async (response: Response): Promise<unknown[]> => {
  const { error } = (await response.clone().json()) as {
    error?: { code?: string; details?: { reason?: string; fields?: Record<string, string> } };
  };
  const { reason, fields = {} } = error?.details ?? {};
  return [
    response.status,
    error?.code,
    ...(reason === undefined ? [] : [reason]),
    ...Object.keys(fields),
  ];
};

const NO_LINK = [404, 'EMAIL_CHANGE_NOT_FOUND'];
const SESSION_NEEDED = [403, 'EMAIL_CHANGE_SESSION_NEEDED'];

const accountOf = async (
  userId: string,
): Promise<{ email: string; email_verified: boolean; email_sign_in_at: Date | null }> =>
  await db
    .selectFrom('users')
    .select(['email', 'email_verified', 'email_sign_in_at'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();

const waiting = async (
  server: LinkTestServer,
  { cookie }: Pick<LinkPerson, 'cookie'>,
): Promise<{ can: boolean | undefined; change: PendingEmailChange | undefined }> => {
  const answer = await (await call(server, 'GET', '/api/me/sign-in', { cookie })).json();
  expect(Value.Check(MySignIn, answer)).toBe(true);
  const { canChangeEmail: can, emailChange: change } = answer as MySignIn;
  return { can, change };
};

const sessionsOf = async (userId: string): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', userId).execute()).map(
    (session) => session.id,
  );

const anotherDevice = async (
  server: LinkTestServer,
  userId: string,
): Promise<{ cookie: string; sessionId: string }> => {
  const { token, sessionId } = await aSession(db, server.clock, userId);
  return { cookie: `${SESSION_COOKIE}=${token}`, sessionId };
};

const linked = async (userId: string, provider: string): Promise<void> => {
  await db
    .insertInto('accounts')
    .values({ user_id: userId, provider_id: provider, account_id: `${provider}-${userId}` })
    .execute();
};

const pass = (server: LinkTestServer, minutes: number): void => {
  server.clock.advance(minutes * MINUTE_MS);
};

const acts = async (userId: string): Promise<string[]> =>
  (await trailOf(db, userId)).map((row) => row.action);

describe('integration: asking for another address', () => {
  test('nothing changes; the new address gets the link, the old one the word, and the page says what waits', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const address = aNewAddress();
    const answer = await ask(server, person, `  ${address.toUpperCase()} `.trim());
    expect([answer.status, await answer.text()]).toEqual([202, '']);

    expect((await accountOf(person.userId)).email).toBe(person.email);
    const { can, change } = await waiting(server, person);
    expect([can, change?.email]).toEqual([true, address]);
    expect(new Date(change?.expiresAt ?? 0).getTime()).toBe(
      server.clock.now().getTime() + EMAIL_CHANGE_TTL_MINUTES * MINUTE_MS,
    );
    expect(server.letters.map((letter) => letter.to)).toEqual([address, person.email]);
    const [link, word] = server.letters;
    expect(link?.text).toContain(`${ORIGIN}/sign-in/address#`);
    // The address being left learns the new one in part, and is given nothing to open but the server itself.
    expect(word?.text).toContain('ne•••@example.test');
    expect(word?.text).not.toContain(address);
    expect(word?.text).not.toContain('#');
    expect(await acts(person.userId)).toEqual(['account.email_change_asked']);
  });

  test('the token is kept as a digest alone, and neither it nor an address is logged', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    await preview(server, token, person.cookie);
    expect((await confirm(server, token, person.cookie)).status).toBe(204);
    const second = await aChange(server, person, aNewAddress());
    const row = await db
      .selectFrom('email_changes')
      .selectAll()
      .where('user_id', '=', person.userId)
      .executeTakeFirstOrThrow();
    expect(row.token_digest).toBe(await tokenDigest(second));
    expect(JSON.stringify(row)).not.toContain(second);
    for (const secret of [token, second, address, person.email])
      expect(server.logged()).not.toContain(secret);
  });

  test('an address somebody has is answered, counted, kept and shown as any other; its owner alone is told', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const owner = await aLinkPerson(server, 'ec-owner');
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', owner.userId).execute();
    const free = aNewAddress();

    const answers: unknown[] = [];
    for (const address of [free, owner.email]) {
      const answer = await ask(server, person, address);
      answers.push([answer.status, await answer.text(), [...answer.headers.keys()].toSorted()]);
      expect((await waiting(server, person)).change?.email).toBe(address);
    }
    expect(answers[1]).toEqual(answers[0]);

    const told = server.letters.filter((letter) => letter.to === owner.email);
    expect(told).toHaveLength(1);
    expect(told[0]?.subject).toBe('Purlay’de adresiniz istendi');
    // No link that changes anything, and nobody named.
    expect(told[0]?.text).not.toContain('#');
    expect(told[0]?.text).not.toContain(person.email);
    expect(tokenOf(server, owner.email)).toBeUndefined();
  });

  test('whose the address is, is looked up only once the answer is given', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const owner = await aLinkPerson(server, 'ec-owner');
    for (const address of [aNewAddress(), owner.email]) {
      let lookups = 0;
      const watched = db.withPlugin({
        transformQuery: ({ node }) => {
          if (node.kind === 'SelectQueryNode' && JSON.stringify(node).includes(address))
            lookups += 1;
          return node;
        },
        transformResult: async ({ result }) => await Promise.resolve(result),
      });
      const left: (() => Promise<void>)[] = [];
      const { log } = aRecordingLogger();
      await askForEmailChange(
        {
          auth: server.auth,
          database: watched,
          clock: server.clock,
          config: testConfig({ APP_URL: ORIGIN }),
          log,
          later: (work) => {
            left.push(work);
          },
        },
        new Request(`${ORIGIN}${CHANGE}`, {
          method: 'POST',
          headers: { cookie: person.cookie, origin: ORIGIN },
        }),
        { email: address, password: OLD },
        limitKeyFor('203.0.113.7'),
      );
      expect([lookups, left.length]).toEqual([0, 1]);
      await left[0]?.();
      expect(lookups).toBe(1);
    }
  });

  test('a second request replaces the first, whose link opens nothing', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const first = await aChange(server, person, aNewAddress());
    const address = aNewAddress();
    const second = await aChange(server, person, address);
    expect(await refusal(await confirm(server, first, person.cookie))).toEqual(NO_LINK);
    expect((await confirm(server, second, person.cookie)).status).toBe(204);
    expect((await accountOf(person.userId)).email).toBe(address);
  });

  test.each([
    ['no address', 'not-an-address', 400],
    ['empty', '', 400],
    ['a NUL', 'a\u0000b@example.test', 400],
    ['longer than an address is', `${'a'.repeat(250)}@example.test`, 400],
    ['two addresses', 'a@example.test,b@example.test', 400],
    ['a line end', 'a@example.test\nbcc: b@example.test', 400],
    ['no text at all', 7, 400],
    ['an address the server makes for an erased account', 'x@erased.invalid', 400],
  ] as const)('refused as an address: %s', async (_what, address, status) => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    expect(await refusal(await ask(server, person, address))).toEqual([
      status,
      'VALIDATION_FAILED',
      'email',
    ]);
    expect(server.letters).toEqual([]);
  });

  test('refused: the address the account has, however it is written', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    expect(await refusal(await ask(server, person, person.email.toUpperCase()))).toEqual([
      400,
      'VALIDATION_FAILED',
      'email',
    ]);
  });

  test('a long Turkish name in the address’s letter and a long address: both whole, in the person’s language', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', person.userId).execute();
    const address = `${'uzunadres.'.repeat(6)}son@${'altalan.'.repeat(20)}example.test`;
    await aChange(server, person, address);
    expect(server.letters.map((letter) => letter.subject)).toEqual([
      'Purlay için yeni adresinizi onaylayın',
      'Purlay hesabınız için yeni bir adres istendi',
    ]);
    expect((await waiting(server, person)).change?.email).toBe(address);
  });
});

describe('integration: the proof', () => {
  test('the password: missing, wrong, too long, right', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const needed = [400, 'VALIDATION_FAILED', 'password'];
    expect(await refusal(await ask(server, person, aNewAddress(), {}))).toEqual(needed);
    for (const password of ['not the password', 'x'.repeat(1_024)])
      expect(await refusal(await ask(server, person, aNewAddress(), { password }))).toEqual(needed);
    expect(server.letters).toEqual([]);
    expect((await waiting(server, person)).change).toBeUndefined();
    await aChange(server, person, aNewAddress());
  });

  /** The guesses counted against the person's codes. */
  const guessesOf = async (userId: string): Promise<number> =>
    (
      await db
        .selectFrom('rate_limits')
        .select('count')
        .where('key', '=', secondStepAttemptsKey(userId))
        .executeTakeFirst()
    )?.count ?? 0;

  test('the second step: a wrong code changes nothing, a right one is used once', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const now = Date.now();
    const key = await turnSecondStepOn(server, person, now);
    const password = OLD;
    const wrong = [400, 'VALIDATION_FAILED', 'code'];
    expect(await refusal(await ask(server, person, aNewAddress(), { password }))).toEqual(wrong);
    const guessed = { password, code: aWrongCode(key, now) };
    expect(await refusal(await ask(server, person, aNewAddress(), guessed))).toEqual(wrong);
    expect(await guessesOf(person.userId)).toBe(1);
    const proof = { password, code: codeAt(key, now, 1) };
    expect((await ask(server, person, aNewAddress(), proof)).status).toBe(202);
    // A right code is no guess, and is given back.
    expect(await guessesOf(person.userId)).toBe(1);
    expect(await refusal(await ask(server, person, aNewAddress(), proof))).toEqual(wrong);
    expect(await guessesOf(person.userId)).toBe(2);
  });

  test('the second step: a request refused before its code is weighed counts no guess', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const now = Date.now();
    const key = await turnSecondStepOn(server, person, now);
    await db
      .insertInto('rate_limits')
      .values({
        key: emailChangesOfKey(person.userId),
        count: EMAIL_CHANGES_PER_PERSON,
        // When the window closes (`counters.ts`).
        last_request: server.clock.now().getTime() + MINUTE_MS,
      })
      .execute();
    const proof = { password: OLD, code: codeAt(key, now, 1) };
    expect((await ask(server, person, aNewAddress(), proof)).status).toBe(429);
    expect(await guessesOf(person.userId)).toBe(0);
  });

  test('without a password: a sign-in of the last minutes', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec', { password: false });
    await aChange(server, person, aNewAddress(), {});
    pass(server, EMAIL_CHANGE_SIGN_IN_MINUTES + 1);
    expect(await refusal(await ask(server, person, aNewAddress(), {}))).toEqual([
      403,
      'REAUTHENTICATION_REQUIRED',
    ]);
  });

  test('nobody signed in is refused, and the library’s own way stays closed', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    for (const method of ['POST', 'DELETE'])
      expect((await call(server, method, CHANGE, { body: {} })).status).toBe(401);
    const own = await call(server, 'POST', '/auth/change-email', {
      cookie: person.cookie,
      body: { newEmail: aNewAddress() },
    });
    expect(own.ok).toBe(false);
    expect((await accountOf(person.userId)).email).toBe(person.email);
  });
});

describe('integration: whose address may change', () => {
  const expectNotOffered = async (
    server: LinkTestServer,
    person: LinkPerson,
    reason: string,
    address = aNewAddress(),
  ): Promise<void> => {
    expect(await refusal(await ask(server, person, address))).toEqual([
      409,
      'EMAIL_CHANGE_NOT_OFFERED',
      reason,
    ]);
    expect(server.letters).toEqual([]);
  };

  test.each(['oidc', 'company:one'])('not one %s signs in', async (provider) => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    await linked(person.userId, provider);
    await expectNotOffered(server, person, 'organisation');
    expect((await waiting(server, person)).can).toBe(false);
  });

  test('not where no mail can be sent', async () => {
    const server = aLinkServer(db, { mail: false });
    const person = await aLinkPerson(server, 'ec');
    await expectNotOffered(server, person, 'no-mail');
    expect((await waiting(server, person)).can).toBe(false);
  });

  test('not to a domain the server takes no accounts of, whether somebody has the address or not', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const other = await aLinkPerson(server, 'ec-other');
    await db
      .insertInto('server_settings')
      .values({ id: true, allowed_email_domains: ['allowed.test'] })
      .execute();
    await expectNotOffered(server, person, 'domain-not-allowed');
    await expectNotOffered(server, person, 'domain-not-allowed', other.email);
    await aChange(server, person, `x-${crypto.randomUUID()}@allowed.test`);
  });

  /** An account GitHub made, which no letter signs in to: GitHub is its one way in. */
  const madeByGitHub = async (server: LinkTestServer, githubId: string): Promise<LinkPerson> => {
    const person = await aLinkPerson(server, 'ec', { password: false });
    await db
      .updateTable('users')
      .set({ github_id: githubId, github_login: 'ec-dev' })
      .where('id', '=', person.userId)
      .execute();
    await linked(person.userId, 'github');
    return person;
  };

  test('not where nothing would sign in to the account afterwards', async () => {
    const server = aLinkServer(db);
    const person = await madeByGitHub(server, '812000001');
    await expectNotOffered(server, person, 'no-way-in');
  });

  test('an account GitHub made keeps GitHub, with the new address proven', async () => {
    const server = aLinkServer(db, {
      auth: {
        settings: {
          github: GITHUB_STUB_CREDENTIALS,
          oidc: undefined,
          google: undefined,
          signUp: 'invite-only',
        },
      },
    });
    const person = await madeByGitHub(server, '812000002');
    const address = aNewAddress();
    const token = await aChange(server, person, address, {});
    // No letter signs in to it and it has no password: the page is told that the address is for letters alone.
    expect(await (await preview(server, token, person.cookie)).json()).toEqual({
      email: address,
      currentEmail: person.email,
      signsIn: false,
    });
    expect((await confirm(server, token, person.cookie)).status).toBe(204);
    expect(await accountOf(person.userId)).toMatchObject({ email: address, email_verified: true });
    const left = await db
      .selectFrom('accounts')
      .select('provider_id')
      .where('user_id', '=', person.userId)
      .execute();
    expect(left).toEqual([{ provider_id: 'github' }]);
  });
});

describe('integration: how often', () => {
  const expectTooMany = (answer: Response): void => {
    expect([answer.status, Number(answer.headers.get('retry-after')) > 0]).toEqual([429, true]);
  };

  test('five an hour from a person, and a refused one is not counted', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    for (let asked = 0; asked < EMAIL_CHANGES_PER_PERSON; asked += 1) {
      await ask(server, person, 'not-an-address');
      expect((await ask(server, person, aNewAddress())).status).toBe(202);
    }
    const last = (await waiting(server, person)).change?.email;
    expectTooMany(await ask(server, person, aNewAddress()));
    // The change that waited still does, and nobody was written to.
    expect((await waiting(server, person)).change?.email).toBe(last);
    expect(server.letters).toHaveLength(EMAIL_CHANGES_PER_PERSON * 2);
    pass(server, 61);
    expect(
      (await ask(server, await anotherDevice(server, person.userId), aNewAddress())).status,
    ).toBe(202);
  });

  test.each(['free', 'somebody’s'])(
    'ten letters an hour to an address, whoever asks: %s',
    async (kind) => {
      const server = aLinkServer(db);
      const address =
        kind === 'free' ? aNewAddress() : (await aLinkPerson(server, 'ec-owner')).email;
      for (let asked = 0; asked < EMAIL_CHANGES_PER_ADDRESS; asked += 1)
        expect((await ask(server, await aLinkPerson(server, 'ec'), address)).status).toBe(202);
      expectTooMany(await ask(server, await aLinkPerson(server, 'ec'), address));
      expect(server.letters.filter((letter) => letter.to === address)).toHaveLength(
        EMAIL_CHANGES_PER_ADDRESS,
      );
    },
  );

  test('tokens that open nothing are held back by the network they come from', async () => {
    const server = aLinkServer(db);
    const client = aClient();
    const statuses = new Set<number>();
    for (let tried = 0; tried <= PASSWORD_LINK_TRIES_PER_CLIENT; tried += 1)
      statuses.add(
        (
          await call(server, 'POST', tried % 2 === 0 ? PREVIEW : CONFIRM, {
            body: { token: 'f'.repeat(64) },
            client,
          })
        ).status,
      );
    expect([...statuses]).toEqual([404, 429]);
  });
});

describe('integration: what the link shows', () => {
  test.each([true, false])(
    'both addresses to its own person, in any session of theirs, and it is not spent; with a password: %p',
    async (password) => {
      const server = aLinkServer(db);
      const person = await aLinkPerson(server, 'ec', { password });
      const device = await anotherDevice(server, person.userId);
      const address = aNewAddress();
      const token = await aChange(server, person, address, password ? undefined : {});
      for (const { cookie } of [person, device]) {
        const answer = await preview(server, token, cookie);
        const body: unknown = await answer.json();
        expect([answer.status, Value.Check(EmailChangePreview, body)]).toEqual([200, true]);
        expect(body).toEqual({ email: address, currentEmail: person.email, signsIn: true });
      }
      expect((await accountOf(person.userId)).email).toBe(person.email);
      expect((await confirm(server, token, device.cookie)).status).toBe(204);
      expect(await refusal(await preview(server, token, device.cookie))).toEqual(NO_LINK);
    },
  );

  test('nobody signed in, somebody else, an ended session: one answer that names nothing, and the link stays unspent', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const stranger = await aLinkPerson(server, 'ec-stranger');
    const expired = await anotherDevice(server, person.userId);
    await db
      .updateTable('sessions')
      .set({ expires_at: new Date(Date.now() - MINUTE_MS) })
      .where('id', '=', expired.sessionId)
      .execute();
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    const before = server.letters.length;
    const told = new Set<string>();
    for (const open of [preview, confirm])
      for (const cookie of [undefined, stranger.cookie, expired.cookie]) {
        const answer = await open(server, token, cookie);
        expect(await refusal(answer)).toEqual(SESSION_NEEDED);
        const { error } = (await answer.json()) as { error: { code: string; message: string } };
        const { code, message, ...more } = error;
        expect(Object.keys(more).filter((name) => name !== 'requestId')).toEqual([]);
        told.add(`${code} ${message}`);
      }
    expect([...told]).toHaveLength(1);
    expect([...told][0]).not.toContain('@');
    expect((await accountOf(person.userId)).email).toBe(person.email);
    expect(await sessionsOf(stranger.userId)).toEqual([stranger.sessionId]);
    expect(server.letters).toHaveLength(before);
    expect((await confirm(server, token, person.cookie)).status).toBe(204);
    expect((await accountOf(person.userId)).email).toBe(address);
  });

  test('somebody else is not told that the link would open nothing any more', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    const owner = await aLinkPerson(server, 'ec-owner');
    await db.updateTable('users').set({ email: address }).where('id', '=', owner.userId).execute();
    expect(await refusal(await preview(server, token, owner.cookie))).toEqual(SESSION_NEEDED);
    expect(await refusal(await preview(server, token, person.cookie))).toEqual(NO_LINK);
  });

  test.each([
    ['no token', {}],
    ['too short', { token: 'abc' }],
    ['a NUL', { token: `${'a'.repeat(63)}\u0000` }],
    ['too long', { token: 'a'.repeat(5_000) }],
  ])('refused as a token: %s', async (_what, body) => {
    const server = aLinkServer(db);
    for (const path of [PREVIEW, CONFIRM])
      expect((await call(server, 'POST', path, { body })).status).toBe(400);
  });

  test('opening either route with GET does nothing', async () => {
    const server = aLinkServer(db);
    for (const path of [PREVIEW, CONFIRM])
      expect((await call(server, 'GET', path)).status).toBe(404);
  });
});

describe('integration: done', () => {
  test('the address, proven; the old one signs in to nothing; every other session ended and told', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec', { verified: false });
    const other = await anotherDevice(server, person.userId);
    await db
      .updateTable('users')
      .set({ email_sign_in_at: server.clock.now() })
      .where('id', '=', person.userId)
      .execute();
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    const answer = await confirm(server, token, person.cookie);
    expect([answer.status, await answer.text()]).toEqual([204, '']);

    expect(await accountOf(person.userId)).toEqual({
      email: address,
      email_verified: true,
      email_sign_in_at: null,
    });
    expect(await sessionsOf(person.userId)).toEqual([person.sessionId]);
    expect(server.published.map(([topic, frame]) => [topic, frame.event])).toContainEqual([
      `session:${other.sessionId}`,
      'SESSION_ENDED',
    ]);
    expect(await signsIn(server, person.email, OLD)).toBe(false);
    expect(await signsIn(server, address, OLD)).toBe(true);

    const last = server.letters.at(-1);
    expect([last?.to, last?.subject]).toEqual([
      person.email,
      'The address of your Purlay account was changed',
    ]);
    expect(last?.text).toContain('ne•••@example.test');
    expect(last?.text).not.toContain(address);
    expect(await acts(person.userId)).toEqual([
      'account.email_change_asked',
      'account.email_changed',
    ]);
    expect((await waiting(server, person)).change).toBeUndefined();
    // Used once.
    expect(await refusal(await confirm(server, token, person.cookie))).toEqual(NO_LINK);
  });

  test('on another device than it was asked on: that one stays signed in, and the one that asked does not', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const device = await anotherDevice(server, person.userId);
    const token = await aChange(server, person, aNewAddress());
    const answer = await confirm(server, token, device.cookie);
    expect([answer.status, answer.headers.get('set-cookie')]).toEqual([204, null]);
    expect(await sessionsOf(person.userId)).toEqual([device.sessionId]);
  });

  test('links sent to the old address open nothing: to sign in, to reset, an administrator’s, the setup’s', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    await call(server, 'POST', '/auth/email', { body: { email: person.email, locale: 'en' } });
    await call(server, 'POST', '/auth/password-reset', {
      body: { email: person.email, locale: 'en' },
    });
    await server.app.settled();
    await db
      .insertInto('admin_email_verification')
      .values({
        user_id: person.userId,
        token_digest: 'e'.repeat(64),
        email: person.email,
        issued_at: server.clock.now(),
      })
      .execute();
    const reset = /#([0-9a-f]{64})/.exec(
      server.letters.findLast((letter) => letter.text.includes('/sign-in/reset#'))?.text ?? '',
    )?.[1];
    const left = async (): Promise<number> =>
      Number(
        (
          await sql<{ rows: number }>`select
            (select count(*) from verifications
              where position(${person.userId} in value) > 0 or position(${person.email} in value) > 0)
            + (select count(*) from admin_email_verification where user_id = ${person.userId}) as rows`.execute(
            db,
          )
        ).rows[0]?.rows,
      );
    expect(await left()).toBe(3);
    await confirm(server, await aChange(server, person, aNewAddress()), person.cookie);
    expect(await left()).toBe(0);
    const spent = await call(server, 'POST', '/auth/password-reset/consume', {
      body: { token: reset ?? 'f'.repeat(64), password: NEW },
    });
    expect([reset === undefined, spent.status]).toEqual([false, 404]);
  });

  test('the old address is free again, and another person may have it', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    await confirm(server, await aChange(server, person, aNewAddress()), person.cookie);
    const other = await aLinkPerson(server, 'ec-other');
    const token = await aChange(server, other, person.email);
    expect((await confirm(server, token, other.cookie)).status).toBe(204);
    expect((await accountOf(other.userId)).email).toBe(person.email);
  });

  test('a letter that cannot be sent: the change waits, is said to wait, and another may be asked for', async () => {
    const server = aLinkServer(db, {
      auth: {
        mailer: {
          post: (...[, , settled]): void => {
            void settled?.({ accepted: false, code: 'ECONNREFUSED' });
          },
          flush: () => Promise.resolve(),
        },
      },
    });
    const person = await aLinkPerson(server, 'ec');
    const address = aNewAddress();
    expect((await ask(server, person, address)).status).toBe(202);
    expect((await waiting(server, person)).change?.email).toBe(address);
    expect((await ask(server, person, address)).status).toBe(202);
  });
});

describe('integration: what ends a change that waits', () => {
  const ENDS: readonly (readonly [
    string,
    (server: LinkTestServer, person: LinkPerson, address: string) => Promise<void>,
  ])[] = [
    [
      'an hour',
      async (server): Promise<void> => {
        pass(server, EMAIL_CHANGE_TTL_MINUTES);
        await Promise.resolve();
      },
    ],
    [
      'giving it up, on another device as well',
      async (server, person): Promise<void> => {
        const { cookie } = await anotherDevice(server, person.userId);
        // The second has nothing to give up, and is as good.
        for (let asked = 0; asked < 2; asked += 1) {
          const answer = await call(server, 'DELETE', CHANGE, { cookie });
          expect(answer.status).toBe(204);
        }
        expect(await acts(person.userId)).toEqual([
          'account.email_change_asked',
          'account.email_change_given_up',
        ]);
      },
    ],
    [
      'the end of the session that asked',
      async (server, person): Promise<void> => {
        const { cookie } = await anotherDevice(server, person.userId);
        const ended = await call(server, 'DELETE', `/api/me/sessions/${person.sessionId}`, {
          cookie,
        });
        expect(ended.ok).toBe(true);
      },
    ],
    [
      'the expiry of the session that asked',
      async (_server, person): Promise<void> => {
        await db
          .updateTable('sessions')
          .set({ expires_at: new Date(Date.now() - MINUTE_MS) })
          .where('id', '=', person.sessionId)
          .execute();
      },
    ],
    [
      'another password',
      async (server, person): Promise<void> => {
        const changed = await call(server, 'POST', '/auth/change-password', {
          cookie: person.cookie,
          body: { currentPassword: OLD, newPassword: NEW, revokeOtherSessions: true },
        });
        expect(changed.ok).toBe(true);
      },
    ],
    [
      'a suspension',
      async (server, person): Promise<void> => {
        const { cookie } = await aLinkPerson(server, 'ec-admin', { administers: true });
        const path = `/api/server/accounts/${person.userId}/suspension`;
        expect((await call(server, 'PUT', path, { cookie, body: {} })).ok).toBe(true);
      },
    ],
    [
      'an erasure',
      async (server, person): Promise<void> => {
        const erased = await call(server, 'POST', '/api/me/erase', {
          cookie: person.cookie,
          body: { confirm: person.username },
        });
        expect(erased.status).toBe(204);
        const keys = [emailChangesOfKey(person.userId), await emailChangesToKey(person.email)];
        const counters = await db
          .selectFrom('rate_limits')
          .select('key')
          .where('key', 'in', keys)
          .execute();
        expect(counters).toEqual([]);
      },
    ],
    [
      'a company that signs the person in',
      async (_server, person): Promise<void> => {
        await linked(person.userId, 'company:one');
      },
    ],
    [
      'the address taken by somebody else',
      async (server, _person, address): Promise<void> => {
        const other = await aLinkPerson(server, 'ec-other');
        await db
          .updateTable('users')
          .set({ email: address })
          .where('id', '=', other.userId)
          .execute();
      },
    ],
    [
      'a domain the server no longer takes',
      async (): Promise<void> => {
        await db
          .insertInto('server_settings')
          .values({ id: true, allowed_email_domains: ['allowed.test'] })
          .execute();
      },
    ],
  ];

  test.each(ENDS)('%s: the link opens nothing and the address stays', async (_what, end) => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const address = aNewAddress();
    const token = await aChange(server, person, address);
    await end(server, person, address);
    const before = await accountOf(person.userId);
    expect(await refusal(await preview(server, token, person.cookie))).toEqual(NO_LINK);
    expect(await refusal(await confirm(server, token, person.cookie))).toEqual(NO_LINK);
    expect(await accountOf(person.userId)).toEqual(before);
    expect(await acts(person.userId)).not.toContain('account.email_changed');
  });

  test('turning mail off: the letters sent before open nothing', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'ec');
    const token = await aChange(server, person, aNewAddress());
    const without = aLinkServer(db, { mail: false });
    expect(await refusal(await confirm(without, token, person.cookie))).toEqual(NO_LINK);
  });
});
