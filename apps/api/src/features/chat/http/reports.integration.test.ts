/**
 * Reports through HTTP (D-479): who may make one, who is shown it and what of it, who is never told, and what deciding does.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Transaction } from '@purlay/db';
import {
  messageId,
  REPORTS_OPEN_MAX,
  type AuditPage,
  type ContentReport,
  type InboxPage,
  ReportPage,
  type ReportReceipt,
  type ServerFrame,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { createApp } from '../../../ingress/http/app';
import { DAY_MS, fixedClock, type Clock } from '../../../platform/clock';
import { SESSION_COOKIE } from '../../../platform/cookies';
import {
  inProcessBackplane,
  type Backplane,
  type InspectableEventBus,
} from '../../../realtime/bus';
import { testDependencies } from '../../../testing/doubles';
import { aRoom, type Room, type RoomOptions } from '../../../testing/rooms';
import { aSession } from '../../../testing/signed-in';
import { aUserRow } from '../../../testing/users';
import { sendMessage } from '../messages/messages';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const NOW = new Date('2026-12-23T12:00:00.000Z');
const clock = fixedClock(NOW);
let tick = 0;

const personOf = (room: Room, name: string): string => {
  const found = room.members[name] ?? room.outsiders[name];
  if (found === undefined) throw new Error(`nobody called ${name}`);
  return found.userId;
};

interface Answer<Body> {
  readonly status: number;
  readonly body: Body;
}

/** Requests as somebody of the world, answered by the whole app over this transaction. */
const callerOf =
  (db: Transaction, backplane: Backplane, tokenOf: (who: string) => Promise<string>) =>
  async <Body>(
    who: string,
    method: string,
    path: string,
    body?: unknown,
    at: Clock = clock,
  ): Promise<Answer<Body>> => {
    const app = createApp(testDependencies({ database: db, clock: at, backplane }));
    const response = await app.handle(
      new Request(`https://purlay.test${path}`, {
        method,
        headers: {
          cookie: `${SESSION_COOKIE}=${await tokenOf(who)}`,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return { status: response.status, body: (text === '' ? null : JSON.parse(text)) as Body };
  };

interface World {
  readonly room: Room;
  readonly frames: { readonly topic: string; readonly frame: ServerFrame }[];
  readonly say: (who: string, content: string) => Promise<string>;
  readonly call: ReturnType<typeof callerOf>;
  readonly makeAdmin: (who: string) => Promise<void>;
}

/** A room of a workspace `olivia` owns and is not in, `sam` the server's administrator and in no workspace. */
const aWorld = async (
  db: Transaction,
  names: readonly string[],
  options: RoomOptions = {},
): Promise<World> => {
  const room = await aRoom(db, names, { outsiders: ['olivia'], ...options });
  const setRole = async (userId: string, role: 'owner' | 'admin' | 'member'): Promise<void> => {
    await db
      .updateTable('workspace_members')
      .set({ role })
      .where('workspace_id', '=', room.workspaceId)
      .where('user_id', '=', userId)
      .execute();
  };
  await setRole(personOf(room, 'olivia'), 'owner');
  await setRole(personOf(room, names[0] ?? ''), 'member');
  const sam = await aUserRow(db, 'sam');
  await db
    .updateTable('users')
    .set({ is_server_admin: true })
    .where('id', '=', sam.userId)
    .execute();
  const frames: { topic: string; frame: ServerFrame }[] = [];
  const inner = inProcessBackplane();
  const backplane: Backplane = {
    node: (deliver, log, onGap): InspectableEventBus => {
      const bus = inner.node(deliver, log, onGap);
      return {
        ...bus,
        publish: async (topic, frame): Promise<void> => {
          frames.push({ topic, frame });
          await bus.publish(topic, frame);
        },
      };
    },
  };
  const tokens = new Map<string, string>();
  const tokenOf = async (who: string): Promise<string> => {
    const known = tokens.get(who);
    if (known !== undefined) return known;
    const userId = who === 'sam' ? sam.userId : personOf(room, who);
    const { token } = await aSession(db, clock, userId, 30);
    tokens.set(who, token);
    return token;
  };
  return {
    room,
    frames,
    say: async (who, content): Promise<string> => {
      const context = room.members[who]?.context;
      if (context === undefined) throw new Error(`${who} is not in the room`);
      tick += 1;
      const sent = await sendMessage(db, clock, context, {
        id: messageId(new Date(NOW.getTime() - 60_000 + tick)),
        content,
      });
      return sent.message.id;
    },
    call: callerOf(db, backplane, tokenOf),
    makeAdmin: async (who): Promise<void> => {
      await setRole(personOf(room, who), 'admin');
    },
  };
};

interface Refusal {
  readonly error: { readonly code: string };
}

describe('integration: reporting a message', () => {
  test('of a direct message shows whoever runs the workspace that message, and nothing of the conversation', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, ['alice', 'bob'], { type: 'direct_message' });
      const { room, call, say } = world;
      await say('alice', 'before it');
      const reported = await say('alice', 'an awful thing');
      await say('alice', 'after it');
      const made = await call<ReportReceipt>('bob', 'POST', `/api/messages/${reported}/report`, {
        reason: 'harassment',
        note: ' Please look. ',
      });
      expect(made).toEqual({
        status: 200,
        body: { id: expect.any(String) as string, createdAt: NOW.toISOString() },
      });

      const list = `/api/workspaces/${room.workspaceId}/reports`;
      const page = await call<ReportPage>('olivia', 'GET', list);
      expect(page.status).toBe(200);
      expect(page.body).toMatchObject({ openCount: 1, overdueCount: 0, nextCursor: null });
      const [report] = page.body.data;
      expect(report).toMatchObject({
        id: made.body.id,
        reason: 'harassment',
        note: 'Please look.',
        overdue: false,
        reporter: { id: personOf(room, 'bob') },
        reported: { id: personOf(room, 'alice') },
        reportedIsMember: true,
        reportedIsSuspended: false,
        message: {
          id: reported,
          content: 'an awful thing',
          deleted: false,
          place: 'direct_message',
          channelName: null,
          attachments: [],
        },
        decision: null,
      });
      expect(JSON.stringify(page.body)).not.toMatch(/before it|after it/);
      // The server's administrator, in no workspace, has it too.
      const everywhere = (await call<ReportPage>('sam', 'GET', '/api/server/reports')).body;
      expect(everywhere.data).toEqual(page.body.data);
      expect(Value.Check(ReportPage, everywhere)).toBe(true);
      // The conversation itself is as closed to them as it was.
      expect(
        (await call<Refusal>('olivia', 'GET', `/api/messages/${reported}`)).body.error.code,
      ).toBe('MESSAGE_NOT_FOUND');
      const late = fixedClock(new Date(NOW.getTime() + DAY_MS + 1));
      expect((await call<ReportPage>('olivia', 'GET', list, undefined, late)).body).toMatchObject({
        overdueCount: 1,
        data: [{ overdue: true }],
      });
    });
  });

  test('names a public channel to whoever decides, and not a private one they may not be in', async () => {
    await withRollback(async (db) => {
      for (const type of ['public', 'private'] as const) {
        const { room, call, say } = await aWorld(db, ['alice', 'bob'], { type });
        await db
          .updateTable('channels')
          .set({ name: `room-${type}` })
          .where('id', '=', room.channelId)
          .execute();
        const reported = await say('alice', 'an awful thing');
        await call('bob', 'POST', `/api/messages/${reported}/report`, { reason: 'spam' });
        const list = `/api/workspaces/${room.workspaceId}/reports`;
        const page = await call<ReportPage>('olivia', 'GET', list);
        expect(page.body.data[0]?.message).toMatchObject({
          place: type,
          channelName: type === 'public' ? 'room-public' : null,
        });
        expect(JSON.stringify(page.body)).not.toContain('room-private');
      }
    });
  });

  test('tells the owners and admins in their inbox, once, and not the person it is about', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, ['alice', 'bob', 'carol']);
      const { room, call, say, frames } = world;
      await world.makeAdmin('alice');
      const reported = await say('alice', 'an awful thing');
      frames.length = 0;
      const path = `/api/messages/${reported}/report`;
      const first = await call<ReportReceipt>('bob', 'POST', path, { reason: 'spam' });
      const again = await call<ReportReceipt>('bob', 'POST', path, { reason: 'hate' });
      expect(again).toEqual(first);
      const inbox = `/api/workspaces/${room.workspaceId}/inbox`;
      const told = (await call<InboxPage>('olivia', 'GET', inbox)).body.data;
      expect(told).toMatchObject([
        {
          module: 'chat',
          kind: 'content_reported',
          subject: { type: 'report', id: first.body.id },
          params: { about: 'message', reason: 'spam' },
        },
      ]);
      for (const other of ['alice', 'carol']) {
        expect((await call<InboxPage>(other, 'GET', inbox)).body.data).toEqual([]);
      }
      expect(frames.map(({ topic, frame }) => ({ topic, event: frame.event }))).toEqual([
        { topic: `user:${personOf(room, 'olivia')}`, event: 'INBOX_UPDATED' },
      ]);
    });
  });

  test('is refused for one’s own, for one the caller cannot read, and for a reason that is none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, ['alice', 'bob']);
      const elsewhere = await aWorld(db, ['mallory', 'nick']);
      const { call, say } = world;
      const mine = await say('bob', 'mine');
      const report = async (who: string, id: string): Promise<unknown> => {
        const { status, body } = await call<Refusal>(who, 'POST', `/api/messages/${id}/report`, {
          reason: 'spam',
        });
        return status === 200 ? 200 : [status, body.error.code];
      };
      expect(await report('bob', mine)).toEqual([400, 'VALIDATION_FAILED']);
      const notFound = [404, 'MESSAGE_NOT_FOUND'];
      expect(await report('bob', messageId(NOW))).toEqual(notFound);
      expect(await report('bob', await elsewhere.say('mallory', 'theirs'))).toEqual(notFound);
      expect(
        (
          await call<Refusal>('alice', 'POST', `/api/messages/${mine}/report`, {
            reason: 'dislike',
          })
        ).status,
      ).toBe(400);
      expect(await report('alice', mine)).toBe(200);
    });
  });

  test('past the bound of open reports is refused, and what is open is still answered', async () => {
    await withRollback(async (db) => {
      const { call, say } = await aWorld(db, ['alice', 'bob']);
      const ids: string[] = [];
      for (let n = 0; n <= REPORTS_OPEN_MAX; n += 1)
        ids.push(await say('alice', `line ${String(n)}`));
      const statuses = new Set<number>();
      for (const id of ids.slice(0, -1)) {
        statuses.add(
          (await call('bob', 'POST', `/api/messages/${id}/report`, { reason: 'spam' })).status,
        );
      }
      expect([...statuses]).toEqual([200]);
      const past = await call<Refusal>('bob', 'POST', `/api/messages/${ids.at(-1) ?? ''}/report`, {
        reason: 'spam',
      });
      expect([past.status, past.body.error.code]).toEqual([409, 'REPORTS_LIMIT']);
      expect(
        (await call('bob', 'POST', `/api/messages/${ids[0] ?? ''}/report`, { reason: 'spam' }))
          .status,
      ).toBe(200);
    });
  });
});

describe('integration: reporting a person', () => {
  test('of the workspace; nobody else is found, a guest’s unseen people among them', async () => {
    await withRollback(async (db) => {
      const { room, call } = await aWorld(db, ['alice', 'bob'], { outsiders: ['olivia', 'carol'] });
      const elsewhere = await aWorld(db, ['mallory']);
      const report = async (who: string, id: string): Promise<unknown> => {
        const { status, body } = await call<Refusal>(
          who,
          'POST',
          `/api/workspaces/${room.workspaceId}/members/${id}/report`,
          { reason: 'harassment' },
        );
        return status === 200 ? 200 : [status, body.error.code];
      };
      expect(await report('bob', personOf(room, 'alice'))).toBe(200);
      expect(await report('bob', personOf(room, 'bob'))).toEqual([400, 'VALIDATION_FAILED']);
      const nobody = [404, 'USER_NOT_FOUND'];
      expect(await report('bob', crypto.randomUUID())).toEqual(nobody);
      expect(await report('bob', personOf(elsewhere.room, 'mallory'))).toEqual(nobody);
      // Another workspace's list is another workspace's, whoever asks.
      const theirs = await call<Refusal>(
        'olivia',
        'GET',
        `/api/workspaces/${elsewhere.room.workspaceId}/reports`,
      );
      expect([theirs.status, theirs.body.error.code]).toEqual([404, 'WORKSPACE_NOT_FOUND']);
      await db
        .updateTable('workspace_members')
        .set({
          access_kind: 'guest',
          guest_since: new Date(NOW.getTime() - DAY_MS),
          guest_modules: ['chat'],
        })
        .where('workspace_id', '=', room.workspaceId)
        .where('user_id', '=', personOf(room, 'bob'))
        .execute();
      expect(await report('bob', personOf(room, 'carol'))).toEqual(nobody);
      expect(await report('bob', personOf(room, 'alice'))).toBe(200);
    });
  });
});

describe('integration: a report about somebody who runs the workspace', () => {
  test('does not exist for them: not in the list or its counts, to decide on, or in the trail', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, ['alice', 'bob']);
      const { room, call, say } = world;
      await world.makeAdmin('alice');
      const id = await say('alice', 'an awful thing');
      const made = await call<ReportReceipt>('bob', 'POST', `/api/messages/${id}/report`, {
        reason: 'hate',
      });
      const list = `/api/workspaces/${room.workspaceId}/reports`;
      const nothing = { data: [], nextCursor: null, openCount: 0, overdueCount: 0 };
      expect((await call<ReportPage>('alice', 'GET', list)).body).toEqual(nothing);
      const decision = `/api/reports/${made.body.id}/decision`;
      const refused = await call<Refusal>('alice', 'PUT', decision, { outcome: 'dismissed' });
      expect([refused.status, refused.body.error.code]).toEqual([404, 'REPORT_NOT_FOUND']);
      // The answer for an id nobody has.
      expect(
        await call<Refusal>('alice', 'PUT', `/api/reports/${messageId(NOW)}/decision`, {
          outcome: 'dismissed',
        }),
      ).toEqual(refused);
      // Nor is there one to the person who reported, who runs nothing.
      expect(await call<Refusal>('bob', 'PUT', decision, { outcome: 'dismissed' })).toEqual(
        refused,
      );
      expect((await call<Refusal>('bob', 'GET', list)).body.error.code).toBe('FORBIDDEN');

      const dismissed = await call<ContentReport>('olivia', 'PUT', decision, {
        outcome: 'dismissed',
      });
      expect(dismissed).toMatchObject({
        status: 200,
        body: { decision: { outcome: 'dismissed', by: { id: personOf(room, 'olivia') } } },
      });
      // Decided on, it is still no report to them, and not one somebody was quicker with.
      expect(await call<Refusal>('alice', 'PUT', decision, { outcome: 'dismissed' })).toEqual(
        refused,
      );
      expect((await call<ReportPage>('alice', 'GET', `${list}?status=closed`)).body).toEqual(
        nothing,
      );
      const trailOf = async (who: string): Promise<AuditPage['data']> =>
        (await call<AuditPage>(who, 'GET', `/api/workspaces/${room.workspaceId}/audit`)).body.data;
      expect((await trailOf('olivia')).filter((row) => row.action === 'report.resolved')).toEqual([
        expect.objectContaining({
          targetType: 'report',
          targetId: made.body.id,
          metadata: { outcome: 'dismissed', reportedUserId: personOf(room, 'alice') },
        }) as never,
      ]);
      expect(JSON.stringify(await trailOf('alice'))).not.toContain('report');
      expect(JSON.stringify(await trailOf('olivia'))).not.toContain('an awful thing');
    });
  });

  test('nor for the server’s administrator, whose list is no route to anybody else', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db, ['alice', 'bob']);
      const { room, call, say } = world;
      const id = await say('alice', 'an awful thing');
      const made = await call<ReportReceipt>('bob', 'POST', `/api/messages/${id}/report`, {
        reason: 'hate',
      });
      const absent = await call<Refusal>('olivia', 'GET', '/api/server/reports');
      expect([absent.status, absent.body.error.code]).toEqual([404, 'ROUTE_NOT_FOUND']);
      await db
        .updateTable('users')
        .set({ is_server_admin: true })
        .where('id', '=', personOf(room, 'alice'))
        .execute();
      expect((await call<ReportPage>('alice', 'GET', '/api/server/reports')).body).toMatchObject({
        data: [],
        openCount: 0,
      });
      expect(
        (
          await call<Refusal>('alice', 'PUT', `/api/reports/${made.body.id}/decision`, {
            outcome: 'dismissed',
          })
        ).body.error.code,
      ).toBe('REPORT_NOT_FOUND');
      expect((await call<ReportPage>('sam', 'GET', '/api/server/reports')).body.openCount).toBe(1);
    });
  });
});

describe('integration: deciding on a report', () => {
  test('deletes the message where the one deciding could not read it, keeps the evidence, and tells the room', async () => {
    await withRollback(async (db) => {
      const { room, call, say, frames } = await aWorld(db, ['alice', 'bob'], {
        type: 'direct_message',
      });
      const id = await say('alice', 'an awful thing');
      const made = await call<ReportReceipt>('bob', 'POST', `/api/messages/${id}/report`, {
        reason: 'violence',
      });
      frames.length = 0;
      const decision = `/api/reports/${made.body.id}/decision`;
      const decided = await call<ContentReport>('olivia', 'PUT', decision, {
        outcome: 'message_deleted',
      });
      expect(decided.body).toMatchObject({
        message: { id, content: 'an awful thing', deleted: true },
        decision: { outcome: 'message_deleted' },
      });
      expect(frames[0]).toMatchObject({
        topic: `channel:${room.channelId}`,
        frame: { event: 'MESSAGE_REVISED', data: { messageId: id, content: '' } },
      });
      // The same again is the same answer; another decision, or another person's, is too late.
      expect(await call('olivia', 'PUT', decision, { outcome: 'message_deleted' })).toEqual(
        decided,
      );
      for (const [who, outcome] of [
        ['olivia', 'dismissed'],
        ['sam', 'message_deleted'],
      ] as const) {
        const late = await call<Refusal>(who, 'PUT', decision, { outcome });
        expect([late.status, late.body.error.code]).toEqual([409, 'REPORT_DECIDED']);
      }
      const list = `/api/workspaces/${room.workspaceId}/reports`;
      expect((await call<ReportPage>('olivia', 'GET', list)).body.openCount).toBe(0);
      expect((await call<ReportPage>('olivia', 'GET', `${list}?status=closed`)).body.data).toEqual([
        decided.body,
      ]);
    });
  });

  test('takes a removal or a suspension only once it is so', async () => {
    await withRollback(async (db) => {
      const { room, call } = await aWorld(db, ['alice', 'bob']);
      const alice = personOf(room, 'alice');
      const file = async (): Promise<string> =>
        (
          await call<ReportReceipt>(
            'bob',
            'POST',
            `/api/workspaces/${room.workspaceId}/members/${alice}/report`,
            { reason: 'other' },
          )
        ).body.id;
      const first = await file();
      const decide = async (who: string, id: string, outcome: string): Promise<unknown> => {
        const { status, body } = await call<Refusal>(who, 'PUT', `/api/reports/${id}/decision`, {
          outcome,
        });
        return status === 200 ? 200 : [status, body.error.code];
      };
      const notDone = [409, 'REPORT_ACTION_NOT_DONE'];
      expect(await decide('olivia', first, 'member_removed')).toEqual(notDone);
      expect(await decide('olivia', first, 'message_deleted')).toEqual(notDone);
      expect(await decide('sam', first, 'account_suspended')).toEqual(notDone);
      expect((await call('sam', 'PUT', `/api/server/accounts/${alice}/suspension`)).status).toBe(
        204,
      );
      expect(await decide('sam', first, 'account_suspended')).toBe(200);
      const second = await file();
      expect(second).not.toBe(first);
      expect(
        (await call('olivia', 'DELETE', `/api/workspaces/${room.workspaceId}/members/${alice}`))
          .status,
      ).toBe(204);
      expect(await decide('olivia', second, 'member_removed')).toBe(200);
    });
  });

  test('is no longer anybody’s in a deleted workspace', async () => {
    await withRollback(async (db) => {
      const { room, call, say } = await aWorld(db, ['alice', 'bob']);
      const id = await say('alice', 'an awful thing');
      const made = await call<ReportReceipt>('bob', 'POST', `/api/messages/${id}/report`, {
        reason: 'spam',
      });
      await db
        .updateTable('workspaces')
        .set({ deleted_at: NOW })
        .where('id', '=', room.workspaceId)
        .execute();
      expect((await call<ReportPage>('sam', 'GET', '/api/server/reports')).body.openCount).toBe(0);
      expect(
        (
          await call<Refusal>('sam', 'PUT', `/api/reports/${made.body.id}/decision`, {
            outcome: 'dismissed',
          })
        ).body.error.code,
      ).toBe('REPORT_NOT_FOUND');
    });
  });
});
