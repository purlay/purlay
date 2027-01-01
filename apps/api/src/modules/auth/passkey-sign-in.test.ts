/**
 * Signing in with a passkey where something it stands on is missing (#2517, D-566): outside a request nothing is answered
 * and nothing goes uncounted, and a count that cannot be given back turns nobody away who has signed in. The sign-in itself
 * is in `ingress/http/passkey-sign-in.integration.test.ts`. The database here has never connected and cannot.
 */
import { describe, expect, test } from 'bun:test';
import { isAPIError } from 'better-auth/api';
import { PASSKEY_OPTIONS_ROUTE, PASSKEY_SIGN_IN_ROUTE } from '@purlay/types';
import { unconnectedDatabase } from '@purlay/db';
import { limitKeyFor } from '../../platform/client-key';
import { aMovableClock, aRecordingLogger } from '../../testing/doubles';
import { passkeySignIns, type PasskeySignIns } from './passkey-sign-in';

const NETWORK = limitKeyFor('203.0.113.7');

const outside = (): { passkeys: PasskeySignIns; lines: Record<string, unknown>[] } => {
  const { log, lines } = aRecordingLogger();
  const passkeys = passkeySignIns({
    database: unconnectedDatabase(),
    clock: aMovableClock(),
    log,
    party: { host: 'purlay.test', origin: 'https://purlay.test' },
    server: {
      providers: {
        google: false,
        singleSignOn: false,
        takes: () => false,
        passkeyHost: 'purlay.test',
      },
      passwordSignIn: true,
      mails: false,
    },
    executor: () => undefined,
  });
  return { passkeys, lines };
};

const failureOf = async (failing: Promise<unknown>): Promise<unknown> =>
  await failing.then(
    () => undefined,
    (error: unknown) => error,
  );

describe('a passkey outside the request that carries it', () => {
  test.each([PASSKEY_OPTIONS_ROUTE, PASSKEY_SIGN_IN_ROUTE])(
    '%s is refused where nothing would count it',
    async (path) => {
      const refused = await failureOf(outside().passkeys.count(undefined, path, NETWORK));
      expect(isAPIError(refused) && refused.statusCode).toBe(500);
    },
  );

  test('another route is none of its business', async () => {
    expect(await failureOf(outside().passkeys.count(undefined, '/sign-out', NETWORK))).toBe(
      undefined,
    );
  });

  test('an answer without the transaction of its request fails, and is no refusal that leaves a challenge', async () => {
    const answer = outside().passkeys.plugins[0]?.endpoints?.['signInPasskey'];
    if (answer === undefined) throw new Error('no such route');
    const input: Record<string, unknown> = { headers: new Headers(), body: {} };
    expect(String(await failureOf(answer(input)))).toContain('only in the transaction');
  });
});

test('a count that cannot be given back is written down, and the sign-in stands', async () => {
  const { passkeys, lines } = outside();
  await passkeys.settle({ passkeyAnswer: { keys: ['purlay:passkey-sign-in:answer:x'] } }, true);
  expect(JSON.stringify(lines)).toContain('could not be given back to its network');
});
