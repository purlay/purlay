/**
 * An administrator's link to choose a password beside the role (D-503 §6): it ends when its maker loses the role and when the
 * account it is for is given it, and does not open again when the role changes back within the link's time.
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
} from '@purlay/db';
import {
  aLinkPerson,
  aLinkServer,
  aPersonToken,
  aToken,
  call,
  preview,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';

setDefaultTimeout(60_000);

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);
beforeEach(async () => {
  await sql`delete from rate_limits`.execute(cloned.db);
});

const role = async (
  server: LinkTestServer,
  by: LinkPerson,
  { userId }: LinkPerson,
  isServerAdmin: boolean,
): Promise<void> => {
  const answer = await call(server, 'POST', `/api/server/users/${userId}/admin`, {
    body: { isServerAdmin },
    cookie: by.cookie,
  });
  expect(answer.status).toBe(204);
};

const opens = async (server: LinkTestServer, token: string): Promise<boolean> =>
  (await preview(server, token)).status === 200;

describe('integration: a link beside the administrator’s role', () => {
  test('its maker loses the role and has it back: none of theirs opens, and another’s does', async () => {
    const server = aLinkServer(cloned.db);
    const maker = await aLinkPerson(server, 'plo-maker', { administers: true });
    const other = await aLinkPerson(server, 'plo-other', { administers: true });
    const person = await aLinkPerson(server, 'plo-person');
    const third = await aLinkPerson(server, 'plo-third');
    const forAccount = await aToken(server, maker, person.userId);
    const forNew = await aPersonToken(server, maker, 'plo-new@example.test');
    const others = await aToken(server, other, third.userId);
    expect([await opens(server, forAccount), await opens(server, forNew)]).toEqual([true, true]);

    await role(server, other, maker, false);
    await role(server, other, maker, true);

    expect([await opens(server, forAccount), await opens(server, forNew)]).toEqual([false, false]);
    expect(await opens(server, others)).toBe(true);
  });

  test('its account is made an administrator and is one no more: it does not open', async () => {
    const server = aLinkServer(cloned.db);
    const maker = await aLinkPerson(server, 'plo-granting', { administers: true });
    const person = await aLinkPerson(server, 'plo-granted');
    const token = await aToken(server, maker, person.userId);
    expect(await opens(server, token)).toBe(true);
    await role(server, maker, person, true);
    await role(server, maker, person, false);
    expect(await opens(server, token)).toBe(false);
  });

  test('its maker erases their account: nothing that names them is left', async () => {
    const server = aLinkServer(cloned.db);
    const maker = await aLinkPerson(server, 'plo-leaving', { administers: true });
    await aLinkPerson(server, 'plo-staying', { administers: true });
    await aPersonToken(server, maker, 'plo-left@example.test');
    const erased = await call(server, 'POST', '/api/me/erase', {
      body: { confirm: maker.username },
      cookie: maker.cookie,
    });
    expect(erased.status).toBe(204);
    expect(
      await cloned.db
        .selectFrom('verifications')
        .select('id')
        .where('value', 'like', `%${maker.userId}%`)
        .execute(),
    ).toEqual([]);
  });
});
