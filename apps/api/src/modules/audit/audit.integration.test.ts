/**
 * The audit trail (D-26, I-9, #69): every administrative action writes exactly one row, in the
 * transaction that does it — so a refused or rolled-back action writes none — and the row says who
 * did what to whom, never anything that was said.
 */
import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, isTransaction, withRollback, type Executor } from '@purlay/db';
import { fixedClock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { aRoom, type Room } from '../../testing/rooms';
import { createChannel } from '../../features/chat/channels/channels';
import { acceptInvitation, createInvitation } from '../workspaces/invitations';
import { changeRole, removeMember } from '../workspaces/members';
import { composition } from '../../composition';
import { auditAccess } from '../../platform/module-kit/audit-access';
import { CORE_PERMISSIONS, permissionTable } from '../../platform/module-kit/permissions';
import { requireLiveSession } from '../auth/sessions';
import {
  auditTrail as trailAs,
  recordAudit,
  recordAudits,
  targetsRecordedAt,
  type AuditEntry,
} from './audit';
import { aSession } from '../../testing/signed-in';
import { withinRequest } from '../../platform/logging';
import { chatWorkspaceChannels } from '../../features/chat/channels/workspace-channels';
import { noDepartures } from '../../testing/departures';
import { PASSWORDS_ONLY } from '../../testing/passwords-only';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const NOW = new Date('2026-09-09T12:00:00.000Z');
const clock = fixedClock(NOW);

const idOf = (room: Room, name: string): string => {
  const found = room.members[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found.userId;
};

interface TrailRow {
  readonly actor_user_id: string | null;
  readonly action: string;
  readonly target_type: string;
  readonly target_id: string | null;
  readonly metadata: unknown;
  readonly created_at: Date;
}

const trail = async (db: Executor, room: Room): Promise<TrailRow[]> =>
  await db
    .selectFrom('audit_log')
    .select(['actor_user_id', 'action', 'target_type', 'target_id', 'metadata', 'created_at'])
    .where('workspace_id', '=', room.workspaceId)
    .orderBy('id')
    .execute();

const auditTrail = async (
  ...[executor, context, query]: [
    Executor,
    Parameters<typeof trailAs>[1],
    Parameters<typeof trailAs>[2],
  ]
): ReturnType<typeof trailAs> => await trailAs(executor, context, query, composition.auditAccess);

describe('integration: the audit trail', () => {
  test('a role change: who, whom, from and to — once; the same role again records nothing', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['alice', 'bob']);
      const alice = await requireWorkspaceMembership(db, idOf(room, 'alice'), room.workspaceId);
      await changeRole(db, clock, alice, idOf(room, 'bob'), 'admin', PASSWORDS_ONLY);
      await changeRole(db, clock, alice, idOf(room, 'bob'), 'admin', PASSWORDS_ONLY);
      expect(await trail(db, room)).toEqual([
        {
          actor_user_id: idOf(room, 'alice'),
          action: 'member.role_changed',
          target_type: 'user',
          target_id: idOf(room, 'bob'),
          metadata: { from: 'member', to: 'admin' },
          created_at: NOW,
        },
      ]);
    });
  });

  test('a removal is recorded; one refused records nothing', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['alice', 'bob']);
      const alice = await requireWorkspaceMembership(db, idOf(room, 'alice'), room.workspaceId);
      await removeMember(
        db,
        clock,
        alice,
        idOf(room, 'alice'),
        chatWorkspaceChannels,
        noDepartures,
        PASSWORDS_ONLY,
      ).catch((error: unknown) => {
        if (!(error instanceof AppError)) throw error;
      });
      expect(await trail(db, room)).toEqual([]);
      await removeMember(
        db,
        clock,
        alice,
        idOf(room, 'bob'),
        chatWorkspaceChannels,
        noDepartures,
        PASSWORDS_ONLY,
      );
      expect((await trail(db, room)).map((row) => [row.action, row.target_id])).toEqual([
        ['member.removed', idOf(room, 'bob')],
      ]);
    });
  });

  test('a channel created, and somebody joining by the open door, are recorded', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['alice']);
      const alice = await requireWorkspaceMembership(db, idOf(room, 'alice'), room.workspaceId);
      // Inside the test's own transaction, as a route runs it inside its own.
      if (!isTransaction(db)) throw new Error('withRollback gives a transaction');
      const channel = await createChannel(db, clock, alice, { name: 'audited', type: 'public' });
      const newcomer = (
        await db
          .insertInto('users')
          .values({ email: 'new@example.test', username: 'newcomer69', display_name: 'New' })
          .returning('id')
          .executeTakeFirstOrThrow()
      ).id;
      // Moments apart: the trail's order is its ids', which are their instants'.
      const { invitation, token } = await createInvitation(
        db,
        fixedClock(new Date(NOW.getTime() + 500)),
        alice,
      );
      const later = fixedClock(new Date(NOW.getTime() + 1_000));
      await acceptInvitation(db, later, newcomer, token);
      await acceptInvitation(db, later, newcomer, token);
      expect(
        (await trail(db, room)).map((row) => [row.action, row.actor_user_id, row.target_id]),
      ).toEqual([
        ['channel.created', idOf(room, 'alice'), channel.id],
        ['invitation.created', idOf(room, 'alice'), invitation.id],
        ['member.joined', newcomer, newcomer],
      ]);
    });
  });
});

describe('integration: reading the trail', () => {
  test('is an owner’s and an admin’s, newest first, a page at a time; a member is refused', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['alice', 'bob', 'carol']);
      const alice = await requireWorkspaceMembership(db, idOf(room, 'alice'), room.workspaceId);
      for (let step = 0; step < 3; step += 1) {
        const at = fixedClock(new Date(NOW.getTime() + step * 1_000));
        await changeRole(
          db,
          at,
          alice,
          idOf(room, 'bob'),
          step % 2 === 0 ? 'admin' : 'member',
          PASSWORDS_ONLY,
        );
      }
      const other = await aRoom(db, ['dave', 'erin']);
      const dave = await requireWorkspaceMembership(db, idOf(other, 'dave'), other.workspaceId);
      await changeRole(db, clock, dave, idOf(other, 'erin'), 'admin', PASSWORDS_ONLY);

      const first = await auditTrail(db, alice, { limit: 2 });
      expect(first.data.map((entry) => entry.metadata)).toEqual([
        { from: 'member', to: 'admin' },
        { from: 'admin', to: 'member' },
      ]);
      expect(first.data[0]).toMatchObject({
        actor: { id: idOf(room, 'alice') },
        action: 'member.role_changed',
        targetType: 'user',
        targetId: idOf(room, 'bob'),
        createdAt: new Date(NOW.getTime() + 2_000).toISOString(),
      });
      const rest = await auditTrail(db, alice, { before: first.nextCursor ?? '', limit: 2 });
      expect(rest.data.map((entry) => entry.metadata)).toEqual([{ from: 'member', to: 'admin' }]);
      expect(rest.nextCursor).toBeNull();

      // bob is an admin again after the last step: he reads it; carol, a member, does not.
      const bob = await requireWorkspaceMembership(db, idOf(room, 'bob'), room.workspaceId);
      expect((await auditTrail(db, bob, {})).data).toHaveLength(3);
      const carol = await requireWorkspaceMembership(db, idOf(room, 'carol'), room.workspaceId);
      let refused = '';
      await auditTrail(db, carol, {}).catch((error: unknown) => {
        if (error instanceof AppError) refused = error.body.code;
      });
      expect(refused).toBe('FORBIDDEN');
    });
  });
});

describe('integration: the rows a role is not shown', () => {
  /** Chat's actions are read, in this build of the trail, only by an owner: the permission is a module's own. */
  const ownersReadChat = {
    ...composition.auditAccess,
    ...auditAccess(
      permissionTable([...CORE_PERMISSIONS, { name: 'chat.audit', minimumRole: 'owner' }]),
      [{ read: 'chat.audit', actions: ['channel.created'] }],
    ),
  };

  test('are in no page, whichever filter asks for them, for the role that cannot read them', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['alice', 'bob']);
      const alice = await requireWorkspaceMembership(db, idOf(room, 'alice'), room.workspaceId);
      if (!isTransaction(db)) throw new Error('withRollback gives a transaction');
      await createChannel(db, clock, alice, { name: 'hidden', type: 'public' });
      await changeRole(db, clock, alice, idOf(room, 'bob'), 'admin', PASSWORDS_ONLY);
      const bob = await requireWorkspaceMembership(db, idOf(room, 'bob'), room.workspaceId);
      const actions = async (
        who: typeof alice,
        query: Parameters<typeof trailAs>[2],
      ): Promise<string[]> =>
        (await trailAs(db, who, query, ownersReadChat)).data.map((entry) => entry.action);

      expect((await actions(alice, {})).sort()).toEqual(['channel.created', 'member.role_changed']);
      expect(await actions(bob, {})).toEqual(['member.role_changed']);
      expect(await actions(bob, { action: 'channel.created' })).toEqual([]);
    });
  });
});

describe('integration: entries of one moment, written together', () => {
  test('past a statement’s thousand rows every one is written, each with its own id and target', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['solo']);
      const targets = Array.from({ length: 1001 }, () => crypto.randomUUID());
      await recordAudits(
        db,
        fixedClock(NOW),
        targets.map((targetId) => ({
          workspaceId: room.workspaceId,
          actorUserId: null,
          action: 'work_item.assigned',
          targetType: 'work_item',
          targetId,
          metadata: { from: idOf(room, 'solo'), to: '' },
        })),
      );
      const rows = await db
        .selectFrom('audit_log')
        .select(['id', 'target_id', 'created_at'])
        .where('workspace_id', '=', room.workspaceId)
        .where('action', '=', 'work_item.assigned')
        .execute();
      expect(new Set(rows.map((row) => row.id)).size).toBe(1001);
      expect(rows.map((row) => row.target_id).toSorted()).toEqual(targets.toSorted());
      expect(new Set(rows.map((row) => new Date(row.created_at).getTime()))).toEqual(
        new Set([NOW.getTime()]),
      );
    });
  });
});

describe('integration: a row with no request behind it', () => {
  test('names no session: a job, or a script, acted as nobody signed in (D-116)', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['solo']);
      await recordAudit(db, fixedClock(NOW), {
        workspaceId: room.workspaceId,
        actorUserId: null,
        action: 'member.removed',
        targetType: 'user',
        targetId: idOf(room, 'solo'),
      });
      const [row] = await db
        .selectFrom('audit_log')
        .select('session_id')
        .where('workspace_id', '=', room.workspaceId)
        .execute();
      expect(row?.session_id).toBeNull();
    });
  });

  test('a row a request wrote names its session, and loses it when the session is swept', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['acted']);
      const { sessionId } = await aSession(db, fixedClock(NOW), idOf(room, 'acted'), 1);
      await withinRequest({ requestId: 'r', startedAt: 0, sessionId }, async () => {
        await requireLiveSession(db, fixedClock(NOW), sessionId);
        await recordAudit(db, fixedClock(NOW), {
          workspaceId: room.workspaceId,
          actorUserId: idOf(room, 'acted'),
          action: 'member.removed',
          targetType: 'user',
          targetId: idOf(room, 'acted'),
        });
      });
      const sessionOf = async (): Promise<string | null | undefined> =>
        (
          await db
            .selectFrom('audit_log')
            .select('session_id')
            .where('workspace_id', '=', room.workspaceId)
            .executeTakeFirst()
        )?.session_id;
      expect(await sessionOf()).toBe(sessionId);
      // The sweep deletes a dead session (D-87); the trail keeps the row and lets the link go.
      await db.deleteFrom('sessions').where('id', '=', sessionId).execute();
      expect(await sessionOf()).toBeNull();
    });
  });
});

describe('integration: what one instant recorded', () => {
  test('is what one person’s hand made then, of one action and with that metadata, and nothing beside it', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['alice', 'bob']);
      const other = await aRoom(db, ['carol']);
      const use = randomUUID();
      const asked: Omit<AuditEntry, 'targetType' | 'targetId'> = {
        workspaceId: room.workspaceId,
        actorUserId: idOf(room, 'alice'),
        action: 'work_item.created',
        metadata: { use },
      };
      const wrote = async (at: Date, over: Partial<AuditEntry> = {}): Promise<string> => {
        const targetId = randomUUID();
        await recordAudit(db, fixedClock(at), {
          ...asked,
          targetType: 'work_item',
          targetId,
          ...over,
        });
        return targetId;
      };
      const first = await wrote(NOW, { metadata: { use, number: '1' } });
      const second = await wrote(NOW);
      // A row whose target was erased says nothing to find.
      const erased = await wrote(NOW);
      await db
        .updateTable('audit_log')
        .set({ target_id: null })
        .where('target_id', '=', erased)
        .execute();
      await wrote(NOW, { actorUserId: idOf(room, 'bob') });
      await wrote(NOW, { actorUserId: null });
      await wrote(NOW, { workspaceId: other.workspaceId });
      await wrote(NOW, { action: 'work_item.deleted' });
      await wrote(NOW, { metadata: { use: randomUUID() } });
      await wrote(NOW, { metadata: {} });
      await wrote(new Date(NOW.getTime() - 1));
      await wrote(new Date(NOW.getTime() + 1));
      expect((await targetsRecordedAt(db, NOW, asked)).toSorted()).toEqual(
        [first, second].toSorted(),
      );
    });
  });

  test('without metadata is all that hand made then, and by nobody’s hand its own', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['alice']);
      const byNobody = randomUUID();
      const byAlice = randomUUID();
      const entry = {
        workspaceId: room.workspaceId,
        action: 'work_item.created',
        targetType: 'work_item',
      } as const;
      await recordAudit(db, clock, { ...entry, actorUserId: null, targetId: byNobody });
      await recordAudit(db, clock, {
        ...entry,
        actorUserId: idOf(room, 'alice'),
        targetId: byAlice,
        metadata: { number: '4' },
      });
      const { workspaceId, action } = entry;
      expect(await targetsRecordedAt(db, NOW, { workspaceId, action, actorUserId: null })).toEqual([
        byNobody,
      ]);
      expect(
        await targetsRecordedAt(db, NOW, {
          workspaceId,
          action,
          actorUserId: idOf(room, 'alice'),
        }),
      ).toEqual([byAlice]);
    });
  });
});
