/**
 * Who a page of the policy's preview is about, against the one join it was read by before (#2848): the same rows in the same
 * order, whoever the workspace holds; and no more rows read than the page answers, where nobody has counted the tables.
 *
 * On a cloned database: its tables are kept from being analysed, and stay so.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  anyOf,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { mostRowsReadByANode } from '../testing/plan';
import { rowsKnownOf, withoutAutovacuum } from '../testing/planner-statistics';
import {
  readWorkspacePolicyAnchors,
  type WorkspacePolicyAnchorRead,
} from './workspace-policy-anchors';
import { readWorkspacePolicyPreviewPage } from './workspace-policy-preview';

const TABLES = ['users', 'workspace_members', 'sessions', 'workspaces'] as const;
const NOW = new Date('2027-03-01T12:00:00Z');
const NO_ID = '00000000-0000-0000-0000-000000000000';

/** Members of the large workspace, each with one session. */
const PEOPLE = 3_000;
const PAGE = 100;
/** The members of a page, the one more that says there is another, and the one the cursor may stand on. */
const MOST_ROWS = PAGE + 2;

/** The people of the varied workspace. */
const VARIED = 60;

let clone: ClonedDatabase;
const workspaces = {
  large: crypto.randomUUID(),
  varied: crypto.randomUUID(),
  other: crypto.randomUUID(),
};

/** A repeatable draw: the same people on every run. */
const drawer = (seed: number): ((of: number) => number) => {
  let state = seed;
  return (of) => {
    state = (state * 48_271) % 2_147_483_647;
    return state % of;
  };
};

const day = (offset: number): Date => new Date(NOW.getTime() + offset * 86_400_000);

const aWorkspace = async (db: Executor, id: string): Promise<void> => {
  await db
    .insertInto('workspaces')
    .values({ id, name: 'Çalışma', slug: `a-${id}` })
    .execute();
};

/** Members and guests of every standing, with no session, one or several, of every state. */
const aVariedWorld = async (db: Executor, workspaceId: string, seed: number): Promise<void> => {
  const draw = drawer(seed);
  for (let person = 0; person < VARIED; person += 1) {
    const id = crypto.randomUUID();
    await db
      .insertInto('users')
      .values({
        id,
        username: id.slice(0, 30),
        email: `${id}@example.test`,
        display_name: `Kişi ${String(person)} İğde`,
        deleted_at: draw(8) === 0 ? NOW : null,
        suspended_at: draw(8) === 0 ? NOW : null,
      })
      .execute();
    const guest = draw(3) === 0;
    // A guest's window: open, over, or not begun.
    const window = [
      [-10, null],
      [-10, 10],
      [-10, -1],
      [1, 10],
    ][draw(4)] as [number, number | null];
    await db
      .insertInto('workspace_members')
      .values({
        workspace_id: workspaceId,
        user_id: id,
        role: 'member',
        ...(guest
          ? {
              access_kind: 'guest',
              guest_since: day(window[0]),
              guest_expires_at: window[1] === null ? null : day(window[1]),
              guest_modules: ['chat'],
            }
          : {}),
      })
      .execute();
    for (let session = draw(5); session > 1; session -= 1) {
      const company = [null, null, workspaceId, workspaces.other][draw(4)] ?? null;
      await db
        .insertInto('sessions')
        .values({
          user_id: id,
          token_hash: crypto.randomUUID(),
          expires_at: day(draw(5) === 0 ? -1 : 1),
          revoked_at: draw(5) === 0 ? NOW : null,
          company_workspace_id: company,
        })
        .execute();
    }
  }
};

/** The one join the page was read by before, as it stood. */
const asBefore = async (db: Executor, input: WorkspacePolicyAnchorRead): Promise<unknown[]> => {
  let anchors = db
    .selectFrom('workspace_members')
    .innerJoin('users', 'users.id', 'workspace_members.user_id')
    .innerJoin('workspaces', 'workspaces.id', 'workspace_members.workspace_id')
    .leftJoin('sessions', (join) =>
      join
        .onRef('sessions.user_id', '=', 'users.id')
        .on('sessions.expires_at', '>', input.now)
        .on('sessions.revoked_at', 'is', null)
        .on((eb) =>
          eb.or([
            eb('sessions.company_workspace_id', 'is', null),
            eb('sessions.company_workspace_id', '=', input.workspaceId),
          ]),
        ),
    )
    .select([
      'users.id as userId',
      'users.display_name as displayName',
      'workspace_members.access_kind as accessKind',
      'workspace_members.guest_since as guestSince',
      'workspace_members.guest_expires_at as guestExpiresAt',
      'workspaces.access_policy_epoch as epoch',
      'sessions.id as sessionId',
    ])
    .where('workspace_members.workspace_id', '=', input.workspaceId)
    .where('workspaces.deleted_at', 'is', null)
    .where('users.deleted_at', 'is', null)
    .where((eb) =>
      eb.or([
        eb('workspace_members.access_kind', '=', 'member'),
        eb.and([
          eb('workspace_members.access_kind', '=', 'guest'),
          eb('workspace_members.guest_since', '<=', input.now),
          eb.or([
            eb('workspace_members.guest_expires_at', 'is', null),
            eb('workspace_members.guest_expires_at', '>', input.now),
          ]),
        ]),
      ]),
    )
    .orderBy('users.id')
    .orderBy('sessions.id')
    .limit(input.limit + 1);
  if (input.after !== undefined)
    anchors = anchors.where(
      sql<boolean>`(users.id,coalesce(sessions.id,${NO_ID}::uuid)) > (${input.after.userId}::uuid,${input.after.sessionId ?? NO_ID}::uuid)`,
    );
  if (input.sessionIds !== undefined)
    anchors = anchors.where('sessions.id', '=', anyOf(input.sessionIds));
  return await anchors.execute();
};

beforeAll(async () => {
  clone = await cloneIntegrationDatabase();
  const { db } = clone;
  await withoutAutovacuum(db, TABLES);
  await aWorkspace(db, workspaces.large);
  await sql`
    insert into users (id, username, email, display_name)
    select md5('kisi' || n)::uuid, 'kisi' || n, 'kisi' || n || '@example.test', 'Kişi ' || n
    from generate_series(1, ${PEOPLE}::int) as n`.execute(db);
  await sql`
    insert into workspace_members (workspace_id, user_id, role)
    select ${workspaces.large}, md5('kisi' || n)::uuid, 'member' from generate_series(1, ${PEOPLE}::int) as n`.execute(
    db,
  );
  await sql`
    insert into sessions (user_id, token_hash, expires_at)
    select md5('kisi' || n)::uuid, decode(md5('oturum' || n), 'hex'), ${day(1)}
    from generate_series(1, ${PEOPLE}::int) as n`.execute(db);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await clone.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

/** The sessions of the members of a workspace, in an order that is not the members'. */
const sessionsOf = async (workspaceId: string, limit: number): Promise<readonly string[]> =>
  (
    await clone.db
      .selectFrom('sessions')
      .innerJoin('workspace_members', 'workspace_members.user_id', 'sessions.user_id')
      .select('sessions.id')
      .where('workspace_members.workspace_id', '=', workspaceId)
      .orderBy('sessions.token_hash')
      .limit(limit)
      .execute()
  ).map(({ id }) => id);

const pageOf = async (
  db: Executor,
  asked: Pick<WorkspacePolicyAnchorRead, 'after' | 'sessionIds'>,
): Promise<unknown> =>
  await readWorkspacePolicyPreviewPage(db, {
    workspaceId: workspaces.large,
    now: NOW,
    lifetime: { sessionIdleTimeoutHours: null, sessionMaxAgeDays: null },
    limit: PAGE,
    ...asked,
  });

describe('integration: a page of the policy’s preview, where nobody has counted the tables', () => {
  test('nobody has counted them', async () => {
    for (const table of ['users', 'workspace_members', 'sessions'] as const)
      expect(await rowsKnownOf(clone.db, table)).toBeLessThanOrEqual(0);
  });

  test.each([
    ['the first page', {}],
    [
      'a page from the middle',
      { after: { userId: '80000000-0000-0000-0000-000000000000', sessionId: null } },
    ],
  ])('%s reads no more rows than it answers', async (_name, asked) => {
    const most = await mostRowsReadByANode(clone.db, async (db) => await pageOf(db, asked));
    expect(most).toBeGreaterThanOrEqual(PAGE);
    expect(most).toBeLessThanOrEqual(MOST_ROWS);
  });

  test('a delivery’s cohort reads no more rows than it names', async () => {
    const sessionIds = await sessionsOf(workspaces.large, PAGE);
    const most = await mostRowsReadByANode(
      clone.db,
      async (db) => await pageOf(db, { sessionIds }),
    );
    expect(most).toBe(PAGE);
  });
});

describe('integration: a page of the policy’s preview, the same rows as one join gave', () => {
  beforeAll(async () => {
    await aWorkspace(clone.db, workspaces.other);
    await aWorkspace(clone.db, workspaces.varied);
    await clone.db.transaction().execute(async (transaction) => {
      // The company of a session is a fact of its row here; what stands behind it is the proof's to say.
      await sql`set local session_replication_role = replica`.execute(transaction);
      await aVariedWorld(transaction, workspaces.varied, 2848);
    });
  }, CLONE_HOOK_MS);

  const at = (
    after?: WorkspacePolicyAnchorRead['after'],
    limit = PAGE,
  ): WorkspacePolicyAnchorRead => ({
    workspaceId: workspaces.varied,
    now: NOW,
    limit,
    ...(after === undefined ? {} : { after }),
  });

  test.each([1, 2, 3, 7, PAGE])('every page of %d, to the last', async (limit) => {
    let after: WorkspacePolicyAnchorRead['after'];
    let pages = 0;
    for (;;) {
      const read = at(after, limit);
      const rows = await readWorkspacePolicyAnchors(clone.db, read);
      expect([...rows]).toEqual((await asBefore(clone.db, read)) as (typeof rows)[number][]);
      pages += 1;
      const last = rows.slice(0, limit).at(-1);
      if (rows.length <= limit || last === undefined) break;
      after = { userId: last.userId, sessionId: last.sessionId };
    }
    expect(pages).toBeGreaterThan(limit === PAGE ? 0 : 1);
  });

  test('from any row on, and from a person’s place with no session', async () => {
    const all = await readWorkspacePolicyAnchors(clone.db, at(undefined, 1_000));
    expect(all.some((row) => row.sessionId === null)).toBe(true);
    expect(all.some((row) => row.accessKind === 'guest')).toBe(true);
    expect(new Set(all.map((row) => row.userId)).size).toBeLessThan(all.length);
    for (const { userId, sessionId } of all)
      for (const after of [
        { userId, sessionId },
        { userId, sessionId: null },
      ]) {
        const read = at(after, 3);
        expect([...(await readWorkspacePolicyAnchors(clone.db, read))]).toEqual(
          (await asBefore(clone.db, read)) as (typeof all)[number][],
        );
      }
  });

  test('of a cohort: ended, another company’s, of nobody here and named twice', async () => {
    const everyone = await sessionsOf(workspaces.varied, 1_000);
    const draw = drawer(514);
    for (let round = 0; round < 20; round += 1) {
      const named = Array.from(
        { length: 1 + draw(40) },
        () => everyone[draw(everyone.length)] ?? NO_ID,
      );
      const sessionIds = [...named, ...named.slice(0, 2), crypto.randomUUID()];
      const read = { ...at(undefined, sessionIds.length), sessionIds };
      expect([...(await readWorkspacePolicyAnchors(clone.db, read))]).toEqual(
        (await asBefore(clone.db, read)) as Awaited<
          ReturnType<typeof readWorkspacePolicyAnchors>
        >[number][],
      );
    }
  });

  test('nothing of a workspace that was deleted', async () => {
    await clone.db
      .updateTable('workspaces')
      .set({ deleted_at: NOW })
      .where('id', '=', workspaces.varied)
      .execute();
    expect([...(await readWorkspacePolicyAnchors(clone.db, at()))]).toEqual([]);
  });
});
