/**
 * An administrator's link to choose a password beside another act on it (D-503), over connections of their own: both are
 * sent while the administrators' lock is held, so each has read what it reads before the locks and neither has changed
 * anything, and they then go one after the other in the order they came. Each pair is driven in both orders.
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
import { SERVER_CHANGE_SIGN_IN_MINUTES } from '@purlay/types';
import { serializeServerAdministrators } from '../../modules/administration/changes';
import {
  aLinkPerson,
  aLinkServer,
  aToken,
  call,
  consume,
  linksOf,
  makeLink,
  NEW,
  OLD,
  preview,
  signsIn,
  trailOf,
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
});

const waitingFor = async (count: number): Promise<void> => {
  const deadline = performance.now() + 10_000;
  for (;;) {
    const { rows } = await sql<{ waiting: number }>`
      select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(pool);
    if ((rows[0]?.waiting ?? 0) >= count) return;
    if (performance.now() > deadline) throw new Error('the act never came to the lock');
  }
};

/** Both acts waiting at the administrators' lock, the first ahead of the second, and then let go. */
const inTurn = async (
  first: () => Promise<Response>,
  second: () => Promise<Response>,
): Promise<readonly [Response, Response]> => {
  const sent: Promise<Response>[] = [];
  await cloned.db.transaction().execute(async (holding) => {
    await serializeServerAdministrators(holding);
    sent.push(first());
    await waitingFor(1);
    sent.push(second());
    await waitingFor(2);
  });
  const [one, two] = await Promise.all(sent);
  if (one === undefined || two === undefined) throw new Error('an act was not sent');
  return [one, two];
};

interface Scene {
  readonly server: LinkTestServer;
  readonly maker: LinkPerson;
  readonly other: LinkPerson;
  readonly person: LinkPerson;
  readonly token: string;
}

const aScene = async (): Promise<Scene> => {
  const server = aLinkServer(pool);
  const maker = await aLinkPerson(server, 'plr-maker', { administers: true });
  const other = await aLinkPerson(server, 'plr-other', { administers: true });
  const person = await aLinkPerson(server, 'plr-person');
  return { server, maker, other, person, token: await aToken(server, maker, person.userId) };
};

const withdrawal = async ({ server, other, person }: Scene): Promise<() => Promise<Response>> => {
  const { id } = await pool
    .selectFrom('verifications')
    .select('id')
    .where('identifier', 'like', 'purlay-password-link:%')
    .where(sql<boolean>`value::jsonb ->> 'userId' = ${person.userId}`)
    .executeTakeFirstOrThrow();
  return async () =>
    await call(server, 'DELETE', `/api/server/password-links/${id}`, { cookie: other.cookie });
};

/** What ends a link, each by the act that does it in the product. */
const ENDINGS: Readonly<
  Record<string, (scene: Scene) => (() => Promise<Response>) | Promise<() => Promise<Response>>>
> = {
  'its maker losing the role':
    ({ server, maker, other }) =>
    async () =>
      await call(server, 'POST', `/api/server/users/${maker.userId}/admin`, {
        body: { isServerAdmin: false },
        cookie: other.cookie,
      }),
  'the account suspended':
    ({ server, other, person }) =>
    async () =>
      await call(server, 'PUT', `/api/server/accounts/${person.userId}/suspension`, {
        body: {},
        cookie: other.cookie,
      }),
  'the account made an administrator':
    ({ server, other, person }) =>
    async () =>
      await call(server, 'POST', `/api/server/users/${person.userId}/admin`, {
        body: { isServerAdmin: true },
        cookie: other.cookie,
      }),
  'the account erased':
    ({ server, person }) =>
    async () =>
      await call(server, 'POST', '/api/me/erase', {
        body: { confirm: person.username },
        cookie: person.cookie,
      }),
  'its withdrawal': withdrawal,
};

const chosen = async ({ person }: Scene): Promise<boolean> =>
  (await trailOf(pool, person.userId)).some(
    ({ action }) => action === 'account.password_set_by_link',
  );

describe('integration: a link used while something ends it', () => {
  for (const [ending, does] of Object.entries(ENDINGS)) {
    test(`${ending}, first: the link no longer opens, and nothing of the account changes`, async () => {
      const scene = await aScene();
      const end = await does(scene);
      const [ended, used] = await inTurn(end, async () => await consume(scene.server, scene.token));
      expect([ended.status, used.status]).toEqual([204, 404]);
      expect(await chosen(scene)).toBe(false);
      expect(await signsIn(scene.server, scene.person.email, NEW)).toBe(false);
    });

    test(`the use first, then ${ending}: the password was chosen, once`, async () => {
      const scene = await aScene();
      const end = await does(scene);
      const [used, ended] = await inTurn(async () => await consume(scene.server, scene.token), end);
      expect(used.status).toBe(204);
      // Whoever erases their account from a session the use has just ended is signed out.
      expect(ended.status).toBe(ending === 'the account erased' ? 401 : 204);
      expect(await chosen(scene)).toBe(true);
      expect((await preview(scene.server, scene.token)).status).toBe(404);
      const withdrawn = (await trailOf(pool, scene.person.userId)).filter(
        ({ action }) => action === 'server.password_link_withdrawn',
      );
      expect(withdrawn).toEqual([]);
    });
  }
});

describe('integration: two at once', () => {
  test('a sign-in that grows too old while a link to copy waits its turn makes none', async () => {
    const server = aLinkServer(pool, { mail: false });
    const maker = await aLinkPerson(server, 'plr-older', { administers: true });
    const person = await aLinkPerson(server, 'plr-person');
    let made: Promise<Response> | undefined;
    await cloned.db.transaction().execute(async (holding) => {
      await serializeServerAdministrators(holding);
      made = makeLink(server, maker, person.userId);
      await waitingFor(1);
      server.clock.advance(SERVER_CHANGE_SIGN_IN_MINUTES * 60_000 + 1);
    });
    expect((await made)?.status).toBe(403);
    expect(await linksOf(pool, person.userId)).toEqual([]);
  });

  test('a withdrawal and a reset spent for the same account do not cross', async () => {
    const scene = await aScene();
    const { server, person } = scene;
    await call(server, 'POST', '/auth/password-reset', {
      body: { email: person.email, locale: 'en' },
    });
    await server.app.settled();
    const token = /reset#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
    const withdraw = await withdrawal(scene);
    const sent: Promise<Response>[] = [];
    // The link's own row is held, so the withdrawal has come as far as it before the reset holds the account.
    await cloned.db.transaction().execute(async (holding) => {
      await sql`select id from verifications
        where identifier like 'purlay-password-link:%' and value::jsonb ->> 'userId' = ${person.userId}
        for update`.execute(holding);
      sent.push(withdraw());
      await waitingFor(1);
      sent.push(
        call(server, 'POST', '/auth/password-reset/consume', { body: { token, password: NEW } }),
      );
      await waitingFor(2);
    });
    expect((await Promise.all(sent)).map(({ status }) => status)).toEqual([204, 204]);
    expect(await linksOf(pool, person.userId)).toEqual([]);
  });

  test('two administrators make a link for one address: one is open, the later one', async () => {
    const { server, maker, other, person, token: before } = await aScene();
    const letters = server.letters.length;
    const answers = await inTurn(
      async () => await makeLink(server, maker, person.userId),
      async () => await makeLink(server, other, person.userId),
    );
    expect(answers.map(({ status }) => status)).toEqual([201, 201]);
    const [open, ...more] = await linksOf(pool, person.userId);
    expect(more).toEqual([]);
    expect(JSON.parse(open?.value ?? '{}')).toMatchObject({ issuedBy: other.userId });
    const tokens = server.letters
      .slice(letters)
      .map(({ text }) => /#([0-9a-f]{64})/.exec(text)?.[1] ?? '');
    expect(tokens).toHaveLength(2);
    const opens = await Promise.all(
      [before, ...tokens].map(async (token) => (await preview(server, token)).status),
    );
    expect(opens.toSorted()).toEqual([200, 404, 404]);
  });

  test('an administrator who loses the role while making one makes none', async () => {
    const { server, maker, other, person } = await aScene();
    const demote = async (): Promise<Response> =>
      await call(server, 'POST', `/api/server/users/${maker.userId}/admin`, {
        body: { isServerAdmin: false },
        cookie: other.cookie,
      });
    const before = await linksOf(pool, person.userId);
    const [, made] = await inTurn(demote, async () => await makeLink(server, maker, person.userId));
    expect(made.status).toBe(404);
    expect(await linksOf(pool, person.userId)).toEqual(before);
  });

  test('an account suspended while a link is made for it gets none', async () => {
    const { server, maker, other, person } = await aScene();
    const letters = server.letters.length;
    const [, made] = await inTurn(
      async () =>
        await call(server, 'PUT', `/api/server/accounts/${person.userId}/suspension`, {
          body: {},
          cookie: other.cookie,
        }),
      async () => await makeLink(server, maker, person.userId),
    );
    expect(made.status).toBe(409);
    expect(server.letters).toHaveLength(letters);
  });

  test('one link used from two tabs is used once, and one of the two passwords is the password', async () => {
    const { server, person, token } = await aScene();
    const [one, two] = await inTurn(
      async () => await consume(server, token, 'first of two passphrases 1'),
      async () => await consume(server, token, 'second of two passphrases 2'),
    );
    expect([one.status, two.status]).toEqual([204, 404]);
    expect(await signsIn(server, person.email, 'first of two passphrases 1')).toBe(true);
    expect(await signsIn(server, person.email, 'second of two passphrases 2')).toBe(false);
    expect(await signsIn(server, person.email, OLD)).toBe(false);
  });

  test('a use holds one connection: a pool of one is enough for many at once', async () => {
    const single = createDatabase({ connectionString: cloned.connectionString, poolSize: 1 });
    try {
      const server = aLinkServer(single);
      const maker = await aLinkPerson(server, 'plr-one', { administers: true });
      const tokens: string[] = [];
      for (const name of ['plr-a', 'plr-b', 'plr-c'])
        tokens.push(await aToken(server, maker, (await aLinkPerson(server, name)).userId));
      const used = await Promise.all(tokens.map(async (token) => await consume(server, token)));
      expect(used.map(({ status }) => status)).toEqual([204, 204, 204]);
    } finally {
      await single.destroy();
    }
  });
});
