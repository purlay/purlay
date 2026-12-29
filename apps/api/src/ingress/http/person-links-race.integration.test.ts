/**
 * The link of a person who has no account yet, beside another act (D-503), over connections of their own and in both orders:
 * what ends the link, a second use, a second link, and the same person getting an account another way at the same moment.
 * One account is made or none, and never somebody else's touched.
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
  createDatabase,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import {
  addPerson,
  aLinkPerson,
  aLinkServer,
  aPersonToken,
  call,
  consume,
  inTurn,
  NEW,
  preview,
  signsIn,
  waitingFor,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';

setDefaultTimeout(60_000);

let cloned: ClonedDatabase;
let pool: ReturnType<typeof createDatabase>;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 10 });
}, CLONE_HOOK_MS);
afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`delete from rate_limits`.execute(cloned.db);
  await sql`delete from server_settings`.execute(cloned.db);
});

interface Scene {
  readonly server: LinkTestServer;
  readonly maker: LinkPerson;
  readonly other: LinkPerson;
  readonly email: string;
  readonly token: string;
}

let scenes = 0;
const aScene = async (): Promise<Scene> => {
  const server = aLinkServer(pool, { signUp: 'open' });
  const maker = await aLinkPerson(server, 'pnr-maker', { administers: true });
  const other = await aLinkPerson(server, 'pnr-other', { administers: true });
  scenes += 1;
  const email = `pnr-new-${String(scenes)}@example.test`;
  return { server, maker, other, email, token: await aPersonToken(server, maker, email) };
};

const accountsAt = async (email: string): Promise<{ id: string; username: string }[]> =>
  await pool.selectFrom('users').select(['id', 'username']).where('email', '=', email).execute();

const linkId = async (email: string): Promise<string> =>
  (
    await pool
      .selectFrom('verifications')
      .select('id')
      .where('identifier', 'like', 'purlay-password-link:%')
      .where('value', 'like', `%${email}%`)
      .executeTakeFirstOrThrow()
  ).id;

/** What ends such a link, each by the act that does it in the product. */
const ENDINGS: Readonly<Record<string, (scene: Scene) => Promise<() => Promise<Response>>>> = {
  'its maker losing the role': ({ server, maker, other }) =>
    Promise.resolve(
      async () =>
        await call(server, 'POST', `/api/server/users/${maker.userId}/admin`, {
          body: { isServerAdmin: false },
          cookie: other.cookie,
        }),
    ),
  'its maker losing the role and suspended after it': ({ server, maker, other }) =>
    Promise.resolve(async () => {
      await call(server, 'POST', `/api/server/users/${maker.userId}/admin`, {
        body: { isServerAdmin: false },
        cookie: other.cookie,
      });
      return await call(server, 'PUT', `/api/server/accounts/${maker.userId}/suspension`, {
        body: {},
        cookie: other.cookie,
      });
    }),
  'its maker erased': ({ server, maker }) =>
    Promise.resolve(
      async () =>
        await call(server, 'POST', '/api/me/erase', {
          body: { confirm: maker.username },
          cookie: maker.cookie,
        }),
    ),
  'a list of domains without the address’s': ({ server, other }) =>
    Promise.resolve(
      async () =>
        await call(server, 'POST', '/api/server/preferences', {
          body: { allowedEmailDomains: ['elsewhere.test'] },
          cookie: other.cookie,
        }),
    ),
  'its withdrawal': async ({ server, other, email }) => {
    const id = await linkId(email);
    return async () =>
      await call(server, 'DELETE', `/api/server/password-links/${id}`, { cookie: other.cookie });
  },
};

describe('integration: a new person’s link used while something ends it', () => {
  for (const [ending, does] of Object.entries(ENDINGS)) {
    test(`${ending}, first: no account is made`, async () => {
      const scene = await aScene();
      const end = await does(scene);
      const [ended, used] = await inTurn(
        cloned.db,
        end,
        async () => await consume(scene.server, scene.token),
      );
      expect([ended.ok, used.status]).toEqual([true, 404]);
      expect(await accountsAt(scene.email)).toEqual([]);
    });

    test(`the use first, then ${ending}: the account is made, once`, async () => {
      const scene = await aScene();
      const end = await does(scene);
      const [used, ended] = await inTurn(
        cloned.db,
        async () => await consume(scene.server, scene.token),
        end,
      );
      expect([used.status, ended.ok]).toEqual([204, true]);
      expect(await accountsAt(scene.email)).toHaveLength(1);
    });
  }
});

describe('integration: one account for one address', () => {
  test('one link used from two tabs', async () => {
    const { server, email, token } = await aScene();
    const [one, two] = await inTurn(
      cloned.db,
      async () => await consume(server, token, 'first of two passphrases 1'),
      async () => await consume(server, token, 'second of two passphrases 2'),
    );
    expect([one.status, two.status]).toEqual([204, 404]);
    expect(await accountsAt(email)).toHaveLength(1);
    expect(await signsIn(server, email, 'first of two passphrases 1')).toBe(true);
    expect(await signsIn(server, email, 'second of two passphrases 2')).toBe(false);
  });

  test('a second link made while the first is used, in both orders', async () => {
    const used = await aScene();
    const [spent, late] = await inTurn(
      cloned.db,
      async () => await consume(used.server, used.token),
      async () => await addPerson(used.server, used.other, used.email),
    );
    expect([spent.status, late.status]).toEqual([204, 409]);

    const replaced = await aScene();
    const [made, dead] = await inTurn(
      cloned.db,
      async () => await addPerson(replaced.server, replaced.other, replaced.email),
      async () => await consume(replaced.server, replaced.token),
    );
    expect([made.status, dead.status]).toEqual([201, 404]);
    expect(await accountsAt(replaced.email)).toEqual([]);
    const newer = /#([0-9a-f]{64})/.exec(replaced.server.letters.at(-1)?.text ?? '')?.[1] ?? '';
    expect((await consume(replaced.server, newer)).status).toBe(204);
    expect(await accountsAt(replaced.email)).toHaveLength(1);
  });

  test('two administrators add one person at once: one link opens, the later one', async () => {
    const { server, maker, other, email, token } = await aScene();
    const letters = server.letters.length;
    const answers = await inTurn(
      cloned.db,
      async () => await addPerson(server, maker, email),
      async () => await addPerson(server, other, email.toUpperCase()),
    );
    expect(answers.map(({ status }) => status)).toEqual([201, 201]);
    const tokens = server.letters
      .slice(letters)
      .map(({ text }) => /#([0-9a-f]{64})/.exec(text)?.[1] ?? '');
    const opens = await Promise.all(
      [token, ...tokens].map(async (each) => (await preview(server, each)).status),
    );
    expect(opens.toSorted()).toEqual([200, 404, 404]);
  });

  test('an administrator who loses the role while adding somebody adds nobody', async () => {
    const { server, maker, other } = await aScene();
    const email = 'pnr-nobody@example.test';
    const [, made] = await inTurn(
      cloned.db,
      async () =>
        await call(server, 'POST', `/api/server/users/${maker.userId}/admin`, {
          body: { isServerAdmin: false },
          cookie: other.cookie,
        }),
      async () => await addPerson(server, maker, email),
    );
    expect(made.status).toBe(404);
    expect(server.letters.map(({ to }) => to)).not.toContain(email);
  });

  // The account of a sign-up under way, by whichever way: made, and not committed when the link is used.
  test.each([
    { has: 'the address', username: 'pnr-somebody' },
    // By an emailed link the username is made of the address too, and the database may refuse that one first.
    { has: 'the address and the username', username: undefined },
  ])('a sign-up that has $has first keeps its account as it is', async ({ username }) => {
    const { server, email, token } = await aScene();
    const name = username ?? email.slice(0, email.indexOf('@'));
    let used: Promise<Response> | undefined;
    await cloned.db.transaction().execute(async (signingUp) => {
      await signingUp
        .insertInto('users')
        .values({ username: name, display_name: 'Somebody', email })
        .execute();
      used = consume(server, token);
      await waitingFor(cloned.db, 1);
    });
    expect((await used)?.status).toBe(404);
    const [account, ...more] = await accountsAt(email);
    expect([account?.username, more]).toEqual([name, []]);
    const credentials = await pool
      .selectFrom('accounts')
      .select('id')
      .where('user_id', '=', account?.id ?? '')
      .execute();
    expect(credentials).toEqual([]);
  });

  test('somebody else who takes the username at that moment: the person gets another', async () => {
    const { server, email, token } = await aScene();
    const name = email.slice(0, email.indexOf('@'));
    let used: Promise<Response> | undefined;
    await cloned.db.transaction().execute(async (signingUp) => {
      await signingUp
        .insertInto('users')
        .values({ username: name, display_name: 'Somebody', email: `other-${email}` })
        .execute();
      used = consume(server, token);
      await waitingFor(cloned.db, 1);
    });
    expect((await used)?.status).toBe(204);
    expect(await accountsAt(email)).toMatchObject([{ username: `${name}-1` }]);
  });

  test('the use first, then a sign-up by an emailed link: the account is the link’s', async () => {
    const { server, email, token } = await aScene();
    await call(server, 'POST', '/auth/email', { body: { email, locale: 'en' } });
    await server.app.settled();
    const mailed = /#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
    const id = await linkId(email);
    const sent: Promise<Response>[] = [];
    await cloned.db.transaction().execute(async (holding) => {
      // The use has made its account and stops where it spends the link.
      await holding
        .selectFrom('verifications')
        .select('id')
        .where('id', '=', id)
        .forUpdate()
        .execute();
      sent.push(consume(server, token));
      await waitingFor(cloned.db, 1);
      sent.push(call(server, 'POST', '/auth/email/consume', { body: { token: mailed } }));
      await waitingFor(cloned.db, 2);
    });
    const [used, signedUp] = await Promise.all(sent);
    expect(used?.status).toBe(204);
    // The mailbox is theirs by both, so the emailed link signs them in to the one account.
    expect(signedUp?.status).toBe(204);
    expect(await accountsAt(email)).toHaveLength(1);
    expect(await signsIn(server, email, NEW)).toBe(true);
  });
});

describe('integration: the connections of a use', () => {
  test('one, the making of the account included: a pool of one is enough for many at once', async () => {
    const single = createDatabase({
      connectionString: cloned.connectionString,
      poolSize: 1,
      connectionTimeoutMs: 20_000,
    });
    try {
      const server = aLinkServer(single);
      const maker = await aLinkPerson(server, 'pnr-one', { administers: true });
      const tokens: string[] = [];
      for (const name of ['a', 'b', 'c', 'd'])
        tokens.push(await aPersonToken(server, maker, `pnr-one-${name}@example.test`));
      const used = await Promise.all(tokens.map(async (token) => await consume(server, token)));
      expect(used.map(({ status }) => status)).toEqual([204, 204, 204, 204]);
    } finally {
      await single.destroy();
    }
  });
});
