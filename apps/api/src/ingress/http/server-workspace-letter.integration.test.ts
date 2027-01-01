/**
 * The letter a person gets when the server's administrator makes a workspace for them (D-567): one, in their
 * language, with the workspace's name and address and nothing of who made it; none where the server sends no mail,
 * and a letter that cannot be posted undoes nothing.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { aRecordingOutbox } from '../../testing/doubles';
import {
  aLinkPerson,
  aLinkServer,
  call,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aUniqueSlug } from '../../testing/users';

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

/** An administrator, somebody to make a workspace for, and the making of it. */
const aMaking = async (
  server: LinkTestServer,
  { locale = 'en', verified = true }: { locale?: 'en' | 'tr'; verified?: boolean } = {},
): Promise<{ email: string; slug: string; make: () => Promise<number> }> => {
  const slug = aUniqueSlug('letter');
  const admin = await aLinkPerson(server, `maker-${slug}`, { administers: true });
  const person = await aLinkPerson(server, `owner-${slug}`, { verified });
  const { email } = await db
    .updateTable('users')
    .set({ locale })
    .where('id', '=', person.userId)
    .returning('email')
    .executeTakeFirstOrThrow();
  const make = async (): Promise<number> =>
    (
      await call(server, 'POST', '/api/server/workspaces', {
        body: { name: 'Akasya <Mimarlık>', slug, ownerEmail: email },
        cookie: admin.cookie,
      })
    ).status;
  return { email, slug, make };
};

const lettersTo = (server: LinkTestServer, email: string): LinkTestServer['letters'] =>
  server.letters.filter((letter) => letter.to === email);

describe('integration: the letter about a workspace made for somebody', () => {
  test.each([
    ['en', 'A workspace was made for you on Purlay'],
    ['tr', 'Purlay’de sizin için bir çalışma alanı açıldı'],
  ] as const)('one letter, in %s, however often it is sent', async (locale, subject) => {
    const server = aLinkServer(db);
    const { email, slug, make } = await aMaking(server, { locale });
    expect([await make(), await make()]).toEqual([201, 200]);
    const letters = lettersTo(server, email);
    expect(letters.map((letter) => letter.subject)).toEqual([subject]);
    const text = letters[0]?.text ?? '';
    expect(text).toContain('Akasya <Mimarlık>');
    expect(text).toContain(`https://purlay.test/w/${slug}`);
    expect(text).not.toContain('maker-');
    expect(letters[0]?.html).not.toContain('<Mimarlık>');
  });

  test('no letter goes to an address nobody proved, and the workspace is made', async () => {
    const server = aLinkServer(db);
    const { email, make } = await aMaking(server, { verified: false });
    expect(await make()).toBe(201);
    expect(lettersTo(server, email)).toEqual([]);
  });

  test('a server that sends no mail makes the workspace and writes nothing', async () => {
    const server = aLinkServer(db, { mail: false });
    const { make } = await aMaking(server);
    expect(await make()).toBe(201);
    expect(server.letters).toEqual([]);
  });

  test('a letter that cannot be posted does not undo the workspace', async () => {
    const server = aLinkServer(db, {
      auth: {
        mailer: {
          ...aRecordingOutbox(),
          post: (): void => {
            throw new Error('the outbox is down');
          },
        },
      },
    });
    const { slug, make } = await aMaking(server);
    expect(await make()).toBe(201);
    expect(
      await db.selectFrom('workspaces').select('id').where('slug', '=', slug).execute(),
    ).toHaveLength(1);
  });
});
