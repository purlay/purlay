/**
 * Whom and which workspace an entry of the server's trail is about, by name (D-278): on the page and in both downloads, also
 * where that account or workspace is gone, and never an address or a link of somebody added (D-503).
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { SERVER_AUDIT_EXPORT_COLUMNS, ServerAuditPage } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { recordServerAudit } from '../../modules/audit/server-audit';
import { withoutRequest } from '../../platform/logging';
import { aLinkPerson, aLinkServer, call, makeLink } from '../../testing/password-link-server';

setDefaultTimeout(60_000);

let cloned: ClonedDatabase;
let db: Executor;
beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);
afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

describe('integration: the names on the server’s trail', () => {
  test('an entry names its account and its workspace, says which is gone, and carries no address, link or token', async () => {
    const server = aLinkServer(db, { mail: false });
    const admin = await aLinkPerson(server, 'audit-admin');
    await db
      .updateTable('users')
      .set({ is_server_admin: true })
      .where('id', '=', admin.userId)
      .execute();
    const kept = await aLinkPerson(server, 'audit-kept');
    const erased = await aLinkPerson(server, 'audit-erased');
    await db
      .updateTable('users')
      .set({ display_name: '=Gülşah Işık' })
      .where('id', '=', kept.userId)
      .execute();
    await db
      .updateTable('users')
      .set({ display_name: 'deleted-user-7', deleted_at: server.clock.now() })
      .where('id', '=', erased.userId)
      .execute();
    const workspaceId = crypto.randomUUID();
    await db
      .insertInto('workspaces')
      .values({
        id: workspaceId,
        name: 'Eski Ekip',
        slug: `eski-${workspaceId.slice(0, 8)}`,
        deleted_at: server.clock.now(),
      })
      .execute();

    const email = `audit-new-${admin.userId}@example.test`;
    const added = await call(server, 'POST', '/api/server/people', {
      body: { email, locale: 'en' },
      cookie: admin.cookie,
    });
    expect(added.status).toBe(201);
    const link = await makeLink(server, admin, kept.userId);
    expect(link.status).toBe(201);
    const urls = [added, link].map(
      async (answer) => ((await answer.json()) as { url: string }).url,
    );
    const tokens = (await Promise.all(urls)).map((url) => url.slice(url.indexOf('#') + 1));
    await withoutRequest(async () => {
      await recordServerAudit(db, server.clock, {
        actorUserId: admin.userId,
        action: 'server.account_restored',
        targetUserId: erased.userId,
      });
      await recordServerAudit(db, server.clock, {
        actorUserId: null,
        action: 'server.workspace_purged',
        targetWorkspaceId: workspaceId,
      });
    });

    const read = async (path: string): Promise<string> => {
      const answer = await call(server, 'GET', path, { cookie: admin.cookie });
      expect(answer.status).toBe(200);
      return await answer.text();
    };
    const text = await read('/api/server/audit');
    const page: unknown = JSON.parse(text);
    if (!Value.Check(ServerAuditPage, page)) throw new Error('not the contract');
    const about = (action: string): unknown =>
      page.data
        .filter((entry) => entry.action === action)
        .map((entry) => [
          entry.targetUserId,
          entry.targetUserName,
          entry.targetWorkspaceId,
          entry.targetWorkspaceName,
          entry.targetWorkspaceDeleted,
        ]);
    expect(about('server.password_link_copied')).toEqual([
      [kept.userId, '=Gülşah Işık', null, null, null],
    ]);
    expect(about('server.account_restored')).toEqual([[erased.userId, null, null, null, null]]);
    expect(about('server.workspace_purged')).toEqual([
      [null, null, workspaceId, 'Eski Ekip', true],
    ]);
    // The trail keeps nothing of whom a link is for while there is no account.
    expect(about('server.person_link_copied')).toEqual([[null, null, null, null, null]]);

    const csv = await read('/api/server/audit/export?format=csv');
    expect(csv).toContain("'=Gülşah Işık");
    expect(csv).toContain(',Eski Ekip,true');
    const lines = await read('/api/server/audit/export?format=ndjson');
    expect(Object.keys(JSON.parse(lines.split('\n')[0] ?? '{}') as object).sort()).toEqual(
      [...SERVER_AUDIT_EXPORT_COLUMNS].sort(),
    );
    expect(tokens.every((token) => /^[0-9a-f]{64}/.test(token))).toBe(true);
    for (const said of [text, csv, lines])
      for (const secret of [email, ...tokens, 'deleted-user-7']) expect(said).not.toContain(secret);
  });
});
