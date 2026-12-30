/** What a subscription to a channel is worth when a frame is written: read then, for everybody at once, and never from before. */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  cloneIntegrationDatabase,
  sql,
  withRollback,
  type Executor,
} from '@purlay/db';
import { messageId, type ServerFrame } from '@purlay/types';
import { liveVerdicts } from '../../../testing/live-verdicts';
import { aRoom } from '../../../testing/rooms';
import { countStatements } from '../../../testing/statement-counter';
import { liveChannelScope } from './live-history';
import { readBuilt } from '../messages/reader';
import { requireChannelById, type ChannelContext } from './guard';

afterAll(closeIntegrationDatabase);

const publication = (context: ChannelContext): ServerFrame => ({
  event: 'TYPING',
  data: { channelId: context.channelId, userId: context.userId, ttlMs: 5_000 },
  ts: Date.now(),
});
const counterPublication = (context: ChannelContext): ServerFrame => ({
  event: 'CHANNEL_STATE',
  data: {
    channelId: context.channelId,
    state: { lastReadMessageId: null, unreadCount: 1, unreadMentionCount: 0 },
  },
  version: 1,
  ts: Date.now(),
});
const fixture = async (db: Executor): Promise<ChannelContext> => {
  const room = await aRoom(db, ['owner', 'guest']);
  const userId = room.members['guest']?.userId ?? '';
  await db
    .updateTable('workspace_members')
    .set({
      access_kind: 'guest',
      guest_since: new Date(Date.now() - 60_000),
      guest_modules: ['chat'],
    })
    .where('workspace_id', '=', room.workspaceId)
    .where('user_id', '=', userId)
    .execute();
  return await requireChannelById(db, userId, room.channelId);
};

describe('integration: current live guest audience', () => {
  test.each([
    'channel-grant',
    'membership',
    'chat-scope',
    'expiry',
    'suspended',
    'deleted-user',
    'deleted-channel',
    'deleted-workspace',
  ] as const)(
    'a captured scope cannot deliver after losing %s even without a control frame',
    async (kind) => {
      await withRollback(async (db) => {
        const context = await fixture(db);
        const scope = liveChannelScope()(db, context);
        const judge = liveVerdicts(db);
        const frame = publication(context);
        expect(await judge(context, scope, frame)).toBe('told');
        switch (kind) {
          case 'channel-grant':
            await db
              .deleteFrom('channel_members')
              .where('channel_id', '=', context.channelId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
          case 'membership':
            await db
              .deleteFrom('workspace_members')
              .where('workspace_id', '=', context.workspaceId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
          case 'chat-scope':
            await db
              .updateTable('workspace_members')
              .set({ guest_modules: ['other'] })
              .where('workspace_id', '=', context.workspaceId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
          case 'expiry':
            await db
              .updateTable('workspace_members')
              .set({ guest_expires_at: new Date(Date.now() - 1_000) })
              .where('workspace_id', '=', context.workspaceId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
          case 'suspended':
            await db
              .updateTable('users')
              .set({ suspended_at: new Date() })
              .where('id', '=', context.userId)
              .execute();
            break;
          case 'deleted-user':
            await db
              .updateTable('users')
              .set({ deleted_at: new Date() })
              .where('id', '=', context.userId)
              .execute();
            break;
          case 'deleted-channel':
            await db
              .updateTable('channels')
              .set({ deleted_at: new Date() })
              .where('id', '=', context.channelId)
              .execute();
            break;
          case 'deleted-workspace':
            await db
              .updateTable('workspaces')
              .set({ deleted_at: new Date() })
              .where('id', '=', context.workspaceId)
              .execute();
            break;
        }
        // Same object, after completion: a previous answer is never reusable authority.
        expect(await judge(context, scope, frame)).toBe('revoked');
      });
    },
  );

  test.each(['converted', 'extended', 'new-admission', 'new-channel-grant'] as const)(
    'a changed active %s policy resynchronizes instead of delivering or discarding pending sends',
    async (kind) => {
      await withRollback(async (db) => {
        const context = await fixture(db);
        if (kind === 'converted') {
          if (context.guest === undefined) throw new Error('Missing guest history');
          // A channel granted at the history floor keeps that same floor after conversion;
          // only the changed membership kind requires a new subscription in this case.
          await db
            .updateTable('channel_members')
            .set({ joined_at: new Date(context.guest.historySince) })
            .where('channel_id', '=', context.channelId)
            .where('user_id', '=', context.userId)
            .execute();
        }
        const scope = liveChannelScope()(db, context);

        switch (kind) {
          case 'converted':
            await db
              .updateTable('workspace_members')
              .set({
                access_kind: 'member',
                guest_since: null,
                guest_expires_at: null,
                guest_modules: null,
              })
              .where('workspace_id', '=', context.workspaceId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
          case 'extended':
            await db
              .updateTable('workspace_members')
              .set({ guest_expires_at: new Date(Date.now() + 60_000) })
              .where('workspace_id', '=', context.workspaceId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
          case 'new-admission':
            await db
              .updateTable('workspace_members')
              // The fixture must be active in the canonical DB clock, even if the host runs ahead.
              .set({ guest_since: sql<Date>`statement_timestamp()` })
              .where('workspace_id', '=', context.workspaceId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
          case 'new-channel-grant':
            await db
              .updateTable('channel_members')
              .set({ joined_at: new Date() })
              .where('channel_id', '=', context.channelId)
              .where('user_id', '=', context.userId)
              .execute();
            break;
        }
        expect(await liveVerdicts(db)(context, scope, publication(context))).toBe('changed');
      });
    },
  );

  test('trusted source time allows a readable tombstone but refuses forged creation times and foreign messages', async () => {
    await withRollback(async (db) => {
      const context = await fixture(db);
      const scope = liveChannelScope()(db, context);
      if (context.guest === undefined) throw new Error('Missing guest policy');
      const floor = new Date(context.guest.historySince).getTime();
      const old = messageId(new Date(floor - 1_000));
      const current = messageId(new Date(floor + 1_000));
      const foreign = await fixture(db);
      const foreignId = messageId(new Date());
      await db
        .insertInto('messages')
        .values([
          {
            id: old,
            channel_id: context.channelId,
            workspace_id: context.workspaceId,
            sender_id: context.userId,
            content: 'before',
            created_at: new Date(floor - 1_000),
          },
          {
            id: current,
            channel_id: context.channelId,
            workspace_id: context.workspaceId,
            sender_id: context.userId,
            content: 'after',
            created_at: new Date(floor + 1_000),
          },
          {
            id: foreignId,
            channel_id: foreign.channelId,
            workspace_id: foreign.workspaceId,
            sender_id: foreign.userId,
            content: 'foreign',
            created_at: new Date(),
          },
        ])
        .execute();
      const judge = liveVerdicts(db);
      const built = await readBuilt(db, current);
      if (built === undefined) throw new Error('Missing message');
      for (const [id, allowed] of [
        [old, 'nothing'],
        [current, 'told'],
        [foreignId, 'nothing'],
        [messageId(new Date()), 'nothing'],
      ] as const) {
        expect(
          await judge(context, scope, {
            event: 'MESSAGE_CREATED',
            data: { ...built, id, createdAt: new Date().toISOString() },
            ts: Date.now(),
          }),
        ).toBe(allowed);
      }
      await db
        .updateTable('messages')
        .set({ deleted_at: new Date(), content: '' })
        .where('id', '=', current)
        .execute();
      expect(
        await judge(context, scope, {
          event: 'MESSAGE_HIDDEN',
          data: {
            workspaceId: context.workspaceId,
            channelId: context.channelId,
            messageId: current,
            hiddenAt: new Date().toISOString(),
          },
          ts: Date.now(),
        }),
      ).toBe('told');
    });
  });

  test('a captured full-member scope stays useful and requests reauthorization when current membership becomes restricted', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['owner', 'member']);
      const userId = room.members['member']?.userId ?? '';
      const context = await requireChannelById(db, userId, room.channelId);
      expect(context.guest === undefined).toBe(true);
      const projector = liveChannelScope();
      const scope = projector(db, context);
      expect(scope.expiresAt === null).toBe(true);
      const old = messageId(new Date(Date.now() - 120_000));
      await db
        .insertInto('messages')
        .values({
          id: old,
          workspace_id: context.workspaceId,
          channel_id: context.channelId,
          sender_id: userId,
          content: 'Full member readable old words',
          created_at: new Date(Date.now() - 120_000),
        })
        .execute();
      const frame: ServerFrame = {
        event: 'MESSAGE_REVISED',
        data: {
          channelId: context.channelId,
          messageId: old,
          parentId: null,
          content: 'Revision of old words',
          editedAt: null,
          deletedAt: null,
          mentions: [],
        },
        version: 1,
        ts: Date.now(),
      };
      const judge = liveVerdicts(db);
      expect(await judge(context, scope, frame)).toBe('told');
      await db
        .updateTable('workspace_members')
        .set({
          access_kind: 'guest',
          guest_since: sql<Date>`statement_timestamp()`,
          guest_modules: ['chat'],
        })
        .where('workspace_id', '=', context.workspaceId)
        .where('user_id', '=', userId)
        .execute();
      expect(await judge(context, scope, frame)).toBe('changed');
      const asGuest = await requireChannelById(db, userId, room.channelId);
      const current = projector(db, asGuest);
      expect(await judge(asGuest, current, frame)).toBe('nothing');
      const fresh = messageId(new Date());
      await db
        .insertInto('messages')
        .values({
          id: fresh,
          workspace_id: context.workspaceId,
          channel_id: context.channelId,
          sender_id: userId,
          content: 'Fresh allowed words',
          created_at: sql<Date>`statement_timestamp()`,
        })
        .execute();
      expect(
        await judge(asGuest, current, { ...frame, data: { ...frame.data, messageId: fresh } }),
      ).toBe('told');
    });
  });

  test('pending counters keep each channel history separate for a guest in both channels', async () => {
    await withRollback(async (db) => {
      const first = await fixture(db);
      const channel = await db
        .insertInto('channels')
        .values({ workspace_id: first.workspaceId, name: 'later-grant', type: 'private' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('channel_members')
        .values({
          channel_id: channel.id,
          user_id: first.userId,
          joined_at: new Date(Date.now() - 10_000),
        })
        .execute();
      const second = await requireChannelById(db, first.userId, channel.id);
      expect(first.guest?.historySince === second.guest?.historySince).toBe(false);
      const { db: counted, count: reads } = countStatements(db);
      const scope = liveChannelScope();
      const judge = liveVerdicts(counted);
      expect(
        await Promise.all(
          [first, second].map((context) =>
            judge(context, scope(counted, context), counterPublication(context)),
          ),
        ),
      ).toEqual(['told', 'told']);
      expect(reads()).toBe(2);
    });
  });

  test('a frame for everybody, and a counter of each one’s own, take one statement for however many, and answer each for themselves', async () => {
    await withRollback(async (db) => {
      const context = await fixture(db);
      const suffix = crypto.randomUUID().slice(0, 8);
      const people = await db
        .insertInto('users')
        .values(
          Array.from({ length: 1_001 }, (_, index) => ({
            username: `live-${suffix}-${String(index)}`,
            email: `live-${suffix}-${String(index)}@example.test`,
            display_name: 'Live guest',
          })),
        )
        .returning('id')
        .execute();
      await db
        .insertInto('workspace_members')
        .values(
          people.map(({ id }, index) => ({
            workspace_id: context.workspaceId,
            user_id: id,
            role: 'member' as const,
            ...(index % 2 === 0
              ? { access_kind: 'member' as const, guest_since: null, guest_modules: null }
              : {
                  access_kind: 'guest' as const,
                  guest_since: new Date(Date.now() - 30_000),
                  guest_modules: ['chat'],
                }),
          })),
        )
        .execute();
      await db
        .insertInto('channel_members')
        .values(
          people.map(({ id }) => ({
            channel_id: context.channelId,
            user_id: id,
            joined_at: new Date(Date.now() - 30_000),
          })),
        )
        .execute();
      const contexts = await Promise.all(
        people.map(async ({ id }) => await requireChannelById(db, id, context.channelId)),
      );
      const refused = contexts[1];
      if (refused === undefined) throw new Error('Missing refused recipient');
      await db
        .deleteFrom('channel_members')
        .where('channel_id', '=', refused.channelId)
        .where('user_id', '=', refused.userId)
        .execute();
      const { db: counted, count: reads } = countStatements(db);
      const judge = liveVerdicts(counted);
      const frame = publication(context);
      const projector = liveChannelScope();
      const scopes = contexts.map((recipient) => projector(counted, recipient));
      expect(contexts.some((recipient) => recipient.guest === undefined)).toBe(true);
      expect(contexts.some((recipient) => recipient.guest !== undefined)).toBe(true);
      for (const size of [1, 10, 200, 1_001])
        for (const frameOf of [(): ServerFrame => frame, counterPublication]) {
          const before = reads();
          const asked = contexts.slice(0, size);
          const verdicts = await Promise.all(
            asked.map(async (recipient, at) => {
              const scope = scopes[at];
              if (scope === undefined) throw new Error('Missing scope');
              return await judge(recipient, scope, frameOf(recipient));
            }),
          );
          expect(reads() - before).toBe(1);
          expect(verdicts).toEqual(
            asked.map((recipient) => (recipient.userId === refused.userId ? 'revoked' : 'told')),
          );
        }
    });
  }, 30_000);

  test.each(['publication', 'counter'] as const)(
    'a %s sent after a right was taken never takes the answer of a question that began before it',
    async (kind) => {
      const cloned = await cloneIntegrationDatabase();
      try {
        const context = await fixture(cloned.db);
        const answered = Promise.withResolvers<undefined>();
        const release = Promise.withResolvers<undefined>();
        let reads = 0;
        /** The first question's answer has left the database, and is held on its way. */
        const held = cloned.db.withPlugin({
          transformQuery: (args) => args.node,
          transformResult: async (args) => {
            reads += 1;
            if (reads === 1) {
              answered.resolve(undefined);
              await release.promise;
            }
            return args.result;
          },
        });
        const judge = liveVerdicts(held);
        const scope = liveChannelScope()(held, context);
        const frame = kind === 'counter' ? counterPublication(context) : publication(context);
        const earlier = judge(context, scope, frame);
        await answered.promise;
        await cloned.db
          .deleteFrom('channel_members')
          .where('channel_id', '=', context.channelId)
          .where('user_id', '=', context.userId)
          .execute();
        const later = judge(
          context,
          scope,
          kind === 'counter' ? counterPublication(context) : frame,
        );
        release.resolve(undefined);
        expect(await earlier).toBe('told');
        expect(await later).toBe('revoked');
        expect(reads).toBe(2);
      } finally {
        await cloned.drop();
      }
    },
    30_000,
  );
});
