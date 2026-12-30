/** What the shared conditions of a membership and its workspace answer, against real rows. */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Transaction } from '@purlay/db';
import { aCompanyCatalogue } from '../testing/company-catalogue';
import { aSignedInUser } from '../testing/signed-in';
import { aUniqueSlug } from '../testing/users';
import { systemClock } from './clock';
import { companySignInInForce } from './membership-access';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const aWorkspace = async (db: Transaction): Promise<string> => {
  const { id } = await db
    .insertInto('workspaces')
    .values({ name: 'Şirket', slug: aUniqueSlug('company') })
    .returning('id')
    .executeTakeFirstOrThrow();
  return id;
};

/** A company sign-in of the workspace, on, with one person bound to it: the connection's id. */
const aCompanySignIn = async (db: Transaction, workspaceId: string): Promise<string> => {
  const { userId } = await aSignedInUser(db, systemClock, 'şirketli');
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: workspaceId, user_id: userId, role: 'owner' })
    .execute();
  return (await aCompanyCatalogue(db, systemClock, workspaceId, userId)).companyConnectionId;
};

const inForce = async (db: Transaction, workspaceId: string): Promise<boolean> => {
  const { answer } = await db
    .selectNoFrom(companySignInInForce(workspaceId).as('answer'))
    .executeTakeFirstOrThrow();
  return answer;
};

describe('integration: whether a workspace has a company sign-in in force', () => {
  test('only the workspace whose connection it is, and only while that is on', async () => {
    await withRollback(async (db) => {
      const [own, another] = [await aWorkspace(db), await aWorkspace(db)];
      expect(await inForce(db, own)).toBe(false);
      const connection = await aCompanySignIn(db, own);
      expect({ own: await inForce(db, own), another: await inForce(db, another) }).toEqual({
        own: true,
        another: false,
      });
      const change = db.updateTable('workspace_identity_connections').where('id', '=', connection);
      await change.set({ enabled: false }).execute();
      expect(await inForce(db, own)).toBe(false);
    });
  });

  test('a removed connection cannot be on', async () => {
    await withRollback(async (db) => {
      const own = await aWorkspace(db);
      const connection = await aCompanySignIn(db, own);
      const removed = db
        .updateTable('workspace_identity_connections')
        .set({ deleted_at: systemClock.now() })
        .where('id', '=', connection)
        .execute();
      expect(await removed.catch((error: unknown) => String(error))).toContain('check constraint');
    });
  });
});
