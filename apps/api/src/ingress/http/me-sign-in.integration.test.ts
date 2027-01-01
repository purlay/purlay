/**
 * `GET /api/me/sign-in` (D-176, D-179 §5): how the caller signs in, against a real database.
 * It is the one thing left of connecting GitHub by hand — the card on Sessions & account names the
 * address and the linked login, and no link starts from it. So what is checked is what it tells:
 * whether a link sent to the address signs in (an account GitHub made has none, one made by email
 * keeps its link once GitHub is linked to it), the login, and that it is only ever the caller's own.
 */
import { describe, expect, test } from 'bun:test';
import { withRollback, type Executor } from '@purlay/db';
import { MySignIn, SERVER_CHANGE_SIGN_IN_MINUTES } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { createApp } from './app';
import { fixedClock } from '../../platform/clock';
import { aRecordingOutbox, NOW, testDependencies, type TestOverrides } from '../../testing/doubles';
import { aSignedInUser, aTestAuth, type SignedInUser } from '../../testing/signed-in';

const ORIGIN = 'https://purlay.test';

type Server = Pick<TestOverrides, 'mail' | 'auth'>;

/** A server that mails, unless a test says otherwise. */
const readAs = async (
  db: Executor,
  cookie: string | undefined,
  server: Server = { mail: aRecordingOutbox() },
): Promise<Response> =>
  await createApp(testDependencies({ database: db, clock: fixedClock(NOW), ...server })).handle(
    new Request(`${ORIGIN}/api/me/sign-in`, cookie === undefined ? {} : { headers: { cookie } }),
  );

const answerTo = async (db: Executor, user: SignedInUser, server?: Server): Promise<MySignIn> => {
  const response = await readAs(db, user.cookie, server);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(Value.Check(MySignIn, body)).toBe(true);
  return body as MySignIn;
};

/** A person whose address is verified, as a link or a provider leaves it: only such an address is sent a link. */
const aVerifiedUser = async (db: Executor, username: string): Promise<SignedInUser> => {
  const user = await aSignedInUser(db, fixedClock(NOW), username);
  await db
    .updateTable('users')
    .set({ email_verified: true })
    .where('id', '=', user.userId)
    .execute();
  return user;
};

describe('integration: how the caller signs in', () => {
  test('an account made by email: its address, a link that signs in, and no GitHub', async () => {
    await withRollback(async (db) => {
      const ada = await aVerifiedUser(db, 'signin-ada');
      expect(await answerTo(db, ada)).toEqual({
        email: ada.email,
        canChangeEmail: true,
        emailLinks: true,
        hasPassword: false,
        passwordSignIn: false,
        canSetPassword: true,
        passwordAfterLetter: false,
        github: null,
        oidc: false,
        google: false,
        linked: [],
        passkeys: [],
        canAddPasskey: true,
        twoFactor: false,
        twoFactorRequired: false,
        backupCodesLeft: null,
        recentSignInSeconds: SERVER_CHANGE_SIGN_IN_MINUTES * 60,
      });
    });
  });

  test('an account with a password says so, and one whose password was removed does not', async () => {
    await withRollback(async (db) => {
      const admin = await aVerifiedUser(db, 'signin-password');
      await db
        .insertInto('accounts')
        .values({
          user_id: admin.userId,
          account_id: admin.userId,
          provider_id: 'credential',
          password: 'scrypt-hash-for-the-test',
        })
        .execute();
      expect(await answerTo(db, admin)).toMatchObject({
        hasPassword: true,
        passwordSignIn: true,
        emailLinks: true,
      });
      // A server that sends no mail sends no link either; the password still signs in.
      expect(await answerTo(db, admin, {})).toMatchObject({
        hasPassword: true,
        passwordSignIn: true,
        emailLinks: false,
      });
      // Turned off on the server (D-239), a password is had and signs nobody in.
      const off = aTestAuth(db, {
        baseUrl: ORIGIN,
        signInPolicy: { requireTwoFactor: false, passwordSignIn: false },
      });
      expect(await answerTo(db, admin, { auth: off })).toMatchObject({
        hasPassword: true,
        passwordSignIn: false,
      });
    });
  });

  test('an account GitHub made: GitHub and its login, and no link', async () => {
    await withRollback(async (db) => {
      const made = await aVerifiedUser(db, 'signin-made');
      await db
        .updateTable('users')
        .set({ github_id: '700000001', github_login: 'made-with-github' })
        .where('id', '=', made.userId)
        .execute();
      expect(await answerTo(db, made)).toEqual({
        email: made.email,
        // This server has no GitHub, so nothing signs in to the account, and it is given no other address (D-565).
        canChangeEmail: false,
        emailLinks: false,
        hasPassword: false,
        passwordSignIn: false,
        canSetPassword: false,
        passwordAfterLetter: true,
        github: { login: 'made-with-github' },
        oidc: false,
        google: false,
        linked: [],
        passkeys: [],
        canAddPasskey: true,
        twoFactor: false,
        twoFactorRequired: false,
        backupCodesLeft: null,
        recentSignInSeconds: SERVER_CHANGE_SIGN_IN_MINUTES * 60,
      });
    });
  });

  test('an account made by email that GitHub is linked to keeps its link, and shows the login', async () => {
    await withRollback(async (db) => {
      const linked = await aVerifiedUser(db, 'signin-linked');
      await db
        .updateTable('users')
        .set({
          github_id: '700000002',
          github_login: 'linked-login',
          github_connected_at: NOW,
        })
        .where('id', '=', linked.userId)
        .execute();
      expect(await answerTo(db, linked)).toEqual({
        email: linked.email,
        canChangeEmail: true,
        emailLinks: true,
        hasPassword: false,
        passwordSignIn: false,
        canSetPassword: true,
        passwordAfterLetter: false,
        github: { login: 'linked-login' },
        oidc: false,
        google: false,
        linked: [],
        passkeys: [],
        canAddPasskey: true,
        twoFactor: false,
        twoFactorRequired: false,
        backupCodesLeft: null,
        recentSignInSeconds: SERVER_CHANGE_SIGN_IN_MINUTES * 60,
      });
    });
  });

  test('is each caller’s own, and nobody’s without a session', async () => {
    await withRollback(async (db) => {
      const ada = await aVerifiedUser(db, 'signin-own-a');
      const grace = await aVerifiedUser(db, 'signin-own-b');
      expect((await answerTo(db, ada)).email).toBe(ada.email);
      expect((await answerTo(db, grace)).email).toBe(grace.email);
      expect((await readAs(db, undefined)).status).toBe(401);
    });
  });
});
