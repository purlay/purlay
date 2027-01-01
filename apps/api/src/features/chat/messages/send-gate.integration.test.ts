/**
 * Every way a new message is written goes through the workspace's gate before it holds anything (#2757, D-139): whoever ends
 * the workspace, or somebody's place in it, has a turn among messages that come without a pause.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHmac } from 'node:crypto';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import { messageId } from '@purlay/types';
import { holdWorkspace, holdWorkspacesAlone } from '../../../modules/auth/person-locks';
import { removeMember } from '../../../modules/workspaces/members';
import { fixedClock, systemClock } from '../../../platform/clock';
import { credentialCipher } from '../../../platform/crypto';
import { AppError } from '../../../platform/errors';
import { NO_LOG, type EventBus } from '../../../platform/events';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { somebodyWaits } from '../../../testing/at-work';
import { noDepartures } from '../../../testing/departures';
import { aRoom, type Room } from '../../../testing/rooms';
import { aSession } from '../../../testing/signed-in';
import { chatWorkspaceChannels } from '../channels/workspace-channels';
import { createFeed } from '../integrations/feeds';
import { createWebhook, receivePost } from '../integrations/incoming-webhooks';
import { receiveDelivery } from '../integrations/webhook';
import { deliverScheduled, sendScheduledNow } from '../scheduled/delivery';
import { scheduleMessage } from '../scheduled/scheduled';
import { send } from './messages';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

const NOW = new Date('2026-12-01T12:00:00.000Z');
const clock = fixedClock(NOW);
const due = fixedClock(new Date(NOW.getTime() + 60_000));
const cipher = credentialCipher(Buffer.alloc(32, 4).toString('base64'));
const bus: EventBus = {
  publish: () => Promise.resolve(),
  subscribe: () => false,
  unsubscribe: () => undefined,
  forget: () => undefined,
};

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

interface World {
  readonly room: Room;
  readonly alice: Room['members'][string];
}

const aWorld = async (): Promise<World> => {
  const room = await aRoom(cloned.db, ['alice', 'bob']);
  const alice = room.members['alice'];
  if (alice === undefined) throw new Error('no alice');
  return { room, alice };
};

const messagesIn = async ({ room }: World): Promise<number> =>
  (
    await cloned.db
      .selectFrom('messages')
      .select('id')
      .where('channel_id', '=', room.channelId)
      .execute()
  ).length;

const aScheduledOne = async ({ room, alice }: World): Promise<string> => {
  const id = messageId(NOW);
  await atomicallyOn(cloned.db)(
    async (transaction) =>
      await scheduleMessage(transaction, clock, alice.userId, room.channelId, id, {
        content: 'Tomorrow',
        sendAt: due.now().toISOString(),
      }),
  );
  return id;
};

type Write = () => Promise<unknown>;

/** Each prepares what it needs and answers the writing itself. */
const WRITERS: Readonly<Record<string, (world: World) => Promise<Write>>> = {
  'a person’s': ({ alice }) =>
    Promise.resolve(
      async () =>
        await send({ atomically: atomicallyOn(cloned.db), clock, bus }, alice.context, {
          id: messageId(NOW),
          content: 'Hello',
        }),
    ),
  'a scheduled one': async (world) => {
    await aScheduledOne(world);
    return async () =>
      await deliverScheduled({ database: cloned.db, clock: due, bus, log: NO_LOG });
  },
  'a scheduled one sent now': async (world) => {
    const id = await aScheduledOne(world);
    const { userId } = world.alice;
    const { sessionId } = await aSession(cloned.db, clock, userId);
    return async () =>
      await sendScheduledNow(
        { database: cloned.db, clock, bus, log: NO_LOG },
        { userId, sessionId },
        world.room.channelId,
        id,
      );
  },
  'an incoming webhook’s': async ({ alice }) => {
    const { path } = await atomicallyOn(cloned.db)(
      async (transaction) => await createWebhook(transaction, clock, alice.context, { name: 'CI' }),
    );
    const [, , , , webhookId = '', secret = ''] = path.split('/');
    return async () =>
      await receivePost(
        { database: cloned.db, clock, bus, log: NO_LOG, mayPost: () => Promise.resolve(true) },
        { webhookId, secret, text: 'Built' },
      );
  },
  'a repository feed’s': async ({ alice }) => {
    const { feed, secret } = await atomicallyOn(cloned.db)(
      async (transaction) =>
        await createFeed(transaction, clock, cipher, alice.context, {
          repository: 'acme/api',
          events: ['push'],
        }),
    );
    const body = new TextEncoder().encode(
      JSON.stringify({
        repository: { id: 42, full_name: 'acme/api' },
        sender: { login: 'octocat' },
        ref: 'refs/heads/main',
        before: 'a'.repeat(40),
        after: 'b'.repeat(40),
        created: false,
        deleted: false,
        forced: false,
        commits: [{ id: 'b'.repeat(40), message: 'Once' }],
      }),
    );
    return async () =>
      await receiveDelivery(
        {
          database: cloned.db,
          clock,
          cipher,
          bus,
          log: NO_LOG,
          mayDeliver: () => Promise.resolve(true),
        },
        {
          feedId: feed.id,
          signature: `sha256=${createHmac('sha256', secret).update(body).digest('hex')}`,
          event: 'push',
          deliveryId: 'one',
          body,
        },
      );
  },
};
const writers = Object.entries(WRITERS).map(([name, prepare]) => ({ name, prepare }));

/** Rows an ending may need while a writer waits: none of them may be held by it. */
const nobodyHoldsARow = async (transaction: Transaction, { room }: World): Promise<void> => {
  await sql`select id from channels where id = ${room.channelId} for update nowait`.execute(
    transaction,
  );
  await sql`select id from scheduled_messages where channel_id = ${room.channelId} for update nowait`.execute(
    transaction,
  );
  await sql`select id from github_repo_feeds where channel_id = ${room.channelId} for update nowait`.execute(
    transaction,
  );
  await sql`select user_id from channel_members where channel_id = ${room.channelId} for update nowait`.execute(
    transaction,
  );
};

const outcomeOf = async (work: Promise<unknown>): Promise<unknown> =>
  await work.catch((error: unknown) => (error instanceof AppError ? error.status : error));

/** The writer begins while the workspace is held alone, and is let on once `meanwhile` is done. */
const behindAnEnding = async (
  world: World,
  write: Write,
  meanwhile: (transaction: Transaction) => Promise<unknown>,
): Promise<unknown> => {
  let written: Promise<unknown> | undefined;
  await cloned.db.transaction().execute(async (ending) => {
    await holdWorkspacesAlone(ending, [world.room.workspaceId]);
    written = outcomeOf(write());
    await somebodyWaits(cloned.db);
    await nobodyHoldsARow(ending, world);
    await meanwhile(ending);
  });
  return await written;
};

describe('integration: a new message and the workspace’s gate', () => {
  describe.each(writers)('$name', ({ prepare }) => {
    test('is written at once beside others at work there', async () => {
      const world = await aWorld();
      const write = await prepare(world);
      await cloned.db.transaction().execute(async (working) => {
        await holdWorkspace(working, world.room.workspaceId);
        await write();
      });
      expect(await messagesIn(world)).toBe(1);
    });

    test('waits for an ending with no row in hand, and is written once it is done', async () => {
      const world = await aWorld();
      const write = await prepare(world);
      await behindAnEnding(world, write, async () => {
        expect(await messagesIn(world)).toBe(0);
      });
      expect(await messagesIn(world)).toBe(1);
    });

    test('is not written into a workspace that ended while it waited', async () => {
      const world = await aWorld();
      const write = await prepare(world);
      const outcome = await behindAnEnding(
        world,
        write,
        async (ending) =>
          await ending
            .updateTable('workspaces')
            .set({ deleted_at: NOW })
            .where('id', '=', world.room.workspaceId)
            .execute(),
      );
      // The scheduler says it on the row, everybody else is answered.
      expect([0, 404]).toContain(outcome as number);
      expect(await messagesIn(world)).toBe(0);
    });
  });

  describe.each([
    { name: 'a person’s', answered: 404 },
    // The scheduler says it on the row, where there is one left.
    { name: 'a scheduled one', answered: 0 },
    { name: 'a scheduled one sent now', answered: 404 },
  ])('$name', ({ name, answered }) => {
    test('is not written for somebody taken out of the workspace while it waited', async () => {
      const world = await aWorld();
      const { workspaceId, members } = world.room;
      const bob = members['bob'];
      const prepare = WRITERS[name];
      if (bob === undefined || prepare === undefined) throw new Error('no bob, or no writer');
      await cloned.db
        .updateTable('workspace_members')
        .set({ role: 'owner' })
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', bob.userId)
        .execute();
      const remover = await requireWorkspaceMembership(cloned.db, bob.userId, workspaceId);
      const write = await prepare(world);
      const outcome = await behindAnEnding(
        world,
        write,
        async (ending) =>
          await removeMember(
            ending,
            clock,
            remover,
            world.alice.userId,
            chatWorkspaceChannels,
            noDepartures,
            PASSWORDS_ONLY,
          ),
      );
      expect(await messagesIn(world)).toBe(0);
      expect(outcome).toBe(answered);
    });
  });

  /** What issue #2757 asks for: as many as this write without a pause while somebody is taken out. */
  const WRITING = 8;

  test('a workspace is had alone at the first try while eight people write without a pause', async () => {
    const world = await aWorld();
    const going = { on: true };
    const writing = Array.from({ length: WRITING }, async () => {
      let written = 0;
      while (going.on) {
        await send(
          { atomically: atomicallyOn(cloned.db), clock: systemClock, bus },
          world.alice.context,
          { id: messageId(systemClock.now()), content: 'And another' },
        );
        written += 1;
      }
      return written;
    });
    try {
      while ((await messagesIn(world)) < WRITING * 2);
      for (let ending = 0; ending < 5; ending += 1)
        await cloned.db.transaction().execute(async (transaction) => {
          await holdWorkspacesAlone(transaction, [world.room.workspaceId]);
        });
    } finally {
      going.on = false;
    }
    for (const written of await Promise.all(writing)) expect(written).toBeGreaterThan(0);
  }, 30_000);
});
