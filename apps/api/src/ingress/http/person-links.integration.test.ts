/**
 * A server administrator adds a person who has no account (D-503), through the real application: whom for, how the link
 * travels, what its use makes and by which of the server's rules, and what leaves an address or an account alone. Two acts at
 * once are `person-links-race.integration.test.ts`; what is common to every link is `password-links.integration.test.ts`.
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
import { PASSWORD_LINK_TTL_HOURS, ServerPasswordLinkPage } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { PASSWORD_LINKS_PER_ADDRESS } from '../../modules/administration/password-links';
import { tokenDigest } from '../../platform/tokens';
import {
  addPerson,
  aLinkPerson,
  aLinkServer,
  aPersonToken,
  call,
  consume,
  errorOf,
  makeLink,
  NEW,
  preview,
  signsIn,
  trailOf,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';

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
  await rules({});
});

const rules = async ({
  domains = [],
  approval = false,
}: {
  domains?: string[];
  approval?: boolean;
}): Promise<void> => {
  const set = { allowed_email_domains: domains, require_account_approval: approval };
  await db
    .insertInto('server_settings')
    .values({ id: true, updated_at: new Date(), ...set })
    .onConflict((conflict) => conflict.column('id').doUpdateSet(set))
    .execute();
};

const anAdmin = async (server: LinkTestServer): Promise<LinkPerson> =>
  await aLinkPerson(server, 'pn-root', { administers: true });

let people = 0;
/** An address no account has. */
const anAddress = (local = 'pn-new'): string => {
  people += 1;
  return `${local}-${String(people)}@example.test`;
};

const accountsAt = async (email: string): Promise<Record<string, unknown>[]> =>
  await db
    .selectFrom('users')
    .select([
      'id',
      'username',
      'display_name',
      'email_verified',
      'admission_state',
      'is_server_admin',
      'password_link_used_at',
    ])
    .where('email', '=', email)
    .execute();

const accountAt = async (email: string): Promise<Record<string, unknown> & { id: string }> => {
  const [account, ...more] = await accountsAt(email);
  if (account === undefined || more.length > 0) throw new Error('not one account');
  return account as Record<string, unknown> & { id: string };
};

const linksTo = async (email: string): Promise<string[]> =>
  (
    await db
      .selectFrom('verifications')
      .select('value')
      .where('identifier', 'like', 'purlay-password-link:%')
      .where('value', 'like', `%${email}%`)
      .execute()
  ).map(({ value }) => value);

/** The one refusal, for the page and for the use, the same to the letter as for a token that never was one. */
const expectDead = async (server: LinkTestServer, token: string): Promise<void> => {
  const never = await (await preview(server, 'a'.repeat(64))).text();
  for (const response of [await preview(server, token), await consume(server, token)])
    expect([response.status, await response.text()]).toEqual([404, never]);
};

describe('integration: a person is added', () => {
  test('by a letter where the server can send mail: nothing is made of them, and nothing is shown', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const email = anAddress();
    const made = await addPerson(server, admin, `  ${email.toUpperCase()}`.trim(), {
      name: ' Ayşe Çınar ',
      locale: 'tr',
    });
    expect(made.status).toBe(201);
    expect(await made.json()).toEqual({
      delivery: 'mailed',
      expiresAt: new Date(
        server.clock.now().getTime() + PASSWORD_LINK_TTL_HOURS * HOUR,
      ).toISOString(),
    });
    expect(server.letters.map(({ to, subject }) => [to, subject])).toEqual([
      [email, 'Purlay hesabınız'],
    ]);
    expect(await accountsAt(email)).toEqual([]);
    expect(server.logged()).not.toContain(email);
    const token = /#([0-9a-f]{64})/.exec(server.letters[0]?.text ?? '')?.[1] ?? 'none';
    expect(JSON.stringify(await linksTo(email))).not.toContain(token);
    expect(await (await preview(server, token)).json()).toEqual({
      email,
      name: 'Ayşe Çınar',
      account: 'new',
    });
    // Whoever is not told the address cannot read it off the trail either.
    const trail = await db
      .selectFrom('server_audit_log')
      .selectAll()
      .where('actor_user_id', '=', admin.userId)
      .execute();
    expect(trail).toMatchObject([{ action: 'server.person_link_mailed', target_user_id: null }]);
    expect(JSON.stringify(trail)).not.toContain(email);
  });

  test('by a link to copy where it cannot, for which no recent sign-in is asked', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await anAdmin(server);
    server.clock.advance(24 * HOUR);
    const made = (await (await addPerson(server, admin, anAddress())).json()) as { url?: string };
    expect(made.url).toMatch(/^https:\/\/purlay\.test\/sign-in\/password#[0-9a-f]{64}$/);
    expect(await trailActions(admin)).toEqual(['server.person_link_copied']);
  });

  const trailActions = async ({ userId }: LinkPerson): Promise<string[]> =>
    (
      await db
        .selectFrom('server_audit_log')
        .select('action')
        .where('actor_user_id', '=', userId)
        .orderBy('action')
        .execute()
    ).map(({ action }) => action);

  test('is listed without an account, replaced by a newer one, and withdrawn', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const email = anAddress();
    const first = await aPersonToken(server, admin, email);
    const second = await aPersonToken(server, await anAdmin(server), email, { name: 'Ada' });
    await expectDead(server, first);
    const response = await call(server, 'GET', '/api/server/password-links', {
      cookie: admin.cookie,
    });
    const page: unknown = await response.json();
    if (!Value.Check(ServerPasswordLinkPage, page)) throw new Error('not the contract');
    const listed = page.data.filter((link) => link.email === email);
    expect(listed).toMatchObject([{ name: 'Ada', userId: null }]);
    const withdrawn = await call(
      server,
      'DELETE',
      `/api/server/password-links/${listed[0]?.id ?? ''}`,
      { cookie: admin.cookie },
    );
    expect(withdrawn.status).toBe(204);
    await expectDead(server, second);
    expect(await linksTo(email)).toEqual([]);
    expect(await trailActions(admin)).toEqual([
      'server.password_link_withdrawn',
      'server.person_link_mailed',
    ]);
  });
});

describe('integration: whom a person is not added for', () => {
  test('an address an account has, whatever its state and however it is written', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const person = await aLinkPerson(server, 'pn-there');
    await db
      .updateTable('users')
      .set({ suspended_at: new Date() })
      .where('id', '=', person.userId)
      .execute();
    for (const email of [person.email, person.email.toUpperCase(), admin.email]) {
      const refused = await addPerson(server, admin, email);
      expect([refused.status, (await errorOf(refused)).code]).toEqual([409, 'EMAIL_TAKEN']);
    }
    expect(server.letters).toEqual([]);
  });

  test.each([
    { reason: 'passwords-off', passwords: false, mail: true, domains: [] },
    { reason: 'domain-not-allowed', passwords: true, mail: true, domains: ['elsewhere.test'] },
    { reason: 'domain-not-allowed', passwords: true, mail: false, domains: ['elsewhere.test'] },
    { reason: 'needs-mail', passwords: true, mail: false, domains: ['example.test'] },
  ] as { reason: string; passwords: boolean; mail: boolean; domains: string[] }[])(
    '$reason, with mail: $mail',
    async ({ reason, passwords, mail, domains }) => {
      const server = aLinkServer(db, { passwords, mail });
      const admin = await anAdmin(server);
      await rules({ domains });
      const email = anAddress();
      const refused = await addPerson(server, admin, email);
      expect([refused.status, await errorOf(refused)]).toMatchObject([
        409,
        { code: 'PASSWORD_LINK_REFUSED', details: { reason } },
      ]);
      expect(await linksTo(email)).toEqual([]);
    },
  );

  test('what is no mailbox, and nobody but an administrator asks', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const wrong = await addPerson(server, admin, 'a%b@example.test');
    expect([wrong.status, (await errorOf(wrong)).code]).toEqual([400, 'VALIDATION_FAILED']);
    const member = await aLinkPerson(server, 'pn-member');
    // The same whether the address has an account or not.
    for (const email of [admin.email, anAddress()]) {
      const refused = await addPerson(server, member, email);
      expect([refused.status, (await errorOf(refused)).code]).toEqual([404, 'ROUTE_NOT_FOUND']);
    }
  });

  test('more than five times an hour for one address', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const email = anAddress();
    for (let made = 0; made < PASSWORD_LINKS_PER_ADDRESS; made += 1)
      expect((await addPerson(server, admin, email)).status).toBe(201);
    expect((await addPerson(server, admin, email.toUpperCase())).status).toBe(429);
  });
});

describe('integration: the link is used and the account made', () => {
  test('approved, by the rules of an invite-only server that approves people, and theirs to sign in to', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    await rules({ domains: ['example.test'], approval: true });
    const email = anAddress('pn-ada');
    const token = await aPersonToken(server, admin, email, { name: 'Given', locale: 'tr' });
    const used = await consume(server, token, NEW, undefined, ' Ada Lovelace ');
    expect([used.status, used.headers.get('set-cookie')]).toEqual([204, null]);
    const account = await accountAt(email);
    expect(account).toMatchObject({
      username: email.slice(0, email.indexOf('@')),
      display_name: 'Ada Lovelace',
      email_verified: true,
      admission_state: 'approved',
      is_server_admin: false,
      // Their own password: no notice says that another chose it.
      password_link_used_at: null,
    });
    expect(await signsIn(server, email, NEW)).toBe(true);
    expect(await trailOf(db, account.id)).toEqual([
      { action: 'server.person_added', actor_user_id: admin.userId },
    ]);
    expect(server.letters.map(({ to, subject }) => [to, subject])).toEqual([
      [email, 'Purlay hesabınız'],
      [email, 'Purlay hesabınız açıldı'],
    ]);
    expect(server.logged()).not.toContain(email);
    expect(server.logged()).not.toContain(token);
    await expectDead(server, token);
    expect(await linksTo(email)).toEqual([]);
    // In no workspace: its owners say who is.
    expect(
      await db
        .selectFrom('workspace_members')
        .select('user_id')
        .where('user_id', '=', account.id)
        .execute(),
    ).toEqual([]);
  });

  test('a copied link proves no address and sends no letter, and the account signs in', async () => {
    const server = aLinkServer(db, { mail: false });
    const email = anAddress();
    const token = await aPersonToken(server, await anAdmin(server), email);
    expect((await consume(aLinkServer(db), token)).status).toBe(204);
    expect(await accountAt(email)).toMatchObject({ email_verified: false });
    expect(await signsIn(server, email, NEW)).toBe(true);
  });

  test('a copied link used after the server came to send mail writes to no address nobody proved', async () => {
    const copying = aLinkServer(db, { mail: false });
    const token = await aPersonToken(copying, await anAdmin(copying), anAddress());
    const mailing = aLinkServer(db);
    expect((await consume(mailing, token)).status).toBe(204);
    expect(mailing.letters).toEqual([]);
  });

  test('named as the administrator said, or else as its username', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const [given, none] = [anAddress('pn-given'), anAddress('pn-none')];
    expect(
      (await consume(server, await aPersonToken(server, admin, given, { name: 'Grace' }))).status,
    ).toBe(204);
    expect((await consume(server, await aPersonToken(server, admin, none))).status).toBe(204);
    expect((await accountAt(given))['display_name']).toBe('Grace');
    expect((await accountAt(none))['display_name']).toBe(none.slice(0, none.indexOf('@')));
  });

  test('a password with the address or the name in it is refused, and costs nothing', async () => {
    const server = aLinkServer(db);
    const email = anAddress('pn-augusta');
    const token = await aPersonToken(server, await anAdmin(server), email);
    for (const [password, name, reason] of [
      [`${email} 1`, undefined, 'contains-email'],
      ['countess lovelace 1843', 'Ada Lovelace', 'contains-name'],
    ] as const) {
      const refused = await consume(server, token, password, undefined, name);
      expect([refused.status, await errorOf(refused)]).toMatchObject([
        400,
        { details: { reason } },
      ]);
    }
    expect(await accountsAt(email)).toEqual([]);
    expect((await consume(server, token)).status).toBe(204);
  });

  test('a failure after the account is made leaves no account, and the link opens', async () => {
    const server = aLinkServer(db);
    const email = anAddress();
    const token = await aPersonToken(server, await anAdmin(server), email);
    await sql`create function pn_refuse() returns trigger language plpgsql as
      $$ begin if new.action = 'server.person_added' then raise exception 'no trail'; end if; return new; end $$`.execute(
      db,
    );
    await sql`create trigger pn_refuse before insert on server_audit_log
      for each row execute function pn_refuse()`.execute(db);
    try {
      expect((await consume(server, token)).status).toBe(500);
    } finally {
      await sql`drop trigger pn_refuse on server_audit_log`.execute(db);
      await sql`drop function pn_refuse()`.execute(db);
    }
    expect(await accountsAt(email)).toEqual([]);
    expect(server.letters).toHaveLength(1);
    expect(server.logged()).not.toContain(email);
    expect((await consume(server, token)).status).toBe(204);
  });
});

describe('integration: what ends the link before it is used', () => {
  test('its time, passwords turned off, and a list of domains that leaves the address out', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const email = anAddress();
    const token = await aPersonToken(server, admin, email);
    await expectDead(aLinkServer(db, { passwords: false }), token);
    await rules({ domains: ['elsewhere.test'] });
    await expectDead(server, token);
    await rules({ domains: ['example.test'] });
    expect((await preview(server, token)).status).toBe(200);
    server.clock.advance(PASSWORD_LINK_TTL_HOURS * HOUR);
    await expectDead(server, token);
    expect(await accountsAt(email)).toEqual([]);
  });

  test('any list of domains, for a copied one', async () => {
    const server = aLinkServer(db, { mail: false });
    const token = await aPersonToken(server, await anAdmin(server), anAddress());
    await rules({ domains: ['example.test'] });
    await expectDead(server, token);
  });

  test('the person signing up otherwise: that account is left as it is', async () => {
    const server = aLinkServer(db, { signUp: 'open' });
    const email = anAddress();
    const token = await aPersonToken(server, await anAdmin(server), email);
    await call(server, 'POST', '/auth/email', { body: { email, locale: 'en' } });
    await server.app.settled();
    const mailed = /#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
    const signedUp = await call(server, 'POST', '/auth/email/consume', { body: { token: mailed } });
    expect(signedUp.ok).toBe(true);
    const before = await accountAt(email);
    await expectDead(server, token);
    // Refused before the password is weighed or hashed, as a token that never was one: the time tells nothing either.
    expect((await consume(server, token, `${email} 1`)).status).toBe(404);
    expect(await accountAt(email)).toEqual(before);
    expect(await signsIn(server, email, NEW)).toBe(false);
  });

  test('an account made meanwhile by a provider or a directory, and an erasure takes the link', async () => {
    const server = aLinkServer(db);
    const admin = await anAdmin(server);
    const email = anAddress();
    const token = await aPersonToken(server, admin, email);
    const person = await aLinkPerson(server, 'pn-provided', { password: false });
    await db.updateTable('users').set({ email }).where('id', '=', person.userId).execute();
    await expectDead(server, token);
    const accounts = await db
      .selectFrom('accounts')
      .select('id')
      .where('user_id', '=', person.userId)
      .execute();
    expect(accounts).toEqual([]);
    // One link for an address: the account's own takes the place of the person's.
    expect((await makeLink(server, admin, person.userId)).status).toBe(201);
    expect(await linksTo(email)).toHaveLength(1);
    const again = await call(server, 'POST', '/api/me/erase', {
      body: { confirm: person.username },
      cookie: person.cookie,
    });
    expect(again.status).toBe(204);
    expect(await linksTo(email)).toEqual([]);
    const counters = await db
      .selectFrom('rate_limits')
      .select('key')
      .where('key', 'like', `purlay:password-link:%${await tokenDigest(email)}`)
      .execute();
    expect(counters).toEqual([]);
  });
});
