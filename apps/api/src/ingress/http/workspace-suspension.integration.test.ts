/**
 * The server's administrator closes a workspace with a reason and opens it again (D-569): who may, what is refused, what the
 * trails and the row hold, who reads the reason and who is told nothing, and what its owner can no longer do. What happens
 * beside it is `workspace-suspension-race.integration.test.ts`'s, the sockets are `ingress/ws`'s, and every route of a closed
 * workspace is walked in `testing/cross-tenant-suite.ts`.
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  cloneIntegrationDatabase,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import type { MeResponse, ServerWorkspace, ServerWorkspacePage } from '@purlay/types';
import { closedWorkspacesOf } from '../../modules/workspaces/closed-workspaces';
import { aMember, handOver, suspended } from '../../testing/handover-world';
import {
  aLinkServer,
  call,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import { countStatements } from '../../testing/statement-counter';
import {
  aSuspensionWorld,
  REASON,
  restore,
  suspend,
  suspensionOf,
  suspensionTrails,
  type SuspensionWorld,
} from '../../testing/suspension-world';

let cloned: ClonedDatabase;
let server: LinkTestServer;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  server = aLinkServer(cloned.db);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

const answerOf = async (response: Response): Promise<Answer> => {
  const text = await response.text();
  return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
};

const ask = async (
  person: Pick<LinkPerson, 'cookie'>,
  method: string,
  path: string,
  body?: unknown,
): Promise<Answer> =>
  await answerOf(
    await call(server, method, path, {
      cookie: person.cookie,
      ...(body === undefined ? {} : { body }),
    }),
  );

const openIt = async (person: LinkPerson, workspaceId: string): Promise<Answer> =>
  await ask(person, 'GET', `/api/workspaces/${workspaceId}`);

const meOf = async (person: LinkPerson): Promise<MeResponse> =>
  (await ask(person, 'GET', '/api/me')).body as MeResponse;

const closed = async (): Promise<SuspensionWorld> => {
  const world = await aSuspensionWorld(server);
  expect((await suspend(server, world)).status).toBe(204);
  return world;
};

const codeOf = ({ status, body }: Answer): readonly [number, string | undefined] => [
  status,
  (body as { error?: { code?: string } } | null)?.error?.code,
];

describe('integration: suspending a workspace and lifting it', () => {
  test('closes it with the reason and opens it again, each once on both trails, which never hold the reason', async () => {
    const world = await aSuspensionWorld(server);
    const { admin, member, workspaceId } = world;
    const before = await openIt(member, workspaceId);
    expect(before.status).toBe(200);

    expect(await answerOf(await suspend(server, world, `  ${REASON}\n`))).toEqual({
      status: 204,
      body: null,
    });
    const first = await suspensionOf(server.db, workspaceId);
    expect(first).toEqual({
      suspended_at: server.clock.now(),
      suspended_by: admin.userId,
      suspension_reason: REASON,
      suspension_lifted_at: null,
    });
    // Asked again, with other words: the first stands.
    server.clock.advance(1_000);
    expect((await suspend(server, world, 'another reason')).status).toBe(204);
    expect(await suspensionOf(server.db, workspaceId)).toEqual(first);

    expect((await restore(server, world)).status).toBe(204);
    const lifted = await suspensionOf(server.db, workspaceId);
    expect(lifted).toEqual({
      suspended_at: null,
      suspended_by: null,
      suspension_reason: null,
      suspension_lifted_at: server.clock.now(),
    });
    server.clock.advance(1_000);
    expect((await restore(server, world)).status).toBe(204);
    expect(await suspensionOf(server.db, workspaceId)).toEqual(lifted);
    expect(await openIt(member, workspaceId)).toEqual(before);

    const trails = await suspensionTrails(server.db, workspaceId);
    const by = { actor_user_id: admin.userId };
    expect(trails.workspace).toMatchObject([
      { ...by, action: 'workspace.suspended', target_id: workspaceId },
      { ...by, action: 'workspace.restored', target_id: workspaceId },
    ]);
    expect(trails.server).toMatchObject([
      { ...by, action: 'server.workspace_suspended' },
      { ...by, action: 'server.workspace_restored' },
    ]);
    expect(JSON.stringify(trails)).not.toContain('Öztürk');
    expect(server.logged()).not.toContain('Öztürk');
  });

  test('takes a reason of one to two hundred characters that says something, and changes nothing for any other', async () => {
    const world = await aSuspensionWorld(server);
    for (const reason of [null, 7, '', '   ', '\n\t', 'x'.repeat(201), 'a\u0000b']) {
      const answer = await answerOf(await suspend(server, world, reason));
      expect([reason, ...codeOf(answer)]).toEqual([reason, 400, 'VALIDATION_FAILED']);
    }
    expect((await suspensionOf(server.db, world.workspaceId)).suspended_at).toBeNull();
    expect(await suspensionTrails(server.db, world.workspaceId)).toEqual({
      workspace: [],
      server: [],
    });
    const longest = `${'ğ'.repeat(99)}\n${'ş'.repeat(100)}`;
    expect((await suspend(server, world, longest)).status).toBe(204);
    expect((await suspensionOf(server.db, world.workspaceId)).suspension_reason).toBe(longest);
  });

  test('is the server’s administrator’s alone: its owner and a stranger are told nothing is there', async () => {
    const world = await aSuspensionWorld(server);
    for (const person of [world.owner, world.member, world.stranger]) {
      const as = { ...world, admin: person };
      for (const response of [await suspend(server, as), await restore(server, as)])
        expect(response.status).toBe(404);
    }
    expect((await suspensionOf(server.db, world.workspaceId)).suspended_at).toBeNull();
  });

  test('finds no workspace under an id of none, and under a deleted one’s', async () => {
    const world = await aSuspensionWorld(server);
    await server.db
      .updateTable('workspaces')
      .set({ deleted_at: server.clock.now() })
      .where('id', '=', world.workspaceId)
      .execute();
    for (const workspaceId of [world.workspaceId, crypto.randomUUID()])
      for (const response of [
        await suspend(server, { ...world, workspaceId }),
        await restore(server, { ...world, workspaceId }),
      ])
        expect([workspaceId, ...codeOf(await answerOf(response))]).toEqual([
          workspaceId,
          404,
          'WORKSPACE_NOT_FOUND',
        ]);
    expect((await suspensionOf(server.db, world.workspaceId)).suspended_at).toBeNull();
  });
});

describe('integration: who reads why a workspace is closed', () => {
  const guestOf = async (world: SuspensionWorld, until: Date | null): Promise<LinkPerson> => {
    const guest = await aMember(server, world, 'ws-guest');
    await server.db
      .updateTable('workspace_members')
      .set({
        access_kind: 'guest',
        guest_since: new Date(server.clock.now().getTime() - 60_000),
        guest_expires_at: until,
        guest_modules: ['chat'],
      })
      .where('user_id', '=', guest.userId)
      .execute();
    return guest;
  };

  test('everybody in it, its guests too, at the door and with their account', async () => {
    const world = await closed();
    const guest = await guestOf(world, null);
    const suspendedAt = server.clock.now().toISOString();
    for (const person of [world.owner, world.member, guest]) {
      expect(await openIt(person, world.workspaceId)).toEqual({
        status: 403,
        body: {
          error: {
            code: 'WORKSPACE_SUSPENDED',
            message: 'The administrator of this server has suspended this workspace.',
            details: { workspaceId: world.workspaceId, suspendedAt, reason: REASON },
          },
        },
      });
      const me = await meOf(person);
      expect(me.memberships).toEqual([]);
      expect(me.suspendedWorkspaces).toEqual([
        {
          workspace: {
            id: world.workspaceId,
            name: 'Liman Basım',
            slug: world.slug,
            avatarUrl: null,
          },
          suspendedAt,
          reason: REASON,
        },
      ]);
    }
    await restore(server, world);
    const me = await meOf(world.member);
    expect(me.suspendedWorkspaces).toEqual([]);
    expect(me.memberships).toHaveLength(1);
  });

  test('not a stranger, nor a guest whose time is over: told what is said of an id of nothing', async () => {
    const world = await closed();
    const over = await guestOf(world, new Date(server.clock.now().getTime() - 1_000));
    for (const person of [world.stranger, over]) {
      const nothing = await openIt(person, crypto.randomUUID());
      expect(nothing.status).toBe(404);
      expect(await openIt(person, world.workspaceId)).toEqual(nothing);
      expect((await meOf(person)).suspendedWorkspaces).toEqual([]);
    }
  });

  test('the console, which says who closed it, and nobody once that account is gone', async () => {
    const world = await closed();
    const inList = async (): Promise<ServerWorkspace | undefined> =>
      (
        (await ask(world.admin, 'GET', `/api/server/workspaces?q=${world.slug}`))
          .body as ServerWorkspacePage
      ).data[0];
    const suspension = {
      suspendedAt: server.clock.now().toISOString(),
      by: { id: world.admin.userId, displayName: 'ho-admin' },
      reason: REASON,
    };
    expect((await inList())?.suspension).toMatchObject(suspension);
    expect(
      (await ask(world.admin, 'GET', `/api/server/workspaces/${world.workspaceId}`)).body,
    ).toMatchObject({ suspension });
    await server.db
      .updateTable('workspaces')
      .set({ suspended_by: null })
      .where('id', '=', world.workspaceId)
      .execute();
    expect((await inList())?.suspension).toEqual({ ...suspension, by: null });
    await restore(server, world);
    expect((await inList())?.suspension).toBeNull();
  });

  test('a person with a closed workspace costs their account no statement more', async () => {
    const world = await aSuspensionWorld(server);
    const counted = countStatements(server.db);
    const read = async (): Promise<number> => {
      const before = counted.count();
      await closedWorkspacesOf(counted.db, world.member.userId);
      return counted.count() - before;
    };
    expect(await read()).toBe(1);
    await suspend(server, world);
    expect(await read()).toBe(1);
  });
});

describe('integration: the owner of a suspended workspace', () => {
  test('can neither take it out, delete it nor leave it, and it can be handed over no sooner than any other', async () => {
    const world = await closed();
    const { owner, member, workspaceId } = world;
    await aMember(server, world, 'ws-second', { role: 'owner' });
    for (const [method, path, body] of [
      ['POST', 'exports', undefined],
      ['POST', 'deletion', { confirm: 'Liman Basım' }],
      ['DELETE', 'membership', undefined],
    ] as const)
      expect([
        path,
        ...codeOf(await ask(owner, method, `/api/workspaces/${workspaceId}/${path}`, body)),
      ]).toEqual([path, 403, 'WORKSPACE_SUSPENDED']);
    const handedOver = await answerOf(await handOver(server, world, member.userId));
    expect(handedOver.body).toMatchObject({
      error: { details: { reason: 'owner-can-sign-in' } },
    });
  });

  test('one whose owner cannot sign in is handed over, and stays suspended', async () => {
    const world = await closed();
    await suspended(server.db, world.owner.userId, server.clock.now());
    expect((await handOver(server, world, world.member.userId)).status).toBe(200);
    expect(codeOf(await openIt(world.member, world.workspaceId))).toEqual([
      403,
      'WORKSPACE_SUSPENDED',
    ]);
  });

  test('is still its owner: their account cannot be erased from under it', async () => {
    const world = await closed();
    const answer = await ask(world.owner, 'POST', '/api/me/erase', {
      confirm: world.owner.username,
    });
    expect(codeOf(answer)).toEqual([409, 'LAST_OWNER']);
  });

  test('takes back a deletion asked for before, and it is suspended as it was', async () => {
    const world = await closed();
    const { owner, workspaceId } = world;
    const deletedAt = server.clock.now();
    await server.db
      .updateTable('workspaces')
      .set({ deleted_at: deletedAt })
      .where('id', '=', workspaceId)
      .execute();
    const me = await meOf(owner);
    expect([me.scheduledDeletions.length, me.suspendedWorkspaces]).toEqual([1, []]);
    expect(codeOf(await openIt(owner, workspaceId))).toEqual([404, 'WORKSPACE_NOT_FOUND']);
    expect((await ask(owner, 'DELETE', `/api/workspaces/${workspaceId}/deletion`)).status).toBe(
      204,
    );
    expect(codeOf(await openIt(owner, workspaceId))).toEqual([403, 'WORKSPACE_SUSPENDED']);
  });
});
