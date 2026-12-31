/**
 * A new password ends what was begun with the one before it, whichever way it was chosen: by a reset (D-363), by an
 * administrator's link (D-503), or by the person on an open session (D-179). Everything that waits first, then a sign-in
 * and a change that are under way at the same moment, over connections of their own and in both orders; the operator's
 * reset of an administrator (D-179 §4) at those moments too.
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
import { authorizeNative } from '../../modules/auth/native-handoff';
import { resetAdministratorPassword } from '../../modules/setup/reset-password';
import { SESSION_COOKIE, TWO_FACTOR_COOKIE } from '../../platform/cookies';
import { cookiesFrom } from '../../testing/github-sign-in';
import {
  aLinkPerson,
  aLinkServer,
  aToken,
  call,
  consume,
  linksOf,
  NEW,
  OLD,
  signsIn,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { codeAt, withDistinctCodes } from '../../testing/totp';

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

type Act = () => Promise<Response>;
interface Scene {
  readonly server: LinkTestServer;
  readonly person: LinkPerson;
}

const aScene = async (): Promise<Scene> => {
  const server = aLinkServer(pool);
  return { server, person: await aLinkPerson(server, 'np-person') };
};

const aResetToken = async ({ server, person }: Scene): Promise<string> => {
  await call(server, 'POST', '/auth/password-reset', {
    body: { email: person.email, locale: 'en' },
  });
  await server.app.settled();
  const token = /reset#([0-9a-f]{64})/.exec(server.letters.at(-1)?.text ?? '')?.[1];
  if (token === undefined) throw new Error('no reset came');
  return token;
};

const changing =
  ({ server, person }: Scene, to = NEW): Act =>
  async () =>
    await call(server, 'POST', '/auth/change-password', {
      body: { currentPassword: OLD, newPassword: to },
      cookie: person.cookie,
    });

interface Way {
  readonly way: string;
  /** The person's sessions it leaves: their own, where they changed it themself. */
  readonly keeps: number;
  /** It stands on nothing that a change before it ends: neither the password before nor a link. */
  readonly standsAlone?: true;
  readonly ready: (scene: Scene) => Promise<Act>;
}

/** The three ways a password that is there becomes another, each made ready and then done. */
const WAYS: readonly Way[] = [
  {
    way: 'a reset',
    keeps: 0,
    ready: async (scene) => {
      const token = await aResetToken(scene);
      return async () =>
        await call(scene.server, 'POST', '/auth/password-reset/consume', {
          body: { token, password: NEW },
        });
    },
  },
  {
    way: 'an administrator’s link',
    keeps: 0,
    ready: async ({ server, person }) => {
      const admin = await aLinkPerson(server, 'np-root', { administers: true });
      const token = await aToken(server, admin, person.userId);
      return async () => await consume(server, token);
    },
  },
  { way: 'the person’s own change', keeps: 1, ready: (scene) => Promise.resolve(changing(scene)) },
];

/** With the command that is run on the server, which is for its administrators alone. */
const BY_THE_OPERATOR: Way = {
  way: 'the operator’s reset',
  keeps: 0,
  standsAlone: true,
  ready: async ({ server, person: { userId, email } }) => {
    await pool
      .updateTable('users')
      .set({ is_server_admin: true })
      .where('id', '=', userId)
      .execute();
    return async () => {
      const { ok } = await resetAdministratorPassword(pool, { email, password: NEW }, server.clock);
      return new Response(null, { status: ok ? 204 : 404 });
    };
  },
};
const RACED: readonly Way[] = [...WAYS, BY_THE_OPERATOR];

const signingIn = async ({ server, person }: Scene, password = OLD): Promise<Response> =>
  await call(server, 'POST', '/auth/sign-in/email', { body: { email: person.email, password } });

const cookieOf = (response: Response, name: string): string | undefined =>
  cookiesFrom(response)
    .split('; ')
    .find((pair) => pair.startsWith(`${name}=`));

const sessionsOf = async ({ person }: Scene): Promise<number> =>
  (await pool.selectFrom('sessions').select('id').where('user_id', '=', person.userId).execute())
    .length;

/** Which of the passwords sign the person in; there is one row of a password, whoever wrote it. */
const passwordsOf = async (
  { server, person }: Scene,
  tried: readonly string[],
): Promise<readonly string[]> => {
  const rows = await pool
    .selectFrom('accounts')
    .select('id')
    .where('user_id', '=', person.userId)
    .where('provider_id', '=', 'credential')
    .execute();
  expect(rows).toHaveLength(1);
  const right: string[] = [];
  for (const password of tried)
    if (await signsIn(server, person.email, password)) right.push(password);
  return right;
};

/** Turns the second step on, and says what the person's app shows next. */
const withSecondStep = async ({ server, person }: Scene): Promise<() => string> => {
  const { cookie } = person;
  const { key } = await withDistinctCodes(async () => {
    const begun = await call(server, 'POST', '/auth/two-factor/enable', {
      body: { password: OLD },
      cookie,
    });
    return (await begun.json()) as { totpURI: string };
  }, Date.now());
  const code = codeAt(key, Date.now());
  const on = await call(server, 'POST', '/auth/two-factor/verify-totp', { body: { code }, cookie });
  expect(on.status).toBe(200);
  // The period after the one just used, which is accepted already.
  return () => codeAt(key, Date.now(), 1);
};

for (const { way, keeps, ready } of WAYS) {
  describe(`integration: ${way} ends what waits`, () => {
    test('a sign-in begun with the password before, at its second step', async () => {
      const scene = await aScene();
      const code = await withSecondStep(scene);
      const act = await ready(scene);
      const begun = await signingIn(scene);
      const challenge = cookieOf(begun, TWO_FACTOR_COOKIE);
      expect(challenge).toBeDefined();
      expect((await act()).ok).toBe(true);
      const finished = await call(scene.server, 'POST', '/auth/two-factor/verify-totp', {
        body: { code: code() },
        cookie: challenge ?? '',
      });
      expect(finished.status).toBe(401);
      expect(cookieOf(finished, SESSION_COOKIE)).toBeUndefined();
      expect(await sessionsOf(scene)).toBe(keeps);
    });

    test('a reset, an administrator’s link, and a code for the native application', async () => {
      const scene = await aScene();
      const { server, person } = scene;
      const admin = await aLinkPerson(server, 'np-other-root', { administers: true });
      const act = await ready(scene);
      const resetToken = await aResetToken(scene);
      if (way !== 'an administrator’s link') await aToken(server, admin, person.userId);
      await authorizeNative(pool, server.clock, {
        userId: person.userId,
        challenge: 'v'.repeat(43),
      });
      // Where the reset asked for last replaced the one made ready, it is that one that is spent.
      const done =
        way === 'a reset'
          ? await call(server, 'POST', '/auth/password-reset/consume', {
              body: { token: resetToken, password: NEW },
            })
          : await act();
      expect(done.ok).toBe(true);
      expect(await linksOf(pool, person.userId)).toEqual([]);
      const waiting = await pool
        .selectFrom('verifications')
        .select('identifier')
        .where('identifier', 'like', 'purlay-password-reset:%')
        .where('value', '=', person.userId)
        .execute();
      expect(waiting).toEqual([]);
      const codes = await pool
        .selectFrom('native_authorizations')
        .select('id')
        .where('user_id', '=', person.userId)
        .execute();
      expect(codes).toEqual([]);
    });
  });
}

describe('integration: the person’s own change', () => {
  test('one whose ending of the other sessions fails is a fault, and changes nothing', async () => {
    const scene = await aScene();
    const { server, person } = scene;
    await signingIn(scene);
    await sql`create function refuse_the_ending() returns trigger language plpgsql as $$ begin raise exception 'frozen for this test'; end $$`.execute(
      pool,
    );
    await sql`create trigger refuse_the_ending before delete on sessions for each row execute function refuse_the_ending()`.execute(
      pool,
    );
    let failed: Response;
    try {
      failed = await changing(scene)();
    } finally {
      await sql`drop trigger refuse_the_ending on sessions`.execute(pool);
      await sql`drop function refuse_the_ending()`.execute(pool);
    }
    expect(failed.status).toBe(500);
    expect(await sessionsOf(scene)).toBe(2);
    expect(await signsIn(server, person.email, NEW)).toBe(false);
    expect(await signsIn(server, person.email, OLD)).toBe(true);
  });

  test('leaves the code their own session made for the native application', async () => {
    const scene = await aScene();
    const { server, person } = scene;
    await authorizeNative(pool, server.clock, {
      userId: person.userId,
      challenge: 'v'.repeat(43),
      sourceSessionId: person.sessionId,
    });
    expect((await changing(scene)()).status).toBe(200);
    const codes = await pool
      .selectFrom('native_authorizations')
      .select('authentication_source_session_id as source')
      .where('user_id', '=', person.userId)
      .execute();
    expect(codes).toEqual([{ source: person.sessionId }]);
  });
});

/** Everything sent waits for a lock, or has its answer. */
const heldUp = async (unanswered: () => number): Promise<void> => {
  const deadline = performance.now() + 10_000;
  for (;;) {
    const { rows } = await sql<{ waiting: number }>`
      select count(*)::int as waiting from pg_stat_activity
       where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0`.execute(pool);
    if ((rows[0]?.waiting ?? 0) >= unanswered()) return;
    if (performance.now() > deadline) throw new Error('neither an answer nor a lock it waits for');
  }
};

/** Both sent while the account is held, the first as far as it comes before the second, and then let go. */
const inTurn = async (
  { person }: Scene,
  first: Act,
  second: Act,
): Promise<readonly [Response, Response]> => {
  let unanswered = 0;
  const send = async (act: Act): Promise<Response> => {
    unanswered += 1;
    try {
      return await act();
    } finally {
      unanswered -= 1;
    }
  };
  let sent: readonly [Promise<Response>, Promise<Response>] | undefined;
  await cloned.db.transaction().execute(async (holding) => {
    await holding
      .selectFrom('users')
      .select('id')
      .where('id', '=', person.userId)
      .forUpdate()
      .execute();
    const one = send(first);
    await heldUp(() => unanswered);
    const two = send(second);
    await heldUp(() => unanswered);
    sent = [one, two];
  });
  if (sent === undefined) throw new Error('nothing was sent');
  return await Promise.all(sent);
};

for (const { way, ready } of RACED) {
  test(`integration: ${way} waits for the person’s sessions before it holds the person`, async () => {
    const scene = await aScene();
    const { userId, sessionId } = scene.person;
    const act = await ready(scene);
    let sent: Promise<Response> | undefined;
    await cloned.db.transaction().execute(async (erasing) => {
      await erasing
        .selectFrom('sessions')
        .select('id')
        .where('id', '=', sessionId)
        .forUpdate()
        .execute();
      sent = act();
      await heldUp(() => 1);
      // An erasure takes the person next. Held already, the two would wait for each other.
      const { rows } = await sql`
        select id from users where id = ${userId} for update nowait`.execute(erasing);
      expect(rows).toHaveLength(1);
    });
    expect((await sent)?.ok).toBe(true);
  });
}

for (const { way, keeps, standsAlone = false, ready } of RACED) {
  describe(`integration: ${way} at the moment of a sign-in with the password before`, () => {
    test('the sign-in first: its session is ended with the rest', async () => {
      const scene = await aScene();
      const act = await ready(scene);
      const [signedIn, changed] = await inTurn(scene, async () => await signingIn(scene), act);
      expect([signedIn.status, changed.ok]).toEqual([200, true]);
      expect(await sessionsOf(scene)).toBe(keeps);
      expect(await signsIn(scene.server, scene.person.email, NEW)).toBe(true);
    });

    test('the new password first: the sign-in makes no session', async () => {
      const scene = await aScene();
      const act = await ready(scene);
      const [changed, signedIn] = await inTurn(scene, act, async () => await signingIn(scene));
      expect([changed.ok, signedIn.status]).toEqual([true, 401]);
      expect(cookieOf(signedIn, SESSION_COOKIE)).toBeUndefined();
      expect(await sessionsOf(scene)).toBe(keeps);
    });
  });

  describe(`integration: ${way} at the moment of a change of the password before`, () => {
    const CHANGED = 'one more passphrase 77';

    test('the new password first: the change is refused, and the new password stands', async () => {
      const scene = await aScene();
      const act = await ready(scene);
      const [first, late] = await inTurn(scene, act, changing(scene, CHANGED));
      expect([first.ok, late.status]).toEqual([true, 400]);
      expect(await passwordsOf(scene, [OLD, NEW, CHANGED])).toEqual([NEW]);
    });

    const outcome = standsAlone
      ? 'both are done, and the later one is the password'
      : 'it is the password, and what the one before opened ends with it';
    test(`the change first: ${outcome}`, async () => {
      const scene = await aScene();
      const act = await ready(scene);
      const [changed, second] = await inTurn(scene, changing(scene, CHANGED), act);
      // The second checked the password before, or is a reset or a link that was open, and is there no more.
      const refused = keeps === 1 ? 400 : 404;
      expect([changed.status, second.status]).toEqual([200, standsAlone ? 204 : refused]);
      expect(await sessionsOf(scene)).toBe(standsAlone ? 0 : 1);
      expect(await passwordsOf(scene, [OLD, NEW, CHANGED])).toEqual([standsAlone ? NEW : CHANGED]);
    });
  });
}
