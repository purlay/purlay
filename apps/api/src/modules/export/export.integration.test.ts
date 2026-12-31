/**
 * A workspace export against the real database (D-27 §3, D-140). Two workspaces, every exported table
 * filled in both, a person in both, a direct message in the other one with somebody who is only there,
 * and a former member: the export of the first holds exactly the first's rows — not one id of the
 * second — every person its rows name and nobody else, a former member without the address or profile
 * they set after they left, and no secret anywhere in its bytes. The classification is bound to the
 * catalogue: a table or a column the database has and the export has not decided on fails here.
 *
 * @needs-modules chat, projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmod, mkdtemp, readdir, readFile, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  closeIntegrationDatabase,
  sql,
  withRollback,
  type Database,
  type Transaction,
} from '@purlay/db';
import { ExportManifest, messageId } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { fixedClock } from '../../platform/clock';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { atomicallyOn } from '../../platform/transactions';
import { aRecordingLogger } from '../../testing/doubles';
import { aRoom, type Room } from '../../testing/rooms';
import { aMemoryStore } from '../../testing/storage';
import { storeUpload } from '../attachments/uploads';
import { recordAudit } from '../audit/audit';
import { sendMessage } from '../../features/chat/messages/messages';
import { exportWorkspace, schemaOf } from './export';
import { everyChannel } from '../../features/chat/export';
import { MIGRATOR_TABLES } from './tables';
import { EVERY_TABLE_DECIDED, EXCLUDED_FROM_EXPORT, exportCatalogue } from '../../export-catalogue';
import { linkFile } from '../../testing/sent-files';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const NOW = new Date('2026-10-14T12:00:00.000Z');
const clock = fixedClock(NOW);
let tick = 0;
const next = (): Date => new Date(NOW.getTime() + (tick += 1));

const member = (room: Room, name: string): NonNullable<Room['members'][string]> => {
  const found = room.members[name];
  if (found === undefined) throw new Error(`no member ${name}`);
  return found;
};

/** Every exported table given at least one row in this room's workspace; what to look for after. */
/** The files the fixture's attachments name, kept as the store would. */
let store = aMemoryStore();

/** An item template's definition, an item with one under it (D-516): an export copies it as it is stored. */
const ITEM_TEMPLATE_DEFINITION = {
  v: 1,
  contains: false,
  items: [
    { key: 'a', title: 'Sürüm çıkar', dueOffsetDays: 10 },
    { key: 'b', parentKey: 'a', title: 'Notları yaz' },
  ],
};

/** Every Monday (D-521). */
const ITEM_REPEAT_RULE = { unit: 'week', every: 1, weekdays: [1] };

/** The shared view's definition, with the List table's sorts and columns (D-431): an export copies it as it is stored. */
const SHARED_VIEW_DEFINITION = {
  v: 1,
  only: 'mine',
  sorts: [
    { key: 'priority', dir: 'desc' },
    { key: 'due', dir: 'asc' },
  ],
  columns: { order: ['title', 'due'], widths: { title: 440 } },
};

const fill = async (
  db: Transaction,
  room: Room,
  as: string,
  other: string,
): Promise<{ secrets: string[]; ids: string[] }> => {
  const author = member(room, as);
  const where = { workspace_id: room.workspaceId, channel_id: room.channelId };
  const sent = await sendMessage(db, fixedClock(next()), author.context, {
    id: messageId(next()),
    content: `look @${member(room, other).username}`,
  });
  const id = sent.message.id;
  await db
    .insertInto('reactions')
    .values({ message_id: id, user_id: member(room, other).userId, emoji: '👍' })
    .execute();
  await db
    .insertInto('message_versions')
    .values({
      id: messageId(next()),
      ...where,
      message_id: id,
      content: 'before',
      replaced_at: next(),
    })
    .execute();
  await db
    .insertInto('pinned_messages')
    .values({ ...where, message_id: id, pinned_by: author.userId })
    .execute();
  await db
    .insertInto('channel_bookmarks')
    .values({
      id: messageId(next()),
      ...where,
      url: 'https://docs.example.com/runbook',
      title: 'Runbook',
      added_by: member(room, other).userId,
    })
    .execute();
  // Projects' own tables: a project the other leads, its type and status, an item in it made by the author and given to
  // the other, and a template the author saved; never the other workspace's.
  const inWorkspace = { workspace_id: room.workspaceId };
  const project = messageId(next());
  await db
    .insertInto('projects')
    .values({
      id: project,
      ...inWorkspace,
      name: 'Runbooks',
      key: 'RUN',
      lead_id: member(room, other).userId,
      created_by: author.userId,
    })
    .execute();
  const type = messageId(next());
  await db
    .insertInto('project_types')
    .values({
      id: type,
      ...inWorkspace,
      project_id: project,
      name: 'Task',
      position: 0,
      glyph: 'task',
    })
    .execute();
  const status = messageId(next());
  await db
    .insertInto('project_statuses')
    .values({
      id: status,
      ...inWorkspace,
      project_id: project,
      name: 'To do',
      position: 0,
      category: 'open',
    })
    .execute();
  const item = messageId(next());
  await db
    .insertInto('work_items')
    .values({
      id: item,
      ...inWorkspace,
      title: 'Fix the runbook',
      body: 'It says restart twice.',
      assignee_id: member(room, other).userId,
      created_by: author.userId,
      project_id: project,
      number: 1,
      rank: 'V',
      type_id: type,
      status_id: status,
    })
    .execute();
  // A comment on it, and its author following it (D-366).
  await db
    .insertInto('work_item_comments')
    .values({
      id: messageId(next()),
      ...inWorkspace,
      item_id: item,
      author_id: author.userId,
      body: 'Done twice.',
    })
    .execute();
  await db
    .insertInto('work_item_followers')
    .values({ ...inWorkspace, item_id: item, user_id: author.userId })
    .execute();
  // An item in no project that the first blocks, linked by the author (plan G2).
  const blocked = messageId(next());
  await db
    .insertInto('work_items')
    .values({ id: blocked, ...inWorkspace, title: 'Restart once', created_by: null })
    .execute();
  await db
    .insertInto('work_item_links')
    .values({
      id: messageId(next()),
      ...inWorkspace,
      kind: 'blocks',
      source_id: item,
      target_id: blocked,
      created_by: author.userId,
    })
    .execute();
  // A label the author made in the project, which the first item wears (D-439).
  const label = messageId(next());
  await db
    .insertInto('project_labels')
    .values({
      id: label,
      ...inWorkspace,
      project_id: project,
      name: 'Acil',
      name_key: 'acil',
      tone: 'red',
      position: 0,
      created_by: author.userId,
    })
    .execute();
  await db
    .insertInto('work_item_labels')
    .values({
      ...inWorkspace,
      project_id: project,
      work_item_id: item,
      label_id: label,
      position: 0,
    })
    .execute();
  // Two fields the author made in the project, a select with an option the first item ticks and a person field that names the
  // other on it, so the export names the person a value holds (D-457).
  const stage = messageId(next());
  const open = messageId(next());
  const reviewer = messageId(next());
  await db
    .insertInto('project_fields')
    .values([
      {
        id: stage,
        ...inWorkspace,
        project_id: project,
        name: 'Aşama',
        name_key: 'aşama',
        kind: 'select',
        position: 0,
        created_by: author.userId,
      },
      {
        id: reviewer,
        ...inWorkspace,
        project_id: project,
        name: 'Gözden geçiren',
        name_key: 'gözden geçiren',
        kind: 'person',
        position: 1,
        created_by: author.userId,
      },
    ])
    .execute();
  await db
    .insertInto('project_field_options')
    .values({
      id: open,
      ...inWorkspace,
      field_id: stage,
      kind: 'select',
      name: 'Açık',
      name_key: 'açık',
      tone: 'green',
      position: 0,
    })
    .execute();
  await db
    .insertInto('work_item_field_choices')
    .values({
      ...inWorkspace,
      project_id: project,
      work_item_id: item,
      field_id: stage,
      kind: 'select',
      option_id: open,
      position: 0,
    })
    .execute();
  await db
    .insertInto('work_item_field_values')
    .values({
      ...inWorkspace,
      project_id: project,
      work_item_id: item,
      field_id: reviewer,
      kind: 'person',
      user_id: member(room, other).userId,
    })
    .execute();
  // An idea the author captured and the other decided, with its number, a vote, a follow, a note, its history and the item it
  // became; and the other's seen mark, which is theirs alone and so in their own export, not here (D-450).
  const idea = messageId(next());
  await db
    .insertInto('idea_counters')
    .values({ ...inWorkspace, last_number: 1 })
    .execute();
  await db
    .insertInto('ideas')
    .values({
      id: idea,
      ...inWorkspace,
      number: 1,
      kind: 'bug',
      title: 'Yeniden başlatma iki kez',
      severity: 'high',
      steps: ['Aç', 'Yeniden başlat'],
      source: 'web',
      status: 'decided',
      decision: 'do',
      decided_by: member(room, other).userId,
      decided_at: NOW,
      impact: 3,
      effort: 1,
      confidence: 2,
      scored_by: member(room, other).userId,
      scored_at: NOW,
      author_id: author.userId,
    })
    .execute();
  await db
    .insertInto('idea_votes')
    .values({ ...inWorkspace, idea_id: idea, user_id: member(room, other).userId })
    .execute();
  await db
    .insertInto('idea_followers')
    .values({ ...inWorkspace, idea_id: idea, user_id: author.userId })
    .execute();
  await db
    .insertInto('idea_views')
    .values({ ...inWorkspace, idea_id: idea, user_id: member(room, other).userId, seen_at: NOW })
    .execute();
  await db
    .insertInto('idea_notes')
    .values({
      id: messageId(next()),
      ...inWorkspace,
      idea_id: idea,
      author_id: member(room, other).userId,
      body: 'Önemli',
    })
    .execute();
  await db
    .insertInto('idea_events')
    .values({
      id: messageId(next()),
      ...inWorkspace,
      idea_id: idea,
      kind: 'decided',
      actor_id: member(room, other).userId,
      to_value: 'do',
      occurred_at: NOW,
    })
    .execute();
  await db
    .insertInto('idea_work_items')
    .values({ ...inWorkspace, idea_id: idea, work_item_id: item, created_by: author.userId })
    .execute();
  // The GitHub issue the idea's work was linked to, by the author (D-454); the attempts to open one are never exported.
  await db
    .insertInto('work_item_github_links')
    .values({
      ...inWorkspace,
      work_item_id: item,
      repository_id: '77',
      repository_full_name: 'acme/api',
      kind: 'issue',
      number: 1,
      title: 'An issue',
      state: 'open',
      state_at: NOW,
      origin: 'linked',
      created_by: author.userId,
    })
    .execute();
  // A recorded change of the project, by the author (D-375).
  await db
    .insertInto('project_events')
    .values({
      id: messageId(next()),
      ...inWorkspace,
      project_id: project,
      occurred_at: NOW,
      kind: 'archived',
      actor_id: author.userId,
    })
    .execute();
  // A view the author shared with the workspace (D-547), and the other's own, which this export does not hold.
  await db
    .insertInto('workspace_saved_views')
    .values(
      (['shared', 'personal'] as const).map((visibility) => ({
        id: messageId(next()),
        ...inWorkspace,
        visibility,
        owner_id: visibility === 'shared' ? null : member(room, other).userId,
        created_by: visibility === 'shared' ? author.userId : member(room, other).userId,
        name: visibility,
        name_key: visibility,
        kind: 'list',
        definition: JSON.stringify({ v: 1 }),
        position: 0,
      })),
    )
    .execute();
  // A view the author shared with the project, which the export holds; the other's own view and default view, which it does
  // not: a person's working state is in their own export alone (D-377).
  const sharedView = messageId(next());
  await db
    .insertInto('project_saved_views')
    .values([
      {
        id: sharedView,
        ...inWorkspace,
        project_id: project,
        visibility: 'shared',
        created_by: author.userId,
        name: 'Bu hafta',
        name_key: 'bu hafta',
        kind: 'board',
        definition: JSON.stringify(SHARED_VIEW_DEFINITION),
        position: 0,
      },
      {
        id: messageId(next()),
        ...inWorkspace,
        project_id: project,
        visibility: 'personal',
        owner_id: member(room, other).userId,
        created_by: member(room, other).userId,
        name: 'Gizli',
        name_key: 'gizli',
        kind: 'list',
        definition: JSON.stringify({ v: 1 }),
        position: 0,
      },
    ])
    .execute();
  await db
    .updateTable('projects')
    .set({ default_view_id: sharedView })
    .where('id', '=', project)
    .execute();
  await db
    .insertInto('project_view_prefs')
    .values({
      ...inWorkspace,
      project_id: project,
      user_id: member(room, other).userId,
      default_kind: 'board',
    })
    .execute();
  const itemTemplate = messageId(next());
  await db
    .insertInto('project_item_templates')
    .values({
      id: itemTemplate,
      ...inWorkspace,
      project_id: project,
      name: 'Sürüm',
      name_key: 'sürüm',
      definition: JSON.stringify(ITEM_TEMPLATE_DEFINITION),
      position: 0,
      created_by: author.userId,
    })
    .execute();
  // An item that repeats, set by the author (D-521): made on two days, the item of the first deleted for good since.
  const repeat = messageId(next());
  await db
    .insertInto('project_item_repeats')
    .values({
      id: repeat,
      ...inWorkspace,
      project_id: project,
      definition: JSON.stringify(ITEM_TEMPLATE_DEFINITION),
      rule: JSON.stringify(ITEM_REPEAT_RULE),
      starts_on: '2027-01-04',
      next_on: '2027-01-18',
      created_by: author.userId,
    })
    .execute();
  await db
    .insertInto('project_item_repeat_runs')
    .values([
      { repeat_id: repeat, occurs_on: '2027-01-04', ...inWorkspace },
      { repeat_id: repeat, occurs_on: '2027-01-11', ...inWorkspace, item_id: item },
    ])
    .execute();
  const template = messageId(next());
  await db
    .insertInto('project_templates')
    .values({
      id: template,
      ...inWorkspace,
      name: 'Runbook review',
      definition: JSON.stringify({ version: 1, types: [], statuses: [], items: [] }),
      created_by: author.userId,
    })
    .execute();
  // Stored as an upload is, so its key is the one production writes — not one a test made up (#84).
  const fileId = messageId(next());
  await storeUpload(
    { atomically: atomicallyOn(db), storage: store, log: aRecordingLogger().log },
    await requireWorkspaceMembership(db, author.userId, room.workspaceId),
    { id: fileId, name: 'plan.pdf', bytes: new Uint8Array(10).fill(7) },
  );
  const { storage_key: storageKey } = await db
    .selectFrom('attachments')
    .select('storage_key')
    .where('id', '=', fileId)
    .where('workspace_id', '=', room.workspaceId)
    .executeTakeFirstOrThrow();
  const incident = messageId(next());
  await db
    .insertInto('incidents')
    .values({
      id: incident,
      ...where,
      severity: 2,
      declared_by: author.userId,
      declared_at: next(),
    })
    .execute();
  await linkFile(db, {
    id: fileId,
    workspaceId: room.workspaceId,
    messageId: id,
    channelId: room.channelId,
  });
  await db
    .insertInto('incident_updates')
    .values({
      id: messageId(next()),
      incident_id: incident,
      actor_id: author.userId,
      kind: 'declared',
      to_value: 'investigating',
      at: next(),
    })
    .execute();
  await db
    .insertInto('incident_responders')
    .values({
      incident_id: incident,
      channel_id: room.channelId,
      user_id: author.userId,
      added_by: author.userId,
      added_at: next(),
    })
    .execute();
  const feedSecret = `sealed-secret-${crypto.randomUUID()}`;
  await db
    .insertInto('github_repo_feeds')
    .values({
      id: messageId(next()),
      ...where,
      repository_id: Math.floor(Math.random() * 1e9),
      repository_full_name: `acme/${crypto.randomUUID().slice(0, 6)}`,
      events: ['push'],
      secret_encrypted: feedSecret,
      created_by: author.userId,
    })
    .execute();
  // The GitHub work the root points at (D-246): the channel's own record, in the export.
  await db
    .insertInto('github_links')
    .values({
      id: messageId(next()),
      ...where,
      root_id: id,
      repository_id: 77,
      repository_full_name: 'acme/api',
      kind: 'issue',
      number: 12,
      title: 'Retry with jitter',
      state: 'open',
      state_at: next(),
      origin: 'created',
      created_by: author.userId,
      created_at: next(),
    })
    .execute();
  const tokenHash = (crypto.randomUUID() + crypto.randomUUID()).replace(/-/g, '');
  await db
    .insertInto('workspace_invitations')
    .values({
      id: messageId(next()),
      workspace_id: room.workspaceId,
      created_by: author.userId,
      token_hash: tokenHash,
      created_at: NOW,
      expires_at: new Date(NOW.getTime() + 86_400_000),
    })
    .execute();
  await recordAudit(db, clock, {
    workspaceId: room.workspaceId,
    actorUserId: author.userId,
    action: 'channel.created',
    targetType: 'channel',
    targetId: room.channelId,
  });
  const outgoingId = crypto.randomUUID();
  const outgoingSecret = `outgoing-secret-${crypto.randomUUID()}`;
  const outgoingUrl = `https://example.com/${crypto.randomUUID()}`;
  await db
    .insertInto('outgoing_webhooks')
    .values({
      id: outgoingId,
      ...where,
      name: 'External CI',
      url: outgoingUrl,
      secret_encrypted: outgoingSecret,
      events: ['message.created'],
      created_by: author.userId,
      created_at: NOW,
    })
    .execute();
  return {
    secrets: [feedSecret, tokenHash, storageKey, outgoingSecret, outgoingUrl],
    ids: [
      id,
      fileId,
      incident,
      item,
      itemTemplate,
      outgoingId,
      project,
      repeat,
      type,
      status,
      template,
    ],
  };
};

const lines = async (directory: string, table: string): Promise<Record<string, unknown>[]> =>
  (await readFile(join(directory, `${table}.ndjson`), 'utf8'))
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Record<string, unknown>);

describe('integration: exporting a workspace', () => {
  test('holds exactly its own rows, the people they name, and no secret', async () => {
    await withRollback(async (db) => {
      const a = await aRoom(db, ['pat', 'ann', 'fay']);
      const b = await aRoom(db, ['qui', 'pat2']);
      // pat is in both: b's second member row becomes pat's.
      const pat = member(a, 'pat');
      await db
        .updateTable('workspace_members')
        .set({ user_id: pat.userId })
        .where('user_id', '=', member(b, 'pat2').userId)
        .execute();
      await db
        .updateTable('channel_members')
        .set({ user_id: pat.userId })
        .where('user_id', '=', member(b, 'pat2').userId)
        .execute();
      // fay wrote in a, then left: a former member.
      const fay = member(a, 'fay');
      await sendMessage(db, fixedClock(next()), fay.context, {
        id: messageId(next()),
        content: 'before I go',
      });
      await db
        .updateTable('users')
        .set({ title: 'Set elsewhere, after', time_zone: 'Asia/Tokyo' })
        .where('id', '=', fay.userId)
        .execute();
      await db.deleteFrom('channel_members').where('user_id', '=', fay.userId).execute();
      await db.deleteFrom('workspace_members').where('user_id', '=', fay.userId).execute();
      const ours = await fill(db, a, 'pat', 'ann');
      const theirs = await fill(db, b, 'qui', 'pat2');

      const target = join(await mkdtemp(join(tmpdir(), 'purlay-export-')), 'acme');
      const workspace = await db
        .selectFrom('workspaces')
        .select(['id', 'slug', 'name'])
        .where('id', '=', a.workspaceId)
        .executeTakeFirstOrThrow();
      const { path, manifest } = await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        workspace,
        {
          kind: 'all',
          workspaceId: a.workspaceId,
          prepared: {
            chat: { channels: await everyChannel(db, a.workspaceId), filesLinked: true },
          },
        },
        target,
      );
      expect(path).toBe(target);
      expect(Value.Check(ExportManifest, manifest)).toBe(true);
      const onDisk = JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8')) as unknown;
      expect(onDisk).toEqual(manifest);

      // Every table written, each count its file's, and — the fixture's own check — none empty.
      const files = (await readdir(target)).sort();
      expect(files).toEqual(
        [
          ...exportCatalogue.order.map((table) => `${table}.ndjson`),
          'blobs',
          'manifest.json',
        ].sort(),
      );
      for (const table of exportCatalogue.order) {
        const rows = await lines(target, table);
        expect({ table, rows: rows.length }).toEqual({ table, rows: manifest.tables[table] ?? -1 });
        expect({ table, empty: rows.length === 0 }).toEqual({ table, empty: false });
        // Nothing of another workspace: any column naming one names this one.
        for (const row of rows) {
          if ('workspace_id' in row) expect(row['workspace_id']).toBe(a.workspaceId);
        }
      }

      expect((await lines(target, 'workspace_saved_views')).map((row) => row['name'])).toEqual([
        'shared',
      ]);
      expect((await lines(target, 'project_saved_views')).map((row) => row['definition'])).toEqual([
        SHARED_VIEW_DEFINITION,
      ]);
      expect(
        (await lines(target, 'project_item_templates')).map((row) => row['definition']),
      ).toEqual([ITEM_TEMPLATE_DEFINITION]);
      expect(await lines(target, 'project_item_repeats')).toMatchObject([
        { definition: ITEM_TEMPLATE_DEFINITION, rule: ITEM_REPEAT_RULE, next_on: '2027-01-18' },
      ]);
      expect(
        (await lines(target, 'project_item_repeat_runs')).map((row) => row['occurs_on']),
      ).toEqual(['2027-01-04', '2027-01-11']);

      // Not one byte of the other workspace's, and no secret of either.
      let everything = '';
      for (const file of files.filter(
        (name) => name.endsWith('.ndjson') || name.endsWith('.json'),
      )) {
        everything += await readFile(join(target, file), 'utf8');
      }
      for (const id of [...theirs.ids, b.workspaceId, b.channelId, member(b, 'qui').userId]) {
        expect({ id, found: everything.includes(id) }).toEqual({ id, found: false });
      }
      for (const secret of [...ours.secrets, ...theirs.secrets]) {
        expect({ secret, found: everything.includes(secret) }).toEqual({ secret, found: false });
      }
      for (const id of ours.ids) expect(everything).toContain(id);

      // People: current members with their address; fay without hers, or what she set after.
      const people = await lines(target, 'users');
      const byId = new Map(people.map((person) => [person['id'], person]));
      expect(byId.get(pat.userId)?.['email']).toEqual(expect.stringContaining('@'));
      expect(byId.get(fay.userId)).toMatchObject({ email: null, title: null, time_zone: null });
      expect(
        people.every(
          (person) =>
            !('github_id' in person) && !('github_login' in person) && !('locale' in person),
        ),
      ).toBe(true);

      // Owner-only, and the trail says it was exported, by nobody in the workspace.
      expect((await stat(target)).mode & 0o777).toBe(0o700);
      expect((await stat(join(target, 'messages.ndjson'))).mode & 0o777).toBe(0o600);
      expect(
        await db
          .selectFrom('audit_log')
          .select(['actor_user_id', 'metadata'])
          .where('workspace_id', '=', a.workspaceId)
          .where('action', '=', 'workspace.exported')
          .execute(),
      ).toEqual([
        {
          actor_user_id: null,
          metadata: {
            scope: 'all',
            messages: String(manifest.tables['messages']),
            work_items: String(manifest.tables['work_items']),
          },
        },
      ]);
    });
  });

  test('leaves out what is in the trash, with all that hangs on it and the people only it names (D-508)', async () => {
    await withRollback(async (db) => {
      const a = await aRoom(db, ['pat', 'ann']);
      await fill(db, a, 'pat', 'ann');
      const only = await db
        .insertInto('users')
        .values({ email: 'only@example.test', username: 'only', display_name: 'Yalnız çöpte' })
        .returning('id')
        .executeTakeFirstOrThrow();
      const item = await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', a.workspaceId)
        .where('title', '=', 'Fix the runbook')
        .executeTakeFirstOrThrow();
      await db
        .updateTable('work_items')
        .set({ deleted_at: NOW, deletion_id: messageId(next()), updated_by: only.id })
        .where('id', '=', item.id)
        .execute();
      const inUse = await db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', a.workspaceId)
        .where('title', '=', 'Restart once')
        .executeTakeFirstOrThrow();
      // One repeat under each: the trash is no reason to lose the repeat, only its parent's name.
      const repeat = await db
        .updateTable('project_item_repeats')
        .set({ parent_id: item.id })
        .where('workspace_id', '=', a.workspaceId)
        .returningAll()
        .executeTakeFirstOrThrow();
      const underOneInUse = messageId(next());
      await db
        .insertInto('project_item_repeats')
        .values({
          ...repeat,
          id: underOneInUse,
          definition: JSON.stringify(repeat.definition),
          rule: JSON.stringify(repeat.rule),
          parent_id: inUse.id,
        })
        .execute();
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-export-')), 'out');
      await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        { id: a.workspaceId, slug: 'acme', name: 'Acme' },
        {
          kind: 'all',
          workspaceId: a.workspaceId,
          prepared: {
            chat: { channels: await everyChannel(db, a.workspaceId), filesLinked: true },
          },
        },
        target,
      );
      expect((await lines(target, 'work_items')).map((row) => row['title'])).toEqual([
        'Restart once',
      ]);
      expect(
        (await lines(target, 'project_item_repeats')).map((row) => [
          row['id'] === underOneInUse,
          row['parent_id'],
        ]),
      ).toEqual([
        [false, null],
        [true, inUse.id],
      ]);
      // The day whose item is in the trash goes with it; the day whose item is gone for good names none, and stays.
      expect(await lines(target, 'project_item_repeat_runs')).toMatchObject([
        { occurs_on: '2027-01-04', item_id: null },
      ]);
      const manifest: unknown = JSON.parse(await readFile(join(target, 'manifest.json'), 'utf8'));
      expect(Value.Check(ExportManifest, manifest)).toBe(true);
      expect(manifest).toMatchObject({
        tables: { work_items: 1 },
        leftOut: { work_items: { count: 1, why: 'in the trash' } },
      });
      for (const file of (await readdir(target)).filter((name) => name.endsWith('.ndjson'))) {
        const text = await readFile(join(target, file), 'utf8');
        // The trail says what was done to it by its id, as it does of an item that is gone.
        if (!['audit_log.ndjson', 'idea_events.ndjson', 'inbox_entries.ndjson'].includes(file))
          expect({ file, names: text.includes(item.id) }).toEqual({ file, names: false });
        expect({ file, names: text.includes(only.id) }).toEqual({ file, names: false });
      }
    });
  });

  test('every person a row names is in the export: no reference dangles', async () => {
    await withRollback(async (db) => {
      const a = await aRoom(db, ['pat', 'ann']);
      await fill(db, a, 'pat', 'ann');
      // Somebody named by nothing but having last changed an item: no longer a member, and still to be named (D-366).
      const changer = await db
        .insertInto('users')
        .values({ email: 'gone@example.test', username: 'gone', display_name: 'Gönül' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .updateTable('work_items')
        .set({ updated_by: changer.id })
        .where('workspace_id', '=', a.workspaceId)
        .execute();
      // And somebody named by nothing but having set an item that repeats, who left since (D-521).
      const setter = await db
        .insertInto('users')
        .values({ email: 'setter@example.test', username: 'setter', display_name: 'Iraz' })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .updateTable('project_item_repeats')
        .set({ created_by: setter.id })
        .where('workspace_id', '=', a.workspaceId)
        .execute();
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-export-')), 'out');
      const workspace = { id: a.workspaceId, slug: 'acme', name: 'Acme' };
      await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        workspace,
        {
          kind: 'all',
          workspaceId: a.workspaceId,
          prepared: {
            chat: { channels: await everyChannel(db, a.workspaceId), filesLinked: true },
          },
        },
        target,
      );
      const { rows } = await sql<{ table: string; column: string }>`
        select c.conrelid::regclass::text as table, a.attname as column
        from pg_constraint c join pg_attribute a on a.attrelid = c.conrelid and a.attnum = any(c.conkey)
        where c.contype = 'f' and c.confrelid = 'users'::regclass
      `.execute(db);
      const named = new Set<string>();
      for (const { table, column } of rows) {
        if (!exportCatalogue.order.some((name) => name === table)) continue;
        for (const row of await lines(target, table)) {
          const value = row[column];
          if (typeof value === 'string') named.add(value);
        }
      }
      const people = new Set((await lines(target, 'users')).map((person) => person['id']));
      expect([...named].filter((id) => !people.has(id))).toEqual([]);
      expect(people).toContain(setter.id);
      expect(named.size).toBeGreaterThan(1);
    });
  });

  test('every table and every column of the catalogue is decided on', async () => {
    // The compile-time half: the composition root does not compile while a table of the schema is undecided.
    expect(EVERY_TABLE_DECIDED).toBe(true);
    await withRollback(async (db) => {
      const { rows } = await sql<{ table: string; columns: string[] }>`
        select table_name as table, array_agg(column_name::text order by column_name) as columns
        from information_schema.columns where table_schema = 'public'
        group by table_name
      `.execute(db);
      // The migrator's own tables come and go with how it ran; everything else is decided.
      const decided = [...exportCatalogue.order, ...Object.keys(EXCLUDED_FROM_EXPORT)];
      expect(
        rows
          .map((row) => row.table)
          .filter((table) => !MIGRATOR_TABLES.includes(table))
          .sort(),
      ).toEqual([...decided].sort());
      for (const row of rows) {
        if (!exportCatalogue.order.some((name) => name === row.table)) continue;
        expect({ table: row.table, columns: row.columns }).toEqual({
          table: row.table,
          columns: Object.keys(exportCatalogue.table(row.table as keyof Database).columns).sort(),
        });
      }
    });
  });

  test('never writes over anything: a directory there already is refused', async () => {
    await withRollback(async (db) => {
      const a = await aRoom(db, ['pat']);
      const target = await mkdtemp(join(tmpdir(), 'purlay-export-'));
      const failure = await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        { id: a.workspaceId, slug: 'acme', name: 'Acme' },
        {
          kind: 'all',
          workspaceId: a.workspaceId,
          prepared: { chat: { channels: [], filesLinked: true } },
        },
        target,
      ).then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toMatchObject({ body: { code: 'VALIDATION_FAILED' } });
    });
  });

  test('a scope of some channels holds those alone: another channel’s rows, and a foreign channel, are absent', async () => {
    await withRollback(async (db) => {
      const a = await aRoom(db, ['pat', 'ann']);
      const b = await aRoom(db, ['qui']);
      const pat = member(a, 'pat');
      // A private channel in a that the scope leaves out, with a message and a reaction in it.
      const hidden = await db
        .insertInto('channels')
        .values({
          workspace_id: a.workspaceId,
          name: 'hidden',
          type: 'private',
          created_by: pat.userId,
        })
        .returning('id')
        .executeTakeFirstOrThrow();
      await db
        .insertInto('channel_members')
        .values({ channel_id: hidden.id, user_id: pat.userId, joined_at: NOW })
        .execute();
      const hiddenFile = messageId(next());
      await storeUpload(
        { atomically: atomicallyOn(db), storage: store, log: aRecordingLogger().log },
        await requireWorkspaceMembership(db, pat.userId, a.workspaceId),
        { id: hiddenFile, name: 'hidden.txt', bytes: new Uint8Array(3).fill(5) },
      );
      const secret = await sendMessage(
        db,
        fixedClock(next()),
        { ...pat.context, channelId: hidden.id },
        { id: messageId(next()), content: 'only in hidden', attachmentIds: [hiddenFile] },
      );
      await db
        .insertInto('reactions')
        .values({ message_id: secret.message.id, user_id: pat.userId, emoji: '🤫' })
        .execute();
      await fill(db, a, 'pat', 'ann');
      await fill(db, b, 'qui', 'qui');

      const target = join(await mkdtemp(join(tmpdir(), 'purlay-export-')), 'scoped');
      await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        { id: a.workspaceId, slug: 'acme', name: 'Acme' },
        // b's channel passed by mistake: it must select nothing.
        {
          kind: 'visible-to-owner',
          workspaceId: a.workspaceId,
          prepared: { chat: { channels: [a.channelId, b.channelId], filesLinked: true } },
        },
        target,
      );
      let everything = '';
      for (const file of await readdir(target)) {
        if (file !== 'blobs') everything += await readFile(join(target, file), 'utf8');
      }
      for (const id of [
        hidden.id,
        secret.message.id,
        hiddenFile,
        b.channelId,
        b.workspaceId,
        member(b, 'qui').userId,
      ]) {
        expect({ id, found: everything.includes(id) }).toEqual({ id, found: false });
      }
      expect(everything).toContain(a.channelId);
      // An owner's export carries nobody's address (D-140 §3).
      const people = await lines(target, 'users');
      expect(people.length).toBeGreaterThan(0);
      expect(people.every((person) => person['email'] === null)).toBe(true);
    });
  });

  test('a directory whose parent is not there is refused', async () => {
    await withRollback(async (db) => {
      const a = await aRoom(db, ['pat']);
      const failure = await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        { id: a.workspaceId, slug: 'acme', name: 'Acme' },
        {
          kind: 'all',
          workspaceId: a.workspaceId,
          prepared: { chat: { channels: [a.channelId], filesLinked: true } },
        },
        join(tmpdir(), `purlay-no-such-${crypto.randomUUID()}`, 'out'),
      ).then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toMatchObject({ body: { code: 'VALIDATION_FAILED' } });
    });
  });

  test('a directory others may write into is refused, before anything is read', async () => {
    await withRollback(async (db) => {
      const a = await aRoom(db, ['pat']);
      const shared = await mkdtemp(join(tmpdir(), 'purlay-export-'));
      await chmod(shared, 0o777);
      const failure = await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        { id: a.workspaceId, slug: 'acme', name: 'Acme' },
        {
          kind: 'all',
          workspaceId: a.workspaceId,
          prepared: { chat: { channels: [a.channelId], filesLinked: true } },
        },
        join(shared, 'out'),
      ).then(
        () => null,
        (error: unknown) => error,
      );
      expect(failure).toMatchObject({ body: { code: 'VALIDATION_FAILED' } });
      expect(await readdir(shared)).toEqual([]);
    });
  });

  test('an owner’s file leaves out a decision on a report about an owner, and the operator’s has it (D-479)', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['pat', 'ann']);
      const [pat, ann] = [room.members['pat']?.userId ?? '', room.members['ann']?.userId ?? ''];
      await db
        .updateTable('workspace_members')
        .set({ role: 'owner' })
        .where('workspace_id', '=', room.workspaceId)
        .where('user_id', '=', pat)
        .execute();
      for (const reportedUserId of [pat, ann]) {
        await recordAudit(db, clock, {
          workspaceId: room.workspaceId,
          actorUserId: null,
          action: 'report.resolved',
          targetType: 'report',
          targetId: reportedUserId,
          metadata: { outcome: 'dismissed', reportedUserId },
        });
      }
      const about = async (kind: 'all' | 'visible-to-owner'): Promise<string[]> => {
        const target = join(await mkdtemp(join(tmpdir(), 'purlay-export-')), 'out');
        const prepared = { chat: { channels: [], filesLinked: true } };
        await exportWorkspace(
          {
            catalogue: exportCatalogue,
            database: db,
            clock,
            log: aRecordingLogger().log,
            storage: aMemoryStore(),
          },
          { id: room.workspaceId, slug: 'acme', name: 'Acme' },
          kind === 'all'
            ? { kind, workspaceId: room.workspaceId, prepared }
            : { kind, workspaceId: room.workspaceId, prepared },
          target,
        );
        const lines = (await readFile(join(target, 'audit_log.ndjson'), 'utf8')).trim().split('\n');
        return lines
          .map((line) => JSON.parse(line) as { action: string; target_id: string })
          .filter((entry) => entry.action === 'report.resolved')
          .map((entry) => entry.target_id)
          .sort();
      };
      expect(await about('all')).toEqual([pat, ann].sort());
      expect(await about('visible-to-owner')).toEqual([ann]);
    });
  });

  describe('the files the attachments name', () => {
    const exported = async (
      db: Transaction,
      prepare: (room: Room) => Promise<void>,
    ): Promise<{ target: string; result: unknown; room: Room }> => {
      store = aMemoryStore();
      const room = await aRoom(db, ['pat', 'ann']);
      await fill(db, room, 'pat', 'ann');
      await prepare(room);
      const target = join(await mkdtemp(join(tmpdir(), 'purlay-export-')), 'out');
      const result = await exportWorkspace(
        {
          catalogue: exportCatalogue,
          database: db,
          clock,
          log: aRecordingLogger().log,
          storage: store,
        },
        { id: room.workspaceId, slug: 'acme', name: 'Acme' },
        {
          kind: 'all',
          workspaceId: room.workspaceId,
          prepared: { chat: { channels: [room.channelId], filesLinked: true } },
        },
        target,
      ).then(
        (done) => done,
        (error: unknown) => error,
      );
      return { target, result, room };
    };

    test('are copied, byte for byte, owner-only, and counted in the manifest', async () => {
      await withRollback(async (db) => {
        const { target, result } = await exported(db, () => Promise.resolve());
        const { manifest } = result as Awaited<ReturnType<typeof exportWorkspace>>;
        expect(manifest.blobs).toEqual({ count: 1, bytes: 10, removed: [], missing: [] });
        const [name] = await readdir(join(target, 'blobs'));
        const bytes = await readFile(join(target, 'blobs', name ?? ''));
        expect([...bytes]).toEqual(Array.from({ length: 10 }, () => 7));
        expect((await stat(join(target, 'blobs', name ?? ''))).mode & 0o777).toBe(0o600);
      });
    });

    test('one the store has not got, its row still there, is named missing; the export is still written', async () => {
      await withRollback(async (db) => {
        const { result } = await exported(db, async () => {
          for (const key of store.keys()) await store.delete(key);
        });
        const { manifest } = result as Awaited<ReturnType<typeof exportWorkspace>>;
        expect(manifest.blobs.missing).toHaveLength(1);
        expect(manifest.blobs.count).toBe(0);
      });
    });

    test('a store that refuses, a read cut off, or bytes not the row’s: no export, nothing left named as one', async () => {
      for (const [kind, error] of [
        ['get', new Error('the store is down')],
        ['stream', new Error('connection reset')],
      ] as const) {
        await withRollback(async (db) => {
          const { target, result } = await exported(db, () => {
            store.failing(kind, error);
            return Promise.resolve();
          });
          expect(result).toBe(error);
          expect(
            await stat(target).then(
              () => 'there',
              () => 'absent',
            ),
          ).toBe('absent');
        });
      }
      await withRollback(async (db) => {
        const { target, result } = await exported(db, async (room) => {
          await db
            .updateTable('attachments')
            .set({ size_bytes: '11' })
            .where('workspace_id', '=', room.workspaceId)
            .execute();
        });
        expect(String(result)).toContain('not the 11 its row says');
        expect(
          await stat(target).then(
            () => 'there',
            () => 'absent',
          ),
        ).toBe('absent');
      });
    });
  });
});

describe('integration: the schema an export is stamped with', () => {
  test('is the core’s last migration, whatever a module has recorded (D-250)', async () => {
    await withRollback(async (db) => {
      const before = await schemaOf(db);
      await sql`insert into kysely_migration (name, timestamp, checksum)
        values ('zz-module/9999_later', '2099-01-01T00:00:00.000Z', repeat('0', 64))`.execute(db);
      expect(await schemaOf(db)).toBe(before);
    });
  });
});

/**
 * The shape of what an export writes, held still so that moving the catalogue between modules (D-250) cannot
 * change a file unseen: the files in their order, and for each table how many rows the fixture gives it and
 * the columns of those rows. The values are random or time-bound; the shape is not. The operator's export and
 * an owner's differ only where a bound or a column says they do.
 */
const shapeOf = async (directory: string): Promise<Record<string, unknown>> => {
  const shape: Record<string, unknown> = {};
  for (const table of exportCatalogue.order) {
    const rows = await lines(directory, table);
    shape[table] = { rows: rows.length, columns: Object.keys(rows[0] ?? {}).sort() };
  }
  return { files: (await readdir(directory)).sort(), tables: shape };
};

describe('integration: the shape of an export', () => {
  test('is the one the catalogue has always written, for the operator and for an owner', async () => {
    await withRollback(async (db) => {
      const room = await aRoom(db, ['pat', 'ann']);
      await fill(db, room, 'pat', 'ann');
      const workspace = await db
        .selectFrom('workspaces')
        .select(['id', 'slug', 'name'])
        .where('id', '=', room.workspaceId)
        .executeTakeFirstOrThrow();
      const shapes: Record<string, unknown> = {};
      for (const kind of ['all', 'visible-to-owner'] as const) {
        const target = join(await mkdtemp(join(tmpdir(), 'purlay-shape-')), kind);
        await exportWorkspace(
          {
            catalogue: exportCatalogue,
            database: db,
            clock,
            log: aRecordingLogger().log,
            storage: store,
          },
          workspace,
          {
            kind,
            workspaceId: room.workspaceId,
            prepared: {
              chat: { channels: await everyChannel(db, room.workspaceId), filesLinked: true },
            },
          },
          target,
        );
        shapes[kind] = await shapeOf(target);
      }
      expect(shapes).toEqual(FROZEN_SHAPES);
    });
  });
});

/**
 * As written when this test was made, by the catalogue before it moved between modules. A change that is meant
 * says so by changing this, in the same pull request, with the reason. (`message_attachments.ndjson` is chat's
 * link of a file to its message and channel, which `attachments.ndjson` carried as two columns until chat/0005.) (`audit_log` has one row more in the
 * second export: the first records that it was made.)
 */
// D-300 adds membership/invitation access metadata so exports preserve the restricted authority.
// D-312 adds public outgoing-hook configuration, with URL and signing credentials omitted.
// D-366 adds `work_items.updated_by`, who last changed an item, named among the export's people as its maker is.
// Design §6.26 adds a project's key and last number given, an item's number, priority and count of comments, and a status's tone
// and glyph: the team's own words of its work, exported whole as the rest.
// Design §6.28 adds an item's rank, its place among its siblings in the manual order the team set.
// D-375 (projects/0020) adds a recorded line's item number and title, as the item was called, so a deleted item is still named.
// D-375 (0139, amended) adds the workspace's time zone, its own setting as its retention is.
// D-375 (projects/0022) removes the recorded line's item title: a line keeps the item's number alone, never its words.
// D-377 (projects/0023) adds a project's shared views and the view it opens on; a person's own views and default views are
// their own state and stay out, in their own export.
// Plan G2 (projects/0024) adds the links between items, blocking or related: the work's, exported whole as the items are.
// D-450 (projects/0030) adds Fikirler from the API that first writes it: the ideas, their numbers, votes, follows, notes,
// history and the work they became, the same for an operator and an owner; each person's seen marks stay in their own export.
const IDEA_TABLE_SHAPES = {
  idea_counters: { rows: 1, columns: ['last_number', 'workspace_id'] },
  idea_events: {
    rows: 1,
    columns: [
      'actor_id',
      'dedupe_key',
      'from_value',
      'id',
      'idea_id',
      'kind',
      'occurred_at',
      'other_idea_id',
      'reason',
      'to_value',
      'undo_state',
      'work_item_id',
      'workspace_id',
    ],
  },
  idea_followers: { rows: 1, columns: ['created_at', 'idea_id', 'user_id', 'workspace_id'] },
  idea_notes: {
    rows: 1,
    columns: ['author_id', 'body', 'created_at', 'edited_at', 'id', 'idea_id', 'workspace_id'],
  },
  idea_votes: { rows: 1, columns: ['created_at', 'idea_id', 'user_id', 'workspace_id'] },
  idea_work_items: {
    rows: 1,
    columns: ['created_at', 'created_by', 'idea_id', 'work_item_id', 'workspace_id'],
  },
  ideas: {
    rows: 1,
    columns: [
      'actual',
      'author_id',
      'confidence',
      'created_at',
      'decided_at',
      'decided_by',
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
      'scored_by',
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
};
const FROZEN_SHAPES: Record<string, unknown> = {
  all: {
    files: [
      'attachments.ndjson',
      'audit_log.ndjson',
      'blobs',
      'channel_bookmarks.ndjson',
      'channel_members.ndjson',
      'channels.ndjson',
      'github_links.ndjson',
      'github_repo_feeds.ndjson',
      'idea_counters.ndjson',
      'idea_events.ndjson',
      'idea_followers.ndjson',
      'idea_notes.ndjson',
      'idea_votes.ndjson',
      'idea_work_items.ndjson',
      'ideas.ndjson',
      'incident_responders.ndjson',
      'incident_updates.ndjson',
      'incidents.ndjson',
      'manifest.json',
      'mentions.ndjson',
      'message_attachments.ndjson',
      'message_versions.ndjson',
      'messages.ndjson',
      'outgoing_webhooks.ndjson',
      'pinned_messages.ndjson',
      'project_events.ndjson',
      'project_field_options.ndjson',
      'project_fields.ndjson',
      'project_item_repeat_runs.ndjson',
      'project_item_repeats.ndjson',
      'project_item_templates.ndjson',
      'project_labels.ndjson',
      'project_saved_views.ndjson',
      'project_statuses.ndjson',
      'project_templates.ndjson',
      'project_types.ndjson',
      'projects.ndjson',
      'reactions.ndjson',
      'users.ndjson',
      'work_item_comments.ndjson',
      'work_item_field_choices.ndjson',
      'work_item_field_values.ndjson',
      'work_item_followers.ndjson',
      'work_item_github_links.ndjson',
      'work_item_labels.ndjson',
      'work_item_links.ndjson',
      'work_items.ndjson',
      'workspace_invitations.ndjson',
      'workspace_members.ndjson',
      'workspace_saved_views.ndjson',
      'workspaces.ndjson',
    ],
    tables: {
      workspaces: {
        rows: 1,
        columns: [
          'avatar_url',
          'created_at',
          'created_by',
          'deleted_at',
          'id',
          'name',
          'retention_days',
          'slug',
          'storage_quota_bytes',
          'storage_used_bytes',
          'time_zone',
          'updated_at',
        ],
      },
      users: {
        rows: 2,
        columns: [
          'avatar_url',
          'created_at',
          'deleted_at',
          'display_name',
          'email',
          'id',
          'status_emoji',
          'status_text',
          'status_until',
          'time_zone',
          'title',
          'username',
        ],
      },
      workspace_members: {
        rows: 2,
        columns: [
          'access_kind',
          'guest_expires_at',
          'guest_modules',
          'guest_since',
          'id',
          'joined_at',
          'role',
          'user_id',
          'workspace_id',
        ],
      },
      channels: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'deleted_at',
          'dm_key',
          'id',
          'last_message_at',
          'min_retention_days',
          'name',
          'only_admins_post',
          'retain_forever',
          'topic',
          'type',
          'updated_at',
          'workspace_id',
        ],
      },
      channel_members: {
        rows: 2,
        columns: ['channel_id', 'id', 'joined_at', 'user_id'],
      },
      messages: {
        rows: 1,
        columns: [
          'accepted_answer_id',
          'channel_id',
          'content',
          'created_at',
          'decision_note',
          'decision_updated_by',
          'decision_url',
          'deleted_at',
          'edited_at',
          'id',
          'is_question',
          'message_type',
          'metadata',
          'parent_id',
          'priority',
          'question_assignee_id',
          'resolved_at',
          'resolved_by',
          'sender_id',
          'thread_last_reply_at',
          'thread_reply_count',
          'updated_at',
          'workspace_id',
        ],
      },
      reactions: {
        rows: 1,
        columns: ['created_at', 'emoji', 'id', 'message_id', 'user_id'],
      },
      mentions: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'id',
          'mentioned_user_id',
          'message_id',
          'workspace_id',
        ],
      },
      message_attachments: {
        rows: 1,
        columns: ['attachment_id', 'channel_id', 'message_id', 'workspace_id'],
      },
      message_versions: {
        rows: 1,
        columns: ['channel_id', 'content', 'id', 'message_id', 'replaced_at', 'workspace_id'],
      },
      pinned_messages: {
        rows: 1,
        columns: ['channel_id', 'message_id', 'pinned_at', 'pinned_by', 'workspace_id'],
      },
      outgoing_webhooks: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'created_by',
          'events',
          'id',
          'name',
          'paused',
          'revoked_at',
          'workspace_id',
        ],
      },
      channel_bookmarks: {
        rows: 1,
        columns: ['added_at', 'added_by', 'channel_id', 'id', 'title', 'url', 'workspace_id'],
      },
      attachments: {
        rows: 1,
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
      incidents: {
        rows: 1,
        columns: [
          'channel_id',
          'declared_at',
          'declared_by',
          'id',
          'postmortem',
          'postmortem_version',
          'resolved_at',
          'runbook_url',
          'severity',
          'status',
          'workspace_id',
        ],
      },
      incident_updates: {
        rows: 1,
        columns: ['actor_id', 'at', 'from_value', 'id', 'incident_id', 'kind', 'to_value'],
      },
      ...IDEA_TABLE_SHAPES,
      incident_responders: {
        rows: 1,
        columns: ['added_at', 'added_by', 'channel_id', 'incident_id', 'user_id'],
      },
      work_item_comments: {
        rows: 1,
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
        rows: 1,
        columns: ['created_at', 'item_id', 'user_id', 'workspace_id'],
      },
      work_item_github_links: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'kind',
          'number',
          'origin',
          'repository_full_name',
          'repository_id',
          'state',
          'state_at',
          'title',
          'work_item_id',
          'workspace_id',
        ],
      },
      work_item_labels: {
        rows: 1,
        columns: ['label_id', 'position', 'project_id', 'work_item_id', 'workspace_id'],
      },
      project_fields: {
        rows: 2,
        columns: [
          'created_at',
          'created_by',
          'currency',
          'decimals',
          'id',
          'kind',
          'name',
          'name_key',
          'number_format',
          'position',
          'project_id',
          'updated_at',
          'workspace_id',
        ],
      },
      project_field_options: {
        rows: 1,
        columns: [
          'created_at',
          'field_id',
          'id',
          'kind',
          'name',
          'name_key',
          'position',
          'tone',
          'updated_at',
          'workspace_id',
        ],
      },
      work_item_field_values: {
        rows: 1,
        columns: [
          'date_value',
          'field_id',
          'kind',
          'number_value',
          'project_id',
          'text_value',
          'user_id',
          'work_item_id',
          'workspace_id',
        ],
      },
      work_item_field_choices: {
        rows: 1,
        columns: [
          'field_id',
          'kind',
          'option_id',
          'position',
          'project_id',
          'work_item_id',
          'workspace_id',
        ],
      },
      work_item_links: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'id',
          'kind',
          'source_id',
          'target_id',
          'workspace_id',
        ],
      },
      work_items: {
        rows: 2,
        columns: [
          'assignee_id',
          'body',
          'body_format',
          'comment_count',
          'completed_at',
          'created_at',
          'created_by',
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
          'updated_by',
          'workspace_id',
        ],
      },
      projects: {
        rows: 1,
        columns: [
          'archived_at',
          'created_at',
          'created_by',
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
      project_types: {
        rows: 1,
        columns: ['contains', 'glyph', 'id', 'name', 'position', 'project_id', 'workspace_id'],
      },
      project_item_repeat_runs: {
        rows: 2,
        columns: ['item_id', 'made_at', 'occurs_on', 'repeat_id', 'workspace_id'],
      },
      project_item_repeats: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'definition',
          'ends_on',
          'id',
          'next_on',
          'parent_id',
          'paused_at',
          'project_id',
          'refusal',
          'refused_at',
          'rule',
          'starts_on',
          'updated_at',
          'workspace_id',
        ],
      },
      project_item_templates: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'definition',
          'id',
          'name',
          'name_key',
          'position',
          'project_id',
          'updated_at',
          'workspace_id',
        ],
      },
      project_labels: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'id',
          'name',
          'name_key',
          'position',
          'project_id',
          'tone',
          'updated_at',
          'workspace_id',
        ],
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
      project_events: {
        rows: 1,
        columns: [
          'actor_id',
          'cause',
          'cause_ref',
          'dedupe_key',
          'from_date',
          'from_health',
          'id',
          'kind',
          'occurred_at',
          'project_id',
          'subject_number',
          'to_date',
          'to_health',
          'workspace_id',
        ],
      },
      project_statuses: {
        rows: 1,
        columns: [
          'category',
          'glyph',
          'id',
          'name',
          'position',
          'project_id',
          'tone',
          'wip_limit',
          'wip_mode',
          'workspace_id',
        ],
      },
      project_templates: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'definition',
          'id',
          'name',
          'updated_at',
          'workspace_id',
        ],
      },
      github_repo_feeds: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'created_by',
          'events',
          'id',
          'last_delivery_at',
          'last_failure',
          'last_failure_at',
          'repository_full_name',
          'repository_id',
          'workspace_id',
        ],
      },
      github_links: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'created_by',
          'id',
          'kind',
          'number',
          'origin',
          'repository_full_name',
          'repository_id',
          'root_id',
          'state',
          'state_at',
          'title',
          'workspace_id',
        ],
      },
      workspace_invitations: {
        rows: 1,
        columns: [
          'access_kind',
          'created_at',
          'created_by',
          'expires_at',
          'guest_access_expires_at',
          'guest_channels',
          'guest_email',
          'guest_modules',
          'id',
          'revoked_at',
          'workspace_id',
        ],
      },
      audit_log: {
        rows: 1,
        columns: [
          'action',
          'actor_user_id',
          'created_at',
          'id',
          'metadata',
          'target_id',
          'target_type',
          'workspace_id',
        ],
      },
    },
  },
  'visible-to-owner': {
    files: [
      'attachments.ndjson',
      'audit_log.ndjson',
      'blobs',
      'channel_bookmarks.ndjson',
      'channel_members.ndjson',
      'channels.ndjson',
      'github_links.ndjson',
      'github_repo_feeds.ndjson',
      'idea_counters.ndjson',
      'idea_events.ndjson',
      'idea_followers.ndjson',
      'idea_notes.ndjson',
      'idea_votes.ndjson',
      'idea_work_items.ndjson',
      'ideas.ndjson',
      'incident_responders.ndjson',
      'incident_updates.ndjson',
      'incidents.ndjson',
      'manifest.json',
      'mentions.ndjson',
      'message_attachments.ndjson',
      'message_versions.ndjson',
      'messages.ndjson',
      'outgoing_webhooks.ndjson',
      'pinned_messages.ndjson',
      'project_events.ndjson',
      'project_field_options.ndjson',
      'project_fields.ndjson',
      'project_item_repeat_runs.ndjson',
      'project_item_repeats.ndjson',
      'project_item_templates.ndjson',
      'project_labels.ndjson',
      'project_saved_views.ndjson',
      'project_statuses.ndjson',
      'project_templates.ndjson',
      'project_types.ndjson',
      'projects.ndjson',
      'reactions.ndjson',
      'users.ndjson',
      'work_item_comments.ndjson',
      'work_item_field_choices.ndjson',
      'work_item_field_values.ndjson',
      'work_item_followers.ndjson',
      'work_item_github_links.ndjson',
      'work_item_labels.ndjson',
      'work_item_links.ndjson',
      'work_items.ndjson',
      'workspace_invitations.ndjson',
      'workspace_members.ndjson',
      'workspace_saved_views.ndjson',
      'workspaces.ndjson',
    ],
    tables: {
      workspaces: {
        rows: 1,
        columns: [
          'avatar_url',
          'created_at',
          'created_by',
          'deleted_at',
          'id',
          'name',
          'retention_days',
          'slug',
          'storage_quota_bytes',
          'storage_used_bytes',
          'time_zone',
          'updated_at',
        ],
      },
      users: {
        rows: 2,
        columns: [
          'avatar_url',
          'created_at',
          'deleted_at',
          'display_name',
          'email',
          'id',
          'status_emoji',
          'status_text',
          'status_until',
          'time_zone',
          'title',
          'username',
        ],
      },
      workspace_members: {
        rows: 2,
        columns: [
          'access_kind',
          'guest_expires_at',
          'guest_modules',
          'guest_since',
          'id',
          'joined_at',
          'role',
          'user_id',
          'workspace_id',
        ],
      },
      channels: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'deleted_at',
          'dm_key',
          'id',
          'last_message_at',
          'min_retention_days',
          'name',
          'only_admins_post',
          'retain_forever',
          'topic',
          'type',
          'updated_at',
          'workspace_id',
        ],
      },
      channel_members: {
        rows: 2,
        columns: ['channel_id', 'id', 'joined_at', 'user_id'],
      },
      messages: {
        rows: 1,
        columns: [
          'accepted_answer_id',
          'channel_id',
          'content',
          'created_at',
          'decision_note',
          'decision_updated_by',
          'decision_url',
          'deleted_at',
          'edited_at',
          'id',
          'is_question',
          'message_type',
          'metadata',
          'parent_id',
          'priority',
          'question_assignee_id',
          'resolved_at',
          'resolved_by',
          'sender_id',
          'thread_last_reply_at',
          'thread_reply_count',
          'updated_at',
          'workspace_id',
        ],
      },
      reactions: {
        rows: 1,
        columns: ['created_at', 'emoji', 'id', 'message_id', 'user_id'],
      },
      mentions: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'id',
          'mentioned_user_id',
          'message_id',
          'workspace_id',
        ],
      },
      message_attachments: {
        rows: 1,
        columns: ['attachment_id', 'channel_id', 'message_id', 'workspace_id'],
      },
      message_versions: {
        rows: 1,
        columns: ['channel_id', 'content', 'id', 'message_id', 'replaced_at', 'workspace_id'],
      },
      pinned_messages: {
        rows: 1,
        columns: ['channel_id', 'message_id', 'pinned_at', 'pinned_by', 'workspace_id'],
      },
      outgoing_webhooks: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'created_by',
          'events',
          'id',
          'name',
          'paused',
          'revoked_at',
          'workspace_id',
        ],
      },
      channel_bookmarks: {
        rows: 1,
        columns: ['added_at', 'added_by', 'channel_id', 'id', 'title', 'url', 'workspace_id'],
      },
      attachments: {
        rows: 1,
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
      incidents: {
        rows: 1,
        columns: [
          'channel_id',
          'declared_at',
          'declared_by',
          'id',
          'postmortem',
          'postmortem_version',
          'resolved_at',
          'runbook_url',
          'severity',
          'status',
          'workspace_id',
        ],
      },
      incident_updates: {
        rows: 1,
        columns: ['actor_id', 'at', 'from_value', 'id', 'incident_id', 'kind', 'to_value'],
      },
      ...IDEA_TABLE_SHAPES,
      incident_responders: {
        rows: 1,
        columns: ['added_at', 'added_by', 'channel_id', 'incident_id', 'user_id'],
      },
      work_item_comments: {
        rows: 1,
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
        rows: 1,
        columns: ['created_at', 'item_id', 'user_id', 'workspace_id'],
      },
      work_item_github_links: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'kind',
          'number',
          'origin',
          'repository_full_name',
          'repository_id',
          'state',
          'state_at',
          'title',
          'work_item_id',
          'workspace_id',
        ],
      },
      work_item_labels: {
        rows: 1,
        columns: ['label_id', 'position', 'project_id', 'work_item_id', 'workspace_id'],
      },
      project_fields: {
        rows: 2,
        columns: [
          'created_at',
          'created_by',
          'currency',
          'decimals',
          'id',
          'kind',
          'name',
          'name_key',
          'number_format',
          'position',
          'project_id',
          'updated_at',
          'workspace_id',
        ],
      },
      project_field_options: {
        rows: 1,
        columns: [
          'created_at',
          'field_id',
          'id',
          'kind',
          'name',
          'name_key',
          'position',
          'tone',
          'updated_at',
          'workspace_id',
        ],
      },
      work_item_field_values: {
        rows: 1,
        columns: [
          'date_value',
          'field_id',
          'kind',
          'number_value',
          'project_id',
          'text_value',
          'user_id',
          'work_item_id',
          'workspace_id',
        ],
      },
      work_item_field_choices: {
        rows: 1,
        columns: [
          'field_id',
          'kind',
          'option_id',
          'position',
          'project_id',
          'work_item_id',
          'workspace_id',
        ],
      },
      work_item_links: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'id',
          'kind',
          'source_id',
          'target_id',
          'workspace_id',
        ],
      },
      work_items: {
        rows: 2,
        columns: [
          'assignee_id',
          'body',
          'body_format',
          'comment_count',
          'completed_at',
          'created_at',
          'created_by',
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
          'updated_by',
          'workspace_id',
        ],
      },
      projects: {
        rows: 1,
        columns: [
          'archived_at',
          'created_at',
          'created_by',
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
      project_types: {
        rows: 1,
        columns: ['contains', 'glyph', 'id', 'name', 'position', 'project_id', 'workspace_id'],
      },
      project_item_repeat_runs: {
        rows: 2,
        columns: ['item_id', 'made_at', 'occurs_on', 'repeat_id', 'workspace_id'],
      },
      project_item_repeats: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'definition',
          'ends_on',
          'id',
          'next_on',
          'parent_id',
          'paused_at',
          'project_id',
          'refusal',
          'refused_at',
          'rule',
          'starts_on',
          'updated_at',
          'workspace_id',
        ],
      },
      project_item_templates: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'definition',
          'id',
          'name',
          'name_key',
          'position',
          'project_id',
          'updated_at',
          'workspace_id',
        ],
      },
      project_labels: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'id',
          'name',
          'name_key',
          'position',
          'project_id',
          'tone',
          'updated_at',
          'workspace_id',
        ],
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
      project_events: {
        rows: 1,
        columns: [
          'actor_id',
          'cause',
          'cause_ref',
          'dedupe_key',
          'from_date',
          'from_health',
          'id',
          'kind',
          'occurred_at',
          'project_id',
          'subject_number',
          'to_date',
          'to_health',
          'workspace_id',
        ],
      },
      project_statuses: {
        rows: 1,
        columns: [
          'category',
          'glyph',
          'id',
          'name',
          'position',
          'project_id',
          'tone',
          'wip_limit',
          'wip_mode',
          'workspace_id',
        ],
      },
      project_templates: {
        rows: 1,
        columns: [
          'created_at',
          'created_by',
          'definition',
          'id',
          'name',
          'updated_at',
          'workspace_id',
        ],
      },
      github_repo_feeds: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'created_by',
          'events',
          'id',
          'last_delivery_at',
          'last_failure',
          'last_failure_at',
          'repository_full_name',
          'repository_id',
          'workspace_id',
        ],
      },
      github_links: {
        rows: 1,
        columns: [
          'channel_id',
          'created_at',
          'created_by',
          'id',
          'kind',
          'number',
          'origin',
          'repository_full_name',
          'repository_id',
          'root_id',
          'state',
          'state_at',
          'title',
          'workspace_id',
        ],
      },
      workspace_invitations: {
        rows: 1,
        columns: [
          'access_kind',
          'created_at',
          'created_by',
          'expires_at',
          'guest_access_expires_at',
          'guest_channels',
          'guest_email',
          'guest_modules',
          'id',
          'revoked_at',
          'workspace_id',
        ],
      },
      audit_log: {
        rows: 2,
        columns: [
          'action',
          'actor_user_id',
          'created_at',
          'id',
          'metadata',
          'target_id',
          'target_type',
          'workspace_id',
        ],
      },
    },
  },
};
