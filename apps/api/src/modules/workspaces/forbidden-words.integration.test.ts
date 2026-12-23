/** The list of words a workspace does not allow (D-480): who keeps it, what an entry is, and two people changing it at once. */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import {
  FORBIDDEN_WORDS_MAX,
  type ChangeForbiddenWordsRequest,
  type UserRole,
} from '@purlay/types';
import { fixedClock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import { requireWorkspaceMembership } from '../../platform/tenancy';
import { atomicallyOn } from '../../platform/transactions';
import { aRoom } from '../../testing/rooms';
import { changeForbiddenWords, readForbiddenWords } from './forbidden-words';
import { STARTER_WORDS } from './forbidden-words-starter';

let cloned: ClonedDatabase;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const clock = fixedClock(new Date('2026-12-23T12:00:00.000Z'));

interface Workspace {
  readonly id: string;
  readonly setRole: (who: string, role: UserRole) => Promise<void>;
  readonly read: (who: string) => Promise<string[]>;
  readonly change: (who: string, input: ChangeForbiddenWordsRequest) => Promise<string[]>;
  readonly trail: () => Promise<unknown[]>;
}

const aWorkspace = async (): Promise<Workspace> => {
  const { db } = cloned;
  const room = await aRoom(db, ['olivia', 'adam', 'mia']);
  const idOf = (who: string): string => room.members[who]?.userId ?? '';
  const setRole = async (who: string, role: UserRole): Promise<void> => {
    await db
      .updateTable('workspace_members')
      .set({ role })
      .where('workspace_id', '=', room.workspaceId)
      .where('user_id', '=', idOf(who))
      .execute();
  };
  await setRole('olivia', 'owner');
  await setRole('adam', 'admin');
  await setRole('mia', 'member');
  return {
    id: room.workspaceId,
    setRole,
    read: async (who): Promise<string[]> =>
      (
        await readForbiddenWords(
          db,
          await requireWorkspaceMembership(db, idOf(who), room.workspaceId),
        )
      ).words,
    change: async (who, input): Promise<string[]> => {
      const context = await requireWorkspaceMembership(db, idOf(who), room.workspaceId);
      return (
        await atomicallyOn(db)(async (tx) => await changeForbiddenWords(tx, clock, context, input))
      ).words;
    },
    trail: async (): Promise<unknown[]> =>
      (
        await db
          .selectFrom('audit_log')
          .select(['actor_user_id', 'metadata'])
          .where('workspace_id', '=', room.workspaceId)
          .where('action', '=', 'workspace.forbidden_words_changed')
          .orderBy('id')
          .execute()
      ).map((row) => row.metadata),
  };
};

const codeOf = async (work: Promise<unknown>): Promise<unknown> =>
  await work.then(
    () => 'done',
    (error: unknown) => {
      if (error instanceof AppError) return error.body.code;
      throw error;
    },
  );

const aLockIsWaitedFor = async (): Promise<void> => {
  for (let turn = 0; turn < 500; turn += 1) {
    const { rows } = await sql<{ waiting: number }>`
      select count(*)::int as waiting from pg_stat_activity
      where datname = current_database() and wait_event_type = 'Lock'`.execute(cloned.db);
    if ((rows[0]?.waiting ?? 0) > 0) return;
    await Bun.sleep(5);
  }
  throw new Error('nothing waited');
};

describe('integration: the list of forbidden words', () => {
  test('is empty until an owner or an admin adds one, tidied and in one order for both', async () => {
    const { read, change } = await aWorkspace();
    expect(await read('olivia')).toEqual([]);
    expect(await change('adam', { add: ['  Zut ', 'çüş', 'son   of a gun', 'cab'] })).toEqual([
      'cab',
      'çüş',
      'son of a gun',
      'Zut',
    ]);
    expect(await read('olivia')).toEqual(await read('adam'));
  });

  test('is nobody else’s to read or change, an admin demoted before the change among them', async () => {
    const { id, read, change, setRole } = await aWorkspace();
    expect(await codeOf(read('mia'))).toBe('FORBIDDEN');
    expect(await codeOf(change('mia', { add: ['zut'] }))).toBe('FORBIDDEN');
    // The demotion commits while the change waits for the workspace's row, its role read before.
    const { db } = cloned;
    const held = await db.startTransaction().execute();
    await held.selectFrom('workspaces').select('id').where('id', '=', id).forUpdate().execute();
    const waiting = codeOf(change('adam', { add: ['zut'] }));
    await aLockIsWaitedFor();
    await setRole('adam', 'member');
    await held.commit().execute();
    expect(await waiting).toBe('FORBIDDEN');
    expect(await read('olivia')).toEqual([]);
  });

  test('holds each word once, however it is spelled, and takes it off by any of its spellings', async () => {
    const { change, trail } = await aWorkspace();
    expect(await change('olivia', { add: ['Zut', 'ZUT', 'zu\u200Bt', 'ıslık', 'islik'] })).toEqual([
      'ıslık',
      'islik',
      'Zut',
    ]);
    expect(await change('olivia', { add: ['zut'] })).toEqual(['ıslık', 'islik', 'Zut']);
    expect(await change('olivia', { remove: ['zut', 'never there'], add: ['heck'] })).toEqual([
      'heck',
      'ıslık',
      'islik',
    ]);
    // Taken off and put on in one request is a word that stays, as it was spelled.
    expect(await change('olivia', { remove: ['heck'], add: ['HECK'] })).toContain('heck');
    // How many, never which; and a change that changed nothing is on no trail.
    const lines = (await trail()).map((line) => JSON.stringify(line)).sort();
    expect(lines).toEqual([
      JSON.stringify({ added: '1', removed: '1' }),
      JSON.stringify({ added: '3', removed: '0' }),
    ]);
  });

  test('takes no entry of one letter or of none, and no more than it may hold', async () => {
    const { change, read } = await aWorkspace();
    for (const word of ['x', ' ', '—!', 'a.']) {
      expect(await codeOf(change('olivia', { add: ['fine', word] }))).toBe('VALIDATION_FAILED');
    }
    expect(await read('olivia')).toEqual([]);
    const many = Array.from({ length: FORBIDDEN_WORDS_MAX }, (_, at) => `word ${String(at)}`);
    expect(await change('olivia', { add: many })).toHaveLength(FORBIDDEN_WORDS_MAX);
    expect(await codeOf(change('olivia', { add: ['one more'] }))).toBe('FORBIDDEN_WORDS_LIMIT');
    expect(await change('olivia', { add: ['one more'], remove: ['word 7'] })).toHaveLength(
      FORBIDDEN_WORDS_MAX,
    );
  });

  test('the starter list is added in one step beside what is there, each of its words an entry of its own', async () => {
    const { change } = await aWorkspace();
    await change('olivia', { add: ['zut'] });
    const words = await change('olivia', { starter: true });
    expect(words).toHaveLength(STARTER_WORDS.length + 1);
    expect(words).toContain('zut');
    expect(await change('olivia', { starter: true })).toEqual(words);
  });

  test('two people changing it at once both have their way', async () => {
    const { change, read } = await aWorkspace();
    await change('olivia', { add: ['old'] });
    await Promise.all([
      change('olivia', { add: ['one'], remove: ['old'] }),
      change('adam', { add: ['two'] }),
    ]);
    expect(await read('olivia')).toEqual(['one', 'two']);
  });
});
