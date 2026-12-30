/** Company proofs asked in one statement stay bound each to its own native source. */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  sql,
  withRollback,
  type Executor,
  type RawBuilder,
} from '@purlay/db';
import { companyWorkspaceMfaActor, workspaceMfaFixture } from './mfa.testing';
import { systemClock } from '../../../platform/clock';
import { liveCompanySessionProof } from '../../../platform/company-session';

afterAll(closeIntegrationDatabase);

/** What each of `checks` answers, by its key, asked in one statement. */
const answersOf = async (
  db: Executor,
  checks: readonly RawBuilder<unknown>[],
): Promise<Record<string, boolean>> => {
  const { rows } = await sql<{
    key: string;
    allowed: boolean;
  }>`${sql.join(checks, sql` union all `)}`.execute(db);
  return Object.fromEntries(rows.map(({ key, allowed }) => [key, allowed]));
};

describe('integration: company proofs of several sources in one statement', () => {
  test('each native source keeps its own live proof after construction, including provider and foreign bindings', async () => {
    await withRollback(async (db) => {
      const fixture = await workspaceMfaFixture(db);
      const foreign = await workspaceMfaFixture(db);
      const dependencies = { ...fixture.dependencies, clock: systemClock };
      const a = await companyWorkspaceMfaActor(dependencies, fixture.actor);
      const b = await companyWorkspaceMfaActor(dependencies, fixture.actor);
      const userId = fixture.actor.context.userId;
      const workspaceId = fixture.actor.context.workspaceId;
      const checks = [
        {
          key: 'a',
          sessionId: a.actor.sessionId,
          workspaceId: sql<string>`${workspaceId}`,
          userId,
        },
        { key: 'b', sessionId: b.actor.sessionId, workspaceId, userId },
        {
          key: 'foreign-workspace',
          sessionId: a.actor.sessionId,
          workspaceId: foreign.actor.context.workspaceId,
          userId,
        },
        {
          key: 'foreign-user',
          sessionId: a.actor.sessionId,
          workspaceId,
          userId: fixture.member.context.userId,
        },
        {
          key: 'foreign-connection',
          sessionId: a.actor.sessionId,
          workspaceId,
          userId,
          connectionId: b.connectionId,
        },
        { key: 'unknown-source', sessionId: crypto.randomUUID(), workspaceId, userId },
      ].map(
        (row) => sql`select ${row.key}::text as key,
          ${liveCompanySessionProof(row.sessionId, row.workspaceId, row.userId, row.connectionId)} as allowed`,
      );
      await db
        .updateTable('workspace_identity_sessions')
        .set({ revoked_at: systemClock.now() })
        .where('session_id', '=', b.actor.sessionId)
        .execute();
      expect(await answersOf(db, checks)).toEqual({
        a: true,
        b: false,
        'foreign-workspace': false,
        'foreign-user': false,
        'foreign-connection': false,
        'unknown-source': false,
      });
      await db
        .updateTable('workspace_identity_connections')
        .set({ enabled: false })
        .where('id', '=', a.connectionId)
        .execute();
      expect(Object.values(await answersOf(db, checks))).not.toContain(true);
    });
  });

  test('joined aliases cannot borrow another member, person or workspace across several workspaces', async () => {
    await withRollback(async (db) => {
      const first = await workspaceMfaFixture(db);
      const second = await workspaceMfaFixture(db);
      const a = await companyWorkspaceMfaActor(
        { ...first.dependencies, clock: systemClock },
        first.actor,
      );
      const b = await companyWorkspaceMfaActor(
        { ...second.dependencies, clock: systemClock },
        second.actor,
      );
      const userA = first.actor.context.userId;
      const userB = second.actor.context.userId;
      const workspaceA = first.actor.context.workspaceId;
      const workspaceB = second.actor.context.workspaceId;
      const cases = [
        {
          key: 'a',
          session: a.actor.sessionId,
          user: userA,
          workspace: workspaceA,
          member: userA,
          memberWorkspace: workspaceA,
          person: userA,
          joinedWorkspace: workspaceA,
        },
        {
          key: 'b',
          session: b.actor.sessionId,
          user: userB,
          workspace: workspaceB,
          member: userB,
          memberWorkspace: workspaceB,
          person: userB,
          joinedWorkspace: workspaceB,
        },
        {
          key: 'wrong-member',
          session: a.actor.sessionId,
          user: userA,
          workspace: workspaceA,
          member: userB,
          memberWorkspace: workspaceB,
          person: userA,
          joinedWorkspace: workspaceA,
        },
        {
          key: 'wrong-person',
          session: a.actor.sessionId,
          user: userA,
          workspace: workspaceA,
          member: userA,
          memberWorkspace: workspaceA,
          person: userB,
          joinedWorkspace: workspaceA,
        },
        {
          key: 'wrong-workspace',
          session: a.actor.sessionId,
          user: userA,
          workspace: workspaceA,
          member: userA,
          memberWorkspace: workspaceA,
          person: userA,
          joinedWorkspace: workspaceB,
        },
      ];
      const checks = cases.map(
        (row) => sql`select ${row.key}::text as key,
          ${liveCompanySessionProof(row.session, row.workspace, row.user, undefined, {
            member: 'asked_member',
            person: 'asked_person',
            workspace: 'asked_workspace',
          })} as allowed
          from workspace_members as asked_member
          cross join users as asked_person
          cross join workspaces as asked_workspace
          where asked_member.workspace_id = ${row.memberWorkspace}::uuid
            and asked_member.user_id = ${row.member}::uuid
            and asked_person.id = ${row.person}::uuid
            and asked_workspace.id = ${row.joinedWorkspace}::uuid`,
      );
      expect(await answersOf(db, checks)).toEqual({
        a: true,
        b: true,
        'wrong-member': false,
        'wrong-person': false,
        'wrong-workspace': false,
      });
      await db
        .updateTable('workspace_identity_connections')
        .set({ enabled: false })
        .where('id', '=', b.connectionId)
        .execute();
      expect(await answersOf(db, checks)).toEqual({
        a: true,
        b: false,
        'wrong-member': false,
        'wrong-person': false,
        'wrong-workspace': false,
      });
    });
  });
});
