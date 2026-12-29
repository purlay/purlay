/**
 * One project asked for twice at the same moment under one id (#2830): the second waits for the first's commit and finds what it
 * made. On a cloned database, over two connections, because commit order is the behaviour under test and the harness's one
 * rolled-back transaction has none (D-46).
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { atomicallyOn } from '../../../platform/transactions';
import { memberAtWork, somebodyWaits } from '../../../testing/at-work';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { makeProject } from '../project-make';

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const aWorkspaceOf = async (...userIds: readonly string[]): Promise<string> => {
  const { id } = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug('once') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values(userIds.map((user_id) => ({ workspace_id: id, user_id, role: 'member' as const })))
    .execute();
  return id;
};

interface Ask {
  readonly userId: string;
  readonly workspaceId: string;
  readonly id: string;
}

/** Asks in a transaction of its own, `before` its commit; answers whether it made the project, or its refusal's code. */
const ask = async (
  { userId, workspaceId, id }: Ask,
  before: () => Promise<void> = () => Promise.resolve(),
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, userId, workspaceId);
    const { made } = await makeProject(transaction, fixedClock(NOW), context, {
      id,
      templateId: 'staged-delivery',
      name: 'Iğdır şubesi',
    });
    await before();
    return made ? 'made' : 'found';
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

/** The first has made its project and not committed as the second asks, and commits once the second waits for it. */
const together = async (first: Ask, second: Ask): Promise<readonly [string, string]> => {
  let later: Promise<string> | undefined;
  const earlier = await ask(first, async () => {
    later = ask(second);
    await somebodyWaits(cloned.db);
  });
  return [earlier, (await later) ?? 'never asked'];
};

const countIn = async (
  table: 'projects' | 'work_items' | 'audit_log',
  workspaceId: string,
): Promise<number> =>
  (await cloned.db.selectFrom(table).select('id').where('workspace_id', '=', workspaceId).execute())
    .length;

describe('integration: one project asked for twice at once (#2830)', () => {
  test('by its maker, one request makes it and the other finds it, and nothing is there twice', async () => {
    const { userId } = await aUserRow(cloned.db, 'once');
    const workspace = await aWorkspaceOf(userId);
    const id = messageId(NOW);
    const request = { userId, workspaceId: workspace, id };
    expect(await together(request, request)).toEqual(['made', 'found']);
    expect(await countIn('projects', workspace)).toBe(1);
    expect(await countIn('work_items', workspace)).toBe(5);
    expect(await countIn('audit_log', workspace)).toBe(1);
  }, 60_000);

  test('for two workspaces, which hold no lock in common, one is made and the other is refused, never a 500', async () => {
    const { userId } = await aUserRow(cloned.db, 'once-two');
    const [here, there] = [await aWorkspaceOf(userId), await aWorkspaceOf(userId)];
    const id = messageId(new Date(NOW.getTime() + 1));
    expect(
      await together({ userId, workspaceId: here, id }, { userId, workspaceId: there, id }),
    ).toEqual(['made', 'VALIDATION_FAILED']);
    expect(await countIn('projects', here)).toBe(1);
    expect(await countIn('projects', there)).toBe(0);
    expect(await countIn('work_items', there)).toBe(0);
  }, 60_000);

  test('by two people of one workspace, the second is refused', async () => {
    const [first, second] = [
      await aUserRow(cloned.db, 'once-a'),
      await aUserRow(cloned.db, 'once-b'),
    ];
    const workspace = await aWorkspaceOf(first.userId, second.userId);
    const id = messageId(new Date(NOW.getTime() + 2));
    expect(
      await together(
        { userId: first.userId, workspaceId: workspace, id },
        { userId: second.userId, workspaceId: workspace, id },
      ),
    ).toEqual(['made', 'VALIDATION_FAILED']);
    expect(await countIn('projects', workspace)).toBe(1);
  }, 60_000);
});
