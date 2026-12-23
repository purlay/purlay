/**
 * What a device must be before it is kept (`subscriptions.ts`): one a push can be encrypted for and sent to, of the person
 * whose session asks. The route that calls it is held in `ingress/http/push.integration.test.ts`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Transaction } from '@purlay/db';
import type { PushSubscribeRequest } from '@purlay/types';
import { AppError } from '../../platform/errors';
import { NOW } from '../../testing/doubles';
import { aBrowser, KEYS } from '../../testing/push-service';
import { movable } from '../../testing/push-world';
import { aSession } from '../../testing/signed-in';
import { aUserRow } from '../../testing/users';
import { pushUnavailable, subscribe } from './subscriptions';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const clock = movable(NOW);

const refusalOf = async (asked: Promise<void>): Promise<AppError> => {
  try {
    await asked;
  } catch (error) {
    if (error instanceof AppError) return error;
    throw error;
  }
  throw new Error('the subscription was taken');
};

const aDevice = async (): Promise<PushSubscribeRequest> => {
  const { p256dh, auth } = await aBrowser();
  return {
    endpoint: `https://push.example.com/send/${crypto.randomUUID()}`,
    keys: { p256dh, auth },
    locale: 'tr',
  };
};

const devicesOf = async (db: Transaction, userId: string): Promise<string[]> => {
  const rows = await db
    .selectFrom('push_subscriptions')
    .select('endpoint')
    .where('user_id', '=', userId)
    .execute();
  return rows.map((row) => row.endpoint);
};

describe('integration: a device that asks to be told', () => {
  test('is kept for the person of the session, in the language it asks for', async () => {
    await withRollback(async (db) => {
      const { userId } = await aUserRow(db, 'ada');
      const { sessionId } = await aSession(db, clock, userId);
      const device = await aDevice();
      await subscribe(db, clock, { userId, sessionId }, device, KEYS.publicKey);
      expect(await devicesOf(db, userId)).toEqual([device.endpoint]);
      const { locale } = await db
        .selectFrom('users')
        .select('locale')
        .where('id', '=', userId)
        .executeTakeFirstOrThrow();
      expect(locale).toBe('tr');
    });
  });

  test('is refused with a key that is no point of the curve, naming the key, and nothing is kept', async () => {
    await withRollback(async (db) => {
      const { userId } = await aUserRow(db, 'ada');
      const { sessionId } = await aSession(db, clock, userId);
      const device = await aDevice();
      const refused = await refusalOf(
        subscribe(
          db,
          clock,
          { userId, sessionId },
          { ...device, keys: { ...device.keys, p256dh: `B${'A'.repeat(86)}` } },
          KEYS.publicKey,
        ),
      );
      expect(refused.body).toEqual({
        code: 'VALIDATION_FAILED',
        message: 'That subscription cannot be encrypted for.',
        details: { fields: { 'keys/p256dh': 'not a P-256 public key' } },
      });
      expect(await devicesOf(db, userId)).toEqual([]);
    });
  });

  test('is refused at an address no push may be sent to, naming the address, and nothing is kept', async () => {
    await withRollback(async (db) => {
      const { userId } = await aUserRow(db, 'ada');
      const { sessionId } = await aSession(db, clock, userId);
      const refused = await refusalOf(
        subscribe(
          db,
          clock,
          { userId, sessionId },
          { ...(await aDevice()), endpoint: 'https://10.0.0.7/push' },
          KEYS.publicKey,
        ),
      );
      expect(refused.body).toEqual({
        code: 'VALIDATION_FAILED',
        message: 'That subscription cannot be sent to.',
        details: { fields: { endpoint: 'not an address a push may be sent to' } },
      });
      expect(await devicesOf(db, userId)).toEqual([]);
    });
  });

  test('is refused with another person’s session: neither of them gets the device', async () => {
    await withRollback(async (db) => {
      const ada = await aUserRow(db, 'ada');
      const bob = await aUserRow(db, 'bob');
      const { sessionId } = await aSession(db, clock, bob.userId);
      const refused = await refusalOf(
        subscribe(db, clock, { userId: ada.userId, sessionId }, await aDevice(), KEYS.publicKey),
      );
      expect(refused.body.code).toBe('UNAUTHENTICATED');
      expect(await devicesOf(db, ada.userId)).toEqual([]);
      expect(await devicesOf(db, bob.userId)).toEqual([]);
    });
  });

  test('a server without push keys answers that push is off, not that the device is wrong', () => {
    expect(pushUnavailable().body.code).toBe('PUSH_UNAVAILABLE');
  });
});
