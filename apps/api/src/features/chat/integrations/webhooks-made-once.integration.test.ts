/**
 * A webhook asked for again under one id, as a page does whose answer was lost (#2915, D-245, D-312): there is one, the person has
 * an address that works, and an id that is taken is refused in the same words whoever holds it and whatever it is.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Transaction } from '@purlay/db';
import type { AppErrorBody, CreatedIncomingWebhook } from '@purlay/types';
import type { ChannelContext } from '../channels/guard';
import { fixedClock } from '../../../platform/clock';
import { credentialCipher } from '../../../platform/crypto';
import { AppError } from '../../../platform/errors';
import { aRecordingLogger, testConfig } from '../../../testing/doubles';
import { aRoom, type Room } from '../../../testing/rooms';
import {
  channelWebhooks,
  createWebhook,
  receivePost,
  recordIncomingOutcome,
} from './incoming-webhooks';
import {
  changeOutgoingWebhook,
  createOutgoingWebhook,
  listOutgoingWebhooks,
  rotateOutgoingWebhook,
} from './outgoing-webhooks';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const clock = fixedClock(new Date('2026-12-31T09:00:00.000Z'));
const cipher = credentialCipher(testConfig().ENCRYPTION_KEY);
const ID = '0199155C-6200-7B7F-8C11-0000000000AB';

const contextOf = (room: Room, name: string): ChannelContext => {
  const context = room.members[name]?.context;
  if (context === undefined) throw new Error(`no ${name}`);
  return context;
};

const refusal = async (work: Promise<unknown>): Promise<AppErrorBody> => {
  try {
    await work;
  } catch (error) {
    if (error instanceof AppError) return error.body;
    throw error;
  }
  throw new Error('it was not refused');
};

const secretOf = (made: CreatedIncomingWebhook): string => made.path.split('/').at(-1) ?? '';

/** What a tool that holds an address is answered. */
const posted = async (db: Transaction, webhookId: string, secret: string): Promise<string> =>
  await receivePost(
    {
      database: db,
      clock,
      bus: {
        publish: () => Promise.resolve(),
        subscribe: () => false,
        unsubscribe: () => undefined,
        forget: () => undefined,
      },
      log: aRecordingLogger().log,
      mayPost: () => Promise.resolve(true),
    },
    { webhookId, secret, text: 'built' },
  ).then(
    () => 'posted',
    (error: unknown) => (error instanceof AppError ? error.body.code : String(error)),
  );

const actionsOn = async (db: Transaction, workspaceId: string): Promise<string[]> =>
  (
    await db
      .selectFrom('audit_log')
      .select('action')
      .where('workspace_id', '=', workspaceId)
      .orderBy('action')
      .execute()
  ).map(({ action }) => action);

/** Ayşe and Bora, both administrators, in one channel; and Ayşe’s other channel, in another workspace. */
const twoAdmins = async (
  db: Transaction,
): Promise<{ room: Room; ayse: ChannelContext; bora: ChannelContext; away: ChannelContext }> => {
  const room = await aRoom(db, ['ayse', 'bora']);
  await db
    .updateTable('workspace_members')
    .set({ role: 'admin' })
    .where('workspace_id', '=', room.workspaceId)
    .where('user_id', '=', contextOf(room, 'bora').userId)
    .execute();
  const away = contextOf(await aRoom(db, ['ayse']), 'ayse');
  return { room, ayse: contextOf(room, 'ayse'), bora: contextOf(room, 'bora'), away };
};

describe('integration: an incoming webhook asked for again under one id', () => {
  const asked = { name: 'CI', clientRequestId: ID };

  test('never used, there is one, and the address shown last is the one that posts', async () => {
    await withRollback(async (db) => {
      const { room, ayse } = await twoAdmins(db);
      const first = await createWebhook(db, clock, ayse, asked);
      const again = await createWebhook(db, clock, ayse, asked);
      expect(first.webhook.id).toBe(ID.toLowerCase());
      expect(again.webhook).toEqual(first.webhook);
      expect(await channelWebhooks(db, ayse)).toEqual([first.webhook]);
      expect(await posted(db, first.webhook.id, secretOf(first))).toBe(
        'INCOMING_WEBHOOK_NOT_FOUND',
      );
      expect(await posted(db, first.webhook.id, secretOf(again))).toBe('posted');
      expect(await actionsOn(db, room.workspaceId)).toEqual([
        'integration.webhook_created',
        'integration.webhook_rotated',
      ]);
    });
  });

  test('posted to, or tried and refused for its rate, it is said to be made and its address stays', async () => {
    for (const use of [
      async (db: Transaction, id: string, secret: string): Promise<void> => {
        expect(await posted(db, id, secret)).toBe('posted');
      },
      async (db: Transaction, id: string, secret: string): Promise<void> => {
        await recordIncomingOutcome(db, clock, id, secret, 429, 'RATE_LIMITED');
      },
    ]) {
      await withRollback(async (db) => {
        const { ayse } = await twoAdmins(db);
        const first = await createWebhook(db, clock, ayse, asked);
        await use(db, first.webhook.id, secretOf(first));
        expect((await refusal(createWebhook(db, clock, ayse, asked))).code).toBe(
          'INCOMING_WEBHOOK_MADE',
        );
        expect(await posted(db, first.webhook.id, secretOf(first))).toBe('posted');
      });
    }
  });

  test('a full channel answers the one it has, and an id not given makes another', async () => {
    await withRollback(async (db) => {
      const { ayse } = await twoAdmins(db);
      await createWebhook(db, clock, ayse, asked);
      for (let n = 1; n < 10; n += 1) await createWebhook(db, clock, ayse, { name: 'CI' });
      expect(await channelWebhooks(db, ayse)).toHaveLength(10);
      expect((await createWebhook(db, clock, ayse, asked)).webhook.id).toBe(ID.toLowerCase());
    });
  });

  test('an id that is taken is refused in the same words, whosever it is and whatever for', async () => {
    await withRollback(async (db) => {
      const { ayse, bora, away } = await twoAdmins(db);
      const first = await createWebhook(db, clock, ayse, asked);
      const answers = [
        await refusal(createWebhook(db, clock, ayse, { ...asked, name: 'Deploys' })),
        await refusal(createWebhook(db, clock, bora, asked)),
        await refusal(createWebhook(db, clock, away, asked)),
      ];
      expect(answers).toEqual(
        answers.map(() => ({ code: 'WEBHOOK_ID_CONFLICT', message: 'That id is taken.' })),
      );
      expect(await posted(db, first.webhook.id, secretOf(first))).toBe('posted');
    });
  });

  test('somebody who may no longer make one is told that, and nothing changes', async () => {
    await withRollback(async (db) => {
      const { room, bora } = await twoAdmins(db);
      const first = await createWebhook(db, clock, bora, asked);
      await db
        .updateTable('workspace_members')
        .set({ role: 'member' })
        .where('workspace_id', '=', room.workspaceId)
        .where('user_id', '=', bora.userId)
        .execute();
      expect((await refusal(createWebhook(db, clock, bora, asked))).code).toBe('FORBIDDEN');
      expect(await posted(db, first.webhook.id, secretOf(first))).toBe('posted');
    });
  });
});

describe('integration: an outgoing webhook asked for again under one id', () => {
  const asked = {
    name: 'CI',
    url: 'https://example.com/hook',
    events: ['message.created' as const, 'thread.resolved' as const],
    clientRequestId: ID,
  };

  test('there is one, with the secret that signs what it sends now', async () => {
    await withRollback(async (db) => {
      const { ayse } = await twoAdmins(db);
      const first = await createOutgoingWebhook(db, clock, cipher, ayse, asked);
      expect(first.webhook.id).toBe(ID.toLowerCase());
      const again = { ...asked, events: [...asked.events].reverse() };
      expect(await createOutgoingWebhook(db, clock, cipher, ayse, again)).toEqual(first);
      expect(await listOutgoingWebhooks(db, ayse)).toEqual([first.webhook]);
      const renewed = await rotateOutgoingWebhook(db, clock, cipher, ayse, first.webhook.id);
      expect(await createOutgoingWebhook(db, clock, cipher, ayse, asked)).toEqual(renewed);
    });
  });

  test('an id that is taken is refused in the same words, whosever it is and whatever for', async () => {
    await withRollback(async (db) => {
      const { ayse, bora, away } = await twoAdmins(db);
      const first = await createOutgoingWebhook(db, clock, cipher, ayse, asked);
      const answers = [
        await refusal(
          createOutgoingWebhook(db, clock, cipher, ayse, { ...asked, name: 'Deploys' }),
        ),
        await refusal(
          createOutgoingWebhook(db, clock, cipher, ayse, {
            ...asked,
            url: 'https://example.com/other',
          }),
        ),
        await refusal(
          createOutgoingWebhook(db, clock, cipher, ayse, { ...asked, events: ['message.created'] }),
        ),
        await refusal(createOutgoingWebhook(db, clock, cipher, bora, asked)),
        await refusal(createOutgoingWebhook(db, clock, cipher, away, asked)),
      ];
      await changeOutgoingWebhook(db, clock, ayse, first.webhook.id, 'revoke');
      answers.push(await refusal(createOutgoingWebhook(db, clock, cipher, ayse, asked)));
      expect(answers).toEqual(
        answers.map(() => ({ code: 'WEBHOOK_ID_CONFLICT', message: 'That id is taken.' })),
      );
    });
  });
});
