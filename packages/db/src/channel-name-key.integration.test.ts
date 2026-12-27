/**
 * Migration 0141 (D-509, #2260): which two channel names are one, letter by letter, and what the file does to a workspace that
 * already holds two channels of one name. It never fails on them and renames nobody: each keeps its name, and no third joins.
 *
 * The file runs here statement by statement inside the test's transaction, on a table put back as the release before left it;
 * the migrator runs it whole. A refusal is tried behind a savepoint, since a refused statement aborts the transaction around it.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { sql } from 'kysely';
import pg from 'pg';
import type { Executor } from './client';
import { MIGRATIONS_DIRECTORY } from './migrator';
import { splitStatements } from './statements';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  withRollback,
  type ClonedDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from './testing';

// A database of its own (D-228): the migration's statements lock the whole table.
let own: ClonedDatabase;
beforeAll(async () => {
  own = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await own.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);
const inOwnDatabase = async (body: Parameters<typeof withRollback>[0]): Promise<void> => {
  await withRollback(body, own.db);
};

const INDEX = 'idx_channels_unique_name';
const TAKEN = `23505 ${INDEX}`;

const STATEMENTS = splitStatements(
  readFileSync(join(MIGRATIONS_DIRECTORY, '0141_channel_name_key.sql'), 'utf8'),
);
const migrate = async (db: Executor): Promise<void> => {
  for (const statement of STATEMENTS) await sql.raw(statement).execute(db);
};

/** `channels` as the release before 0141 left it: the index of 0004, which lowers ASCII alone. */
const before0141 = async (db: Executor): Promise<void> => {
  await sql.raw(`DROP INDEX ${INDEX}`).execute(db);
  await sql`ALTER TABLE channels DROP COLUMN kept_name`.execute(db);
  await sql`DROP FUNCTION purlay_channel_name_key(text)`.execute(db);
  await sql
    .raw(
      `CREATE UNIQUE INDEX ${INDEX} ON channels (workspace_id, lower(name))
        WHERE type <> 'direct_message' AND deleted_at IS NULL`,
    )
    .execute(db);
};

const aWorkspace = async (db: Executor): Promise<string> =>
  (
    await db
      .insertInto('workspaces')
      .values({ name: 'a', slug: `a-${crypto.randomUUID().slice(0, 8)}` })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;

/** A channel as the release before writes one: it knows nothing of `kept_name`. `minute` is its age, the smallest the oldest. */
const aChannel = async (
  db: Executor,
  workspaceId: string,
  name: string,
  { minute = 0, archived = false }: { readonly minute?: number; readonly archived?: boolean } = {},
): Promise<string> =>
  (
    await db
      .insertInto('channels')
      .values({
        workspace_id: workspaceId,
        name,
        created_at: new Date(Date.UTC(2026, 0, 1, 0, minute)),
        deleted_at: archived ? new Date(Date.UTC(2026, 1, 1)) : null,
      })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;

/** What the database said to a write, or `accepted`; a refused one leaves the transaction as it was before it. */
const outcome = async (db: Executor, write: () => Promise<unknown>): Promise<string> => {
  await sql`savepoint attempt`.execute(db);
  try {
    await write();
    await sql`release savepoint attempt`.execute(db);
    return 'accepted';
  } catch (error) {
    await sql`rollback to savepoint attempt`.execute(db);
    if (error instanceof pg.DatabaseError) return `${error.code ?? ''} ${error.constraint ?? ''}`;
    throw error;
  }
};

const rename = async (db: Executor, id: string, name: string): Promise<string> =>
  await outcome(db, () => db.updateTable('channels').set({ name }).where('id', '=', id).execute());

const rows = async (
  db: Executor,
  workspaceId: string,
): Promise<{ id: string; name: string | null; kept_name: string | null }[]> =>
  await db
    .selectFrom('channels')
    .select(['id', 'name', 'kept_name'])
    .where('workspace_id', '=', workspaceId)
    .orderBy('created_at')
    .execute();

describe('integration: the key of a channel’s name', () => {
  const keyOf = async (db: Executor, name: string): Promise<string | undefined> =>
    (await sql<{ key: string }>`select purlay_channel_name_key(${name}::text) as key`.execute(db))
      .rows[0]?.key;

  /** The key, and every way of writing a name that has it. */
  const ONE: Readonly<Record<string, readonly string[]>> = {
    // Case, and an ö written as one character or as o and its mark.
    özet: ['özet', 'Özet', 'ÖZET', 'özet'.normalize('NFD'), 'ÖZET'.normalize('NFD')],
    'çağri-ğüş': ['çağrı-ğüş', 'ÇAĞRI-ĞÜŞ'],
    // I is ı's capital to one person and i's to another, so the four i's are one letter.
    izmir: ['İzmir', 'izmir', 'IZMIR', 'ızmır', 'İZMİR', 'İzmir'.normalize('NFD')],
    işik: ['ışık', 'IŞIK', 'Işık', 'işik'],
    // ß has a capital of its own.
    straße: ['straße', 'Straße', 'STRAẞE'],
    // A final sigma is a sigma: the capital does not say which one it was.
    οδοσ: ['ΟΔΟΣ', 'οδος', 'Οδος', 'οδοσ'],
    '🚀 ekip': ['🚀 Ekip', '🚀 EKİP', '🚀 ekıp'],
  };

  test('one name in any case, composition and i has one key', async () => {
    await inOwnDatabase(async (db) => {
      for (const [key, names] of Object.entries(ONE))
        for (const name of names)
          expect({ name, key: await keyOf(db, name) }).toEqual({ name, key: key.normalize('NFC') });
    });
  });

  test('letters that are different letters have different keys', async () => {
    await inOwnDatabase(async (db) => {
      const names = [
        ...['calisma', 'çalışma', 'strasse', 'straße', 'ekip', 'ekıp-1'],
        ...['🚀', '🚀🚀', '👩‍💻', '👩💻', 'οδός', 'οδος'],
      ];
      const keys = new Set<string | undefined>();
      for (const name of names) keys.add(await keyOf(db, name));
      expect(keys.size).toBe(names.length);
    });
  });
});

describe('integration: migration 0141 on the channels already there', () => {
  test('a pair keeps both names, the oldest held by the rule, and no third joins it', async () => {
    await inOwnDatabase(async (db) => {
      await before0141(db);
      const workspaceId = await aWorkspace(db);
      const later = await aChannel(db, workspaceId, 'özet', { minute: 2 });
      const oldest = await aChannel(db, workspaceId, 'Özet', { minute: 1 });
      const latest = await aChannel(db, workspaceId, 'özet'.normalize('NFD'), { minute: 3 });
      const alone = await aChannel(db, workspaceId, 'Çağrı', { minute: 4 });

      await migrate(db);

      const decomposed = 'özet'.normalize('NFD');
      expect(await rows(db, workspaceId)).toEqual([
        { id: oldest, name: 'Özet', kept_name: null },
        { id: later, name: 'özet', kept_name: 'özet' },
        { id: latest, name: decomposed, kept_name: decomposed },
        { id: alone, name: 'Çağrı', kept_name: null },
      ]);
      for (const name of ['ÖZET', 'Özet', 'özet', 'çağrı'])
        expect(await outcome(db, () => aChannel(db, workspaceId, name))).toBe(TAKEN);
      // Another workspace's names are its own.
      const elsewhere = await aWorkspace(db);
      expect(await outcome(db, () => aChannel(db, elsewhere, 'özet'))).toBe('accepted');
    });
  });

  test('one of a pair is written to as before, and renamed it is held by the rule like any other', async () => {
    await inOwnDatabase(async (db) => {
      await before0141(db);
      const workspaceId = await aWorkspace(db);
      await aChannel(db, workspaceId, 'Özet', { minute: 1 });
      const later = await aChannel(db, workspaceId, 'özet', { minute: 2 });
      await migrate(db);

      const sent = await outcome(db, () =>
        db
          .updateTable('channels')
          .set({ last_message_at: new Date(), topic: 'in use' })
          .where('id', '=', later)
          .execute(),
      );
      expect(sent).toBe('accepted');
      expect(await rename(db, later, 'ÖZET')).toBe(TAKEN);
      expect(await rename(db, later, 'rapor')).toBe('accepted');
      expect(await outcome(db, () => aChannel(db, workspaceId, 'RAPOR'))).toBe(TAKEN);
    });
  });

  test('an archived channel is no part of a pair: it is not marked, and comes back only to a free name', async () => {
    await inOwnDatabase(async (db) => {
      await before0141(db);
      const workspaceId = await aWorkspace(db);
      const archived = await aChannel(db, workspaceId, 'özet', { minute: 1, archived: true });
      const live = await aChannel(db, workspaceId, 'Özet', { minute: 2 });
      await migrate(db);

      expect(await rows(db, workspaceId)).toEqual([
        { id: archived, name: 'özet', kept_name: null },
        { id: live, name: 'Özet', kept_name: null },
      ]);
      const restore = (): Promise<unknown> =>
        db.updateTable('channels').set({ deleted_at: null }).where('id', '=', archived).execute();
      expect(await outcome(db, restore)).toBe(TAKEN);
      expect(await rename(db, live, 'rapor')).toBe('accepted');
      expect(await outcome(db, restore)).toBe('accepted');
    });
  });
});
