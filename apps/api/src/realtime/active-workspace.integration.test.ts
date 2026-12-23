/** `ACTIVE` where workspaces enforce an access policy: it is a use of the one it names, and of no other. */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback } from '@purlay/db';
import type { ServerFrame } from '@purlay/types';
import { nobodyActive } from '../platform/attention';
import { NO_LOG } from '../platform/events';
import { atomicallyOn } from '../platform/transactions';
import { activityIn, endAccessToA, governedWorkspaces } from '../testing/governed-workspaces';
import { PUSH_QUIET_BUS } from '../testing/pending-push';
import { inMemoryPresenceRegistry } from './presence';
import { inProcessRateLimiter, SOCKET_FRAME_BUDGET } from './rate-limiter';
import { routeFrame } from './router';

afterAll(closeIntegrationDatabase);

describe('integration: ACTIVE in a workspace with an access policy', () => {
  test('ACTIVE refreshes only allowed A; denied A cannot refresh B or its own terminal proof', async () => {
    await withRollback(async (db) => {
      const f = await governedWorkspaces(db);
      const before = await activityIn(f);
      f.clock.advance(61_000);
      const active = async (workspaceId: string): Promise<readonly ServerFrame[]> =>
        await f.inSource(
          async () =>
            await routeFrame(
              {
                ...f.dependencies,
                atomically: atomicallyOn(db),
                bus: PUSH_QUIET_BUS,
                log: NO_LOG,
                limiter: inProcessRateLimiter(f.clock, SOCKET_FRAME_BUDGET),
                userWrites: inProcessRateLimiter(f.clock, SOCKET_FRAME_BUDGET),
                presence: inMemoryPresenceRegistry(f.clock),
                attention: nobodyActive,
                online: { active: () => undefined },
                socket: { hold: () => undefined, isOpen: () => true, drop: () => undefined },
              },
              {
                socketId: 's',
                userId: f.userId,
                sessionId: f.source.sessionId,
                expiresAt: new Date(f.clock.now().getTime() + 86_400_000),
              },
              { id: crypto.randomUUID(), op: 'ACTIVE', payload: { workspaceId } },
            ),
        );
      expect(await active(f.a.workspaceId)).toEqual([]);
      const after = await activityIn(f);
      expect(after.find((row) => row.workspace_id === f.a.workspaceId)?.last_used_at).toEqual(
        f.clock.now(),
      );
      expect(after.find((row) => row.workspace_id === f.b.workspaceId)).toEqual(
        before.find((row) => row.workspace_id === f.b.workspaceId),
      );
      await endAccessToA(f);
      f.clock.advance(61_000);
      expect(await active(f.a.workspaceId)).toMatchObject([
        {
          event: 'ERROR',
          workspaceId: f.a.workspaceId,
          data: { code: 'WORKSPACE_ACCESS_REQUIRED' },
        },
      ]);
      expect(await activityIn(f)).toEqual(after);
    });
  });
});
