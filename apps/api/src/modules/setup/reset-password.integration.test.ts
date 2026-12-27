/**
 * The operator's reset of the administrator's password, two at the same moment. What one of them does, and says, is held
 * where it is run as a command: `cli/admin-reset-password.integration.test.ts`.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { cloneIntegrationDatabase, closeIntegrationDatabase, DROP_HOOK_MS } from '@purlay/db';
import { systemClock } from '../../platform/clock';
import { aSession } from '../../testing/signed-in';
import { aUserRow } from '../../testing/users';
import { resetAdministratorPassword } from './reset-password';

afterAll(closeIntegrationDatabase, DROP_HOOK_MS);

describe('integration: the operator resetting an administrator’s password', () => {
  test('two resets at once take turns: both are done, and password sign-in is turned on by one of them', async () => {
    const { db, drop } = await cloneIntegrationDatabase();
    try {
      const admin = await aUserRow(db, 'rescue');
      await db
        .updateTable('users')
        .set({ is_server_admin: true })
        .where('id', '=', admin.userId)
        .execute();
      await aSession(db, systemClock, admin.userId);
      await aSession(db, systemClock, admin.userId);
      await db
        .insertInto('server_settings')
        .values({ id: true, password_sign_in: false })
        .onConflict((conflict) => conflict.column('id').doUpdateSet({ password_sign_in: false }))
        .execute();

      const reset = { email: admin.email, password: 'recovered on the server 7' };
      const both = await Promise.all([
        resetAdministratorPassword(db, reset, systemClock),
        resetAdministratorPassword(db, reset, systemClock),
      ]);

      const done = both.filter((outcome) => outcome.ok);
      expect(done).toHaveLength(2);
      expect(done.filter((outcome) => outcome.passwordsOn)).toHaveLength(1);
      expect(done.map((outcome) => outcome.sessionsEnded).toSorted()).toEqual([0, 2]);
    } finally {
      await drop();
    }
  });
});
