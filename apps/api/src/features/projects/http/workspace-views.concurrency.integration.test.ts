/**
 * A workspace's own saved views written at the same moment (D-547): every write holds the workspace's row, so two makes of one name,
 * two at the limit, one id sent twice and two saves against one reading take turns, and the second finds what the first committed.
 * On a cloned database, because commit order is the behaviour under test and the harness's one rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import { WORKSPACE_VIEWS_PER_PART_MAX, messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import type { ProjectsTx } from '../schema';
import { createWorkspaceView, updateWorkspaceView } from '../workspace-views';

let cloned: ClonedDatabase;
let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));
const clock = fixedClock(NOW);

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Place {
  readonly workspaceId: string;
  /** Two members, so that what makes them take turns is the workspace's row and not a row of one person. */
  readonly people: readonly [string, string];
}

const aPlace = async (name: string): Promise<Place> => {
  const [one, two] = [await aUserRow(cloned.db, `${name}1`), await aUserRow(cloned.db, `${name}2`)];
  const { id: workspaceId } = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values(
      [one, two].map(({ userId }) => ({
        workspace_id: workspaceId,
        user_id: userId,
        role: 'member' as const,
      })),
    )
    .execute();
  return { workspaceId, people: [one.userId, two.userId] };
};

type Write = (transaction: ProjectsTx, context: WorkspaceContext) => Promise<string>;

/** Until another connection of this database waits for a lock: then the first to write commits only once the second has asked. */
const untilSomebodyWaits = async (): Promise<void> => {
  const deadline = performance.now() + 5_000;
  while (performance.now() < deadline) {
    const { rows } = await sql<{ pid: number }>`
        select pid from pg_stat_activity
         where datname = current_database() and wait_event_type = 'Lock'`.execute(cloned.db);
    if (rows.length > 0) return;
  }
};

/** The write of each of the place's two people, together; each answers what it did or was refused. */
const together = async (place: Place, write: Write): Promise<readonly string[]> => {
  let written = 0;
  const by = async (userId: string): Promise<string> =>
    await atomicallyOn(cloned.db)(async (transaction) => {
      const context = await memberAtWork(transaction, userId, place.workspaceId);
      const answer = await write(transaction, context);
      written += 1;
      if (written === 1) await untilSomebodyWaits();
      return answer;
    }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));
  return (await Promise.all(place.people.map(by))).sort();
};

const make =
  (name: string, id = anId): Write =>
  async (transaction, context) => {
    const { made } = await createWorkspaceView(transaction, clock, context, {
      id: id(),
      name,
      kind: 'list',
      visibility: 'shared',
      definition: { v: 1 },
    });
    return made ? 'made' : 'found';
  };

const sharedCount = async ({ workspaceId }: Place): Promise<number> =>
  (
    await cloned.db
      .selectFrom('workspace_saved_views')
      .select('id')
      .where('workspace_id', '=', workspaceId)
      .execute()
  ).length;

describe('integration: a workspace’s views written together (D-547)', () => {
  test('one of two makes of one name is made, the other refused SAVED_VIEW_NAME_TAKEN, never a 500', async () => {
    const place = await aPlace('wvname');
    expect(await together(place, make('İstanbul'))).toEqual(['SAVED_VIEW_NAME_TAKEN', 'made']);
    expect(await sharedCount(place)).toBe(1);
  }, 60_000);

  test('one id sent twice at once makes one view, and the second is answered it', async () => {
    const place = await aPlace('wvid');
    const id = anId();
    expect(
      await together(
        place,
        make('Bir kez', () => id),
      ),
    ).toEqual(['found', 'made']);
    expect(await sharedCount(place)).toBe(1);
  }, 60_000);

  test('one of two makes at one below the limit is the last', async () => {
    const place = await aPlace('wvcap');
    await cloned.db
      .insertInto('workspace_saved_views')
      .values(
        Array.from({ length: WORKSPACE_VIEWS_PER_PART_MAX - 1 }, (_, at) => ({
          id: anId(),
          workspace_id: place.workspaceId,
          visibility: 'shared',
          name: `v${String(at)}`,
          name_key: `v${String(at)}`,
          kind: 'list',
          definition: JSON.stringify({ v: 1 }),
          position: at,
        })),
      )
      .execute();
    let at = 0;
    const next: Write = async (transaction, context) =>
      await make(`son ${String((at += 1))}`)(transaction, context);
    expect(await together(place, next)).toEqual(['SAVED_VIEWS_LIMIT', 'made']);
    expect(await sharedCount(place)).toBe(WORKSPACE_VIEWS_PER_PART_MAX);
  }, 60_000);

  test('two saves against one reading: the first is saved, the second refused SAVED_VIEW_CHANGED', async () => {
    const place = await aPlace('wvsave');
    const id = anId();
    await atomicallyOn(cloned.db)(async (transaction) => {
      const context = await memberAtWork(transaction, place.people[0], place.workspaceId);
      await make('Taslak', () => id)(transaction, context);
    });
    let at = 0;
    const save: Write = async (transaction, context) => {
      at += 1;
      await updateWorkspaceView(
        transaction,
        fixedClock(new Date(NOW.getTime() + at * 1_000)),
        context,
        // Everybody steers here: what is asked is the reading, not who may save.
        permissionTable([{ name: 'projects.delete-any', minimumRole: 'member' }]),
        id,
        { name: `Kayıt ${String(at)}`, expectedUpdatedAt: NOW.toISOString() },
      );
      return 'saved';
    };
    expect(await together(place, save)).toEqual(['SAVED_VIEW_CHANGED', 'saved']);
  }, 60_000);
});
