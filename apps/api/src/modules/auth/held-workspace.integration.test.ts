/**
 * What is done in a workspace holds its row (`person-locks.ts`, D-139): what ends the workspace, or anybody in it, takes the
 * row `for update` and so waits, and others at work there do not. Asked `nowait`, so that nothing here waits for a lock.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  sql,
  type ClonedDatabase,
  type Transaction,
} from '@purlay/db';
import { fixedClock } from '../../platform/clock';
import { aWorkspaceRow } from '../../testing/facts';
import { aSignedInUser } from '../../testing/signed-in';
import { atomicallyAs, atomicallyIn, atomicallyInAsCaller } from './sessions';

const clock = fixedClock(new Date('2026-09-09T12:00:00.000Z'));

describe('integration: a workspace is held while something is done in it', () => {
  let cloned: ClonedDatabase;
  let workspaceId: string;
  let sessionId: string;

  beforeAll(async () => {
    cloned = await cloneIntegrationDatabase();
    workspaceId = await aWorkspaceRow(cloned.db);
    ({ sessionId } = await aSignedInUser(cloned.db, clock, 'at-work'));
  }, CLONE_HOOK_MS);

  afterAll(async () => {
    await cloned.drop();
    await closeIntegrationDatabase();
  }, DROP_HOOK_MS);

  /** Whether somebody else could end the workspace now, and whether they could work in it. */
  const others = async (): Promise<{ readonly end: boolean; readonly work: boolean }> => {
    const free = async (strength: 'update' | 'key share'): Promise<boolean> =>
      await sql`select id from workspaces where id = ${workspaceId} for ${sql.raw(strength)} nowait`
        .execute(cloned.db)
        .then(
          () => true,
          (error: unknown) => {
            expect(error).toMatchObject({ code: '55P03' });
            return false;
          },
        );
    return { end: await free('update'), work: await free('key share') };
  };

  test.each([
    {
      name: 'by the session that does it',
      run: async (body: (transaction: Transaction) => Promise<unknown>): Promise<unknown> =>
        await atomicallyIn(cloned.db, clock, sessionId, { workspaceId }, body),
    },
    {
      name: 'by a job, which has no session',
      run: async (body: (transaction: Transaction) => Promise<unknown>): Promise<unknown> =>
        await atomicallyInAsCaller(cloned.db, clock, { workspaceId }, body),
    },
  ])('$name, until it is done', async ({ run }) => {
    expect(await run(others)).toEqual({ end: false, work: true });
    expect(await others()).toEqual({ end: true, work: true });
  });

  test('and not by what is a person’s own', async () => {
    expect(await atomicallyAs(cloned.db, clock, sessionId, others)).toEqual({
      end: true,
      work: true,
    });
  });
});
