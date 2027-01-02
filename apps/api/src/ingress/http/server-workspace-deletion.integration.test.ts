/**
 * The server's administrator asks for a workspace's deletion and takes their own request back (D-570): it is the deletion an
 * owner asks for (D-242), with a recent sign-in, a letter to each owner, both trails and the administrator's name on the row.
 * An owner's own request is not theirs to take back. What happens beside it is `server-workspace-deletion-race`'s.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  sql,
  type ClonedDatabase,
} from '@purlay/db';
import {
  SERVER_CHANGE_SIGN_IN_MINUTES,
  WORKSPACE_DELETION_GRACE_DAYS,
  WorkspaceDeletion,
  type ServerWorkspace,
} from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { composition } from '../../composition';
import { purgeWorkspaces } from '../../modules/workspaces/deletion-purge';
import { DAY_MS } from '../../platform/clock';
import { withoutRequest } from '../../platform/logging';
import {
  consoleDeletes,
  consoleTakesBack,
  DELETED_NAME,
  deletionOf,
  deletionTrails,
  named,
  ownerDeletes,
  ownerTakesBack,
} from '../../testing/console-deletion';
import { aRecordingLogger, aRecordingOutbox } from '../../testing/doubles';
import { aMember, handOver } from '../../testing/handover-world';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  ORIGIN,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { aMemoryStore } from '../../testing/storage';
import {
  aSuspensionWorld,
  REASON,
  suspend,
  suspensionOf,
  type SuspensionWorld,
} from '../../testing/suspension-world';

setDefaultTimeout(20_000);

let cloned: ClonedDatabase;
let server: LinkTestServer;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  server = aLinkServer(cloned.db);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

const aWorld = async (on: LinkTestServer = server): Promise<SuspensionWorld> => {
  const world = await aSuspensionWorld(on);
  await named(on.db, world);
  return world;
};

const askedByAdministrator = async (): Promise<SuspensionWorld> => {
  const world = await aWorld();
  expect((await consoleDeletes(server, world.admin, world)).status).toBe(200);
  return world;
};

const anotherAdministrator = async (): Promise<LinkPerson> =>
  await aLinkPerson(server, 'wd-admin', { administers: true });

const refusalOf = async (
  response: Response,
): Promise<readonly [number, string | undefined, string | undefined]> => {
  const { code, details } = await errorOf(response);
  return [response.status, code, details?.reason];
};

const OWNER_ASKED = [403, 'FORBIDDEN', 'owner-asked'] as const;

const emailOf = async ({ userId }: LinkPerson): Promise<string> =>
  (
    await server.db
      .selectFrom('users')
      .select('email')
      .where('id', '=', userId)
      .executeTakeFirstOrThrow()
  ).email;

const lettersSince = (from: number): LinkTestServer['letters'] => server.letters.slice(from);

const purgeAtOf = (asked: Date): string =>
  new Date(asked.getTime() + WORKSPACE_DELETION_GRACE_DAYS * DAY_MS).toISOString();

const readOf = async (admin: LinkPerson, workspaceId: string): Promise<ServerWorkspace> => {
  const response = await call(server, 'GET', `/api/server/workspaces/${workspaceId}`, {
    cookie: admin.cookie,
  });
  expect(response.status).toBe(200);
  return (await response.json()) as ServerWorkspace;
};

const opens = async (person: LinkPerson, workspaceId: string): Promise<number> =>
  (await call(server, 'GET', `/api/workspaces/${workspaceId}`, { cookie: person.cookie })).status;

describe('integration: the server’s administrator asks for a workspace’s deletion', () => {
  test('closes it at once as an owner’s request does, marked as theirs and on both trails', async () => {
    const world = await aWorld();
    const { admin, owner, member, workspaceId, slug } = world;
    const told = server.published.length;
    const response = await consoleDeletes(server, admin, world);
    const now = server.clock.now();
    const answered = await response.json();
    expect(Value.Check(WorkspaceDeletion, answered)).toBe(true);
    expect([response.status, answered]).toEqual([
      200,
      {
        workspace: { id: workspaceId, name: DELETED_NAME, slug, avatarUrl: null },
        purgeAt: purgeAtOf(now),
      },
    ]);
    expect(await deletionOf(server.db, workspaceId)).toEqual({
      deleted_at: now,
      console_deletion_at: now,
      console_deletion_by: admin.userId,
    });
    for (const person of [owner, member]) expect(await opens(person, workspaceId)).toBe(404);
    const by = { actor_user_id: admin.userId };
    expect(await deletionTrails(server.db, workspaceId)).toEqual({
      workspace: [
        {
          ...by,
          action: 'workspace.deletion_requested',
          metadata: { purgeAt: purgeAtOf(now), by: 'administrator' },
        },
      ],
      server: [{ ...by, action: 'server.workspace_deletion_requested' }],
    });
    const topics = server.published
      .slice(told)
      .filter(([, frame]) => JSON.stringify(frame).includes('WORKSPACE_UPDATED'))
      .map(([topic]) => JSON.stringify(topic));
    for (const person of [owner, member])
      expect(topics.some((topic) => topic.includes(person.userId))).toBe(true);
  });

  test('writes to each owner whose address is proven, in their language, and to nobody else', async () => {
    const world = await aWorld();
    const { owner, workspaceId } = world;
    const second = await aMember(server, world, 'wd-second', { role: 'owner' });
    await server.db
      .updateTable('users')
      .set({ locale: 'tr' })
      .where('id', '=', second.userId)
      .execute();
    await aMember(server, world, 'wd-unproven', { role: 'owner', verified: false });
    await server.db
      .updateTable('workspaces')
      .set({ time_zone: 'Europe/Istanbul' })
      .where('id', '=', workspaceId)
      .execute();
    server.clock.advance(
      new Date('2027-01-02T12:00:00.000Z').getTime() - server.clock.now().getTime(),
    );
    const person = await aLinkPerson(server, 'wd-late-admin', { administers: true });
    const before = server.letters.length;
    expect((await consoleDeletes(server, person, world)).status).toBe(200);
    const letters = lettersSince(before);
    expect(letters.map((letter) => letter.to).sort()).toEqual(
      [await emailOf(owner), await emailOf(second)].sort(),
    );
    const turkish = letters.find((letter) => letter.subject.includes('silinecek'));
    const english = letters.find((letter) => letter.subject.includes('to be deleted'));
    expect(turkish?.to).toBe(await emailOf(second));
    // Noon in UTC, by the clock of Istanbul. What the zone is called there is the system's: one says TSİ, another GMT+3.
    for (const [letter, date, time] of [
      [english, 'January 9, 2027', /\b3:00\sPM\s(?:GMT\+3|TRT)/u],
      [turkish, '9 Ocak 2027', /\b15:00\s(?:GMT\+3|TSİ)/u],
    ] as const) {
      expect(letter?.text).toContain(DELETED_NAME);
      expect(letter?.text).toContain(date);
      expect(letter?.text).toMatch(time);
      expect(letter?.text).toContain(ORIGIN);
      expect(letter?.text).not.toContain('wd-late-admin');
    }
    expect(english?.text).toContain(`Keep ${DELETED_NAME}`);
    expect(turkish?.text).toContain(`${DELETED_NAME} çalışma alanını koru`);
    expect(english?.text).toContain('If you cannot sign in, write to your server’s administrator');
    expect(turkish?.text).toContain('Oturum açamıyorsanız sunucunuzun yöneticisine yazın');
  });

  test('takes the name as it is stored, in either Unicode form, and does nothing for another', async () => {
    const world = await aWorld();
    const { admin, workspaceId } = world;
    const before = server.letters.length;
    for (const confirm of ['Cagri Ekibi', `${DELETED_NAME} `, '', 7, null]) {
      const response = await consoleDeletes(server, admin, world, confirm);
      expect([confirm, response.status, (await errorOf(response)).code]).toEqual([
        confirm,
        400,
        'VALIDATION_FAILED',
      ]);
    }
    expect((await deletionOf(server.db, workspaceId)).deleted_at).toBeNull();
    expect(await deletionTrails(server.db, workspaceId)).toEqual({ workspace: [], server: [] });
    expect(lettersSince(before)).toEqual([]);
    const decomposed = DELETED_NAME.normalize('NFD');
    expect(decomposed).not.toBe(DELETED_NAME);
    expect((await consoleDeletes(server, admin, world, decomposed)).status).toBe(200);
  });

  test('asks for a recent sign-in, and taking it back does not', async () => {
    const world = await aWorld();
    const { admin, workspaceId } = world;
    server.clock.advance(SERVER_CHANGE_SIGN_IN_MINUTES * 60_000 + 1);
    const refused = await consoleDeletes(server, admin, world);
    expect([refused.status, (await errorOf(refused)).code]).toEqual([
      403,
      'REAUTHENTICATION_REQUIRED',
    ]);
    expect((await deletionOf(server.db, workspaceId)).deleted_at).toBeNull();
    expect(await deletionTrails(server.db, workspaceId)).toEqual({ workspace: [], server: [] });

    const recent = await anotherAdministrator();
    expect((await consoleDeletes(server, recent, world)).status).toBe(200);
    expect((await consoleTakesBack(server, admin, world)).status).toBe(204);
    expect((await deletionOf(server.db, workspaceId)).deleted_at).toBeNull();
  });

  test('is the administrator’s alone: an owner, a member and a stranger are told nothing is there', async () => {
    const world = await askedByAdministrator();
    const row = await deletionOf(server.db, world.workspaceId);
    for (const person of [world.owner, world.member, world.stranger])
      for (const response of [
        await consoleDeletes(server, person, world),
        await consoleTakesBack(server, person, world),
      ])
        expect(response.status).toBe(404);
    expect(await deletionOf(server.db, world.workspaceId)).toEqual(row);
  });

  test('finds no workspace under an id of none, and can do nothing with one whose erasure began', async () => {
    const world = await askedByAdministrator();
    const none = { workspaceId: crypto.randomUUID() };
    for (const response of [
      await consoleDeletes(server, world.admin, none),
      await consoleTakesBack(server, world.admin, none),
    ])
      expect([response.status, (await errorOf(response)).code]).toEqual([
        404,
        'WORKSPACE_NOT_FOUND',
      ]);
    await server.db
      .updateTable('workspaces')
      .set({ purge_started_at: server.clock.now() })
      .where('id', '=', world.workspaceId)
      .execute();
    for (const response of [
      await consoleDeletes(server, world.admin, world),
      await consoleTakesBack(server, world.admin, world),
    ])
      expect([response.status, (await errorOf(response)).code]).toEqual([
        409,
        'WORKSPACE_DELETION_STARTED',
      ]);
  });

  test('a server that sends no mail, and a letter that cannot be posted, leave the deletion done', async () => {
    const silent = aLinkServer(cloned.db, { mail: false });
    const failing = aLinkServer(cloned.db, {
      auth: {
        mailer: {
          ...aRecordingOutbox(),
          post: (): void => {
            throw new Error('the outbox is down');
          },
        },
      },
    });
    for (const other of [silent, failing]) {
      const world = await aWorld(other);
      expect((await consoleDeletes(other, world.admin, world)).status).toBe(200);
      expect((await deletionOf(cloned.db, world.workspaceId)).deleted_at).not.toBeNull();
    }
    expect(silent.letters).toEqual([]);
  });

  test('writes no letter and tells nobody where the act does not commit', async () => {
    const world = await aWorld();
    // Raised at the commit itself: every statement of the act has succeeded by then.
    await sql
      .raw(
        `create function wd_refuse() returns trigger language plpgsql as
           $$ begin raise exception 'the commit fails'; end $$`,
      )
      .execute(cloned.db);
    await sql
      .raw(
        `create constraint trigger wd_refuse after insert on server_audit_log
           deferrable initially deferred for each row
           when (new.target_workspace_id = '${world.workspaceId}') execute function wd_refuse()`,
      )
      .execute(cloned.db);
    const letters = server.letters.length;
    const told = server.published.length;
    try {
      expect((await consoleDeletes(server, world.admin, world)).status).toBe(500);
    } finally {
      await sql.raw('drop trigger wd_refuse on server_audit_log').execute(cloned.db);
      await sql.raw('drop function wd_refuse()').execute(cloned.db);
    }
    expect((await deletionOf(server.db, world.workspaceId)).deleted_at).toBeNull();
    expect(lettersSince(letters)).toEqual([]);
    expect(server.published).toHaveLength(told);
  });
});

describe('integration: whose a deletion is', () => {
  test('asked twice is asked once: the first date, one line each, no second letter', async () => {
    const world = await aWorld();
    const first = await consoleDeletes(server, world.admin, world);
    const row = await deletionOf(server.db, world.workspaceId);
    const letters = server.letters.length;
    server.clock.advance(1_000);
    const again = await consoleDeletes(server, await anotherAdministrator(), world);
    expect([again.status, await again.json()]).toEqual([200, await first.json()]);
    expect(await deletionOf(server.db, world.workspaceId)).toEqual(row);
    const trails = await deletionTrails(server.db, world.workspaceId);
    expect([trails.workspace.length, trails.server.length]).toEqual([1, 1]);
    expect(lettersSince(letters)).toEqual([]);
  });

  test('an owner’s stays the owner’s when the administrator asks too, and is not theirs to take back', async () => {
    const world = await aWorld();
    const { admin, owner, workspaceId } = world;
    expect((await ownerDeletes(server, owner, world)).status).toBe(200);
    const row = await deletionOf(server.db, workspaceId);
    const letters = server.letters.length;
    expect((await consoleDeletes(server, admin, world)).status).toBe(200);
    expect(await refusalOf(await consoleTakesBack(server, admin, world))).toEqual(OWNER_ASKED);
    expect(await deletionOf(server.db, workspaceId)).toEqual(row);
    expect(row.console_deletion_at).toBeNull();
    expect(lettersSince(letters)).toEqual([]);
    const trails = await deletionTrails(server.db, workspaceId);
    expect([trails.workspace.length, trails.server.length]).toEqual([1, 0]);
    expect((await ownerTakesBack(server, owner, world)).status).toBe(204);
  });

  test('the administrator’s stays theirs when an owner asks too, and either may take it back', async () => {
    const world = await askedByAdministrator();
    const row = await deletionOf(server.db, world.workspaceId);
    expect((await ownerDeletes(server, world.owner, world)).status).toBe(200);
    expect(await deletionOf(server.db, world.workspaceId)).toEqual(row);
    expect((await consoleTakesBack(server, world.admin, world)).status).toBe(204);
  });

  test('another administrator takes it back, once, recorded on both trails', async () => {
    const world = await askedByAdministrator();
    const { workspaceId, owner } = world;
    const other = await anotherAdministrator();
    const told = server.published.length;
    server.clock.advance(1_000);
    expect((await consoleTakesBack(server, other, world)).status).toBe(204);
    expect(server.published.length).toBeGreaterThan(told);
    expect(await deletionOf(server.db, workspaceId)).toEqual({
      deleted_at: null,
      console_deletion_at: null,
      console_deletion_by: null,
    });
    expect(await opens(owner, workspaceId)).toBe(200);
    // Again, with nothing to take back.
    const again = server.published.length;
    expect((await consoleTakesBack(server, other, world)).status).toBe(204);
    expect(server.published).toHaveLength(again);
    const trails = await deletionTrails(server.db, workspaceId);
    expect(trails.workspace.slice(1)).toEqual([
      {
        actor_user_id: other.userId,
        action: 'workspace.deletion_cancelled',
        metadata: { by: 'administrator' },
      },
    ]);
    expect(trails.server.slice(1)).toEqual([
      { actor_user_id: other.userId, action: 'server.workspace_deletion_cancelled' },
    ]);
  });

  test('an owner takes the administrator’s back, as any owner would their own', async () => {
    const world = await askedByAdministrator();
    const { workspaceId, owner } = world;
    // A trail's lines of one instant have no order.
    server.clock.advance(1_000);
    expect((await ownerTakesBack(server, owner, world)).status).toBe(204);
    expect((await deletionOf(server.db, workspaceId)).console_deletion_by).toBeNull();
    const trails = await deletionTrails(server.db, workspaceId);
    expect(trails.workspace[1]).toEqual({
      actor_user_id: owner.userId,
      action: 'workspace.deletion_cancelled',
      metadata: {},
    });
    expect(trails.server).toHaveLength(1);
  });

  test('an owner’s asked after the administrator’s was taken back is the owner’s', async () => {
    const world = await askedByAdministrator();
    expect((await ownerTakesBack(server, world.owner, world)).status).toBe(204);
    // The same instant: nothing but who asked tells the two apart.
    expect((await ownerDeletes(server, world.owner, world)).status).toBe(200);
    expect(await refusalOf(await consoleTakesBack(server, world.admin, world))).toEqual(
      OWNER_ASKED,
    );
  });

  test('an older release’s writes leave no stale mark: its owner’s deletion is the owner’s', async () => {
    const world = await askedByAdministrator();
    const { workspaceId, admin } = world;
    // What v0.21.0 writes: the date alone, cleared at the undo and set again at the next request.
    for (const deletedAt of [null, new Date(server.clock.now().getTime() + 60_000)])
      await server.db
        .updateTable('workspaces')
        .set({ deleted_at: deletedAt })
        .where('id', '=', workspaceId)
        .execute();
    expect((await readOf(admin, workspaceId)).deletion?.by).toEqual({ kind: 'owner' });
    expect(await refusalOf(await consoleTakesBack(server, admin, world))).toEqual(OWNER_ASKED);
    expect((await deletionOf(server.db, workspaceId)).deleted_at).not.toBeNull();
  });

  test('a suspended workspace is deleted and taken back, and is suspended as it was', async () => {
    const world = await aWorld();
    const { admin, owner, member, workspaceId } = world;
    expect((await suspend(server, world)).status).toBe(204);
    const suspension = await suspensionOf(server.db, workspaceId);
    expect((await consoleDeletes(server, admin, world)).status).toBe(200);
    expect((await ownerDeletes(server, owner, world)).status).toBe(200);
    expect(await opens(member, workspaceId)).toBe(404);
    expect((await consoleTakesBack(server, admin, world)).status).toBe(204);
    expect(await suspensionOf(server.db, workspaceId)).toEqual(suspension);
    expect(await opens(member, workspaceId)).toBe(403);
  });

  test('the console says whose it is, names the administrator while their account stands, and when it began', async () => {
    const world = await aWorld();
    const { admin, owner, workspaceId } = world;
    const reader = await anotherAdministrator();
    const deletion = async (): Promise<ServerWorkspace['deletion']> =>
      (await readOf(reader, workspaceId)).deletion;
    expect(await deletion()).toBeNull();

    await ownerDeletes(server, owner, world);
    const purgeAt = purgeAtOf(server.clock.now());
    expect(await deletion()).toEqual({ purgeAt, started: false, by: { kind: 'owner' } });
    await ownerTakesBack(server, owner, world);

    await consoleDeletes(server, admin, world);
    const byThem = {
      kind: 'administrator',
      administrator: { id: admin.userId, displayName: 'ho-admin' },
    } as const;
    expect(await deletion()).toEqual({ purgeAt, started: false, by: byThem });
    const listed = await call(server, 'GET', `/api/server/workspaces?q=${world.slug}`, {
      cookie: reader.cookie,
    });
    expect(((await listed.json()) as { data: ServerWorkspace[] }).data[0]?.deletion?.by).toEqual(
      byThem,
    );

    await server.db
      .updateTable('users')
      .set({ deleted_at: server.clock.now() })
      .where('id', '=', admin.userId)
      .execute();
    expect((await deletion())?.by).toEqual({ kind: 'administrator', administrator: null });
    await server.db
      .updateTable('workspaces')
      .set({ purge_started_at: server.clock.now() })
      .where('id', '=', workspaceId)
      .execute();
    expect((await deletion())?.started).toBe(true);
    await server.db
      .updateTable('workspaces')
      .set({ purged_at: server.clock.now() })
      .where('id', '=', workspaceId)
      .execute();
    expect(await deletion()).toBeNull();
  });
});

describe('integration: the administrator’s deletion and the end of it', () => {
  test('the purge that exists empties it, its reason too, and the tombstone stays', async () => {
    const world = await aWorld();
    const { admin, workspaceId } = world;
    await suspend(server, world);
    await consoleDeletes(server, admin, world);
    const due = new Date(server.clock.now().getTime() + WORKSPACE_DELETION_GRACE_DAYS * DAY_MS);
    await withoutRequest(() =>
      purgeWorkspaces(
        {
          database: cloned.db,
          clock: { now: () => due },
          log: aRecordingLogger().log,
          storage: aMemoryStore(),
        },
        composition.workspacePurge,
      ),
    );
    const row = await server.db
      .selectFrom('workspaces')
      .select(['name', 'purged_at', 'suspended_at', 'suspended_by', 'suspension_reason'])
      .select(['console_deletion_at', 'console_deletion_by'])
      .where('id', '=', workspaceId)
      .executeTakeFirstOrThrow();
    expect(row).toEqual({
      name: DELETED_NAME,
      purged_at: due,
      suspended_at: null,
      console_deletion_at: null,
      console_deletion_by: null,
      suspended_by: null,
      suspension_reason: null,
    });
    expect(JSON.stringify(await deletionTrails(server.db, workspaceId))).not.toContain(REASON);
  });

  test('one whose last owner erased their account meanwhile comes back, and can be handed over', async () => {
    const world = await askedByAdministrator();
    const { admin, owner, member, workspaceId } = world;
    const erased = await call(server, 'POST', '/api/me/erase', {
      body: { confirm: owner.username },
      cookie: owner.cookie,
    });
    expect(erased.status).toBe(204);
    expect((await consoleTakesBack(server, admin, world)).status).toBe(204);
    expect((await readOf(admin, workspaceId)).hasUsableOwner).toBe(false);
    expect((await handOver(server, world, member.userId)).status).toBe(200);
  });

  test('one left with nobody meanwhile comes back with its open links closed', async () => {
    const world = await aWorld();
    const { admin, owner, member, workspaceId } = world;
    await server.db.deleteFrom('workspace_members').where('user_id', '=', member.userId).execute();
    const invited = await call(server, 'POST', `/api/workspaces/${workspaceId}/invitations`, {
      cookie: owner.cookie,
    });
    expect(invited.status).toBe(201);
    await consoleDeletes(server, admin, world);
    expect(
      (
        await call(server, 'POST', '/api/me/erase', {
          body: { confirm: owner.username },
          cookie: owner.cookie,
        })
      ).status,
    ).toBe(204);
    expect((await consoleTakesBack(server, admin, world)).status).toBe(204);
    const open = await server.db
      .selectFrom('workspace_invitations')
      .select('id')
      .where('workspace_id', '=', workspaceId)
      .where('revoked_at', 'is', null)
      .execute();
    expect(open).toEqual([]);
  });
});
