import { makeAndMailInvitation } from '../workspaces/invitation-mail';
import { requireWorkspaceMembership } from '../../platform/tenancy';
/**
 * A person's export of their own data against the real database (D-241). pat is in two workspaces, wrote
 * in both, wrote in a private channel and then left it, deleted one message, reacted, saved, followed,
 * searched and kept a link, and sent a file; ann, beside pat, did each of those things too, and qui is in
 * the other workspace; a third workspace pat never touched has words of its own. The export holds exactly
 * pat's rows — counted against the database — every channel and workspace they name and no other, not one
 * word, name or address of anybody else's, not the deleted message, and none of pat's secrets. The
 * classification is bound to the catalogue: a table or a column nobody decided on fails here.
 *
 * @needs-modules chat, projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  closeIntegrationDatabase,
  sql,
  withRollback,
  type Database,
  type Transaction,
} from '@purlay/db';
import { PersonalExportManifest, messageId } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { fixedClock } from '../../platform/clock';
import { atomicallyOn } from '../../platform/transactions';
import { aRecordingLogger } from '../../testing/doubles';
import { aRoom, type Room } from '../../testing/rooms';
import { aSession } from '../../testing/signed-in';
import { aPasskeyRow, type PasskeyRow } from '../../testing/passkeys';
import { aMemoryStore, type MemoryStore } from '../../testing/storage';
import { markSuspended } from '../../testing/suspension-world';
import { storeUpload } from '../attachments/uploads';
import { sendMessage } from '../../features/chat/messages/messages';
import { exportPerson } from './personal';
import { MIGRATOR_TABLES } from './tables';
import {
  EVERY_TABLE_DECIDED_FOR_PEOPLE,
  EXCLUDED_FROM_PERSONAL_EXPORT,
  personalExportCatalogue,
} from '../../export-catalogue';
import { linkFile } from '../../testing/sent-files';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const NOW = new Date('2026-10-14T12:00:00.000Z');
const clock = fixedClock(NOW);
let tick = 0;
const next = (): Date => new Date(NOW.getTime() + (tick += 1));

type Member = NonNullable<Room['members'][string]>;
const member = (room: Room, name: string): Member => {
  const found = room.members[name];
  if (found === undefined) throw new Error(`no member ${name}`);
  return found;
};

/** One person's whole footprint in a room: what they wrote, reacted, saved, followed and sent. */
const footprint = async (
  db: Transaction,
  store: MemoryStore,
  room: Room,
  who: Member,
  words: string,
  other: string,
): Promise<{ message: string; file: string }> => {
  const where = { workspace_id: room.workspaceId, channel_id: room.channelId };
  const sent = await sendMessage(db, fixedClock(next()), who.context, {
    id: messageId(next()),
    content: words,
  });
  const message = sent.message.id;
  await db
    .insertInto('reactions')
    .values({ message_id: other, user_id: who.userId, emoji: '🎉' })
    .execute();
  await db
    .insertInto('saved_messages')
    .values({ id: messageId(next()), ...where, message_id: other, user_id: who.userId })
    .execute();
  await db
    .insertInto('thread_follows')
    .values({ ...where, message_id: other, user_id: who.userId, following: true })
    .execute();
  await db
    .insertInto('saved_searches')
    .values({
      id: messageId(next()),
      workspace_id: room.workspaceId,
      user_id: who.userId,
      name: `${words} search`,
      query: JSON.stringify({ text: words }),
    })
    .execute();
  await db
    .insertInto('channel_bookmarks')
    .values({
      id: messageId(next()),
      ...where,
      url: `https://docs.example.com/${who.username}`,
      title: `${words} link`,
      added_by: who.userId,
    })
    .execute();
  // A retained receipt can name a purged reply; only their own receipts are exported.
  await db
    .insertInto('thread_reads')
    .values({
      channel_id: room.channelId,
      user_id: who.userId,
      root_id: other,
      last_read_message_id: messageId(next()),
      read_at: NOW,
    })
    .execute();
  await db
    .insertInto('channel_read_scopes')
    .values({
      channel_id: room.channelId,
      user_id: who.userId,
      unread_since: NOW,
      unread_history_from: other,
      thread_read_baseline_id: other,
    })
    .onConflict((conflict) =>
      conflict.columns(['channel_id', 'user_id']).doUpdateSet({
        unread_since: NOW,
        unread_history_from: other,
        thread_read_baseline_id: other,
      }),
    )
    .execute();
  const groupId = messageId(next());
  await db
    .insertInto('channel_groups')
    .values({
      id: groupId,
      workspace_id: room.workspaceId,
      user_id: who.userId,
      name: `Department ${room.channelId}`,
    })
    .execute();
  await db
    .insertInto('channel_group_channels')
    .values({
      channel_id: room.channelId,
      user_id: who.userId,
      group_id: groupId,
    })
    .execute();
  // The channel muted for a while (D-329): their own timer, and the level it gives way to.
  await db
    .insertInto('channel_level_timers')
    .values({
      channel_id: room.channelId,
      user_id: who.userId,
      ends_at: next(),
      then_level: 'all',
    })
    .execute();
  // A work item they made, given to nobody, with their comment on it and their follow of it (D-366).
  const item = messageId(next());
  await db
    .insertInto('work_items')
    .values({
      id: item,
      workspace_id: room.workspaceId,
      title: `${words} item`,
      assignee_id: null,
      created_by: who.userId,
    })
    .execute();
  await db
    .insertInto('work_item_comments')
    .values({
      id: messageId(next()),
      workspace_id: room.workspaceId,
      item_id: item,
      author_id: who.userId,
      body: `${words} comment`,
    })
    .execute();
  await db
    .insertInto('work_item_followers')
    .values({ workspace_id: room.workspaceId, item_id: item, user_id: who.userId })
    .execute();
  // Stored as an upload is, so its key is the one production writes.
  const file = messageId(next());
  await storeUpload(
    { atomically: atomicallyOn(db), storage: store, log: aRecordingLogger().log },
    await requireWorkspaceMembership(db, who.userId, room.workspaceId),
    { id: file, name: `${who.username}.txt`, bytes: new TextEncoder().encode(words) },
  );
  await linkFile(db, {
    id: file,
    workspaceId: room.workspaceId,
    messageId: message,
    channelId: room.channelId,
  });
  return { message, file };
};

const lines = async (directory: string, table: string): Promise<Record<string, unknown>[]> =>
  (await readFile(join(directory, `${table}.ndjson`), 'utf8'))
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

/** The fixture: pat in two workspaces with a footprint in each, beside others who did the same. */
interface Fixture {
  store: MemoryStore;
  a: Room;
  b: Room;
  c: Room;
  pat: Member;
  ann: Member;
  qui: Member;
  patA: { message: string; file: string };
  patB: { message: string; file: string };
  annOwn: { message: string; file: string };
  quiOwn: { message: string; file: string };
  left: { id: string };
  before: { message: { id: string } };
  regretted: { message: { id: string } };
  passwordHash: string;
  totpSecret: string;
  token: string;
  tokenHash: string;
  passkey: PasskeyRow;
}

/** pat's own view, with the List table's sorts and columns (D-431): the export copies the definition as it is stored. */
const PATS_VIEW_DEFINITION = {
  v: 1,
  sorts: [{ key: 'estimate', dir: 'desc' }],
  columns: { order: ['title', 'estimate'], widths: { estimate: 80 } },
};

const aPersonWithAFootprint = async (db: Transaction): Promise<Fixture> => {
  const store = aMemoryStore();
  const a = await aRoom(db, ['pat', 'ann']);
  const b = await aRoom(db, ['qui', 'pat2']);
  const c = await aRoom(db, ['zed']);
  // pat is in both: b's second member becomes pat.
  const pat = member(a, 'pat');
  const ann = member(a, 'ann');
  const qui = member(b, 'qui');
  for (const table of ['workspace_members', 'channel_members'] as const) {
    await db
      .updateTable(table)
      .set({ user_id: pat.userId })
      .where('user_id', '=', member(b, 'pat2').userId)
      .execute();
  }
  const patInB: Member = {
    ...pat,
    context: { ...member(b, 'pat2').context, userId: pat.userId },
  };
  await db
    .updateTable('channel_members')
    .set({ notification_level: 'mentions', starred_at: NOW })
    .where('user_id', '=', pat.userId)
    .where('channel_id', '=', a.channelId)
    .execute();

  // Others write first, so each footprint has someone else's message to react to and save.
  const annFirst = await sendMessage(db, fixedClock(next()), ann.context, {
    id: messageId(next()),
    content: 'ann wrote this first',
  });
  const quiFirst = await sendMessage(db, fixedClock(next()), qui.context, {
    id: messageId(next()),
    content: 'qui wrote this first',
  });
  await sendMessage(db, fixedClock(next()), member(c, 'zed').context, {
    id: messageId(next()),
    content: 'zed alone in c',
  });
  const patA = await footprint(db, store, a, pat, 'pat in acme', annFirst.message.id);
  const patB = await footprint(db, store, b, patInB, 'pat in beta', quiFirst.message.id);
  // Whom they block is theirs for the whole server; pat, whom two people block, is not told so (D-478).
  const zed = member(c, 'zed').userId;
  await db
    .insertInto('person_blocks')
    .values([
      { user_id: pat.userId, blocked_user_id: zed },
      { user_id: ann.userId, blocked_user_id: pat.userId },
      { user_id: qui.userId, blocked_user_id: pat.userId },
    ])
    .execute();
  // What pat reported is theirs, without the reported words; that ann reported pat is not said to pat (D-479).
  for (const [reporter, reported, message] of [
    [pat.userId, ann.userId, annFirst.message.id],
    [ann.userId, pat.userId, patA.message],
  ] as const) {
    await db
      .insertInto('content_reports')
      .values({
        id: messageId(next()),
        workspace_id: a.workspaceId,
        reporter_id: reporter,
        reported_user_id: reported,
        message_id: message,
        message_content: 'copied words',
        reason: 'spam',
        note: 'a note of the reporter',
        created_at: NOW,
      })
      .execute();
  }
  const annOwn = await footprint(db, store, a, ann, 'ann in acme', patA.message);
  const quiOwn = await footprint(db, store, b, qui, 'qui in beta', patB.message);

  // A private channel pat wrote in, then left: what they wrote there is still theirs.
  const left = await db
    .insertInto('channels')
    .values({
      workspace_id: a.workspaceId,
      name: 'gone-from',
      type: 'private',
      created_by: ann.userId,
    })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('channel_members')
    .values({ channel_id: left.id, user_id: pat.userId, joined_at: NOW })
    .execute();
  const before = await sendMessage(
    db,
    fixedClock(next()),
    { ...pat.context, channelId: left.id },
    { id: messageId(next()), content: 'said before leaving' },
  );
  await db
    .deleteFrom('channel_members')
    .where('channel_id', '=', left.id)
    .where('user_id', '=', pat.userId)
    .execute();
  // A message pat deleted: its words are not offered back.
  const regretted = await sendMessage(db, fixedClock(next()), pat.context, {
    id: messageId(next()),
    content: 'regretted words',
  });
  await db
    .updateTable('messages')
    .set({ deleted_at: NOW })
    .where('id', '=', regretted.message.id)
    .execute();

  // What modules told pat, and what they told ann: only the first is pat's to be given.
  await db
    .insertInto('inbox_entries')
    .values(
      [
        [pat, 'pat is told'],
        [ann, 'ann is told'],
      ].map(([told, title]) => ({
        id: messageId(next()),
        workspace_id: a.workspaceId,
        user_id: (told as Member).userId,
        module: 'projects',
        kind: 'work_item_assigned',
        actor_id: qui.userId,
        subject_type: 'work_item',
        subject_id: crypto.randomUUID(),
        params: JSON.stringify({ title }),
        created_at: NOW,
      })),
    )
    .execute();

  // Work given across: ann's item for pat is pat's to be given, and so is pat's for ann, without who the other is. A project pat
  // leads is pat's too; one ann leads is not.
  const anItem = async (by: Member, to: Member, title: string): Promise<string> => {
    const id = messageId(next());
    await db
      .insertInto('work_items')
      .values({
        id,
        workspace_id: a.workspaceId,
        title,
        created_by: by.userId,
        assignee_id: to.userId,
      })
      .execute();
    return id;
  };
  const patsWork = await anItem(ann, pat, 'handed to pat');
  const annsWork = await anItem(pat, ann, 'pat handed on');
  // Reminders (D-522): pat's own on ann's item is pat's; ann's on pat's is told to nobody, pat included.
  await db
    .insertInto('work_item_reminders')
    .values(
      [
        { user_id: pat.userId, item_id: patsWork, days_before: 3 },
        { user_id: ann.userId, item_id: annsWork, days_before: 4 },
        { user_id: ann.userId, item_id: patsWork, days_before: 5 },
      ].map((row) => ({ id: messageId(next()), workspace_id: a.workspaceId, ...row })),
    )
    .execute();
  // My work placements (D-386): pat's plan is pat's; ann's plan for the item pat made is not.
  await db
    .insertInto('my_work_placements')
    .values([
      {
        workspace_id: a.workspaceId,
        user_id: pat.userId,
        work_item_id: patsWork,
        section: 'today',
        rank: 'V',
      },
      {
        workspace_id: a.workspaceId,
        user_id: ann.userId,
        work_item_id: annsWork,
        section: 'later',
        rank: 'V',
      },
    ])
    .execute();
  // Fikirler (D-450): pat's idea and ann's, each noted by both, each voted, followed and seen by the other. Pat's idea, note,
  // vote, follow and seen mark are pat's; ann's are not, and neither is who scored or decided pat's.
  const ideaOf = async (by: Member, number: number): Promise<string> => {
    const id = messageId(next());
    await db
      .insertInto('ideas')
      .values({
        id,
        workspace_id: a.workspaceId,
        number,
        kind: 'idea',
        title: by === pat ? 'pat’s idea' : 'ann’s idea',
        source: 'web',
        status: 'decided',
        decision: 'no',
        decision_reason: 'Not now',
        decided_by: qui.userId,
        decided_at: NOW,
        author_id: by.userId,
      })
      .execute();
    return id;
  };
  const patsIdea = await ideaOf(pat, 1);
  const annsIdea = await ideaOf(ann, 2);
  for (const [idea, other] of [
    [patsIdea, ann],
    [annsIdea, pat],
  ] as const) {
    const marks = { workspace_id: a.workspaceId, idea_id: idea, user_id: other.userId };
    await db.insertInto('idea_votes').values(marks).execute();
    await db.insertInto('idea_followers').values(marks).execute();
    await db
      .insertInto('idea_views')
      .values({ ...marks, seen_at: NOW })
      .execute();
    for (const by of [pat, ann])
      await db
        .insertInto('idea_notes')
        .values({
          id: messageId(next()),
          workspace_id: a.workspaceId,
          idea_id: idea,
          author_id: by.userId,
          body: `${by === pat ? 'pat' : 'ann'} notes`,
        })
        .execute();
  }
  const led: string[] = [];
  for (const [lead, name] of [
    [pat, 'pat leads it'],
    [ann, 'ann leads it'],
  ] as const) {
    const id = messageId(next());
    led.push(id);
    await db
      .insertInto('projects')
      .values({
        id,
        workspace_id: a.workspaceId,
        name,
        key: lead === pat ? 'PAT' : 'ANN',
        lead_id: lead.userId,
        created_by: ann.userId,
      })
      .execute();
  }
  // Views on ann's project (D-377): pat's own and pat's default view are pat's; ann's own and ann's default are not, and a
  // view pat shared with the project is the team's, not pat's working state.
  const annsProject = led[1] ?? '';
  const aView = (
    owner: Member | null,
    by: Member,
    name: string,
    definition: object = { v: 1 },
  ): Readonly<
    Record<
      | 'id'
      | 'workspace_id'
      | 'project_id'
      | 'visibility'
      | 'created_by'
      | 'name'
      | 'name_key'
      | 'kind'
      | 'definition',
      string
    >
  > & {
    readonly owner_id: string | null;
    readonly position: number;
  } => ({
    id: messageId(next()),
    workspace_id: a.workspaceId,
    project_id: annsProject,
    visibility: owner === null ? 'shared' : 'personal',
    owner_id: owner?.userId ?? null,
    created_by: by.userId,
    name,
    name_key: name,
    kind: 'list',
    definition: JSON.stringify(definition),
    position: 0,
  });
  await db
    .insertInto('project_saved_views')
    .values([
      aView(pat, pat, 'pat’s own', PATS_VIEW_DEFINITION),
      aView(ann, ann, 'ann’s own'),
      aView(null, pat, 'pat shared'),
    ])
    .execute();
  await db
    .insertInto('workspace_saved_views')
    .values(
      [pat, ann].map((who) => ({
        id: messageId(next()),
        workspace_id: a.workspaceId,
        visibility: 'personal',
        owner_id: who.userId,
        created_by: who.userId,
        name: who === pat ? 'pat’s own' : 'ann’s own',
        name_key: who === pat ? 'pat’s own' : 'ann’s own',
        kind: 'list',
        definition: JSON.stringify({ v: 1 }),
        position: 0,
      })),
    )
    .execute();
  await db
    .insertInto('project_view_prefs')
    .values(
      [pat, ann].map((who) => ({
        workspace_id: a.workspaceId,
        project_id: annsProject,
        user_id: who.userId,
        default_kind: 'board',
      })),
    )
    .execute();

  // A passkey each (D-566): pat's name and days ride out, never the key or the authenticator's name for it.
  const passkey = await aPasskeyRow(db, pat.userId, { name: 'Pat’s laptop' });
  await aPasskeyRow(db, ann.userId, { name: 'ann’s own key' });

  // pat's secrets, each in its own table: none may ride out.
  const passwordHash = `scrypt:${crypto.randomUUID()}`;
  await db
    .insertInto('accounts')
    .values({
      account_id: pat.userId,
      provider_id: 'credential',
      user_id: pat.userId,
      password: passwordHash,
    })
    .execute();
  const totpSecret = `sealed-${crypto.randomUUID()}`;
  await db
    .insertInto('two_factors')
    .values({ user_id: pat.userId, secret: totpSecret, backup_codes: `codes-${totpSecret}` })
    .execute();
  const { token } = await aSession(db, clock, pat.userId);
  const tokenHash = (
    await db
      .selectFrom('sessions')
      .select('token_hash')
      .where('user_id', '=', pat.userId)
      .executeTakeFirstOrThrow()
  ).token_hash;
  const address = (
    await db
      .selectFrom('users')
      .select('email')
      .where('id', '=', pat.userId)
      .executeTakeFirstOrThrow()
  ).email;
  await db
    .updateTable('users')
    .set({ email_verified: true })
    .where('id', '=', pat.userId)
    .execute();
  await makeAndMailInvitation(
    db,
    clock,
    await requireWorkspaceMembership(db, pat.userId, a.workspaceId),
    { emails: [address, 'unrelated@example.test'] },
    { on: true, appUrl: 'https://purlay.test' },
  );
  return {
    store,
    a,
    b,
    c,
    pat,
    ann,
    qui,
    patA,
    patB,
    annOwn,
    quiOwn,
    left,
    before,
    regretted,
    passwordHash,
    totpSecret,
    token,
    tokenHash,
    passkey,
  };
};

describe('integration: exporting a person’s own data', () => {
  test('has the person’s items that are in the trash, said to be there and since when (D-508)', async () => {
    await withRollback(async (db) => {
      const { store, pat } = await aPersonWithAFootprint(db);
      const item = await db
        .selectFrom('work_items')
        .select(['id', 'deleted_at'])
        .where('created_by', '=', pat.userId)
        .orderBy('id')
        .executeTakeFirstOrThrow();
      const deletion = messageId(NOW);
      await db
        .updateTable('work_items')
        .set({ deleted_at: NOW, deletion_id: deletion })
        .where('id', '=', item.id)
        .execute();
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-personal-trash-')), 'out');
      await exportPerson(
        {
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
          personalCatalogue: personalExportCatalogue,
        },
        { id: pat.userId, username: pat.username },
        target,
      );
      const rows = await lines(target, 'work_items');
      expect(rows.find((row) => row['id'] === item.id)).toMatchObject({ deletion_id: deletion });
      expect(rows.filter((row) => row['deleted_at'] !== null)).toHaveLength(1);
      expect(rows.every((row) => !('deleted_by' in row))).toBe(true);
    });
  });

  test('holds what they wrote in a workspace that is suspended, as before (D-569)', async () => {
    await withRollback(async (db) => {
      const { store, pat, a } = await aPersonWithAFootprint(db);
      const written = async (): Promise<unknown> => {
        const target = join(await mkdtemp(join(tmpdir(), 'purlay-suspended-')), 'out');
        await exportPerson(
          {
            database: db,
            clock,
            log: aRecordingLogger().log,
            storage: store,
            personalCatalogue: personalExportCatalogue,
          },
          { id: pat.userId, username: pat.username },
          target,
        );
        return [await lines(target, 'messages'), await lines(target, 'attachments')];
      };
      const before = await written();
      expect(JSON.stringify(before)).toContain(a.workspaceId);
      await markSuspended(db, a.workspaceId, NOW);
      expect(await written()).toEqual(before);
    });
  });

  test('an unverified address cannot export someone else’s received invitation evidence', async () => {
    await withRollback(async (db) => {
      const { store, pat } = await aPersonWithAFootprint(db);
      await db
        .updateTable('users')
        .set({ email_verified: false })
        .where('id', '=', pat.userId)
        .execute();
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-unverified-receipts-')), 'out');
      await exportPerson(
        {
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
          personalCatalogue: personalExportCatalogue,
        },
        { id: pat.userId, username: pat.username },
        target,
      );
      expect(await lines(target, 'workspace_invitation_recipients')).toEqual([]);
      expect(await lines(target, 'workspace_invitation_mail_attempts')).toEqual([]);
    });
  });

  test('holds exactly their rows, the places they name, and nothing of anybody else’s', async () => {
    await withRollback(async (db) => {
      const {
        store,
        a,
        b,
        c,
        pat,
        ann,
        qui,
        patA,
        patB,
        annOwn,
        quiOwn,
        left,
        before,
        regretted,
        passwordHash,
        totpSecret,
        token,
        tokenHash,
        passkey,
      } = await aPersonWithAFootprint(db);

      const target = join(await mkdtemp(join(tmpdir(), 'purlay-personal-')), 'out');
      const { path, manifest } = await exportPerson(
        {
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
          personalCatalogue: personalExportCatalogue,
        },
        { id: pat.userId, username: pat.username },
        target,
      );
      expect(path).toBe(target);
      const receipts = await lines(target, 'thread_reads');
      expect(receipts).toHaveLength(2);
      expect(receipts.every((row) => row['user_id'] === pat.userId)).toBe(true);
      const memberships = await lines(target, 'channel_read_scopes');
      expect(
        memberships.every(
          (row) => new Date(String(row['unread_since'])).toISOString() === NOW.toISOString(),
        ),
      ).toBe(true);
      expect(memberships.every((row) => typeof row['thread_read_baseline_id'] === 'string')).toBe(
        true,
      );
      expect(Value.Check(PersonalExportManifest, manifest)).toBe(true);
      expect(JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8'))).toEqual(manifest);
      expect((await readdir(target)).sort()).toEqual(
        [
          ...personalExportCatalogue.order.map((table) => `${table}.ndjson`),
          'blobs',
          'manifest.json',
        ].sort(),
      );

      // Every table written, its count its file's, none empty, each row pat's and only the columns decided.
      for (const table of personalExportCatalogue.order) {
        const rows = await lines(target, table);
        expect({ table, rows: rows.length }).toEqual({ table, rows: manifest.tables[table] ?? -1 });
        expect({ table, empty: rows.length === 0 }).toEqual({ table, empty: false });
        const decided = Object.entries(personalExportCatalogue.table(table).columns)
          .filter(([, kind]) => kind === 'export')
          .map(([column]) => column)
          .sort();
        for (const row of rows) {
          expect({ table, columns: Object.keys(row).sort() }).toEqual({ table, columns: decided });
          for (const column of ['user_id', 'sender_id', 'added_by', 'uploader_id', 'lead_id']) {
            if (column in row)
              expect({ table, [column]: row[column] }).toEqual({ table, [column]: pat.userId });
          }
        }
      }

      // The messages are exactly those the database says pat wrote and did not delete.
      const written = await db
        .selectFrom('messages')
        .select('id')
        .where('sender_id', '=', pat.userId)
        .where('deleted_at', 'is', null)
        .orderBy('id')
        .execute();
      expect((await lines(target, 'messages')).map((row) => row['id'])).toEqual(
        written.map((row) => row.id),
      );
      expect(written.map((row) => row.id)).toContain(before.message.id);
      expect(written).toHaveLength(3);

      // The work items are exactly those pat made or was given, and the projects those pat leads.
      const items = await db
        .selectFrom('work_items')
        .select('id')
        .where((where) =>
          where.or([where('created_by', '=', pat.userId), where('assignee_id', '=', pat.userId)]),
        )
        .orderBy('id')
        .execute();
      expect((await lines(target, 'work_items')).map((row) => row['id'])).toEqual(
        items.map((row) => row.id),
      );
      expect(items).toHaveLength(4);
      const led = await db
        .selectFrom('projects')
        .select('id')
        .where('lead_id', '=', pat.userId)
        .execute();
      expect((await lines(target, 'projects')).map((row) => row['id'])).toEqual(
        led.map((row) => row.id),
      );
      expect(led).toHaveLength(1);
      expect(
        (await lines(target, 'my_work_placements')).map((row) => [row['user_id'], row['section']]),
      ).toEqual([[pat.userId, 'today']]);
      expect(
        (await lines(target, 'work_item_reminders')).map((row) => [
          row['user_id'],
          row['days_before'],
        ]),
      ).toEqual([[pat.userId, 3]]);
      const ideas = await lines(target, 'ideas');
      expect(ideas.map((row) => [row['title'], row['author_id']])).toEqual([
        ['pat’s idea', pat.userId],
      ]);
      expect(ideas.every((row) => !('decided_by' in row) && !('scored_by' in row))).toBe(true);
      expect((await lines(target, 'idea_notes')).map((row) => row['body'])).toEqual([
        'pat notes',
        'pat notes',
      ]);
      for (const table of ['idea_votes', 'idea_followers', 'idea_views'] as const)
        expect([table, (await lines(target, table)).map((row) => row['user_id'])]).toEqual([
          table,
          [pat.userId],
        ]);
      expect((await lines(target, 'workspace_saved_views')).map((row) => row['name'])).toEqual([
        'pat’s own',
      ]);
      expect((await lines(target, 'project_saved_views')).map((row) => row['definition'])).toEqual([
        PATS_VIEW_DEFINITION,
      ]);

      // Every place a row names is there, and no other.
      const channels = new Set((await lines(target, 'channels')).map((row) => row['id']));
      const workspaces = new Set((await lines(target, 'workspaces')).map((row) => row['id']));
      for (const table of personalExportCatalogue.order) {
        for (const row of await lines(target, table)) {
          if (typeof row['channel_id'] === 'string')
            expect(channels.has(row['channel_id'])).toBe(true);
          if (typeof row['workspace_id'] === 'string')
            expect(workspaces.has(row['workspace_id'])).toBe(true);
        }
      }
      expect([...channels].sort()).toEqual([a.channelId, b.channelId, left.id].sort());
      expect([...workspaces].sort()).toEqual([a.workspaceId, b.workspaceId].sort());

      // pat alone, with the address; nobody else's anything, and no secret of pat's.
      const people = await lines(target, 'users');
      expect(people).toHaveLength(1);
      expect(people[0]).toMatchObject({ id: pat.userId, username: pat.username });
      expect(String(people[0]?.['email'])).toContain('@');
      let everything = '';
      for (const file of await readdir(target)) {
        if (file !== 'blobs') everything += await readFile(join(target, file), 'utf8');
      }
      for (const blob of await readdir(join(target, 'blobs'))) {
        everything += await readFile(join(target, 'blobs', blob), 'utf8');
      }
      for (const absent of [
        'ann wrote this first',
        'qui wrote this first',
        'zed alone in c',
        'ann in acme',
        'ann is told',
        'qui in beta',
        'ann leads it',
        'regretted words',
        'copied words',
        regretted.message.id,
        ann.userId,
        ann.username,
        qui.userId,
        qui.username,
        annOwn.message,
        annOwn.file,
        quiOwn.file,
        c.workspaceId,
        c.channelId,
        passwordHash,
        totpSecret,
        token,
        tokenHash,
        passkey.credentialId,
        passkey.publicKey.toString('base64'),
        passkey.publicKey.toString('hex'),
        'ann’s own key',
      ]) {
        expect({ absent, found: everything.includes(absent) }).toEqual({ absent, found: false });
      }
      for (const present of [
        'pat in acme',
        'pat in beta',
        'said before leaving',
        'mentions',
        'pat is told',
        'handed to pat',
        'pat handed on',
        'pat leads it',
      ]) {
        expect(everything).toContain(present);
      }

      // pat's files, byte for byte, owner-only; nobody else's.
      expect(manifest.blobs).toMatchObject({ count: 2, removed: [], missing: [] });
      expect((await readdir(join(target, 'blobs'))).sort()).toEqual([patA.file, patB.file].sort());
      expect(await readFile(join(target, 'blobs', patA.file), 'utf8')).toBe('pat in acme');
      expect((await stat(target)).mode & 0o777).toBe(0o700);
      expect((await stat(join(target, 'messages.ndjson'))).mode & 0o777).toBe(0o600);
    });
  });

  test('a person who wrote nothing: every file there, empty, and their own row', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['new']);
      const person = member(room, 'new');
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-personal-')), 'out');
      const { manifest } = await exportPerson(
        {
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: aMemoryStore(),
          personalCatalogue: personalExportCatalogue,
        },
        { id: person.userId, username: person.username },
        target,
      );
      expect(manifest.tables).toMatchObject({ users: 1, messages: 0, attachments: 0 });
      expect(await lines(target, 'messages')).toEqual([]);
      expect(manifest.blobs).toEqual({ count: 0, bytes: 0, removed: [], missing: [] });
    });
  });

  test('every table and every column of the catalogue is decided on', async () => {
    // The compile-time half: the composition root does not compile while a table of the schema is undecided.
    expect(EVERY_TABLE_DECIDED_FOR_PEOPLE).toBe(true);
    await withRollback(async (db) => {
      const { rows } = await sql<{ table: string; columns: string[] }>`
        select table_name as table, array_agg(column_name::text order by column_name) as columns
        from information_schema.columns where table_schema = 'public'
        group by table_name
      `.execute(db);
      const decided = [
        ...personalExportCatalogue.order,
        ...Object.keys(EXCLUDED_FROM_PERSONAL_EXPORT),
      ];
      expect(
        rows
          .map((row) => row.table)
          .filter((table) => !MIGRATOR_TABLES.includes(table))
          .sort(),
      ).toEqual([...decided].sort());
      for (const row of rows) {
        if (!personalExportCatalogue.order.some((name) => name === row.table)) continue;
        expect({ table: row.table, columns: row.columns }).toEqual({
          table: row.table,
          columns: Object.keys(
            personalExportCatalogue.table(row.table as keyof Database).columns,
          ).sort(),
        });
      }
    });
  });
});

/**
 * The shape of what a person's export writes, held still so that moving its catalogue between modules (D-250)
 * cannot change a file unseen: the tables in the order the manifest lists them, which is the order they are
 * written in, and for each how many rows the fixture gives it and the columns of those rows. The values are
 * random or time-bound; the shape is not.
 */
const shapeOf = async (
  directory: string,
  tables: Readonly<Record<string, number>>,
): Promise<Record<string, unknown>> => {
  const shape: Record<string, unknown> = {};
  for (const table of Object.keys(tables)) {
    const rows = await lines(directory, table);
    shape[table] = { rows: rows.length, columns: Object.keys(rows[0] ?? {}).sort() };
  }
  return { order: Object.keys(tables), files: (await readdir(directory)).sort(), tables: shape };
};

describe('integration: the shape of a person’s export', () => {
  test('is the one it has always written', async () => {
    await withRollback(async (db) => {
      const { store, pat } = await aPersonWithAFootprint(db);
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-personal-shape-')), 'out');
      const { manifest } = await exportPerson(
        {
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
          personalCatalogue: personalExportCatalogue,
        },
        { id: pat.userId, username: pat.username },
        target,
      );
      expect(await shapeOf(target, manifest.tables)).toEqual(FROZEN_SHAPE);
    });
  });
});

describe('integration: a person’s export that fails', () => {
  test('is no export, and leaves nothing named as one: the directory is abandoned and the error is the store’s', async () => {
    await withRollback(async (db) => {
      const { store, pat } = await aPersonWithAFootprint(db);
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-personal-failed-')), 'out');
      const error = new Error('the store is down');
      store.failing('get', error);
      const result = await exportPerson(
        {
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
          personalCatalogue: personalExportCatalogue,
        },
        { id: pat.userId, username: pat.username },
        target,
      ).then(
        () => null,
        (failure: unknown) => failure,
      );
      expect(result).toBe(error);
      expect(
        await stat(target).then(
          () => 'there',
          () => 'absent',
        ),
      ).toBe('absent');
    });
  });
});

/**
 * As written when this test was made, before the catalogue moved between modules. A change that is meant says so
 * by changing this, in the same pull request, with the reason. (`person_blocks` is whom a person blocks, D-478;
 * `content_reports` is what a person reported, D-479; `google_made` is the Google sign-in change's: a column of
 * `users` it added to a person's own export after this was first frozen; `away_chosen` is away presence's, D-257;
 * `message_attachments` is chat's link of a file to its message and channel, which `attachments` carried as two
 * columns until chat/0005; `inbox_entries` is the core's inbox of what modules told a person, D-286; `work_items` is issues' table as projects
 * holds it, its `status` now `state`, D-364; with `projects` it holds what the person was given or leads as well as what
 * they made, and so no longer who made an item, which may be somebody else.)
 * The projects' tables come before chat's since chat lists projects as an optional partner and the registry starts a
 * module's partners first (D-391): the same tables and columns, written in another order, each its own file.
 */
// D-300 adds membership/invitation access metadata so exports preserve the restricted authority.
// Design §6.28 adds `work_items.rank`, an item's place among its siblings in the manual order.
// D-377 adds a person's own saved views and default views, and the default view of a project they lead.
// D-450 adds the ideas and notes a person wrote, without who scored or decided an idea, and their votes, follows and seen marks.
// D-562 adds the ways a person signs in and when they last did, without the password's hash or a provider's id for them.
// D-508 adds where an item in the trash stands: since when, in which deletion, and the parent it was deleted from.
const FROZEN_SHAPE: Record<string, unknown> = {
  order: [
    'users',
    'accounts',
    'passkeys',
    'workspaces',
    'workspace_members',
    'inbox_entries',
    'workspace_invitation_recipients',
    'workspace_invitation_mail_attempts',
    'projects',
    'work_items',
    'work_item_comments',
    'work_item_followers',
    'project_saved_views',
    'workspace_saved_views',
    'project_view_prefs',
    'my_work_placements',
    'work_item_reminders',
    'ideas',
    'idea_notes',
    'idea_votes',
    'idea_followers',
    'idea_views',
    'channels',
    'channel_members',
    'messages',
    'reactions',
    'attachments',
    'message_attachments',
    'saved_messages',
    'saved_searches',
    'channel_read_scopes',
    'thread_reads',
    'channel_groups',
    'channel_group_channels',
    'channel_level_timers',
    'thread_follows',
    'person_blocks',
    'content_reports',
    'channel_bookmarks',
  ],
  files: [
    'accounts.ndjson',
    'attachments.ndjson',
    'blobs',
    'channel_bookmarks.ndjson',
    'channel_group_channels.ndjson',
    'channel_groups.ndjson',
    'channel_level_timers.ndjson',
    'channel_members.ndjson',
    'channel_read_scopes.ndjson',
    'channels.ndjson',
    'content_reports.ndjson',
    'idea_followers.ndjson',
    'idea_notes.ndjson',
    'idea_views.ndjson',
    'idea_votes.ndjson',
    'ideas.ndjson',
    'inbox_entries.ndjson',
    'manifest.json',
    'message_attachments.ndjson',
    'messages.ndjson',
    'my_work_placements.ndjson',
    'passkeys.ndjson',
    'person_blocks.ndjson',
    'project_saved_views.ndjson',
    'project_view_prefs.ndjson',
    'projects.ndjson',
    'reactions.ndjson',
    'saved_messages.ndjson',
    'saved_searches.ndjson',
    'thread_follows.ndjson',
    'thread_reads.ndjson',
    'users.ndjson',
    'work_item_comments.ndjson',
    'work_item_followers.ndjson',
    'work_item_reminders.ndjson',
    'work_items.ndjson',
    'workspace_invitation_mail_attempts.ndjson',
    'workspace_invitation_recipients.ndjson',
    'workspace_members.ndjson',
    'workspace_saved_views.ndjson',
    'workspaces.ndjson',
  ],
  tables: {
    accounts: {
      rows: 1,
      columns: ['created_at', 'id', 'last_sign_in_at', 'provider_id', 'updated_at'],
    },
    passkeys: {
      rows: 1,
      columns: ['created_at', 'last_sign_in_at', 'name'],
    },
    inbox_entries: {
      rows: 1,
      columns: [
        'created_at',
        'id',
        'kind',
        'module',
        'params',
        'read_at',
        'subject_id',
        'subject_type',
        'user_id',
        'workspace_id',
      ],
    },
    workspace_invitation_recipients: {
      rows: 1,
      columns: [
        'applicant_user_id',
        'created_at',
        'email',
        'id',
        'joined_at',
        'locale',
        'requested_at',
        'workspace_id',
      ],
    },
    workspace_invitation_mail_attempts: {
      rows: 1,
      columns: [
        'created_at',
        'failure',
        'finished_at',
        'id',
        'recipient_id',
        'result',
        'workspace_id',
      ],
    },
    users: {
      rows: 1,
      columns: [
        'admission_decided_at',
        'admission_requires_verified_email',
        'admission_state',
        'avatar_url',
        'away_chosen',
        'created_at',
        'deleted_at',
        'display_name',
        'email',
        'email_sign_in_at',
        'email_verified',
        'github_connected_at',
        'github_id',
        'github_login',
        'google_made',
        'id',
        'is_server_admin',
        'locale',
        'missed_mail_since',
        'password_link_seen_at',
        'password_link_used_at',
        'quiet_days',
        'quiet_from',
        'quiet_to',
        'status_emoji',
        'status_text',
        'status_until',
        'suspended_at',
        'time_zone',
        'title',
        'two_factor_enabled',
        'updated_at',
        'username',
        'waiting_letter_at',
        'waiting_letters',
        'waiting_told_until',
      ],
    },
    workspaces: {
      rows: 2,
      columns: ['id', 'name', 'slug'],
    },
    workspace_members: {
      rows: 2,
      columns: [
        'access_kind',
        'deep_work_until',
        'guest_expires_at',
        'guest_modules',
        'guest_since',
        'id',
        'is_deep_work_active',
        'joined_at',
        'role',
        'user_id',
        'workspace_id',
      ],
    },
    content_reports: {
      rows: 1,
      columns: ['created_at', 'id', 'message_id', 'note', 'reason', 'reporter_id', 'workspace_id'],
    },
    channels: {
      rows: 3,
      columns: ['id', 'name', 'type', 'workspace_id'],
    },
    channel_members: {
      rows: 2,
      columns: [
        'channel_id',
        'id',
        'joined_at',
        'last_read_message_id',
        'notification_level',
        'starred_at',
        'user_id',
      ],
    },
    messages: {
      rows: 3,
      columns: [
        'channel_id',
        'content',
        'created_at',
        'edited_at',
        'id',
        'is_question',
        'message_type',
        'metadata',
        'parent_id',
        'priority',
        'sender_id',
        'updated_at',
        'workspace_id',
      ],
    },
    reactions: {
      rows: 2,
      columns: ['created_at', 'emoji', 'id', 'message_id', 'user_id'],
    },
    attachments: {
      rows: 2,
      columns: [
        'created_at',
        'file_name',
        'height',
        'id',
        'kind',
        'mime_type',
        'size_bytes',
        'uploader_id',
        'width',
        'workspace_id',
      ],
    },
    message_attachments: {
      rows: 2,
      columns: ['attachment_id', 'channel_id', 'message_id', 'workspace_id'],
    },
    saved_messages: {
      rows: 2,
      columns: [
        'channel_id',
        'id',
        'message_id',
        'saved_at',
        'state',
        'updated_at',
        'user_id',
        'workspace_id',
      ],
    },
    saved_searches: {
      rows: 2,
      columns: ['created_at', 'id', 'name', 'query', 'user_id', 'workspace_id'],
    },
    channel_read_scopes: {
      rows: 2,
      columns: [
        'channel_id',
        'thread_read_baseline_id',
        'unread_history_from',
        'unread_since',
        'user_id',
      ],
    },
    thread_reads: {
      rows: 2,
      columns: ['channel_id', 'last_read_message_id', 'read_at', 'root_id', 'user_id'],
    },
    channel_groups: {
      rows: 2,
      columns: ['collapsed', 'id', 'name', 'user_id', 'workspace_id'],
    },
    channel_group_channels: {
      rows: 2,
      columns: ['channel_id', 'group_id', 'user_id'],
    },
    channel_level_timers: {
      rows: 2,
      columns: ['channel_id', 'ends_at', 'then_level', 'user_id'],
    },
    thread_follows: {
      rows: 2,
      columns: ['channel_id', 'following', 'message_id', 'updated_at', 'user_id', 'workspace_id'],
    },
    person_blocks: { rows: 1, columns: ['blocked_user_id', 'created_at', 'user_id'] },
    channel_bookmarks: {
      rows: 2,
      columns: ['added_at', 'added_by', 'channel_id', 'id', 'title', 'url', 'workspace_id'],
    },
    projects: {
      rows: 1,
      columns: [
        'archived_at',
        'created_at',
        'default_kind',
        'default_view_id',
        'description',
        'due_on',
        'id',
        'key',
        'last_item_number',
        'lead_id',
        'name',
        'starts_on',
        'template_name',
        'updated_at',
        'workspace_id',
      ],
    },
    work_item_comments: {
      rows: 2,
      columns: [
        'author_id',
        'body',
        'created_at',
        'edited_at',
        'id',
        'item_id',
        'kind',
        'workspace_id',
      ],
    },
    work_item_followers: {
      rows: 2,
      columns: ['created_at', 'item_id', 'user_id', 'workspace_id'],
    },
    workspace_saved_views: {
      rows: 1,
      columns: [
        'created_at',
        'created_by',
        'definition',
        'id',
        'kind',
        'name',
        'name_key',
        'owner_id',
        'position',
        'updated_at',
        'visibility',
        'workspace_id',
      ],
    },
    project_saved_views: {
      rows: 1,
      columns: [
        'created_at',
        'created_by',
        'definition',
        'id',
        'kind',
        'name',
        'name_key',
        'owner_id',
        'position',
        'project_id',
        'updated_at',
        'visibility',
        'workspace_id',
      ],
    },
    project_view_prefs: {
      rows: 1,
      columns: [
        'default_kind',
        'default_view_id',
        'project_id',
        'updated_at',
        'user_id',
        'workspace_id',
      ],
    },
    ideas: {
      rows: 1,
      columns: [
        'actual',
        'author_id',
        'confidence',
        'created_at',
        'decided_at',
        'decision',
        'decision_reason',
        'effort',
        'environment',
        'expected',
        'id',
        'impact',
        'kind',
        'merged_into_id',
        'note',
        'number',
        'returned_at',
        'revisit_on',
        'scored_at',
        'severity',
        'source',
        'source_message_id',
        'status',
        'steps',
        'title',
        'updated_at',
        'workspace_id',
      ],
    },
    idea_notes: {
      rows: 2,
      columns: ['author_id', 'body', 'created_at', 'edited_at', 'id', 'idea_id', 'workspace_id'],
    },
    idea_votes: { rows: 1, columns: ['created_at', 'idea_id', 'user_id', 'workspace_id'] },
    idea_followers: { rows: 1, columns: ['created_at', 'idea_id', 'user_id', 'workspace_id'] },
    idea_views: { rows: 1, columns: ['idea_id', 'seen_at', 'user_id', 'workspace_id'] },
    work_item_reminders: {
      rows: 1,
      columns: [
        'created_at',
        'days_before',
        'id',
        'item_id',
        'remind_at',
        'told_for',
        'user_id',
        'workspace_id',
      ],
    },
    my_work_placements: {
      rows: 1,
      columns: [
        'created_at',
        'rank',
        'section',
        'updated_at',
        'user_id',
        'work_item_id',
        'workspace_id',
      ],
    },
    work_items: {
      rows: 4,
      columns: [
        'body',
        'body_format',
        'comment_count',
        'completed_at',
        'created_at',
        'deleted_at',
        'deleted_from_parent_id',
        'deletion_id',
        'depth',
        'due_on',
        'estimate_minutes',
        'id',
        'number',
        'parent_depth',
        'parent_id',
        'priority',
        'project_id',
        'rank',
        'remaining_minutes',
        'starts_on',
        'state',
        'status_id',
        'title',
        'type_id',
        'updated_at',
        'workspace_id',
      ],
    },
  },
};
