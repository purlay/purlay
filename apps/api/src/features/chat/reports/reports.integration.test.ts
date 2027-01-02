/** How long a report lives, who is mailed of it, whose files it opens, and what happens at once (D-479). */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type DatabasePool,
  type Executor,
} from '@purlay/db';
import {
  messageId,
  REPORT_CLOSED_DAYS,
  REPORT_OPEN_DAYS,
  type ReportOutcome,
  type ReportRequest,
} from '@purlay/types';
import { DAY_MS, fixedClock, type Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { NO_LOG } from '../../../platform/events';
import type { MailMessage } from '../../../platform/mail';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { aMemoryStore } from '../../../testing/storage';
import { aUserRow } from '../../../testing/users';
import { countStatements } from '../../../testing/statement-counter';
import { markLifted, markSuspended } from '../../../testing/suspension-world';
import { KEPT_AFTER_LIFT_DAYS } from '../../../platform/workspace-standing';
import { aRoom, type Room, type RoomOptions } from '../../../testing/rooms';
import { forgetWhatChatKeeps } from '../channels/user-hooks';
import { eraseContent } from '../messages/content-erasure';
import { removeMessage } from '../messages/delete';
import { sendMessage } from '../messages/messages';
import { purgeWorkspace } from '../messages/retention-purge';
import { requireReadableAttachment } from './attachments';
import { decideReport } from './decide';
import { mailReports } from './letters';
import { reportMember, reportMessage, reportPage } from './reports';
import { sweepReports } from './sweep';

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const NOW = new Date('2026-12-23T12:00:00.000Z');
const clock = fixedClock(NOW);
const after = (ms: number): Clock => fixedClock(new Date(NOW.getTime() + ms));
let tick = 0;

/** Tells nobody: what the inbox does with a notice is the sink's own test. */
const inbox: NotificationSink = {
  notify: () => Promise.resolve(undefined),
  notifyMany: () => Promise.resolve([]),
  notifyIn: () => Promise.resolve(undefined),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};

interface World {
  readonly db: DatabasePool;
  readonly room: Room;
  readonly id: (name: string) => string;
  readonly say: (who: string, content: string, parentId?: string) => Promise<string>;
  readonly report: (who: string, message: string, input?: ReportRequest) => Promise<string>;
}

const aWorld = async (names: readonly string[], options: RoomOptions = {}): Promise<World> => {
  const db = cloned.db;
  const room = await aRoom(db, names, options);
  const id = (name: string): string => {
    const found = room.members[name] ?? room.outsiders[name];
    if (found === undefined) throw new Error(`nobody called ${name}`);
    return found.userId;
  };
  return {
    db,
    room,
    id,
    say: async (who, content, parentId): Promise<string> => {
      const context = room.members[who]?.context;
      if (context === undefined) throw new Error(`${who} is not in the room`);
      tick += 1;
      const input = { id: messageId(new Date(NOW.getTime() + tick)), content };
      const sent = await atomicallyOn(db)(
        async (tx) =>
          await sendMessage(
            tx,
            clock,
            context,
            parentId === undefined ? input : { ...input, parentId },
          ),
      );
      return sent.message.id;
    },
    report: async (who, message, input = { reason: 'spam', note: 'a note' }) =>
      (
        await atomicallyOn(db)(
          async (transaction) =>
            await reportMessage({ transaction, clock, inbox }, id(who), message, input),
        )
      ).receipt.id,
  };
};

const rowOf = async (
  id: string,
): Promise<
  { message_content: string | null; note: string; reporter_id: string | null } | undefined
> =>
  await cloned.db
    .selectFrom('content_reports')
    .select(['message_content', 'note', 'reporter_id'])
    .where('id', '=', id)
    .executeTakeFirst();

const refusalOf = async (work: Promise<unknown>): Promise<unknown> =>
  await work.then(
    () => 'done',
    (error: unknown) => (error instanceof AppError ? error.body.code : error),
  );

describe('integration: how long a report and its copy of the words live', () => {
  test('the copy outlives a deletion, and goes with an erasure of what its author wrote', async () => {
    const { db, room, id, say, report } = await aWorld(['olivia', 'alice', 'bob']);
    const [deleted, standing] = [await say('alice', 'first words'), await say('alice', 'second')];
    const made = [await report('bob', deleted), await report('bob', standing)];
    await atomicallyOn(db)(async (tx) => await removeMessage(tx, clock, id('alice'), deleted));
    expect(await rowOf(made[0] ?? '')).toMatchObject({ message_content: 'first words' });
    await eraseContent({ database: db, clock, log: NO_LOG, storage: aMemoryStore() }, id('alice'), [
      room.workspaceId,
    ]);
    for (const report of made) {
      expect(await rowOf(report)).toEqual({
        message_content: null,
        note: 'a note',
        reporter_id: id('bob'),
      });
    }
    await eraseContent({ database: db, clock, log: NO_LOG, storage: aMemoryStore() }, id('bob'), [
      room.workspaceId,
    ]);
    expect(await rowOf(made[0] ?? '')).toMatchObject({ note: '' });
  });

  test('an erased reporter is forgotten with their note; a report about an erased person stays', async () => {
    const { db, id, say, report } = await aWorld(['olivia', 'alice', 'bob']);
    const made = await report('bob', await say('alice', 'words'));
    await atomicallyOn(db)(async (tx) => {
      await forgetWhatChatKeeps(tx, id('alice'), () => undefined);
    });
    expect(await rowOf(made)).toMatchObject({ note: 'a note', reporter_id: id('bob') });
    await atomicallyOn(db)(async (tx) => {
      await forgetWhatChatKeeps(tx, id('bob'), () => undefined);
    });
    expect(await rowOf(made)).toEqual({ message_content: 'words', note: '', reporter_id: null });
  });

  test('a message past the workspace’s window takes its report with it, a tombstone’s too', async () => {
    const { db, room, say, report } = await aWorld(['olivia', 'alice', 'bob']);
    const root = await say('alice', 'an old root');
    const reply = await say('alice', 'an old reply', root);
    const kept = await say('alice', 'a younger root');
    const made = [
      await report('bob', root),
      await report('bob', reply),
      await report('bob', kept),
    ] as const;
    const at = (days: number): Date => new Date(NOW.getTime() - days * DAY_MS);
    await db
      .updateTable('messages')
      .set({ created_at: at(40) })
      .where('id', '=', root)
      .execute();
    await purgeWorkspace(
      { database: db, clock, log: NO_LOG, storage: aMemoryStore() },
      { id: room.workspaceId, retentionDays: 30 },
    );
    // The root stays as a tombstone, holding a reply younger than the window; its words are gone from the report as well.
    expect(
      await db.selectFrom('messages').select('id').where('id', '=', root).executeTakeFirst(),
    ).toBeDefined();
    expect(await rowOf(made[0])).toBeUndefined();
    expect([await rowOf(made[1]), await rowOf(made[2])]).toEqual([
      expect.objectContaining({ message_content: 'an old reply' }) as never,
      expect.objectContaining({ message_content: 'a younger root' }) as never,
    ]);
  });

  test('one decided on goes after its days, and one nobody decided on after more', async () => {
    const { db, id, say, report } = await aWorld(['olivia', 'alice', 'bob']);
    const [decided, open] = [
      await report('bob', await say('alice', 'one')),
      await report('bob', await say('alice', 'two')),
    ];
    await atomicallyOn(db)(
      async (tx) =>
        await decideReport(
          tx,
          clock,
          { userId: id('olivia'), serverAdmin: false },
          decided,
          'dismissed',
        ),
    );
    await sweepReports(db, after(REPORT_CLOSED_DAYS * DAY_MS));
    expect(await rowOf(decided)).toBeDefined();
    await sweepReports(db, after(REPORT_CLOSED_DAYS * DAY_MS + 1));
    expect(await rowOf(decided)).toBeUndefined();
    expect(await rowOf(open)).toBeDefined();
    await sweepReports(db, after(REPORT_OPEN_DAYS * DAY_MS + 1));
    expect(await rowOf(open)).toBeUndefined();
  });
});

describe('integration: the files of a reported message', () => {
  test('open to whoever may decide, while the report is open and the message stands, and to nobody else', async () => {
    const world = await aWorld(['alice', 'bob'], {
      type: 'direct_message',
      outsiders: ['olivia', 'carol'],
    });
    const { db, room, id, say, report } = world;
    await db
      .updateTable('workspace_members')
      .set({ role: 'owner' })
      .where('workspace_id', '=', room.workspaceId)
      .where('user_id', 'in', [id('olivia'), id('alice')])
      .execute();
    const message = await say('alice', 'a picture');
    const file = messageId(NOW);
    await db
      .insertInto('attachments')
      .values({
        id: file,
        workspace_id: room.workspaceId,
        uploader_id: id('alice'),
        file_name: 'picture.png',
        mime_type: 'image/webp',
        size_bytes: 10,
        kind: 'file',
        storage_key: `test/${file}`,
        claimed_at: NOW,
      })
      .execute();
    await db
      .insertInto('message_attachments')
      .values({
        attachment_id: file,
        workspace_id: room.workspaceId,
        message_id: message,
        channel_id: room.channelId,
      })
      .execute();
    const read = async (who: string): Promise<unknown> =>
      await refusalOf(requireReadableAttachment(db, id(who), file));
    expect(await read('olivia')).toBe('ATTACHMENT_NOT_FOUND');
    const made = await report('bob', message);
    expect(await read('olivia')).toBe('done');
    expect(await read('carol')).toBe('ATTACHMENT_NOT_FOUND');
    // Its author, an owner too, once the conversation is closed to them: the report opens it to others, and to them says nothing.
    await db
      .deleteFrom('channel_members')
      .where('channel_id', '=', room.channelId)
      .where('user_id', '=', id('alice'))
      .execute();
    expect(await read('alice')).toBe('ATTACHMENT_NOT_FOUND');
    // An owner, but of another workspace.
    const elsewhere = await aRoom(db, ['mallory']);
    await db
      .updateTable('workspace_members')
      .set({ role: 'owner' })
      .where('workspace_id', '=', elsewhere.workspaceId)
      .execute();
    expect(
      await refusalOf(
        requireReadableAttachment(db, elsewhere.members['mallory']?.userId ?? '', file),
      ),
    ).toBe('ATTACHMENT_NOT_FOUND');
    const { data } = await reportPage(
      db,
      clock,
      { kind: 'workspace', userId: id('olivia'), workspaceId: room.workspaceId },
      {},
    );
    expect(data[0]?.message?.attachments).toMatchObject([{ id: file, fileName: 'picture.png' }]);
    await atomicallyOn(db)(
      async (tx) =>
        await decideReport(
          tx,
          clock,
          { userId: id('olivia'), serverAdmin: false },
          made,
          'dismissed',
        ),
    );
    expect(await read('olivia')).toBe('ATTACHMENT_NOT_FOUND');
  });
});

describe('integration: the letter that reports wait', () => {
  test('goes to whoever may decide, once a day, with counts and no words; never for one about themselves', async () => {
    const { db, room, id, say, report } = await aWorld(['olivia', 'alice', 'bob']);
    await db.deleteFrom('content_reports').execute();
    await db.deleteFrom('report_letters').execute();
    await db.updateTable('users').set({ email_verified: false }).execute();
    await db
      .updateTable('workspace_members')
      .set({ role: 'admin' })
      .where('user_id', '=', id('alice'))
      .where('workspace_id', '=', room.workspaceId)
      .execute();
    for (const name of ['olivia', 'alice', 'bob']) {
      await db
        .updateTable('users')
        .set({ email: `${name}@reports.test`, email_verified: true })
        .where('id', '=', id(name))
        .execute();
    }
    const letters: MailMessage[] = [];
    let refusing = false;
    const run = async (at: Clock): Promise<unknown> =>
      await mailReports({
        database: db,
        clock: at,
        log: NO_LOG,
        appUrl: 'https://purlay.test',
        send: (letter) => {
          if (refusing) return Promise.reject(new Error('refused'));
          letters.push(letter);
          return Promise.resolve();
        },
      });
    expect(await run(clock)).toEqual({ mailed: 0, failed: 0 });
    await report('bob', await say('alice', 'an awful thing'), { reason: 'hate', note: 'see this' });
    refusing = true;
    expect(await run(clock)).toEqual({ mailed: 0, failed: 1 });
    refusing = false;
    expect(await run(clock)).toEqual({ mailed: 1, failed: 0 });
    expect(letters.map((letter) => letter.to)).toEqual(['olivia@reports.test']);
    expect(letters[0]?.text).toContain('One report');
    expect(JSON.stringify(letters)).not.toMatch(/awful|see this|alice|bob/);
    expect(await run(after(DAY_MS - 1))).toEqual({ mailed: 0, failed: 0 });
    expect(await run(after(DAY_MS + 1))).toEqual({ mailed: 1, failed: 0 });
    expect(letters[1]?.text).toContain('more than 24 hours');

    // Somebody a report is about is told how many wait besides it, and not of that one.
    await report('alice', await say('bob', 'something else'), { reason: 'spam' });
    expect(await run(after(DAY_MS + 2))).toEqual({ mailed: 1, failed: 0 });
    expect(letters[2]?.to).toBe('alice@reports.test');
    expect(letters[2]?.text).toContain('One report');
    letters.length = 2;
    await db
      .updateTable('users')
      .set({ email_verified: false })
      .where('id', '=', id('alice'))
      .execute();

    // Two waiting, in Turkish; one the relay refuses leaves the last letter's day as it was, so the next run tries again.
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', id('olivia')).execute();
    refusing = true;
    expect(await run(after(2 * DAY_MS + 2))).toEqual({ mailed: 0, failed: 1 });
    refusing = false;
    // Two runs at once mail one letter: the second finds the person taken, or the letter marked.
    const both = (await Promise.all([run(after(2 * DAY_MS + 3)), run(after(2 * DAY_MS + 3))])) as {
      mailed: number;
    }[];
    expect(both.reduce((sum, { mailed }) => sum + mailed, 0)).toBe(1);
    expect(letters).toHaveLength(3);
    expect(letters[2]?.text).toContain('2 şikâyet karar bekliyor');
    expect(letters[2]?.text).toContain('24 saatten uzun süredir');
  });
});

describe('integration: at once', () => {
  test('of two deciding, one decides and the other is told so; the message is removed once', async () => {
    const { db, id, say, report } = await aWorld(['olivia', 'alice', 'bob']);
    await db.updateTable('users').set({ is_server_admin: false }).execute();
    const message = await say('alice', 'an awful thing');
    const made = await report('bob', message);
    const decide = async (
      serverAdmin: boolean,
      who: string,
      outcome: ReportOutcome,
    ): Promise<unknown> =>
      await refusalOf(
        atomicallyOn(db)(
          async (tx) =>
            await decideReport(tx, clock, { userId: id(who), serverAdmin }, made, outcome),
        ),
      );
    const answers = await Promise.all([
      decide(false, 'olivia', 'message_deleted'),
      decide(true, 'bob', 'dismissed'),
    ]);
    expect([...answers].sort()).toEqual(['REPORT_DECIDED', 'done']);
    const row = await db
      .selectFrom('content_reports')
      .innerJoin('messages', 'messages.id', 'content_reports.message_id')
      .select(['content_reports.outcome', 'messages.deleted_at'])
      .where('content_reports.id', '=', made)
      .executeTakeFirstOrThrow();
    // Whichever won, the message is gone exactly if that is what was decided.
    expect(row.deleted_at !== null).toBe(row.outcome === 'message_deleted');
  });

  test('the same report made twice is one', async () => {
    const { db, room, id, say, report } = await aWorld(['olivia', 'alice', 'bob']);
    const message = await say('alice', 'an awful thing');
    const made = await Promise.all([report('bob', message), report('bob', message)]);
    expect(made[0]).toBe(made[1]);
    const context = await requireWorkspaceMembership(db, id('bob'), room.workspaceId);
    const people = await Promise.all(
      [0, 1].map(
        async () =>
          await atomicallyOn(db)(
            async (transaction) =>
              await reportMember({ transaction, clock, inbox }, context, id('alice'), {
                reason: 'other',
              }),
          ),
      ),
    );
    expect(people[0]?.receipt).toEqual(people[1]?.receipt);
  });
});

describe('integration: the reports of a suspended workspace (D-569)', () => {
  test('a report of a suspended workspace is mailed to the server’s administrator alone, and to its own people after the lift', async () => {
    const { db, room, id, say, report } = await aWorld(['olivia', 'alice', 'bob'], {});
    await db.deleteFrom('content_reports').execute();
    await db.deleteFrom('report_letters').execute();
    await db.updateTable('users').set({ email_verified: false, is_server_admin: false }).execute();
    const admin = await aUserRow(db, 'server-admin');
    await report('bob', await say('alice', 'an awful thing'));
    await db
      .updateTable('users')
      .set({ email_verified: true })
      .where('id', 'in', [id('olivia'), admin.userId])
      .execute();
    await markSuspended(db, room.workspaceId, NOW);
    const letters: MailMessage[] = [];
    const run = async (database: Executor = db): Promise<unknown> =>
      await mailReports({
        database,
        clock,
        log: NO_LOG,
        appUrl: 'https://purlay.test',
        send: (letter) => {
          letters.push(letter);
          return Promise.resolve();
        },
      });
    // Its owner is not looked at further: the one statement that chooses the people is all that is asked.
    const counted = countStatements(db);
    expect(await run(counted.db)).toEqual({ mailed: 0, failed: 0 });
    expect(counted.count()).toBe(1);

    await db
      .updateTable('users')
      .set({ is_server_admin: true })
      .where('id', '=', admin.userId)
      .execute();
    expect(await run()).toEqual({ mailed: 1, failed: 0 });
    expect(letters.map((letter) => letter.to)).toEqual([admin.email]);

    // An owner who has something to read elsewhere is written about that, and not about the closed one.
    const other = await aWorld(['carol', 'dan']);
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: other.room.workspaceId, user_id: id('olivia'), role: 'admin' })
      .execute();
    for (const [workspaceId, name] of [
      [room.workspaceId, 'Closed house'],
      [other.room.workspaceId, 'Open house'],
    ] as const) {
      await db.updateTable('workspaces').set({ name }).where('id', '=', workspaceId).execute();
    }
    await other.report('dan', await other.say('carol', 'another'));
    await db.updateTable('users').set({ is_server_admin: false }).execute();
    await db.deleteFrom('report_letters').execute();
    expect(await run()).toEqual({ mailed: 1, failed: 0 });
    expect(letters[1]?.to).toContain('olivia');
    expect(letters[1]?.text).toContain('Open house');
    expect(letters[1]?.text).not.toContain('Closed house');

    await markLifted(db, room.workspaceId, NOW);
    await db.deleteFrom('report_letters').execute();
    expect(await run()).toEqual({ mailed: 1, failed: 0 });
    expect(letters[2]?.text).toContain('Closed house');
    await db.updateTable('users').set({ is_server_admin: false }).execute();
  });

  test('no report of a suspended workspace is deleted by age, nor for a week after the lift, while another’s go', async () => {
    const closed = await aWorld(['olivia', 'alice', 'bob']);
    const open = await aWorld(['olivia', 'alice', 'bob']);
    await cloned.db.deleteFrom('content_reports').execute();
    const kept = await closed.report('bob', await closed.say('alice', 'one'));
    await open.report('bob', await open.say('alice', 'two'));
    await markSuspended(cloned.db, closed.room.workspaceId, NOW);
    const old = REPORT_OPEN_DAYS * DAY_MS + 1;
    expect(await sweepReports(cloned.db, after(old))).toEqual({ removed: 1 });
    await markLifted(cloned.db, closed.room.workspaceId, after(old).now());
    const week = KEPT_AFTER_LIFT_DAYS * DAY_MS;
    expect(await sweepReports(cloned.db, after(old + week - 1))).toEqual({ removed: 0 });
    expect(await rowOf(kept)).toBeDefined();
    expect(await sweepReports(cloned.db, after(old + week))).toEqual({ removed: 1 });
  });
});
