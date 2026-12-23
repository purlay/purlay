/** Who may be pushed to where a workspace enforces an access policy: only a session it has admitted, asked again at the handoff. @needs-modules chat */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import { messageId } from '@purlay/types';
import { requireChannelById } from '../../features/chat/channels/guard';
import { send } from '../../features/chat/messages/messages';
import { chatPushNotices } from '../../features/chat/notifications/push-notices';
import { nobodyActive } from '../../platform/attention';
import { credentialCipher } from '../../platform/crypto';
import { withinDeferredSource } from '../../platform/deferred-source';
import { NO_LOG } from '../../platform/events';
import { requireWorkspaceSecurityMembership } from '../../platform/tenancy';
import { atomicallyOn } from '../../platform/transactions';
import { activityIn, endAccessToA, governedWorkspaces } from '../../testing/governed-workspaces';
import { PUSH_QUIET_BUS } from '../../testing/pending-push';
import { enableTestPush, TEST_PUSH_POLICY } from '../../testing/push-config';
import { aBrowser, KEYS } from '../../testing/push-service';
import { aSession } from '../../testing/signed-in';
import { recordPrimaryAuthentication } from '../auth/authentication-evidence';
import { workspaceAccessStatus } from '../workspaces/security/access';
import { createDelivery } from './delivery';
import { devicesFor } from './devices';
import { noNoticeWords } from './notices';
import { claimPush } from './queue';
import { subscribe } from './subscriptions';
import { eligiblePushSources } from './workspace-access';

afterAll(closeIntegrationDatabase);

describe('integration: a push where a workspace enforces an access policy', () => {
  test('push cohorts use the exact native source, deny unknown/missing lifetimes and never adopt or touch A/B proof', async () => {
    await withRollback(async (db) => {
      const f = await governedWorkspaces(db);
      const legacy = await aSession(db, f.clock, f.userId);
      const epochs = new Map([
        [f.a.workspaceId, '1'],
        [f.b.workspaceId, '1'],
      ]);
      const candidates = [f.source.sessionId, legacy.sessionId, crypto.randomUUID()].flatMap(
        (sessionId) =>
          [f.a.workspaceId, f.b.workspaceId].map((workspaceId) => ({ workspaceId, sessionId })),
      );
      const before = await activityIn(f);
      expect([...(await eligiblePushSources(f.dependencies, epochs, candidates))].sort()).toEqual(
        [
          `${f.a.workspaceId}:${f.source.sessionId}`,
          `${f.b.workspaceId}:${f.source.sessionId}`,
        ].sort(),
      );
      expect(
        (await eligiblePushSources({ database: db, clock: f.clock }, epochs, candidates)).size,
      ).toBe(0);
      await endAccessToA(f);
      expect([...(await eligiblePushSources(f.dependencies, epochs, candidates))]).toEqual([
        `${f.b.workspaceId}:${f.source.sessionId}`,
      ]);
      expect(await activityIn(f)).toEqual(before);
      expect(
        await db
          .selectFrom('workspace_session_assurances')
          .select('session_id')
          .where('session_id', '=', legacy.sessionId)
          .execute(),
      ).toEqual([]);
    });
  });

  test.each([false, true])(
    'a prepared encrypted push uses the actual recipient source, including final handoff revoked=%s',
    async (revoked) => {
      await withRollback(async (db) => {
        const f = await governedWorkspaces(db);
        const writer = f.a.members['writer'];
        const reader = f.a.members['source'];
        if (writer === undefined || reader === undefined) throw new Error('Missing push people');
        const writerSession = await aSession(db, f.clock, writer.userId);
        await recordPrimaryAuthentication(db, writerSession.sessionId, writer.userId, {
          method: 'password',
          authenticatedAt: f.clock.now(),
        });
        await workspaceAccessStatus(
          {
            ...f.dependencies,
            lifetime: f.dependencies.sessionLifetime,
            cipher: credentialCipher(Buffer.alloc(32, 7).toString('base64')),
          },
          {
            context: await requireWorkspaceSecurityMembership(db, writer.userId, f.a.workspaceId),
            sessionId: writerSession.sessionId,
          },
        );
        await enableTestPush(db, f.clock);
        const browser = await aBrowser();
        await subscribe(
          db,
          f.clock,
          { userId: f.userId, sessionId: f.source.sessionId },
          {
            endpoint: `https://push.example.com/${f.source.sessionId}`,
            keys: { p256dh: browser.p256dh, auth: browser.auth },
            locale: 'en',
          },
          KEYS.publicKey,
        );
        const message = await withinDeferredSource(
          f.dependencies,
          { userId: writer.userId, sessionId: writerSession.sessionId },
          async () =>
            await send(
              {
                atomically: atomicallyOn(db),
                clock: f.clock,
                bus: PUSH_QUIET_BUS,
              },
              await requireChannelById(db, writer.userId, f.a.channelId),
              {
                id: messageId(f.clock.now()),
                content: `@${reader.username} actual queued message`,
              },
            ),
        );
        const dependencies = {
          ...f.dependencies,
          log: NO_LOG,
          keys: KEYS,
          attention: nobodyActive,
          notices: chatPushNotices,
          noticeWords: noNoticeWords,
          ...TEST_PUSH_POLICY,
        };
        const devices = await devicesFor(dependencies, message.id, [f.userId]);
        expect(devices).toHaveLength(1);
        const claim = await claimPush(dependencies);
        const device = devices[0];
        if (claim === undefined || device?.provider !== 'web')
          throw new Error('Missing actual durable push');
        expect(claim.sessionId).toBe(f.source.sessionId);
        let keysRead = 0;
        let posts = 0;
        const before = await activityIn(f);
        const deliver = await createDelivery(
          {
            ...dependencies,
            keys: async () => {
              keysRead += 1;
              if (keysRead === 2 && revoked) await endAccessToA(f);
              return KEYS;
            },
            post: async (_url, _headers, body) => {
              posts += 1;
              expect(await browser.read(body)).toMatchObject(device.payload);
              return { kind: 'answered' as const, status: 201 };
            },
          },
          { failed: () => undefined },
        );
        expect(await deliver(device, claim)).toEqual(
          revoked ? { kind: 'canceled' } : { kind: 'delivered', status: 201 },
        );
        expect(keysRead).toBe(2);
        expect(posts).toBe(revoked ? 0 : 1);
        expect(await activityIn(f)).toEqual(before);
        expect(
          await db
            .selectFrom('push_deliveries')
            .select('attempts')
            .where('intent_id', '=', claim.intentId)
            .executeTakeFirst(),
        ).toEqual({ attempts: 1 });
      });
    },
  );
});
