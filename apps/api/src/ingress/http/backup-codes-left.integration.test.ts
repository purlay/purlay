/**
 * How many backup codes are left (#2533, D-504), through the real application: a number in `GET /api/me/sign-in`,
 * for the account's own person, that a used code lowers and new codes put back. The codes themselves are in no
 * answer of that route and in no log line.
 *
 * On a database of its own: the library commits through its own connection, and two requests at once meet at the
 * real row.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import { hashPassword, symmetricEncrypt } from 'better-auth/crypto';
import {
  cloneIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { MySignIn } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { systemClock } from '../../platform/clock';
import { SESSION_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import {
  aRecordingLogger,
  aRecordingOutbox,
  testConfig,
  testDependencies,
} from '../../testing/doubles';
import { aTestAuth } from '../../testing/signed-in';
import { codeAt, withDistinctCodes } from '../../testing/totp';
import { aUserRow, type TestUser } from '../../testing/users';
import { createApp, type HttpApplication } from './app';

const ORIGIN = 'https://purlay.test';
const PASSWORD = 'analytical engine 1843';
const VERIFY_BACKUP = '/auth/two-factor/verify-backup-code';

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

const aServer = (): {
  readonly app: HttpApplication;
  readonly auth: ReturnType<typeof aTestAuth>;
  readonly lines: Record<string, unknown>[];
} => {
  const { log, lines } = aRecordingLogger();
  const auth = aTestAuth(db, { baseUrl: ORIGIN, log, mailer: aRecordingOutbox() });
  const config = testConfig({ APP_URL: ORIGIN, TRUST_PROXY: true });
  return {
    app: createApp(testDependencies({ database: db, config, auth, log })),
    auth,
    lines,
  };
};
type Server = ReturnType<typeof aServer>;

let clientCounter = 0;
/** A request from a client of its own, so the library's limit for one client is out of the way. */
const post = async (
  server: Server,
  path: string,
  body: unknown,
  cookie?: string,
): Promise<Response> => {
  clientCounter += 1;
  const text = JSON.stringify(body);
  return await server.app.handle(
    new Request(`${ORIGIN}${path}`, {
      method: 'POST',
      headers: {
        origin: ORIGIN,
        'content-type': 'application/json',
        'content-length': String(Buffer.byteLength(text)),
        'x-forwarded-for': `198.51.100.${String(clientCounter)}`,
        ...(cookie === undefined ? {} : { cookie }),
      },
      body: text,
    }),
  );
};

const cookieOf = (response: Response, name: string): string =>
  response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${name}=`) && !/Max-Age=0/i.test(line))
    ?.split(';')[0] ?? '';

/** What the account's own person is told, as the text that was sent and as the number in it. */
const told = async (
  server: Server,
  cookie: string,
): Promise<{ readonly text: string; readonly left: number | null | undefined }> => {
  const response = await server.app.handle(
    new Request(`${ORIGIN}/api/me/sign-in`, { headers: { origin: ORIGIN, cookie } }),
  );
  expect(response.status).toBe(200);
  const text = await response.text();
  const body: unknown = JSON.parse(text);
  if (!Value.Check(MySignIn, body)) throw new Error('not the contract');
  return { text, left: body.backupCodesLeft };
};

/** A password account, signed in. */
const signedIn = async (
  server: Server,
  name: string,
): Promise<{ readonly user: TestUser; readonly cookie: string }> => {
  const user = await aUserRow(db, name);
  await db
    .updateTable('users')
    .set({ email_verified: true })
    .where('id', '=', user.userId)
    .execute();
  await db
    .insertInto('accounts')
    .values({
      user_id: user.userId,
      provider_id: 'credential',
      account_id: user.userId,
      password: await hashPassword(PASSWORD),
    })
    .execute();
  const answer = await post(server, '/auth/sign-in/email', {
    email: user.email,
    password: PASSWORD,
  });
  return { user, cookie: cookieOf(answer, SESSION_COOKIE) };
};

/** Two-step verification begun: its codes are made, and it is not on until the app's first code. */
const begun = async (
  server: Server,
  cookie: string,
): Promise<{ readonly key: Buffer; readonly codes: readonly string[] }> => {
  const { key, backupCodes } = await withDistinctCodes(async () => {
    const started = await post(server, '/auth/two-factor/enable', { password: PASSWORD }, cookie);
    return (await started.json()) as { totpURI: string; backupCodes: string[] };
  }, systemClock.now().getTime());
  return { key, codes: backupCodes };
};

const enrolled = async (
  server: Server,
  name: string,
): Promise<{
  readonly user: TestUser;
  readonly cookie: string;
  readonly codes: readonly string[];
}> => {
  const account = await signedIn(server, name);
  const { key, codes } = await begun(server, account.cookie);
  const confirmed = await post(
    server,
    '/auth/two-factor/verify-totp',
    { code: codeAt(key, systemClock.now().getTime()) },
    account.cookie,
  );
  expect(confirmed.status).toBe(200);
  return { ...account, codes };
};

/** A sign-in up to the code: the password was right, and the step is asked. */
const challenged = async (server: Server, user: TestUser): Promise<string> => {
  const first = await post(server, '/auth/sign-in/email', {
    email: user.email,
    password: PASSWORD,
  });
  return cookieOf(first, TWO_FACTOR_COOKIE);
};

const sealedAs = async (userId: string, backupCodes: string): Promise<void> => {
  await db
    .updateTable('two_factors')
    .set({ backup_codes: backupCodes })
    .where('user_id', '=', userId)
    .execute();
};

describe('integration: how many backup codes are left (#2533)', () => {
  test('no number while the step is off, and none for one that was begun and never confirmed', async () => {
    const server = aServer();
    const account = await signedIn(server, 'left-off');
    expect((await told(server, account.cookie)).left).toBeNull();
    await begun(server, account.cookie);
    expect((await told(server, account.cookie)).left).toBeNull();
  });

  test('a code used at a sign-in lowers it, new codes put it back, and no code is told or logged', async () => {
    const server = aServer();
    const account = await enrolled(server, 'left-used');
    const other = await enrolled(server, 'left-other');
    expect((await told(server, account.cookie)).left).toBe(10);

    const [used = '', next = ''] = account.codes;
    const challenge = await challenged(server, account.user);
    expect((await post(server, VERIFY_BACKUP, { code: used }, challenge)).status).toBe(200);
    expect((await told(server, account.cookie)).left).toBe(9);
    // Each account's own: the other person's number did not move.
    expect((await told(server, other.cookie)).left).toBe(10);

    const renewed = await post(
      server,
      '/auth/two-factor/generate-backup-codes',
      { password: PASSWORD, code: next },
      account.cookie,
    );
    const { backupCodes: fresh } = (await renewed.json()) as { backupCodes: string[] };
    const after = await told(server, account.cookie);
    expect(after.left).toBe(10);
    const everything = `${after.text}${JSON.stringify(server.lines)}`;
    for (const code of [...account.codes, ...fresh]) expect(everything).not.toContain(code);
  });

  test('an administrator reading the account is not told the number', async () => {
    const server = aServer();
    const account = await enrolled(server, 'left-read');
    const admin = await signedIn(server, 'left-admin');
    await db
      .updateTable('users')
      .set({ is_server_admin: true })
      .where('id', '=', admin.user.userId)
      .execute();
    const response = await server.app.handle(
      new Request(`${ORIGIN}/api/server/users/${account.user.userId}`, {
        headers: { origin: ORIGIN, cookie: admin.cookie },
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.text()).not.toContain('backupCodes');
  });

  test('two sign-ins at once: the number is lower by the codes that were taken, and no other', async () => {
    const server = aServer();
    for (const same of [true, false]) {
      const account = await enrolled(server, `left-race-${String(same)}`);
      const [one = '', two = ''] = account.codes;
      const codes = same ? [one, one] : [one, two];
      const challenges = [
        await challenged(server, account.user),
        await challenged(server, account.user),
      ];
      const answers = await Promise.all(
        codes.map(async (code, n) => await post(server, VERIFY_BACKUP, { code }, challenges[n])),
      );
      const taken = answers.filter((answer) => answer.status === 200).length;
      // One code is taken once. Of two codes, one that lost the race stays unused and is taken after.
      expect(taken).toBeGreaterThanOrEqual(1);
      if (same) expect(taken).toBe(1);
      expect((await told(server, account.cookie)).left).toBe(10 - taken);
      const refused = codes.filter((_, n) => answers[n]?.status !== 200);
      if (!same) {
        for (const code of refused) {
          const challenge = await challenged(server, account.user);
          expect((await post(server, VERIFY_BACKUP, { code }, challenge)).status).toBe(200);
        }
        expect((await told(server, account.cookie)).left).toBe(8);
      }
    }
  });

  test('codes that cannot be opened give no number, and nothing of them is logged', async () => {
    const server = aServer();
    const account = await enrolled(server, 'left-unreadable');
    // Sealed under the server's own secret, and no list.
    const notAList = await symmetricEncrypt({
      key: await server.auth.librarySecret(),
      data: 'Zq81k-Pm44x',
    });
    for (const sealed of ['sealed-under-another-key', notAList]) {
      await sealedAs(account.user.userId, sealed);
      server.lines.splice(0);
      expect((await told(server, account.cookie)).left).toBeNull();
      expect(server.lines.filter((line) => line['level'] === 'error')).toHaveLength(1);
      expect(JSON.stringify(server.lines)).not.toContain('Zq81k');
    }
  });

  test('a code weighed against a list that cannot be read is wrong, and nothing of the list is logged', async () => {
    const server = aServer();
    const account = await enrolled(server, 'left-weighed');
    const notAList = await symmetricEncrypt({
      key: await server.auth.librarySecret(),
      data: 'Zq81k-Pm44x',
    });
    await sealedAs(account.user.userId, notAList);
    server.lines.splice(0);
    const refused = await post(
      server,
      '/auth/two-factor/generate-backup-codes',
      { password: PASSWORD, code: 'aaaaa-bbbbb' },
      account.cookie,
    );
    expect(refused.status).toBe(400);
    expect(server.lines.filter((line) => line['level'] === 'error')).toHaveLength(1);
    expect(JSON.stringify(server.lines)).not.toContain('Zq81k');
  });
});
