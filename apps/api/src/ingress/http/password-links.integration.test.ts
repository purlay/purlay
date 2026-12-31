/**
 * An administrator's link to choose a password, through the real application (D-503): who may make one and for whom, how it
 * travels with and without mail, everything that ends it, and what its use does and leaves alone. Two acts at once are
 * `password-links-race.integration.test.ts`.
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
  PASSWORD_LINK_TTL_HOURS,
  PasswordLinkMade,
  SERVER_CHANGE_SIGN_IN_MINUTES,
  ServerPasswordLinkPage,
  type ServerPasswordLinkPage as Page,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import {
  PASSWORD_LINKS_PER_ADDRESS,
  PASSWORD_LINKS_PER_MAKER,
} from '../../modules/administration/password-links';
import { PASSWORD_LINK_TRIES_PER_CLIENT } from '../../modules/auth/chosen-password';
import { systemClock } from '../../platform/clock';
import { sessionTopic } from '../../platform/events';
import { tokenDigest } from '../../platform/tokens';
import { cookiesFrom } from '../../testing/github-sign-in';
import {
  aClient,
  aLinkPerson,
  aLinkServer,
  aToken,
  call,
  consume,
  errorOf,
  linksOf,
  makeLink,
  NEW,
  OLD,
  ORIGIN,
  preview,
  signsIn,
  trailOf,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { codeAt, keyOf } from '../../testing/totp';

// Each test signs in and hashes several passwords: more than five seconds on a busy machine.
setDefaultTimeout(60_000);

const HOUR = 60 * 60 * 1000;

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
  await setDomains([]);
});

const setDomains = async (domains: string[]): Promise<void> => {
  await db
    .insertInto('server_settings')
    .values({ id: true, allowed_email_domains: domains, updated_at: new Date() })
    .onConflict((conflict) => conflict.column('id').doUpdateSet({ allowed_email_domains: domains }))
    .execute();
};

const anAdmin = async (server: LinkTestServer): Promise<LinkPerson> =>
  await aLinkPerson(server, 'pl-root', { administers: true });

const change = async (
  { userId }: LinkPerson,
  columns: Partial<{
    is_server_admin: boolean;
    suspended_at: Date | null;
    deleted_at: Date;
    admission_state: string;
    admission_requires_verified_email: boolean;
    google_made: boolean;
    github_id: string;
    email: string;
    two_factor_enabled: boolean;
  }>,
): Promise<void> => {
  await db.updateTable('users').set(columns).where('id', '=', userId).execute();
};

const linkedTo = async ({ userId }: LinkPerson, provider: string): Promise<void> => {
  await db
    .insertInto('accounts')
    .values({ user_id: userId, provider_id: provider, account_id: crypto.randomUUID() })
    .execute();
};

const account = async (
  userId: string,
): Promise<{ email_verified: boolean; password_link_used_at: Date | null }> =>
  await db
    .selectFrom('users')
    .select(['email_verified', 'password_link_used_at'])
    .where('id', '=', userId)
    .executeTakeFirstOrThrow();

const sessionsOf = async (userId: string): Promise<string[]> =>
  (await db.selectFrom('sessions').select('id').where('user_id', '=', userId).execute()).map(
    ({ id }) => id,
  );

/** The one refusal, for the page and for the use. */
const expectDead = async (server: LinkTestServer, token: string): Promise<void> => {
  for (const response of [await preview(server, token), await consume(server, token)]) {
    expect([response.status, (await errorOf(response)).code]).toEqual([
      404,
      'PASSWORD_LINK_NOT_FOUND',
    ]);
  }
};

describe('integration: the link is mailed where the server can send mail', () => {
  test('to the account’s address, in the language asked for, and never shown to the administrator', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-mailed');
    const made = await makeLink(server, admin, person.userId, 'tr');
    expect(made.status).toBe(201);
    const answer: unknown = await made.json();
    expect(answer).toEqual({
      delivery: 'mailed',
      expiresAt: new Date(
        server.clock.now().getTime() + PASSWORD_LINK_TTL_HOURS * HOUR,
      ).toISOString(),
    });
    expect(server.letters.map(({ to, subject }) => [to, subject])).toEqual([
      [person.email, 'Purlay için parola seçin'],
    ]);
    const token = /#([0-9a-f]{64})/.exec(server.letters[0]?.text ?? '')?.[1] ?? '';
    expect(server.letters[0]?.text).toContain(`${ORIGIN}/sign-in/password#${token}`);

    // Kept only as its digest, and never logged.
    const [kept] = await linksOf(db, person.userId);
    const digest = Buffer.from(await tokenDigest(token), 'hex').toString('base64url');
    expect(kept?.identifier).toBe(`purlay-password-link:${digest}`);
    expect(JSON.stringify(kept)).not.toContain(token);
    expect(server.logged()).not.toContain(token);
    expect(await trailOf(db, person.userId)).toEqual([
      { action: 'server.password_link_mailed', actor_user_id: admin.userId },
    ]);
  });

  test('its use proves the address, and a letter says that a password was chosen', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-proves', { verified: false, password: false });
    const token = await aToken(server, admin, person.userId);
    expect((await consume(server, token)).status).toBe(204);
    expect((await account(person.userId)).email_verified).toBe(true);
    expect(server.letters.map(({ to, subject }) => [to, subject])).toEqual([
      [person.email, 'Choose a password for Purlay'],
      [person.email, 'A password was chosen for your Purlay account'],
    ]);
  });
});

describe('integration: the link is copied where the server cannot send mail', () => {
  test('answered once, and its use proves nothing about the address and sends no letter', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-copied', { verified: false });
    const made = await makeLink(server, admin, person.userId);
    const answer: unknown = await made.json();
    if (!Value.Check(PasswordLinkMade, answer) || answer.delivery !== 'copy')
      throw new Error('no link to copy');
    expect(answer.url).toMatch(/^https:\/\/purlay\.test\/sign-in\/password#[0-9a-f]{64}$/);
    expect(await trailOf(db, person.userId)).toEqual([
      { action: 'server.password_link_copied', actor_user_id: admin.userId },
    ]);
    const token = answer.url.slice(-64);
    expect((await consume(server, token)).status).toBe(204);
    expect((await account(person.userId)).email_verified).toBe(false);
    expect(server.letters).toEqual([]);
    expect(server.logged()).not.toContain(token);
  });

  test('it asks for a recent sign-in, before anything is counted', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-older');
    server.clock.advance(SERVER_CHANGE_SIGN_IN_MINUTES * 60_000 + 1);
    const refused = await makeLink(server, admin, person.userId);
    expect([refused.status, (await errorOf(refused)).code]).toEqual([
      403,
      'REAUTHENTICATION_REQUIRED',
    ]);
    expect(
      await db
        .selectFrom('rate_limits')
        .select('key')
        .where('key', 'like', 'purlay:password-link:%')
        .execute(),
    ).toEqual([]);
    // Where the link is mailed, the same session makes one: it is not shown to whoever holds the session.
    expect((await makeLink({ ...aLinkServer(db) }, admin, person.userId)).status).toBe(201);
  });

  test('used after the server came to send mail, it still writes to no address nobody proved', async () => {
    const copying = aLinkServer(db, { mail: false });
    const person = await aLinkPerson(copying, 'pl-later-mail', { verified: false });
    const token = await aToken(copying, await anAdmin(copying), person.userId);
    const mailing = aLinkServer(db);
    expect((await consume(mailing, token)).status).toBe(204);
    expect(mailing.letters).toEqual([]);
  });

  test('open pages of the sessions it ends are told all the same', async () => {
    const server = aLinkServer(db, { mail: false });
    const person = await aLinkPerson(server, 'pl-told');
    const token = await aToken(server, await anAdmin(server), person.userId);
    expect((await consume(server, token)).status).toBe(204);
    expect(
      server.published
        .filter(([, frame]) => frame.event === 'SESSION_ENDED')
        .map(([topic]) => topic),
    ).toEqual([sessionTopic(person.sessionId)]);
  });
});

describe('integration: whom a link is made for', () => {
  const REFUSED: readonly {
    readonly reason: string;
    readonly who: string;
    readonly password?: boolean;
    readonly passwords?: boolean;
    readonly mail?: boolean;
    readonly ready?: (person: LinkPerson) => Promise<void>;
  }[] = [
    { reason: 'passwords-off', who: 'anybody, with passwords off', passwords: false },
    {
      reason: 'administrator',
      who: 'another administrator',
      ready: async (person): Promise<void> => {
        await change(person, { is_server_admin: true });
      },
    },
    {
      reason: 'suspended',
      who: 'a suspended account',
      ready: async (person): Promise<void> => {
        await change(person, { suspended_at: new Date() });
      },
    },
    {
      reason: 'not-approved',
      who: 'an account that waits for approval',
      ready: async (person): Promise<void> => {
        await change(person, { admission_state: 'pending' });
      },
    },
    ...['github', 'google', 'oidc'].map((provider) => ({
      reason: 'other-sign-in',
      who: `an account with no password that ${provider} signs in`,
      password: false,
      ready: async (person: LinkPerson): Promise<void> => {
        await linkedTo(person, provider);
      },
    })),
    {
      reason: 'other-sign-in',
      who: 'an account Google made',
      password: false,
      ready: async (person): Promise<void> => {
        await change(person, { google_made: true });
      },
    },
    {
      reason: 'needs-mail',
      who: 'anybody, without mail, where only some domains are let in',
      mail: false,
      ready: async (): Promise<void> => {
        await setDomains(['example.test']);
      },
    },
    {
      reason: 'needs-mail',
      who: 'without mail, an account held until its address is proved',
      mail: false,
      ready: async (person): Promise<void> => {
        await change(person, { admission_requires_verified_email: true });
        await sql`update users set email_verified = false where id = ${person.userId}`.execute(db);
      },
    },
  ];

  test.each(REFUSED)('not $who: $reason', async ({ reason, password, passwords, mail, ready }) => {
    const server = aLinkServer(db, { passwords: passwords ?? true, mail: mail ?? true });
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-refused', { password: password ?? true });
    await ready?.(person);
    const made = await makeLink(server, admin, person.userId);
    expect([made.status, await errorOf(made)]).toMatchObject([
      409,
      { code: 'PASSWORD_LINK_REFUSED', details: { reason } },
    ]);
    expect(await linksOf(db, person.userId)).toEqual([]);
    expect(server.letters).toEqual([]);
    expect(await trailOf(db, person.userId)).toEqual([]);
  });

  test('not an account a company’s directory provides', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-provided', { password: false });
    const { rows } = await sql<{ workspace: string; directory: string }>`
      with w as (insert into workspaces (name, slug) values ('Directory', ${`dir-${crypto.randomUUID().slice(0, 8)}`}) returning id)
      select id as workspace, gen_random_uuid() as directory from w`.execute(db);
    const { workspace = '', directory = '' } = rows[0] ?? {};
    // The directory itself is of no interest here, so its key is not asked for.
    await db.transaction().execute(async (transaction) => {
      await sql`set local session_replication_role = replica`.execute(transaction);
      await transaction
        .insertInto('workspace_directory_identity_links')
        .values({
          workspace_id: workspace,
          directory_id: directory,
          user_id: person.userId,
          external_id: 'ada',
          origin: 'directory_created',
        })
        .execute();
    });
    const made = await makeLink(server, admin, person.userId);
    expect((await errorOf(made)).details?.reason).toBe('other-sign-in');
  });

  test('not the administrator who asks, nor an account that is erased or never was', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    expect((await errorOf(await makeLink(server, admin, admin.userId))).details?.reason).toBe(
      'administrator',
    );
    const erased = await aLinkPerson(server, 'pl-erased');
    await change(erased, { deleted_at: new Date() });
    for (const userId of [erased.userId, crypto.randomUUID()]) {
      const made = await makeLink(server, admin, userId);
      expect([made.status, (await errorOf(made)).code]).toEqual([404, 'USER_NOT_FOUND']);
    }
  });

  test('an account that has a password only gets it replaced, whoever else signs it in', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-both');
    await linkedTo(person, 'github');
    const token = await aToken(server, await anAdmin(server), person.userId);
    expect((await consume(server, token)).status).toBe(204);
    expect(await signsIn(server, person.email, NEW)).toBe(true);
  });

  test('the console’s three acts are absent for everybody who is not an administrator', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-nobody');
    const suspended = await anAdmin(server);
    await change(suspended, { suspended_at: new Date() });
    for (const cookie of ['', person.cookie, suspended.cookie]) {
      for (const [method, path] of [
        ['POST', `/api/server/users/${person.userId}/password-link`],
        ['GET', '/api/server/password-links'],
        ['DELETE', `/api/server/password-links/${crypto.randomUUID()}`],
      ] as const) {
        const response = await call(server, method, path, {
          cookie,
          ...(method === 'POST' ? { body: { locale: 'en' } } : {}),
        });
        expect([method, response.status, (await errorOf(response)).code]).toEqual([
          method,
          404,
          'ROUTE_NOT_FOUND',
        ]);
      }
    }
    expect(await linksOf(db, person.userId)).toEqual([]);
  });
});

describe('integration: what ends a link', () => {
  const ENDS: readonly {
    readonly by: string;
    readonly does: (person: LinkPerson, admin: LinkPerson, server: LinkTestServer) => Promise<void>;
    readonly password?: boolean;
  }[] = [
    {
      by: 'its time',
      does: (_person, _admin, server): Promise<void> => {
        server.clock.advance(PASSWORD_LINK_TTL_HOURS * HOUR);
        return Promise.resolve();
      },
    },
    {
      by: 'its maker losing the role',
      does: async (_person, admin): Promise<void> => {
        await change(admin, { is_server_admin: false });
      },
    },
    {
      by: 'its maker suspended',
      does: async (_person, admin): Promise<void> => {
        await change(admin, { suspended_at: new Date() });
      },
    },
    {
      by: 'its maker erased',
      does: async (_person, admin): Promise<void> => {
        await change(admin, { deleted_at: new Date() });
      },
    },
    {
      by: 'the account suspended',
      does: async (person): Promise<void> => {
        await change(person, { suspended_at: new Date() });
      },
    },
    {
      by: 'the account erased',
      does: async (person): Promise<void> => {
        await change(person, { deleted_at: new Date() });
      },
    },
    {
      by: 'the account made an administrator',
      does: async (person): Promise<void> => {
        await change(person, { is_server_admin: true });
      },
    },
    {
      by: 'the account linked to single sign-on',
      password: false,
      does: async (person): Promise<void> => {
        await linkedTo(person, 'oidc');
      },
    },
    {
      by: 'the account’s address becoming another',
      does: async (person): Promise<void> => {
        await change(person, { email: `other-${person.email}` });
      },
    },
  ];

  test.each(ENDS)('$by', async ({ does, password }) => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-ends', { password: password ?? true });
    const token = await aToken(server, admin, person.userId);
    expect((await preview(server, token)).status).toBe(200);
    await does(person, admin, server);
    await expectDead(server, token);
    expect((await account(person.userId)).password_link_used_at).toBeNull();
  });

  test('a suspension, also after it is lifted', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-lifted');
    const token = await aToken(server, admin, person.userId);
    const path = `/api/server/accounts/${person.userId}/suspension`;
    for (const method of ['PUT', 'DELETE']) {
      const answer = await call(server, method, path, { cookie: admin.cookie });
      expect(answer.status).toBe(204);
    }
    await expectDead(server, token);
    expect(await linksOf(db, person.userId)).toEqual([]);
  });

  test('a link for the account that has the address now', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const moved = await aLinkPerson(server, 'pl-moved');
    await aToken(server, admin, moved.userId);
    await change(moved, { email: `other-${moved.email}` });
    const person = await aLinkPerson(server, 'pl-has-it');
    await change(person, { email: moved.email });
    await aToken(server, admin, person.userId);
    // One is open for an address, whoever's account it was when the older one was made.
    expect(await linksOf(db, moved.userId)).toEqual([]);
    expect(await linksOf(db, person.userId)).toHaveLength(1);
  });

  test('its last millisecond still opens it', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-last');
    const token = await aToken(server, await anAdmin(server), person.userId);
    server.clock.advance(PASSWORD_LINK_TTL_HOURS * HOUR - 1);
    expect((await preview(server, token)).status).toBe(200);
  });

  test('password sign-in turned off', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-off');
    const token = await aToken(server, await anAdmin(server), person.userId);
    await expectDead(aLinkServer(db, { passwords: false }), token);
  });

  test('a list of domains set since, for a copied link and not for a mailed one', async () => {
    const copying = aLinkServer(db, { mail: false });
    const mailing = aLinkServer(db);
    const admin = await anAdmin(copying);
    const copied = await aToken(copying, admin, (await aLinkPerson(copying, 'pl-dc')).userId);
    const mailed = await aToken(mailing, admin, (await aLinkPerson(mailing, 'pl-dm')).userId);
    await setDomains(['elsewhere.test']);
    await expectDead(copying, copied);
    expect((await consume(mailing, mailed)).status).toBe(204);
  });

  test('a newer link for the account, whoever makes it', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-newer');
    const first = await aToken(server, await anAdmin(server), person.userId);
    const second = await aToken(server, await anAdmin(server), person.userId);
    await expectDead(server, first);
    expect((await consume(server, second)).status).toBe(204);
  });

  test('its use, and a token that never was one', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-used');
    const token = await aToken(server, await anAdmin(server), person.userId);
    expect((await consume(server, token)).status).toBe(204);
    await expectDead(server, token);
    await expectDead(server, 'a'.repeat(64));
  });

  test('the erasure of the account, which leaves neither a link nor a count of it', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-erases');
    const token = await aToken(server, await anAdmin(server), person.userId);
    const erased = await call(server, 'POST', '/api/me/erase', {
      body: { confirm: person.username },
      cookie: person.cookie,
    });
    expect(erased.status).toBe(204);
    expect(await linksOf(db, person.userId)).toEqual([]);
    const digest = await tokenDigest(person.email);
    expect(
      await db
        .selectFrom('rate_limits')
        .select('key')
        .where('key', 'like', `purlay:password-link:%${digest}`)
        .execute(),
    ).toEqual([]);
    await expectDead(server, token);
  });
});

describe('integration: the page the link opens, and its use', () => {
  test('it says whose password it is, as often as it is asked, and spends nothing', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-shown');
    const token = await aToken(server, await anAdmin(server), person.userId);
    for (const response of [await preview(server, token), await preview(server, token)])
      expect(await response.json()).toEqual({
        email: person.email,
        name: 'pl-shown',
        account: 'existing',
      });
    expect((await consume(server, token)).status).toBe(204);
  });

  test('a password the policy refuses says which rule, and spends nothing', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-weak');
    const token = await aToken(server, await anAdmin(server), person.userId);
    const refused = await consume(server, token, 'short');
    expect([refused.status, await errorOf(refused)]).toMatchObject([
      400,
      { code: 'PASSWORD_REJECTED', details: { reason: 'too-short' } },
    ]);
    expect((await consume(server, token)).status).toBe(204);
  });

  test.each([true, false])(
    'the new password signs in and the old one does not, had before: %p',
    async (password) => {
      const server = aLinkServer(db);
      const person = await aLinkPerson(server, 'pl-chosen', { password });
      const admin = await anAdmin(server);
      const token = await aToken(server, admin, person.userId);
      const used = await consume(server, token);
      expect([used.status, used.headers.get('set-cookie')]).toEqual([204, null]);
      expect(await signsIn(server, person.email, NEW)).toBe(true);
      expect(await signsIn(server, person.email, OLD)).toBe(false);
      expect((await account(person.userId)).password_link_used_at).toEqual(server.clock.now());
      expect(await trailOf(db, person.userId)).toEqual([
        { action: 'account.password_set_by_link', actor_user_id: admin.userId },
        { action: 'server.password_link_mailed', actor_user_id: admin.userId },
      ]);
      expect(server.logged()).not.toContain(NEW);
    },
  );

  test('every session of the account ends, and nobody else’s', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-sessions');
    const token = await aToken(server, admin, person.userId);
    expect((await consume(server, token)).status).toBe(204);
    expect(await sessionsOf(person.userId)).toEqual([]);
    expect(await sessionsOf(admin.userId)).toEqual([admin.sessionId]);
  });

  test('two-step verification stays on, and is asked for at the next sign-in', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-second');
    await db
      .insertInto('two_factors')
      .values({ user_id: person.userId, secret: 'sealed', backup_codes: 'sealed', verified: true })
      .execute();
    await change(person, { two_factor_enabled: true });
    const token = await aToken(server, await anAdmin(server), person.userId);
    expect((await consume(server, token)).status).toBe(204);
    const next = await call(server, 'POST', '/auth/sign-in/email', {
      body: { email: person.email, password: NEW },
    });
    expect(await next.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
  });

  test('a code not yet traded and a reset that wait go with it, and a provider’s removal stays', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-waiting');
    const token = await aToken(server, await anAdmin(server), person.userId);
    const soon = new Date(server.clock.now().getTime() + HOUR);
    await db
      .insertInto('native_authorizations')
      .values({
        id: crypto.randomUUID(),
        user_id: person.userId,
        code_digest: 'c'.repeat(64),
        challenge: 'v'.repeat(43),
        created_at: server.clock.now(),
        expires_at: soon,
      })
      .execute();
    await db
      .insertInto('verifications')
      .values(
        ['purlay-password-reset:waits', `identity-removed:google:${person.userId}`].map(
          (identifier) => ({
            identifier,
            value: person.userId,
            expires_at: soon,
          }),
        ),
      )
      .execute();
    expect((await consume(server, token)).status).toBe(204);
    expect(
      await db
        .selectFrom('native_authorizations')
        .select('id')
        .where('user_id', '=', person.userId)
        .execute(),
    ).toEqual([]);
    expect(
      await db
        .selectFrom('verifications')
        .select('identifier')
        .where('value', '=', person.userId)
        .execute(),
    ).toEqual([{ identifier: `identity-removed:google:${person.userId}` }]);
  });

  test('a sign-in that waits for its code is over', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-step');
    const { cookie } = person;
    const enabled = await call(server, 'POST', '/auth/two-factor/enable', {
      body: { password: OLD },
      cookie,
    });
    const key = keyOf(((await enabled.json()) as { totpURI: string }).totpURI);
    const verify = async (steps: number, cookies: string): Promise<Response> =>
      await call(server, 'POST', '/auth/two-factor/verify-totp', {
        body: { code: codeAt(key, systemClock.now().getTime(), steps) },
        cookie: cookies,
      });
    expect((await verify(0, cookie)).status).toBe(200);
    const token = await aToken(server, await anAdmin(server), person.userId);
    const begun = await call(server, 'POST', '/auth/sign-in/email', {
      body: { email: person.email, password: OLD },
    });
    expect(await begun.json()).toEqual({ twoFactorRedirect: true, twoFactorMethods: ['totp'] });
    expect((await consume(server, token)).status).toBe(204);
    expect((await verify(1, cookiesFrom(begun))).status).toBe(401);
    expect(await sessionsOf(person.userId)).toEqual([]);
  });

  test('a reset asked for leaves the link open, and a reset spent ends it', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-reset');
    const token = await aToken(server, await anAdmin(server), person.userId);
    await call(server, 'POST', '/auth/password-reset', {
      body: { email: person.email, locale: 'en' },
    });
    await server.app.settled();
    expect((await preview(server, token)).status).toBe(200);
    const reset = /reset#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
    const spent = await call(server, 'POST', '/auth/password-reset/consume', {
      body: { token: reset, password: 'the person’s own passphrase 4' },
    });
    expect(spent.status).toBe(204);
    await expectDead(server, token);
  });
});

describe('integration: limits, counted in the database', () => {
  test('five links an hour for an address, by every administrator together', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-five');
    for (let made = 0; made < PASSWORD_LINKS_PER_ADDRESS; made += 1)
      expect((await makeLink(server, await anAdmin(server), person.userId)).status).toBe(201);
    const last = await linksOf(db, person.userId);
    const refused = await makeLink(server, await anAdmin(server), person.userId);
    expect(refused.status).toBe(429);
    expect(await errorOf(refused)).toMatchObject({
      code: 'RATE_LIMITED',
      details: { reason: 'links-for-address' },
    });
    expect(Number(refused.headers.get('retry-after'))).toBe(60 * 60);
    // The one that is open stays open.
    expect(await linksOf(db, person.userId)).toEqual(last);
    server.clock.advance(HOUR);
    expect((await makeLink(server, await anAdmin(server), person.userId)).status).toBe(201);
  });

  test('sixty links an hour for an administrator, and another is heard', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    await db
      .insertInto('rate_limits')
      .values({
        key: `purlay:password-link:maker:${admin.userId}`,
        count: PASSWORD_LINKS_PER_MAKER - 1,
        last_request: String(server.clock.now().getTime() + HOUR),
      })
      .execute();
    const person = await aLinkPerson(server, 'pl-sixty');
    expect((await makeLink(server, admin, person.userId)).status).toBe(201);
    expect((await makeLink(server, admin, person.userId)).status).toBe(429);
    expect((await makeLink(server, await anAdmin(server), person.userId)).status).toBe(201);
  });

  test('sixty people added in a row, the open links read again after each: the sixty-first meets the links’ own limit', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const client = aClient();
    const add = async (person: number): Promise<Response> =>
      await call(server, 'POST', '/api/server/people', {
        body: { email: `pl-row-${String(person)}-${admin.userId}@example.test`, locale: 'en' },
        cookie: admin.cookie,
        client,
      });
    for (let person = 1; person <= PASSWORD_LINKS_PER_MAKER; person += 1) {
      expect([person, (await add(person)).status]).toEqual([person, 201]);
      const read = await call(server, 'GET', '/api/server/password-links?limit=5', {
        cookie: admin.cookie,
        client,
      });
      expect([person, read.status]).toEqual([person, 200]);
      // As fast as a hand types the next one.
      server.clock.advance(5000);
    }
    const refused = await add(PASSWORD_LINKS_PER_MAKER + 1);
    expect([refused.status, (await errorOf(refused)).details?.reason]).toEqual([
      429,
      'links-by-maker',
    ]);
  });

  test('showing and using are counted for a client, with a reset’s', async () => {
    const server = aLinkServer(db);
    const client = aClient();
    const unknown = 'b'.repeat(64);
    for (let tried = 0; tried < PASSWORD_LINK_TRIES_PER_CLIENT; tried += 1) {
      const path = ['password-link/preview', 'password-reset/preview'][tried % 2] ?? '';
      const answer = await call(server, 'POST', `/auth/${path}`, {
        body: { token: unknown },
        client,
      });
      expect(answer.status).toBe(404);
    }
    expect((await preview(server, unknown, client)).status).toBe(429);
    expect((await consume(server, unknown, NEW, client)).status).toBe(429);
    expect((await preview(server, unknown)).status).toBe(404);
  });

  test.each([
    ['password-link/preview', {}],
    ['password-link/consume', { password: NEW }],
    ['password-reset/preview', {}],
    ['password-reset/consume', { password: NEW }],
  ])(
    '%s: the addresses of one IPv6 network are counted together, two networks apart',
    async (path, rest) => {
      const server = aLinkServer(db);
      const sentFrom = async (client: string): Promise<number> =>
        (
          await call(server, 'POST', `/auth/${path}`, {
            body: { token: 'c'.repeat(64), ...rest },
            client,
          })
        ).status;
      for (let tried = 0; tried < PASSWORD_LINK_TRIES_PER_CLIENT; tried += 1) {
        expect(await sentFrom(`2001:db8:0:1::${String((tried % 2) + 1)}`)).toBe(404);
      }
      expect(await sentFrom('2001:db8:0:1::3')).toBe(429);
      expect(await sentFrom('2001:db8:0:2::1')).toBe(404);
    },
  );
});

describe('integration: the open links', () => {
  const listed = async (server: LinkTestServer, admin: LinkPerson, query = ''): Promise<Page> => {
    const response = await call(server, 'GET', `/api/server/password-links${query}`, {
      cookie: admin.cookie,
    });
    const page: unknown = await response.json();
    if (!Value.Check(ServerPasswordLinkPage, page)) throw new Error('not the contract');
    return page;
  };

  test('are listed newest first, a page at a time, without the link, and only while they open', async () => {
    await sql`delete from verifications where identifier like 'purlay-password-link:%'`.execute(db);
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    const people: LinkPerson[] = [];
    const tokens: string[] = [];
    for (const name of ['pl-l1', 'pl-l2', 'pl-l3', 'pl-l4']) {
      const person = await aLinkPerson(server, name);
      people.push(person);
      tokens.push(await aToken(server, admin, person.userId));
      server.clock.advance(1);
    }
    const [first, second, third, fourth] = people;
    if (third === undefined || first === undefined) throw new Error('nobody');
    await change(third, { suspended_at: new Date() });

    const page = await listed(server, admin, '?limit=2');
    expect(page.data.map(({ userId }) => userId)).toEqual([
      fourth?.userId ?? '',
      second?.userId ?? '',
    ]);
    expect(page.data[0]).toMatchObject({
      email: fourth?.email,
      name: 'pl-l4',
      madeBy: { id: admin.userId, displayName: 'pl-root' },
    });
    const rest = await listed(server, admin, `?limit=2&after=${page.nextCursor ?? ''}`);
    expect(rest.data.map(({ userId }) => userId)).toEqual([first.userId]);
    expect(rest.nextCursor).toBeNull();
    // A page they fill to the last has none after it.
    expect((await listed(server, admin, '?limit=3')).nextCursor).toBeNull();
    for (const token of tokens) expect(JSON.stringify([page, rest])).not.toContain(token);
  });

  test('past a hundred that no longer open, the ones that do are still found', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pl-deep');
    await aToken(server, admin, person.userId);
    const before = await aLinkPerson(server, 'pl-newest');
    await aToken(server, admin, before.userId);
    await sql`update verifications set id = 'ffffffff-0000-7000-9000-000000000000'
      where identifier like 'purlay-password-link:%' and value::jsonb ->> 'userId' = ${before.userId}`.execute(
      db,
    );
    await db
      .insertInto('verifications')
      .values(
        Array.from({ length: 120 }, (_, index) => ({
          // Newer than any id of now.
          id: `ffffffff-0000-7000-8000-${String(index).padStart(12, '0')}`,
          identifier: `purlay-password-link:dead-${String(index)}`,
          value: JSON.stringify({
            userId: crypto.randomUUID(),
            email: 'gone@example.test',
            issuedBy: admin.userId,
            delivery: 'mailed',
          }),
          expires_at: new Date(server.clock.now().getTime() + HOUR),
        })),
      )
      .execute();
    // The page is filled from both sides of them.
    const page = await listed(server, admin, '?limit=2');
    expect(page.data.map(({ userId }) => userId)).toEqual([before.userId, person.userId]);
    await sql`delete from verifications where identifier like 'purlay-password-link:dead-%'`.execute(
      db,
    );
  });

  test('any administrator withdraws one; twice is once, and leaves one row on the trail', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-withdrawn');
    const token = await aToken(server, await anAdmin(server), person.userId);
    const other = await anAdmin(server);
    const link = (await listed(server, other)).data.find(({ userId }) => userId === person.userId);
    const withdraw = async (): Promise<number> =>
      (
        await call(server, 'DELETE', `/api/server/password-links/${link?.id ?? ''}`, {
          cookie: other.cookie,
        })
      ).status;
    expect([await withdraw(), await withdraw()]).toEqual([204, 204]);
    await expectDead(server, token);
    expect((await trailOf(db, person.userId)).slice(1)).toEqual([
      { action: 'server.password_link_withdrawn', actor_user_id: other.userId },
    ]);
  });

  test('a withdrawal takes no other one-time row, whatever id it is given', async () => {
    const server = aLinkServer(db);
    const person = await aLinkPerson(server, 'pl-otherrow');
    const id = crypto.randomUUID();
    await db
      .insertInto('verifications')
      .values({
        id,
        identifier: `purlay-password-reset:${id}`,
        value: person.userId,
        expires_at: new Date(Date.now() + HOUR),
      })
      .execute();
    const admin = await anAdmin(server);
    const answer = await call(server, 'DELETE', `/api/server/password-links/${id}`, {
      cookie: admin.cookie,
    });
    expect(answer.status).toBe(204);
    expect(
      await db.selectFrom('verifications').select('id').where('id', '=', id).execute(),
    ).toHaveLength(1);
  });
});
