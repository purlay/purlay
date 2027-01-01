/**
 * How an account signs in, read for its owner (D-176, D-179 §5): the address, whether a link to it
 * signs in, whether it has a password, and its GitHub account — and nothing at all for an account
 * that is erased or does not exist.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import type { LinkedProvider } from '@purlay/types';
import { AppError } from '../../platform/errors';
import { aRecordingOutbox } from '../../testing/doubles';
import { aPasskeyRow } from '../../testing/passkeys';
import type { PasswordResets } from './better-auth';
import { mySignIn } from './my-sign-in';
import { PASSKEYS_PER_PERSON } from './passkeys';
import type { ConnectedProviders } from './ways-in';

afterAll(async () => {
  await closeIntegrationDatabase();
});

type Database = Parameters<Parameters<typeof withRollback>[0]>[0];

interface Shape {
  readonly githubId?: string;
  readonly githubLogin?: string;
  readonly connected?: boolean;
  readonly password?: boolean;
  readonly deleted?: boolean;
  readonly googleMade?: boolean;
  readonly unverified?: boolean;
}

const made = async (db: Database, shape: Shape = {}): Promise<string> => {
  const tag = crypto.randomUUID().slice(0, 8);
  const user = await db
    .insertInto('users')
    .values({
      email: `person-${tag}@example.test`,
      username: `person-${tag}`,
      display_name: 'Person',
      github_id: shape.githubId ?? null,
      github_login: shape.githubLogin ?? null,
      github_connected_at: shape.connected === true ? new Date('2026-09-09T12:00:00Z') : null,
      google_made: shape.googleMade === true,
      email_verified: shape.unverified !== true,
      deleted_at: shape.deleted === true ? new Date('2026-09-09T12:00:00Z') : null,
    })
    .returning(['id', 'email'])
    .executeTakeFirstOrThrow();
  if (shape.password === true) {
    await db
      .insertInto('accounts')
      .values({
        user_id: user.id,
        account_id: user.id,
        provider_id: 'credential',
        password: 'a-hash-the-library-made',
      })
      .execute();
  }
  return user.id;
};

/** Neither rule of the sign-in policy on (D-239). */
const NO_POLICY = { requireTwoFactor: false, passwordSignIn: true } as const;

const providersOf = (...connected: readonly LinkedProvider[]): ConnectedProviders => ({
  google: connected.includes('google'),
  singleSignOn: connected.includes('oidc'),
  takes: ({ provider }) => connected.includes(provider),
  passkeyHost: null,
});

const GITHUB_ALONE = providersOf('github');
const WITH_GOOGLE = providersOf('github', 'google');

/** A server that sends mail, as a password's reset needs it to. */
const MAILS: PasswordResets = {
  outbox: aRecordingOutbox(),
  sessionsEnded: () => Promise.resolve(),
  passwordsOn: true,
};

const refusal = async (promise: Promise<unknown>): Promise<string> =>
  await promise.then(
    () => 'answered',
    (error: unknown) => (error instanceof AppError ? error.body.code : String(error)),
  );

describe('integration: how an account signs in', () => {
  test('an account single sign-on is linked to claims no link by email while the provider is connected', async () => {
    await withRollback(async (db) => {
      const id = await made(db);
      await db
        .insertInto('accounts')
        .values({ user_id: id, account_id: 'https://idp.example.test|1', provider_id: 'oidc' })
        .execute();
      const links = async (providers: ConnectedProviders): Promise<boolean> =>
        (await mySignIn(db, id, NO_POLICY, providers, MAILS)).emailLinks;
      expect(await links(providersOf('oidc'))).toBe(false);
      // Disconnected, the link is the way back in.
      expect(await links(GITHUB_ALONE)).toBe(true);
    });
  });

  test('an account made by email has links and, with a credential, a password; no GitHub', async () => {
    await withRollback(async (db) => {
      const without = await made(db);
      const withPassword = await made(db, { password: true });
      expect(await mySignIn(db, without, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        emailLinks: true,
        hasPassword: false,
        github: null,
        oidc: false,
        google: false,
        twoFactor: false,
      });
      expect(await mySignIn(db, withPassword, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        emailLinks: true,
        hasPassword: true,
        github: null,
        oidc: false,
        google: false,
        twoFactor: false,
      });
    });
  });

  test('an account GitHub made has no link by email, and names its GitHub login', async () => {
    await withRollback(async (db) => {
      const id = await made(db, { githubId: '5001', githubLogin: 'octocat' });
      expect(await mySignIn(db, id, NO_POLICY, GITHUB_ALONE, MAILS)).toEqual({
        email: expect.stringContaining('@example.test') as string,
        emailLinks: false,
        hasPassword: false,
        passwordSignIn: false,
        canSetPassword: false,
        passwordAfterLetter: true,
        github: { login: 'octocat' },
        oidc: false,
        google: false,
        linked: [],
        passkeys: [],
        canAddPasskey: false,
        twoFactor: false,
        twoFactorRequired: false,
      });
    });
  });

  test('a server that takes no passkeys names no limit: removing one of many makes no room there (D-566)', async () => {
    await withRollback(async (db) => {
      const id = await made(db, { password: true });
      for (let held = 0; held < PASSKEYS_PER_PERSON; held += 1) await aPasskeyRow(db, id);
      const said = await mySignIn(db, id, NO_POLICY, GITHUB_ALONE, MAILS);
      expect(said.passkeys).toHaveLength(PASSKEYS_PER_PERSON);
      expect(said.canAddPasskey).toBe(false);
      expect(said).not.toHaveProperty('passkeyLimitReached');
    });
  });

  test('each linked identity is named with its day, and may be removed while something else signs in (D-507)', async () => {
    await withRollback(async (db) => {
      const id = await made(db, { googleMade: true, githubId: '5004', githubLogin: 'both' });
      const linkedAt = new Date('2026-10-03T08:00:00Z');
      await db
        .insertInto('accounts')
        .values([
          { user_id: id, account_id: '104500000000000000009', provider_id: 'google' },
          { user_id: id, account_id: '5004', provider_id: 'github' },
          { user_id: id, account_id: 'https://idp.example.test|sub-9', provider_id: 'oidc' },
        ])
        .execute();
      await db
        .updateTable('accounts')
        .set({ created_at: linkedAt })
        .where('user_id', '=', id)
        .execute();
      const removable = async (providers: ConnectedProviders): Promise<Record<string, boolean>> => {
        const { linked = [] } = await mySignIn(db, id, NO_POLICY, providers);
        expect(linked.map((each) => each.linkedAt)).toEqual(
          linked.map(() => linkedAt.toISOString()),
        );
        return Object.fromEntries(linked.map((each) => [each.provider, each.removable]));
      };
      // Single sign-on is the server's to decide, whatever else signs in.
      expect(await removable(WITH_GOOGLE)).toEqual({ github: true, google: true, oidc: false });
      // Google is not connected: GitHub is all that signs in, and Google may go.
      expect(await removable(GITHUB_ALONE)).toEqual({ github: false, google: true, oidc: false });
      expect(await removable(providersOf('github', 'oidc'))).toEqual({
        github: true,
        google: true,
        oidc: false,
      });
    });
  });

  test('a server that sends no mail has no links to sign in by, whoever made the account', async () => {
    await withRollback(async (db) => {
      for (const id of [
        await made(db, { password: true }),
        await made(db, { githubId: '5003', githubLogin: 'mailless', connected: true }),
      ])
        expect(await mySignIn(db, id, NO_POLICY, GITHUB_ALONE)).toMatchObject({
          emailLinks: false,
        });
    });
  });

  test('an address that is not verified has no links to sign in by: none is sent to it', async () => {
    await withRollback(async (db) => {
      const id = await made(db, { password: true, unverified: true });
      expect(await mySignIn(db, id, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        emailLinks: false,
        passwordSignIn: true,
      });
    });
  });

  test('an email account linked to GitHub keeps its links', async () => {
    await withRollback(async (db) => {
      const id = await made(db, { githubId: '5002', githubLogin: 'linked', connected: true });
      expect(await mySignIn(db, id, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        emailLinks: true,
        github: { login: 'linked' },
      });
    });
  });

  test('single sign-on is named only for the account it is linked to, and never for anybody else’s', async () => {
    await withRollback(async (db) => {
      const linked = await made(db);
      const other = await made(db);
      await db
        .insertInto('accounts')
        .values({
          user_id: linked,
          account_id: 'https://idp.example.test|sub-1',
          provider_id: 'oidc',
        })
        .execute();
      expect(await mySignIn(db, linked, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        oidc: true,
      });
      expect(await mySignIn(db, other, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        oidc: false,
      });
    });
  });

  test('Google is named only for the account it is linked to, beside single sign-on or alone (D-251)', async () => {
    await withRollback(async (db) => {
      const linked = await made(db);
      const both = await made(db);
      const other = await made(db);
      await db
        .insertInto('accounts')
        .values([
          { user_id: linked, account_id: '104500000000000000001', provider_id: 'google' },
          { user_id: both, account_id: '104500000000000000002', provider_id: 'google' },
          { user_id: both, account_id: 'https://idp.example.test|sub-2', provider_id: 'oidc' },
        ])
        .execute();
      expect(await mySignIn(db, linked, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        google: true,
        oidc: false,
      });
      expect(await mySignIn(db, both, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        google: true,
        oidc: true,
      });
      expect(await mySignIn(db, other, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        google: false,
        oidc: false,
      });
    });
  });

  test('an account Google made has no links while Google is connected, and has them again once it is not (D-251)', async () => {
    await withRollback(async (db) => {
      const id = await made(db, { googleMade: true });
      const email = await made(db);
      expect(await mySignIn(db, id, NO_POLICY, WITH_GOOGLE, MAILS)).toMatchObject({
        emailLinks: false,
      });
      expect(await mySignIn(db, id, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        emailLinks: true,
      });
      expect(await mySignIn(db, email, NO_POLICY, WITH_GOOGLE, MAILS)).toMatchObject({
        emailLinks: true,
      });
    });
  });

  test('two-step verification is required of an account with a password, only where the policy asks and passwords sign in (D-239)', async () => {
    await withRollback(async (db) => {
      const withPassword = await made(db, { password: true });
      const without = await made(db);
      const required = { requireTwoFactor: true, passwordSignIn: true };
      expect(await mySignIn(db, withPassword, required, GITHUB_ALONE, MAILS)).toMatchObject({
        twoFactorRequired: true,
      });
      expect(await mySignIn(db, without, required, GITHUB_ALONE, MAILS)).toMatchObject({
        twoFactorRequired: false,
      });
      expect(await mySignIn(db, withPassword, NO_POLICY, GITHUB_ALONE, MAILS)).toMatchObject({
        twoFactorRequired: false,
      });
      // Passwords off: the password is no way in, so nothing is required of it.
      expect(
        await mySignIn(
          db,
          withPassword,
          { requireTwoFactor: true, passwordSignIn: false },
          GITHUB_ALONE,
          MAILS,
        ),
      ).toMatchObject({ twoFactorRequired: false });
    });
  });

  test('an erased account and an unknown one are both not signed in', async () => {
    await withRollback(async (db) => {
      const erased = await made(db, { deleted: true });
      expect(await refusal(mySignIn(db, erased, NO_POLICY, GITHUB_ALONE, MAILS))).toBe(
        'UNAUTHENTICATED',
      );
      expect(await refusal(mySignIn(db, crypto.randomUUID(), NO_POLICY, GITHUB_ALONE, MAILS))).toBe(
        'UNAUTHENTICATED',
      );
    });
  });
});
