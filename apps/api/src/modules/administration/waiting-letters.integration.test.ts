/** The letter that accounts wait (D-559): who is sent one, how often, about whom, and what a failure leaves behind. */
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
import { ServerWaitingLetters } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { HOUR_MS } from '../../platform/clock';
import type { MailMessage, SendMail } from '../../platform/mail';
import { aMovableClock, aRecordingLogger } from '../../testing/doubles';
import { aLinkPerson, aLinkServer, call } from '../../testing/password-link-server';
import { aUserRow, type TestUser } from '../../testing/users';
import { mailWaitingAccounts, WAITING_NAMED_MAX, WAITING_SETTLES_MS } from './waiting-letters';

setDefaultTimeout(60_000);

const START = new Date('2026-12-31T09:00:00.000Z');
const MINUTE = 60_000;

let cloned: ClonedDatabase;
let db: Executor;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);
// Every test reads every account of the server: none of an earlier one waits or administers.
beforeEach(async () => {
  await db
    .updateTable('users')
    .set({ admission_state: 'approved', is_server_admin: false })
    .execute();
});

const change = async (userId: string, values: object): Promise<void> => {
  await db.updateTable('users').set(values).where('id', '=', userId).execute();
};

const anAdministrator = async (values: object = {}): Promise<TestUser> => {
  const admin = await aUserRow(db, 'admin');
  await change(admin.userId, { is_server_admin: true, email_verified: true, ...values });
  return admin;
};

const someoneWaits = async (
  clock: { now: () => Date },
  name = 'Ayşe Işık',
  minutesAgo = 5,
): Promise<TestUser> => {
  const person = await aUserRow(db, 'waiting');
  await change(person.userId, {
    admission_state: 'pending',
    display_name: name,
    created_at: new Date(clock.now().getTime() - minutesAgo * MINUTE),
  });
  return person;
};

interface Post {
  readonly letters: MailMessage[];
  readonly run: (send?: SendMail | null) => ReturnType<typeof mailWaitingAccounts>;
  readonly clock: ReturnType<typeof aMovableClock>;
  readonly logged: () => string;
}

const aPost = (): Post => {
  const clock = aMovableClock(START);
  const letters: MailMessage[] = [];
  const { log, lines } = aRecordingLogger();
  const taken: SendMail = (message) => {
    letters.push(message);
    return Promise.resolve();
  };
  return {
    letters,
    clock,
    logged: () => JSON.stringify(lines),
    run: async (send = taken) =>
      await mailWaitingAccounts({
        database: db,
        clock,
        log,
        send: send ?? undefined,
        appUrl: 'https://purlay.test',
      }),
  };
};

const markOf = async (userId: string): Promise<Date | null> =>
  (
    await db
      .selectFrom('users')
      .select('waiting_letter_at')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow()
  ).waiting_letter_at;

const refuses: SendMail = () =>
  Promise.reject(
    Object.assign(new Error('no route to admin@example.test'), {
      code: 'ESOCKET',
      originalCode: 'ECONNREFUSED',
    }),
  );

describe('integration — the letter that accounts wait', () => {
  test('one letter holds everybody who waits, those who wait longest first, with a button to the console', async () => {
    const post = aPost();
    const admin = await anAdministrator();
    const second = await someoneWaits(post.clock, 'İlker Çağdaş', 5);
    const first = await someoneWaits(post.clock, 'Şükrü Büyükkaraağaçlıgil', 20);
    expect(await post.run()).toEqual({ mailed: 1, failed: 0 });
    const [letter] = post.letters;
    expect(letter?.to).toBe(admin.email);
    expect(letter?.subject).toBe('2 accounts are waiting for your approval on Purlay');
    const text = letter?.text ?? '';
    expect(text).toContain(`Şükrü Büyükkaraağaçlıgil (${first.email})`);
    expect(text.indexOf(first.email)).toBeLessThan(text.indexOf(second.email));
    expect(text).toContain('https://purlay.test/server/users');
  });

  test('in the administrator’s own language', async () => {
    const post = aPost();
    await anAdministrator({ locale: 'tr' });
    await someoneWaits(post.clock);
    await post.run();
    expect(post.letters[0]?.subject).toBe('Purlay’de bir hesap onayınızı bekliyor');
  });

  test('at most one an hour, and the next holds those who came since and no one twice', async () => {
    const post = aPost();
    await anAdministrator();
    const first = await someoneWaits(post.clock);
    await post.run();
    post.clock.advance(30 * MINUTE);
    const second = await someoneWaits(post.clock);
    expect(await post.run()).toEqual({ mailed: 0, failed: 0 });
    post.clock.advance(30 * MINUTE);
    expect(await post.run()).toEqual({ mailed: 1, failed: 0 });
    expect(post.letters).toHaveLength(2);
    expect(post.letters[1]?.text).toContain(second.email);
    expect(post.letters[1]?.text).not.toContain(first.email);
    // Both still wait, and nobody new does.
    post.clock.advance(2 * HOUR_MS);
    expect(await post.run()).toEqual({ mailed: 0, failed: 0 });
  });

  test('somebody whose account was being made as a letter went is in the next one', async () => {
    const post = aPost();
    await anAdministrator();
    await someoneWaits(post.clock);
    const late = await someoneWaits(post.clock, 'Late', 0);
    await post.run();
    expect(post.letters[0]?.text).not.toContain(late.email);
    post.clock.advance(HOUR_MS);
    await post.run();
    expect(post.letters[1]?.text).toContain(late.email);
    expect(WAITING_SETTLES_MS).toBeLessThan(HOUR_MS);
  });

  test('nobody waits, and nothing is sent or marked; nor about somebody decided on, suspended or erased', async () => {
    const post = aPost();
    const admin = await anAdministrator();
    for (const values of [
      { admission_state: 'approved' },
      { admission_state: 'denied' },
      { suspended_at: START },
      { deleted_at: START },
    ])
      await change((await someoneWaits(post.clock)).userId, values);
    expect(await post.run()).toEqual({ mailed: 0, failed: 0 });
    expect(await markOf(admin.userId)).toBeNull();
  });

  test('two nodes at once send one letter to each administrator', async () => {
    const post = aPost();
    await anAdministrator();
    await anAdministrator();
    await someoneWaits(post.clock);
    const runs = await Promise.all(Array.from({ length: 6 }, async () => await post.run()));
    expect(runs.reduce((sum, { mailed }) => sum + mailed, 0)).toBe(2);
    expect(new Set(post.letters.map(({ to }) => to)).size).toBe(2);
    expect(post.letters).toHaveLength(2);
  });

  test('a node that comes while another’s letter is on its way sends none', async () => {
    const post = aPost();
    await anAdministrator();
    await someoneWaits(post.clock);
    let during: Awaited<ReturnType<Post['run']>> | undefined;
    await post.run(async () => {
      during = await post.run();
    });
    expect(during).toEqual({ mailed: 0, failed: 0 });
    expect(post.letters).toEqual([]);
  });

  test('without mail nothing is marked, so the first letter once there is mail holds them all', async () => {
    const post = aPost();
    const admin = await anAdministrator();
    const person = await someoneWaits(post.clock);
    expect(await post.run(null)).toEqual({ mailed: 0, failed: 0 });
    expect(await markOf(admin.userId)).toBeNull();
    await post.run();
    expect(post.letters[0]?.text).toContain(person.email);
  });

  test('a relay that refuses leaves the mark as it was, the next run sends it, and the log names no address', async () => {
    const post = aPost();
    const before = new Date(START.getTime() - 3 * HOUR_MS);
    const admin = await anAdministrator({ waiting_letter_at: before });
    const other = await anAdministrator();
    const person = await someoneWaits(post.clock);
    expect(await post.run(refuses)).toEqual({ mailed: 0, failed: 2 });
    expect(await markOf(admin.userId)).toEqual(before);
    expect(await markOf(other.userId)).toBeNull();
    expect(post.logged()).toContain('ESOCKET');
    expect(post.logged()).not.toContain('@');
    post.clock.advance(15 * MINUTE);
    expect(await post.run()).toEqual({ mailed: 2, failed: 0 });
    expect(post.letters[0]?.text).toContain(person.email);
  });

  // As nodemailer says them: the relay may have the letter or never saw it, and nothing tells.
  test.each([
    ['timed out waiting for the answer', { code: 'ETIMEDOUT', timeoutType: 'SOCKET_TIMEOUT' }],
    [
      'was dropped, before the greeting as after the letter',
      { code: 'ECONNECTION', command: 'CONN' },
    ],
    ['failed in a way nobody named', {}],
  ])(
    'where the connection %s: one try an hour, and nobody is left out of the next',
    async (_how, said) => {
      const post = aPost();
      const admin = await anAdministrator();
      const first = await someoneWaits(post.clock);
      let sent = 0;
      const takesAndFails: SendMail = () => {
        sent += 1;
        return Promise.reject(Object.assign(new Error('Timeout'), said));
      };
      expect(await post.run(takesAndFails)).toEqual({ mailed: 0, failed: 1 });
      for (let quarter = 1; quarter < 4; quarter += 1) {
        post.clock.advance(15 * MINUTE);
        expect(await post.run(takesAndFails)).toEqual({ mailed: 0, failed: 0 });
      }
      expect(sent).toBe(1);
      expect(await markOf(admin.userId)).toEqual(START);
      // An hour after the try, the same people again, with who came since; then nobody twice.
      const second = await someoneWaits(post.clock);
      post.clock.advance(15 * MINUTE);
      expect(await post.run()).toEqual({ mailed: 1, failed: 0 });
      expect(post.letters[0]?.text).toContain(second.email);
      expect(post.letters[0]?.text).toContain(first.email);
      post.clock.advance(HOUR_MS);
      expect(await post.run()).toEqual({ mailed: 0, failed: 0 });
    },
  );

  test('a day of a relay that drops every connection: a try an hour, and the first that is taken holds everybody', async () => {
    const post = aPost();
    await anAdministrator();
    const person = await someoneWaits(post.clock);
    const tries: number[] = [];
    for (let quarter = 0; quarter < 96; quarter += 1) {
      await post.run(() => {
        tries.push(post.clock.now().getTime());
        return Promise.reject(Object.assign(new Error('closed'), { code: 'ECONNECTION' }));
      });
      post.clock.advance(15 * MINUTE);
    }
    expect(tries).toHaveLength(24);
    expect(tries.slice(1).every((at, index) => at - (tries[index] ?? 0) >= HOUR_MS)).toBe(true);
    expect(await post.run()).toEqual({ mailed: 1, failed: 0 });
    expect(post.letters[0]?.text).toContain(person.email);
  });

  test.each([
    ['suspended', { suspended_at: START }],
    ['erased', { deleted_at: START }],
    ['no longer an administrator', { is_server_admin: false }],
    ['at an address nobody proved', { email_verified: false }],
    ['who turned them off', { waiting_letters: false }],
    ['who is not admitted yet', { admission_state: 'pending' }],
    ['who was denied', { admission_state: 'denied' }],
  ])('none to an administrator %s', async (_who, values) => {
    const post = aPost();
    await anAdministrator(values);
    await someoneWaits(post.clock);
    expect(await post.run()).toEqual({ mailed: 0, failed: 0 });
  });

  test('none to one who stops being an administrator after the run began', async () => {
    const post = aPost();
    const first = await anAdministrator();
    const second = await anAdministrator();
    await someoneWaits(post.clock);
    const to: string[] = [];
    await post.run(async (message) => {
      to.push(message.to);
      await sql`update users set is_server_admin = false where id in (${first.userId}, ${second.userId})`.execute(
        db,
      );
    });
    expect(to).toHaveLength(1);
  });

  test('one more than a letter names is counted, in English too', async () => {
    const post = aPost();
    await anAdministrator();
    for (let made = 0; made <= WAITING_NAMED_MAX; made += 1) await someoneWaits(post.clock);
    await post.run();
    expect(post.letters[0]?.text).toContain('and 1 more');
  });

  test('three thousand waiting are one letter that names a few and counts the rest', async () => {
    const post = aPost();
    await anAdministrator({ locale: 'tr' });
    await sql`insert into users (email, username, display_name, admission_state, created_at)
      select 'many-' || n || '@example.test', 'many-' || n, 'Çok ' || n, 'pending', ${START}::timestamptz - interval '1 hour'
      from generate_series(1, 3000) n`.execute(db);
    await post.run();
    const [letter] = post.letters;
    expect(letter?.subject).toBe('Purlay’de 3000 hesap onayınızı bekliyor');
    expect(letter?.text.match(/many-\d+@example\.test/g)).toHaveLength(WAITING_NAMED_MAX);
    expect(letter?.text).toContain(`ve ${String(3000 - WAITING_NAMED_MAX)} kişi daha`);
  });

  test('a name made to look like a link opens nothing', async () => {
    const post = aPost();
    await anAdministrator();
    await someoneWaits(post.clock, 'Approve at https://evil.example <b>now</b>\u202e');
    await post.run();
    const [letter] = post.letters;
    expect(letter?.text).not.toContain('https://evil.example');
    expect(letter?.html).not.toContain('<b>now</b>');
    expect(letter?.html).not.toContain('\u202e');
  });
});

describe('integration — an administrator’s choice of these letters', () => {
  test('it is on until they turn it off, for themselves alone, and says whether the server sends mail', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'admin', { administers: true });
    const other = await aLinkPerson(server, 'other', { administers: true });
    const path = '/api/server/waiting-letters';
    const read = async (cookie: string): Promise<ServerWaitingLetters> => {
      const answer: unknown = await (await call(server, 'GET', path, { cookie })).json();
      if (!Value.Check(ServerWaitingLetters, answer)) throw new Error('not the choice');
      return answer;
    };
    expect(await read(admin.cookie)).toEqual({
      on: true,
      sendsMail: true,
      addressVerified: true,
      applies: false,
    });
    const put = await call(server, 'PUT', path, { cookie: admin.cookie, body: { on: false } });
    expect(await put.json()).toEqual({
      on: false,
      sendsMail: true,
      addressVerified: true,
      applies: false,
    });
    expect(await read(admin.cookie)).toEqual({
      on: false,
      sendsMail: true,
      addressVerified: true,
      applies: false,
    });
    expect(await read(other.cookie)).toEqual({
      on: true,
      sendsMail: true,
      addressVerified: true,
      applies: false,
    });
    const silent = aLinkServer(db, { mail: false });
    expect(await (await call(silent, 'GET', path, { cookie: admin.cookie })).json()).toEqual({
      on: false,
      sendsMail: false,
      addressVerified: true,
      applies: false,
    });
    // It is worth asking about only where accounts wait: one does, or new ones are asked to.
    const applies = async (): Promise<boolean> => (await read(admin.cookie)).applies;
    const person = await someoneWaits({ now: () => START });
    expect(await applies()).toBe(true);
    await change(person.userId, { admission_state: 'denied' });
    expect(await applies()).toBe(false);
    const asked = await call(server, 'POST', '/api/server/preferences', {
      cookie: admin.cookie,
      body: { requireAccountApproval: true },
    });
    expect(asked.status).toBe(204);
    expect(await applies()).toBe(true);
  });

  test('it says that the administrator’s own address is not verified, since no letter goes there', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'admin', { administers: true });
    await change(admin.userId, { email_verified: false });
    const answer = await call(server, 'GET', '/api/server/waiting-letters', {
      cookie: admin.cookie,
    });
    expect(await answer.json()).toMatchObject({ on: true, addressVerified: false });
  });

  test('nobody else reads or changes one, and a body that is not a choice is refused', async () => {
    const server = aLinkServer(db);
    const admin = await aLinkPerson(server, 'admin', { administers: true });
    const member = await aLinkPerson(server, 'member');
    const path = '/api/server/waiting-letters';
    for (const cookie of [undefined, member.cookie]) {
      const as = cookie === undefined ? {} : { cookie };
      expect((await call(server, 'GET', path, as)).status).toBe(404);
      expect((await call(server, 'PUT', path, { ...as, body: { on: false } })).status).toBe(404);
    }
    for (const body of [{}, { on: 'no' }, { on: false, userId: member.userId }])
      expect((await call(server, 'PUT', path, { cookie: admin.cookie, body })).status).toBe(400);
  });
});
