/**
 * The workspace's time zone through the real door (D-375, amended 2026-12-04): who may set it, what is refused, what the
 * memberships say afterwards, and the trail it leaves. What the zone decides is `features/projects/http/events.integration.test.ts`'s.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  withRollback,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import type { MeResponse, ServerFrame } from '@purlay/types';
import { createApp } from './app';
import { testDependencies, NOW } from '../../testing/doubles';
import { fixedClock, type Clock } from '../../platform/clock';
import { NO_LOG, userTopic } from '../../platform/events';
import { inProcessBackplane } from '../../realtime/bus';
import { aSignedInUser, type SignedInUser } from '../../testing/signed-in';
import { aUniqueSlug } from '../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const clock = fixedClock(NOW);

interface World {
  readonly owner: SignedInUser;
  readonly member: SignedInUser;
  readonly workspaceId: string;
  readonly frames: readonly ServerFrame[];
  readonly call: (
    method: string,
    path: string,
    as: SignedInUser,
    body?: unknown,
  ) => Promise<Response>;
}

const aWorld = async (db: Executor, worldClock: Clock = clock): Promise<World> => {
  const backplane = inProcessBackplane();
  const app = createApp(testDependencies({ database: db, clock: worldClock, backplane }));
  const call = async (
    method: string,
    path: string,
    as: SignedInUser,
    body?: unknown,
  ): Promise<Response> =>
    await app.handle(
      new Request(`https://purlay.test${path}`, {
        method,
        headers: {
          cookie: as.cookie,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
  const owner = await aSignedInUser(db, worldClock, 'tz-owner');
  const member = await aSignedInUser(db, worldClock, 'tz-member');
  const slug = aUniqueSlug('tz');
  const workspace = await call('POST', '/api/workspaces', owner, { name: slug, slug });
  const workspaceId = ((await workspace.json()) as { id: string }).id;
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: member.userId, role: 'member', joined_at: NOW })
    .execute();
  const frames: ServerFrame[] = [];
  const listener = backplane.node((_socket, frame) => {
    frames.push(frame);
  }, NO_LOG);
  listener.subscribe(userTopic(member.userId), 'time-zone-listener');
  return { owner, member, workspaceId, frames, call };
};

const pathOf = (workspaceId: string): string => `/api/workspaces/${workspaceId}/time-zone`;

describe('integration: the workspace time zone over HTTP', () => {
  test('only an owner or admin sets it, spelled as the runtime spells it; members read it and hear of each change once', async () => {
    await withRollback(async (db) => {
      const { owner, member, workspaceId, frames, call } = await aWorld(db);
      const outsider = await aSignedInUser(db, clock, 'tz-outsider');
      const path = pathOf(workspaceId);
      const settingFor = async (user: SignedInUser): Promise<string | null | undefined> => {
        const me = (await (await call('GET', '/api/me', user)).json()) as MeResponse;
        return me.memberships.find((each) => each.workspace.id === workspaceId)?.timeZone;
      };
      expect(await settingFor(member)).toBeNull();

      expect((await call('PUT', path, outsider, { timeZone: 'UTC' })).status).toBe(404);
      expect((await call('PUT', path, member, { timeZone: 'UTC' })).status).toBe(403);
      expect((await call('PUT', path, owner, { timeZone: 3 })).status).toBe(400);
      expect((await call('PUT', path, owner, { timeZone: 'UTC', other: 1 })).status).toBe(400);
      expect((await call('PUT', path, owner, {})).status).toBe(400);
      for (const zone of ['Mars/Base', '+03:00', ' ']) {
        const refused = await call('PUT', path, owner, { timeZone: zone });
        expect(refused.status).toBe(400);
        expect(await refused.json()).toMatchObject({
          error: {
            code: 'VALIDATION_FAILED',
            details: { fields: { timeZone: 'is not a known time zone' } },
          },
        });
      }
      expect(await settingFor(member)).toBeNull();

      const set = async (
        user: SignedInUser,
        timeZone: string | null,
        saved: string | null,
      ): Promise<void> => {
        const response = await call('PUT', path, user, { timeZone });
        expect(response.status).toBe(200);
        // The zone the days are now read in comes with the answer: the setting, else UTC.
        expect(await response.json()).toEqual({
          timeZone: saved,
          effectiveTimeZone: saved ?? 'UTC',
        });
      };
      await set(owner, 'europe/istanbul', 'Europe/Istanbul');
      await set(owner, 'Europe/Istanbul', 'Europe/Istanbul');
      expect(await settingFor(member)).toBe('Europe/Istanbul');
      expect(frames.filter((frame) => frame.event === 'WORKSPACE_UPDATED')).toHaveLength(1);

      await db
        .updateTable('workspace_members')
        .set({ role: 'admin' })
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', member.userId)
        .execute();
      await set(member, null, null);
      expect(await settingFor(owner)).toBeNull();
      expect(frames.filter((frame) => frame.event === 'WORKSPACE_UPDATED')).toHaveLength(2);

      const trail = await db
        .selectFrom('audit_log')
        .select(['actor_user_id', 'metadata', 'target_id'])
        .where('workspace_id', '=', workspaceId)
        .where('action', '=', 'workspace.time_zone_changed')
        .execute();
      // The clock is fixed, so the two are told apart by who and what, not by when.
      expect(trail).toHaveLength(2);
      expect(trail).toContainEqual({
        actor_user_id: owner.userId,
        metadata: { to: 'Europe/Istanbul' },
        target_id: workspaceId,
      });
      expect(trail).toContainEqual({
        actor_user_id: member.userId,
        metadata: { from: 'Europe/Istanbul' },
        target_id: workspaceId,
      });
    });
  });

  test('the session carries the one zone the days are read in: the setting, else UTC, never a person’s own (r5 O1)', async () => {
    await withRollback(async (db) => {
      const { owner, member, workspaceId, call } = await aWorld(db);
      // Two people in two zones of their own read one workspace's days in one zone.
      for (const [user, zone] of [
        [owner, 'Pacific/Honolulu'],
        [member, 'America/Los_Angeles'],
      ] as const)
        await db
          .updateTable('users')
          .set({ time_zone: zone })
          .where('id', '=', user.userId)
          .execute();
      const effectiveFor = async (user: SignedInUser): Promise<string | undefined> => {
        const me = (await (await call('GET', '/api/me', user)).json()) as MeResponse;
        return me.memberships.find((each) => each.workspace.id === workspaceId)?.effectiveTimeZone;
      };
      expect([await effectiveFor(owner), await effectiveFor(member)]).toEqual(['UTC', 'UTC']);
      expect(
        (await call('PUT', pathOf(workspaceId), owner, { timeZone: 'Asia/Tokyo' })).status,
      ).toBe(200);
      expect([await effectiveFor(owner), await effectiveFor(member)]).toEqual([
        'Asia/Tokyo',
        'Asia/Tokyo',
      ]);
    });
  });

  test('a new workspace keeps its creator’s zone as its own setting, the profile’s first, else the one the creator’s client sends; later profile changes move nothing', async () => {
    await withRollback(async (db) => {
      const { owner, call } = await aWorld(db);
      const settingOf = async (workspaceId: string): Promise<string | null> =>
        (
          await db
            .selectFrom('workspaces')
            .select('time_zone')
            .where('id', '=', workspaceId)
            .executeTakeFirstOrThrow()
        ).time_zone;
      const made = async (body: Record<string, unknown>): Promise<Response> => {
        const slug = aUniqueSlug('tzn');
        return await call('POST', '/api/workspaces', owner, { name: slug, slug, ...body });
      };
      // No profile zone: the client's, as the runtime spells it.
      const sent = await made({ timeZone: 'europe/istanbul' });
      expect(sent.status).toBe(201);
      const sentId = ((await sent.json()) as { id: string }).id;
      expect(await settingOf(sentId)).toBe('Europe/Istanbul');
      // Neither: none, read in UTC.
      const none = await made({});
      expect(await settingOf(((await none.json()) as { id: string }).id)).toBeNull();
      // A zone that is not one is refused, and nothing is made.
      const refused = await made({ timeZone: 'Mars/Base' });
      expect(refused.status).toBe(400);
      expect(await refused.json()).toMatchObject({
        error: {
          code: 'VALIDATION_FAILED',
          details: { fields: { timeZone: 'is not a known time zone' } },
        },
      });
      // A profile zone wins over the client's.
      await db
        .updateTable('users')
        .set({ time_zone: 'Asia/Tokyo' })
        .where('id', '=', owner.userId)
        .execute();
      const profiled = await made({ timeZone: 'Europe/Istanbul' });
      const profiledId = ((await profiled.json()) as { id: string }).id;
      expect(await settingOf(profiledId)).toBe('Asia/Tokyo');
      // Captured, not read live: the creator's later profile change moves no workspace's days.
      await db
        .updateTable('users')
        .set({ time_zone: 'America/New_York' })
        .where('id', '=', owner.userId)
        .execute();
      expect([await settingOf(sentId), await settingOf(profiledId)]).toEqual([
        'Europe/Istanbul',
        'Asia/Tokyo',
      ]);
    });
  });

  test('a guest cannot set it', async () => {
    await withRollback(async (db) => {
      const { workspaceId, member, call } = await aWorld(db);
      await db
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: NOW, guest_modules: ['projects'] })
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', member.userId)
        .execute();
      const refused = await call('PUT', pathOf(workspaceId), member, { timeZone: 'UTC' });
      expect(refused.status).toBe(403);
      const row = await db
        .selectFrom('workspaces')
        .select('time_zone')
        .where('id', '=', workspaceId)
        .executeTakeFirstOrThrow();
      expect(row.time_zone).toBeNull();
    });
  });

  describe('with real request transactions', () => {
    let cloned: ClonedDatabase;
    beforeAll(async () => {
      cloned = await cloneIntegrationDatabase();
    }, CLONE_HOOK_MS);
    afterAll(async () => {
      await cloned.drop();
    }, DROP_HOOK_MS);

    test('two admins setting it at once take turns: the trail chains each change to the zone it replaced', async () => {
      // A clock a millisecond on at each reading, so the trail's ids are in the order the changes were made.
      let readings = 0;
      const ticking: Clock = { now: () => new Date(NOW.getTime() + (readings += 1)) };
      const { owner, member, workspaceId, call } = await aWorld(cloned.db, ticking);
      await cloned.db
        .updateTable('workspace_members')
        .set({ role: 'admin' })
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', member.userId)
        .execute();
      const zones = ['Europe/Istanbul', 'Asia/Tokyo', 'America/New_York', 'Pacific/Auckland'];
      // Waiting behind the holder, or behind the other change that waits for it: a row's waiters queue.
      const waiting = async (): Promise<number> =>
        Number(
          (
            await sql<{ waiting: string }>`
              select count(*) as waiting from pg_stat_activity
               where datname = current_database() and cardinality(pg_blocking_pids(pid)) > 0
            `.execute(cloned.db)
          ).rows[0]?.waiting ?? 0,
        );
      for (let round = 0; round < 4; round += 1) {
        const [first, second] = [zones[round % 4], zones[(round + 1) % 4]];
        // Another transaction holds the workspace's row while both changes arrive, so they are in flight together.
        const { inFlight } = await cloned.db.transaction().execute(async (holding) => {
          await holding
            .selectFrom('workspaces')
            .select('id')
            .where('id', '=', workspaceId)
            .forUpdate()
            .execute();
          const inFlight = Promise.all([
            call('PUT', pathOf(workspaceId), owner, { timeZone: first }),
            call('PUT', pathOf(workspaceId), member, { timeZone: second }),
          ]);
          const deadline = Date.now() + 5_000;
          while ((await waiting()) < 2 && Date.now() < deadline) await Bun.sleep(5);
          // Handed out in a box: returned bare, the transaction would wait for the changes that wait for it.
          return { inFlight };
        });
        const answers = await inFlight;
        expect(answers.map((answer) => answer.status)).toEqual([200, 200]);
      }
      const trail = await cloned.db
        .selectFrom('audit_log')
        .select(['id', 'metadata'])
        .where('workspace_id', '=', workspaceId)
        .where('action', '=', 'workspace.time_zone_changed')
        .orderBy('id')
        .execute();
      const changes = trail.map((entry) => entry.metadata as { from?: string; to?: string });
      expect(changes.length).toBeGreaterThan(0);
      // No change was lost between two writers: each starts from where the one before it ended.
      for (let index = 1; index < changes.length; index += 1)
        expect(changes[index]?.from).toBe(changes[index - 1]?.to);
      const saved = await cloned.db
        .selectFrom('workspaces')
        .select('time_zone')
        .where('id', '=', workspaceId)
        .executeTakeFirstOrThrow();
      expect(saved.time_zone).toBe(changes.at(-1)?.to ?? null);
    }, 30_000);
  });
});
