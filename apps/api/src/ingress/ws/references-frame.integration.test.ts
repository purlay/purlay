/**
 * A message sent over the socket that refers to a work item (D-391): the router hands chat's handler the ports of chat, as its
 * routes are handed them, so the socket's send asks projects the same question as the HTTP send, and is refused the same way
 * where it has no port.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import { itemReferenceMarkdown } from '@purlay/markdown';
import { messageId, type ServerFrame } from '@purlay/types';
import { chatFrameHandlers } from '../../features/chat/frames';
import { NO_SESSION_LIFETIME } from '../../modules/auth/session-lifetime';
import { nobodyActive } from '../../platform/attention';
import { fixedClock } from '../../platform/clock';
import { createLogger } from '../../platform/logging';
import type { PortsFor } from '../../platform/ports/module-ports';
import { atomicallyOn } from '../../platform/transactions';
import { anItem, projectsPorts } from '../../testing/item-references';
import { aRoom } from '../../testing/rooms';
import { aSession } from '../../testing/signed-in';
import { inProcessEventBus } from '../../realtime/bus';
import { inMemoryPresenceRegistry } from '../../realtime/presence';
import { inProcessRateLimiter, SOCKET_FRAME_BUDGET } from '../../realtime/rate-limiter';
import { routeFrame } from '../../realtime/router';

afterAll(closeIntegrationDatabase);

const NOW = new Date('2026-12-10T12:00:00.000Z');
const clock = fixedClock(NOW);

const routeAs = async (
  db: Executor,
  identity: { readonly userId: string; readonly sessionId: string },
  raw: unknown,
  portsFor?: PortsFor,
): Promise<readonly ServerFrame[]> =>
  await routeFrame(
    {
      database: db,
      clock,
      bus: inProcessEventBus(() => undefined, createLogger({ level: 'silent' })),
      presence: inMemoryPresenceRegistry(clock),
      attention: nobodyActive,
      online: { active: () => undefined },
      sessionLifetime: () => NO_SESSION_LIFETIME,
      limiter: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      userWrites: inProcessRateLimiter(clock, SOCKET_FRAME_BUDGET),
      frameHandlers: chatFrameHandlers,
      moduleOfFrame: (op) => (op === 'MESSAGE_SEND' ? 'chat' : undefined),
      ...(portsFor === undefined ? {} : { portsFor }),
      log: createLogger({ level: 'silent' }),
      socket: { hold: () => undefined, isOpen: () => true, drop: () => undefined },
      atomically: atomicallyOn(db),
    },
    { socketId: 's1', expiresAt: NOW, ...identity },
    raw,
  );

describe('integration: a socket send that refers to a work item', () => {
  test('is asked of projects through chat’s ports and indexed; without ports it is refused on its words', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['ana']);
      const ana = room.members['ana'];
      if (ana === undefined) throw new Error('no ana');
      const { sessionId } = await aSession(db, clock, ana.userId);
      const item = await anItem(db, room.workspaceId, NOW);
      const frame = (id: string): unknown => ({
        id,
        op: 'MESSAGE_SEND',
        payload: { channelId: room.channelId, content: itemReferenceMarkdown(item, 'WEB-1') },
      });
      const sent = messageId(NOW);
      const answered = await routeAs(
        db,
        { userId: ana.userId, sessionId },
        frame(sent),
        (_module, database) => projectsPorts(database),
      );
      expect(answered).toEqual([
        { event: 'ACK', data: { id: sent }, ts: NOW.getTime(), refId: sent },
      ]);
      expect(
        await db
          .selectFrom('message_record_references')
          .select('record_id')
          .where('message_id', '=', sent)
          .execute(),
      ).toEqual([{ record_id: item }]);
      const refused = messageId(NOW);
      const without = await routeAs(db, { userId: ana.userId, sessionId }, frame(refused));
      expect(without).toMatchObject([
        { event: 'ERROR', data: { code: 'VALIDATION_FAILED' }, refId: refused },
      ]);
    });
  });
});
