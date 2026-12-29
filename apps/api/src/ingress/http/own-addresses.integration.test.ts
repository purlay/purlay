/**
 * The addresses of the server's own (`isOwnAddress`, `@purlay/types`) are refused at every door that makes an account or
 * changes an address. The setup's door is in `modules/setup/admin.integration.test.ts`, a
 * company directory's in `directory-protocol.integration.test.ts`.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import type { Auth } from '../../modules/auth/better-auth';
import type { HttpApplication } from './app';
import { createApp } from './app';
import { testConfig, testDependencies } from '../../testing/doubles';
import {
  aGitHubAuth,
  aGitHubFor,
  aGitHubPerson,
  signInWithGitHub,
} from '../../testing/github-sign-in';
import { aGoogleAuth, aGoogleStub, signInWithGoogle } from '../../testing/google-sign-in';
import { anOidcAuth, signInWithOidc } from '../../testing/oidc-sign-in';
import { anOidcStub } from '../../testing/oidc-stub';
import {
  addPerson,
  aLinkPerson,
  aLinkServer,
  call,
  NEW,
  ORIGIN,
} from '../../testing/password-link-server';
import { aTestAuth } from '../../testing/signed-in';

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

const anOwnAddress = (): string => `Somebody-${crypto.randomUUID()}@Erased.Invalid`;

const ownAddresses = async (): Promise<unknown[]> =>
  await cloned.db
    .selectFrom('users')
    .select('id')
    .where((eb) => eb(eb.fn('lower', ['email']), 'like', '%@erased.invalid'))
    .execute();

const appOf = (auth: Auth): HttpApplication =>
  createApp(
    testDependencies({ database: cloned.db, auth, config: testConfig({ APP_URL: ORIGIN }) }),
  );

/** Each provider, whose own word on the address is good. */
const PROVIDERS: Readonly<Record<string, (email: string) => Promise<Response>>> = {
  GitHub: async (email) => {
    const github = aGitHubFor(aGitHubPerson(undefined, { email }));
    return await signInWithGitHub(appOf(aGitHubAuth(cloned.db, github.fetch)), ORIGIN, github);
  },
  Google: async (email) => {
    const google = await aGoogleStub({ sub: '1843', email, hd: 'erased.invalid' });
    return await signInWithGoogle(appOf(aGoogleAuth(cloned.db, google)), ORIGIN, google);
  },
  'single sign-on': async (email) => {
    const provider = await anOidcStub({ sub: '1843', email });
    return await signInWithOidc(appOf(anOidcAuth(cloned.db, provider)), ORIGIN, provider);
  },
};

describe('integration: an address of the server’s own', () => {
  for (const [provider, signsIn] of Object.entries(PROVIDERS)) {
    test(`is refused from ${provider}`, async () => {
      const refused = await signsIn(anOwnAddress());
      expect(refused.status).toBe(302);
      expect(refused.headers.get('location')).toContain('error=');
      expect(refused.headers.getSetCookie().join()).not.toContain('session=ey');
      expect(await ownAddresses()).toEqual([]);
    });
  }

  test('is refused for a sign-up by mail, with a password, and for a person an administrator adds', async () => {
    const server = aLinkServer(cloned.db, { signUp: 'open' });
    const admin = await aLinkPerson(server, 'own-admin', { administers: true });
    const email = anOwnAddress();
    const asked = await call(server, 'POST', '/auth/email', { body: { email, locale: 'en' } });
    const signedUp = await call(server, 'POST', '/auth/sign-up/email', {
      body: { email, name: 'Ada', password: NEW },
    });
    const added = await addPerson(server, admin, email);
    expect([asked.status, signedUp.ok, added.status]).toEqual([400, false, 400]);
    await server.app.settled();
    expect(server.letters).toEqual([]);
    expect(await ownAddresses()).toEqual([]);
  });

  test('is none an account can be changed to: the route is closed, and the library’s own write refused', async () => {
    const server = aLinkServer(cloned.db);
    const person = await aLinkPerson(server, 'own-change');
    const asked = await call(server, 'POST', '/auth/change-email', {
      body: { newEmail: anOwnAddress() },
      cookie: person.cookie,
    });
    expect(asked.status).toBe(404);
    const { internalAdapter } = await aTestAuth(cloned.db).$context;
    const written = await internalAdapter
      .updateUser(person.userId, { email: anOwnAddress() })
      .catch((error: unknown) => error);
    expect(written).toMatchObject({ body: { code: 'EMAIL_DOMAIN_NOT_ALLOWED' } });
    expect(await ownAddresses()).toEqual([]);
  });
});
