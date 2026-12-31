/**
 * Whatever ends a person's sessions takes the sign-in letters sent before with it (#3044): such a letter is a way to open
 * one more. A letter asked for afterwards signs in as ever.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { hashPassword } from 'better-auth/crypto';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { SESSION_COOKIE } from '../../platform/cookies';
import type { MailMessage } from '../../platform/mail';
import {
  aMovableClock,
  aRecordingOutbox,
  testConfig,
  testDependencies,
} from '../../testing/doubles';
import { aSession } from '../../testing/signed-in';
import { aUserRow, type TestUser } from '../../testing/users';
import { createApp } from './app';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const APP = 'https://purlay.test';
const OLD = 'analytical engine 1843';
const NEW = 'a brand new passphrase 9';

interface Stage {
  readonly db: Executor;
  readonly holder: TestUser;
  /** The `Cookie` of a new session of the account. */
  readonly signedIn: (userId: string) => Promise<string>;
  readonly send: (
    method: string,
    path: string,
    body?: unknown,
    cookie?: string,
  ) => Promise<Response>;
  /** Asks for a letter to the account's address and answers with the token it carries. */
  readonly letter: () => Promise<string>;
  /** The token of the last letter posted. */
  readonly lastToken: () => string;
}

const anAccount = async (db: Executor, name: string): Promise<TestUser> => {
  const user = await aUserRow(db, name);
  await db
    .updateTable('users')
    .set({ email_verified: true })
    .where('id', '=', user.userId)
    .execute();
  await db
    .insertInto('accounts')
    .values({
      user_id: user.userId,
      provider_id: 'credential',
      account_id: user.userId,
      password: await hashPassword(OLD),
    })
    .execute();
  return user;
};

const onStage = async (scene: (stage: Stage) => Promise<void>): Promise<void> => {
  await withRollback(async (db) => {
    const mail = aRecordingOutbox();
    const clock = aMovableClock(new Date());
    const app = createApp(
      testDependencies({
        database: db,
        mail,
        clock,
        config: testConfig({ APP_URL: APP }),
      }),
    );
    const send: Stage['send'] = async (method, path, body, cookie) => {
      const response = await app.handle(
        new Request(`${APP}${path}`, {
          method,
          headers: {
            origin: APP,
            'content-type': 'application/json',
            ...(cookie === undefined ? {} : { cookie }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      await app.settled();
      return response;
    };
    const holder = await anAccount(db, 'holder');
    const tokenIn = (message: MailMessage | undefined): string =>
      /#([0-9a-f]{64})/.exec(message?.text ?? '')?.[1] ?? '';
    await scene({
      db,
      holder,
      send,
      lastToken: () => tokenIn(mail.posted.at(-1)),
      signedIn: async (userId) => `${SESSION_COOKIE}=${(await aSession(db, clock, userId)).token}`,
      letter: async () => {
        await send('POST', '/auth/email', { email: holder.email, locale: 'en' });
        return tokenIn(mail.posted.at(-1));
      },
    });
  });
};

const anAdministrator = async ({ db, signedIn }: Stage): Promise<string> => {
  const admin = await aUserRow(db, 'keeper');
  await db
    .updateTable('users')
    .set({ is_server_admin: true })
    .where('id', '=', admin.userId)
    .execute();
  return await signedIn(admin.userId);
};

const succeeds = async (response: Promise<Response>): Promise<void> => {
  const answer = await response;
  expect({ status: answer.status, ok: answer.ok }).toEqual({ status: answer.status, ok: true });
};

/**
 * Each way a person's sessions are ended, done as a person would do it. A change of password takes the reset's way
 * (`holdForNewPassword`), and the library makes it in a transaction of its own, which a rolled-back test cannot give it.
 */
const WAYS: readonly (readonly [string, (stage: Stage) => Promise<void>])[] = [
  [
    'a password reset',
    async ({ holder, send, lastToken }): Promise<void> => {
      await succeeds(send('POST', '/auth/password-reset', { email: holder.email, locale: 'en' }));
      const body = { token: lastToken(), password: NEW };
      await succeeds(send('POST', '/auth/password-reset/consume', body));
    },
  ],
  [
    'signing out everywhere',
    async ({ holder, send, signedIn }): Promise<void> => {
      await succeeds(send('POST', '/auth/logout-all', undefined, await signedIn(holder.userId)));
    },
  ],
  [
    'ending every session',
    async ({ holder, send, signedIn }): Promise<void> => {
      await succeeds(send('POST', '/auth/revoke-sessions', {}, await signedIn(holder.userId)));
    },
  ],
  [
    'signing out the other devices',
    async ({ holder, send, signedIn }): Promise<void> => {
      const cookie = await signedIn(holder.userId);
      await succeeds(send('POST', '/auth/revoke-other-sessions', {}, cookie));
    },
  ],
  [
    'an administrator ending the sessions',
    async (stage): Promise<void> => {
      const path = `/api/server/users/${stage.holder.userId}/revoke-sessions`;
      await succeeds(stage.send('POST', path, {}, await anAdministrator(stage)));
    },
  ],
  [
    'a denial, taken back',
    async (stage): Promise<void> => {
      await stage.db
        .updateTable('users')
        .set({ admission_state: 'pending' })
        .where('id', '=', stage.holder.userId)
        .execute();
      const path = `/api/server/users/${stage.holder.userId}/admission`;
      const cookie = await anAdministrator(stage);
      await succeeds(stage.send('POST', path, { decision: 'denied' }, cookie));
      await succeeds(stage.send('POST', path, { decision: 'approved' }, cookie));
    },
  ],
  [
    'a suspension, lifted again',
    async (stage): Promise<void> => {
      const path = `/api/server/accounts/${stage.holder.userId}/suspension`;
      const cookie = await anAdministrator(stage);
      await succeeds(stage.send('PUT', path, undefined, cookie));
      await succeeds(stage.send('DELETE', path, undefined, cookie));
    },
  ],
];

describe('integration: a sign-in letter sent before no longer signs in (#3044)', () => {
  test.each(WAYS)('after %s', async (_name, end) => {
    await onStage(async (stage): Promise<void> => {
      const before = await stage.letter();
      expect(before).toHaveLength(64);
      await end(stage);
      const late = await stage.send('POST', '/auth/email/consume', { token: before });
      expect(late.status).toBe(404);
      const after = await stage.letter();
      expect(after).not.toBe(before);
      await succeeds(stage.send('POST', '/auth/email/consume', { token: after }));
    });
  });
});
