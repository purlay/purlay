/**
 * Administration → Server → Workspaces → Hand over (D-567, #2518). The server's administrator makes a member the
 * owner of a workspace only while none of its owners can sign in, by the product's one answer to that; the new
 * owner is a full member who can, never a guest and never the administrator; both trails say it and both the new
 * and the former owner are written to.
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { ServerWorkspace, ServerWorkspaceCandidatePage } from '@purlay/types';
import { Value } from '@sinclair/typebox/value';
import { systemClock } from '../../platform/clock';
import {
  aHandoverWorld,
  aMember,
  handOver,
  handOversOf,
  roleIn,
  suspended,
  type HandoverWorld,
} from '../../testing/handover-world';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  type LinkTestServer,
} from '../../testing/password-link-server';

setDefaultTimeout(60_000);

const NOBODY = '01890000-0000-7000-8000-000000000000';

let cloned: ClonedDatabase;
let pool: ReturnType<typeof createDatabase>;
let db: Executor;
let server: LinkTestServer;
let silent: LinkTestServer;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 6 });
  db = pool;
  server = aLinkServer(db);
  // Sends no mail, so a link to an address is no way in.
  silent = aLinkServer(db, { mail: false });
}, CLONE_HOOK_MS);

afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

const refusal = async (
  response: Response,
): Promise<readonly [number, string | undefined, string?]> => {
  const { code, details } = await errorOf(response);
  return details?.reason === undefined
    ? [response.status, code]
    : [response.status, code, details.reason];
};

const STILL_OWNED = [403, 'FORBIDDEN', 'owner-can-sign-in'] as const;

const candidates = async (
  on: LinkTestServer,
  { admin, workspaceId }: Pick<HandoverWorld, 'admin' | 'workspaceId'>,
  query = '',
): Promise<Response> =>
  await call(on, 'GET', `/api/server/workspaces/${workspaceId}/owner-candidates${query}`, {
    cookie: admin.cookie,
  });

const candidateIds = async (on: LinkTestServer, world: HandoverWorld): Promise<string[]> => {
  const page = (await (await candidates(on, world)).json()) as { data: { id: string }[] };
  return page.data.map(({ id }) => id);
};

const pageOf = async (
  on: LinkTestServer,
  { admin, workspaceId }: Pick<HandoverWorld, 'admin' | 'workspaceId'>,
): Promise<ServerWorkspace> => {
  const response = await call(on, 'GET', `/api/server/workspaces/${workspaceId}`, {
    cookie: admin.cookie,
  });
  const body = await response.json();
  if (!Value.Check(ServerWorkspace, body)) throw new Error('not a workspace of the console');
  return body;
};

const workspaceTrail = async (workspaceId: string): Promise<readonly unknown[]> =>
  await db
    .selectFrom('audit_log')
    .select(['action', 'actor_user_id', 'target_type', 'target_id', 'metadata'])
    .where('workspace_id', '=', workspaceId)
    .execute();

describe('integration: the console hands a workspace over', () => {
  test('a member becomes its owner, the former owner stays one, and the administrator joins nothing', async () => {
    const world = await aHandoverWorld(server);
    const next = await aMember(server, world, 'ho-next', { role: 'admin' });
    await db.updateTable('users').set({ locale: 'tr' }).where('id', '=', next.userId).execute();
    const before = server.published.length;
    const response = await handOver(server, world, next.userId);
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(Value.Check(ServerWorkspace, body)).toBe(true);
    expect(body).toMatchObject({ hasUsableOwner: true, ownerCount: 2, memberCount: 2 });
    expect([
      await roleIn(db, world.workspaceId, next.userId),
      await roleIn(db, world.workspaceId, world.owner.userId),
      await roleIn(db, world.workspaceId, world.admin.userId),
    ]).toEqual(['owner', 'owner', undefined]);
    expect(await handOversOf(db, world.workspaceId)).toEqual([
      { actor_user_id: world.admin.userId, target_user_id: next.userId },
    ]);
    expect(await workspaceTrail(world.workspaceId)).toEqual([
      {
        action: 'workspace.handed_over',
        actor_user_id: world.admin.userId,
        target_type: 'user',
        target_id: next.userId,
        metadata: { from: 'admin' },
      },
    ]);
    // The new owner's open tabs are told, as for a role changed by a member.
    const told = server.published
      .slice(before)
      .filter(([, frame]) => frame.event === 'WORKSPACE_UPDATED')
      .map(([topic]) => topic);
    expect(told).toHaveLength(1);
    expect(told[0]).toContain(next.userId);
    const to = (email: string): LinkTestServer['letters'] =>
      server.letters.filter((letter) => letter.to === email);
    expect(to(next.email).map(({ subject }) => subject)).toEqual([
      'Purlay’de bir çalışma alanının sahibi yapıldınız',
    ]);
    expect(to(next.email)[0]?.text).toContain(`https://purlay.test/w/${world.slug}`);
    expect(to(next.email)[0]?.text).toContain('Liman Basım');
    expect(to(world.owner.email).map(({ subject }) => subject)).toEqual([
      'A workspace you own was handed over on Purlay',
    ]);
    expect(to(world.owner.email)[0]?.text).not.toContain(next.email);
    expect(server.logged()).not.toContain(next.email);
  });

  test('the same request sent again answers as the first and writes nothing more', async () => {
    const world = await aHandoverWorld(server);
    const next = await aMember(server, world, 'ho-again');
    expect((await handOver(server, world, next.userId)).status).toBe(200);
    const letters = server.letters.length;
    expect((await handOver(server, world, next.userId)).status).toBe(200);
    expect(await handOversOf(db, world.workspaceId)).toHaveLength(1);
    expect(server.letters).toHaveLength(letters);
    // Another administrator asking the same is told what is so: it has an owner who can sign in.
    const other = await aLinkPerson(server, 'ho-other', { administers: true });
    expect(await refusal(await handOver(server, { ...world, admin: other }, next.userId))).toEqual(
      STILL_OWNED,
    );
  });

  const cannot: readonly [string, Record<string, unknown>][] = [
    ['suspended', { suspended_at: systemClock.now() }],
    ['erased', { deleted_at: systemClock.now() }],
    ['waiting for approval', { admission_state: 'pending' }],
    ['denied', { admission_state: 'denied' }],
    [
      'held until its address is proved',
      { admission_requires_verified_email: true, email_verified: false },
    ],
  ];

  test.each(cannot)('an owner who is %s cannot sign in', async (_, account) => {
    const world = await aHandoverWorld(server, { ownerSuspended: false });
    const next = await aMember(server, world, 'ho-cannot');
    await db.updateTable('users').set(account).where('id', '=', world.owner.userId).execute();
    expect((await pageOf(server, world)).hasUsableOwner).toBe(false);
    expect((await handOver(server, world, next.userId)).status).toBe(200);
  });

  test('an owner with no way in cannot sign in, admitted as the account is', async () => {
    // Nothing is sent to an address nobody proved, and there is no password.
    const world = await aHandoverWorld(server, {
      owner: { password: false, verified: false },
      ownerSuspended: false,
    });
    const next = await aMember(server, world, 'ho-wayless');
    expect(await pageOf(server, world)).toMatchObject({
      hasUsableOwner: false,
      owners: [{ id: world.owner.userId, suspended: false, canSignIn: false }],
    });
    // The list says of it what its page says.
    const listed = await call(server, 'GET', `/api/server/workspaces?q=${world.slug}`, {
      cookie: world.admin.cookie,
    });
    expect(((await listed.json()) as { data: unknown[] }).data).toMatchObject([
      { hasUsableOwner: false, owners: [{ canSignIn: false }] },
    ]);
    expect((await handOver(server, world, next.userId)).status).toBe(200);
  });

  const companyConnection = async (
    world: HandoverWorld,
    { enabled, directory }: { enabled: boolean; directory: boolean },
  ): Promise<{ connection: string; directoryId: string }> => {
    const [domain, connection, revision, directoryId] = [
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
      crypto.randomUUID(),
    ];
    await db.transaction().execute(async (transaction) => {
      for (const statement of [
        sql`set local session_replication_role = replica`,
        sql`insert into workspace_identity_domains (id, workspace_id, domain, challenge_issued_at, challenge_expires_at, verified_at)
          values (${domain}, ${world.workspaceId}, ${`${world.slug}.test`}, now(), now() + interval '1 day', now())`,
        sql`insert into workspace_identity_connections (id, workspace_id, domain_id, name, issuer, client_id,
            client_secret_encrypted, authentication_revision, tested_authentication_revision, tested_at, enabled, directory_id,
            directory_claim)
          values (${connection}, ${world.workspaceId}, ${domain}, 'Company', 'https://idp.test', 'client', ${Buffer.from('x')},
            ${revision}, ${revision}, now(), ${enabled}, ${directory ? directoryId : null}, ${directory ? 'sub' : null})`,
      ])
        await statement.execute(transaction);
    });
    return { connection, directoryId };
  };

  const boundToCompany = async (world: HandoverWorld, enabled: boolean): Promise<void> => {
    const { connection } = await companyConnection(world, { enabled, directory: false });
    await db
      .insertInto('workspace_identity_bindings')
      .values({
        workspace_id: world.workspaceId,
        connection_id: connection,
        user_id: world.owner.userId,
        issuer: 'https://idp.test',
        subject: world.owner.userId,
      })
      .execute();
  };

  const waitingInDirectory = async (world: HandoverWorld): Promise<void> => {
    const { directoryId } = await companyConnection(world, { enabled: true, directory: true });
    await db.transaction().execute(async (transaction) => {
      await sql`set local session_replication_role = replica`.execute(transaction);
      await sql`insert into workspace_directory_identity_links (workspace_id, directory_id, user_id, external_id, origin)
        values (${world.workspaceId}, ${directoryId}, ${world.owner.userId}, 'external', 'directory_created')`.execute(
        transaction,
      );
    });
  };

  const passwordless = async (): Promise<HandoverWorld> =>
    await aHandoverWorld(silent, { owner: { password: false }, ownerSuspended: false });

  const can: readonly [string, () => Promise<[LinkTestServer, HandoverWorld]>][] = [
    [
      'a password',
      async (): Promise<[LinkTestServer, HandoverWorld]> => [
        silent,
        await aHandoverWorld(silent, { ownerSuspended: false }),
      ],
    ],
    [
      'a link sent to its address',
      async (): Promise<[LinkTestServer, HandoverWorld]> => [
        server,
        await aHandoverWorld(server, { owner: { password: false }, ownerSuspended: false }),
      ],
    ],
    [
      'single sign-on',
      async (): Promise<[LinkTestServer, HandoverWorld]> => {
        const single = aLinkServer(db, {
          mail: false,
          auth: {
            settings: {
              github: undefined,
              google: undefined,
              oidc: {
                issuer: 'https://idp.test',
                clientId: 'client',
                clientSecret: 'secret',
                name: 'Company',
              },
              signUp: 'invite-only',
            },
          },
        });
        const world = await passwordless();
        await db
          .insertInto('accounts')
          .values({
            user_id: world.owner.userId,
            provider_id: 'oidc',
            account_id: `https://idp.test|${world.owner.userId}`,
          })
          .execute();
        return [single, world];
      },
    ],
    [
      'the company’s own sign-in',
      async (): Promise<[LinkTestServer, HandoverWorld]> => {
        const world = await passwordless();
        await boundToCompany(world, true);
        return [silent, world];
      },
    ],
    [
      'a directory’s account that has yet to sign in',
      async (): Promise<[LinkTestServer, HandoverWorld]> => {
        const world = await passwordless();
        await waitingInDirectory(world);
        return [silent, world];
      },
    ],
  ];

  test.each(can)('an owner with %s can sign in, and it is not handed over', async (_, made) => {
    const [on, world] = await made();
    const next = await aMember(on, world, 'ho-refused');
    expect((await pageOf(on, world)).hasUsableOwner).toBe(true);
    expect(await refusal(await handOver(on, world, next.userId))).toEqual(STILL_OWNED);
    expect(await refusal(await candidates(on, world))).toEqual(STILL_OWNED);
    expect(await roleIn(db, world.workspaceId, next.userId)).toBe('member');
    expect(await handOversOf(db, world.workspaceId)).toEqual([]);
  });

  test('a company’s sign-in that is switched off is no way in', async () => {
    const world = await passwordless();
    const next = await aMember(silent, world, 'ho-off');
    await boundToCompany(world, false);
    expect((await handOver(silent, world, next.userId)).status).toBe(200);
  });

  test('one owner who can sign in keeps it, beside one who cannot', async () => {
    const world = await aHandoverWorld(server);
    await aMember(server, world, 'ho-second', { role: 'owner' });
    const next = await aMember(server, world, 'ho-third');
    expect(await refusal(await handOver(server, world, next.userId))).toEqual(STILL_OWNED);
  });

  test('only a full member who can sign in, and not the administrator, is made its owner', async () => {
    const world = await aHandoverWorld(server);
    const guest = await aMember(server, world, 'ho-guest');
    await sql`update workspace_members set access_kind = 'guest', guest_since = now(), guest_modules = '{chat}'
      where workspace_id = ${world.workspaceId} and user_id = ${guest.userId}`.execute(db);
    const out = await aMember(server, world, 'ho-out');
    await suspended(db, out.userId, systemClock.now());
    const wayless = await aMember(server, world, 'ho-shut', { password: false, verified: false });
    const stranger = await aLinkPerson(server, 'ho-stranger');
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: world.workspaceId, user_id: world.admin.userId, role: 'member' })
      .execute();

    const refused = async (userId: string): Promise<unknown> =>
      await refusal(await handOver(server, world, userId));
    expect(await refused(guest.userId)).toEqual([403, 'FORBIDDEN', 'guest']);
    expect(await refused(world.admin.userId)).toEqual([403, 'FORBIDDEN', 'oneself']);
    expect(await refused(out.userId)).toEqual([403, 'FORBIDDEN', 'owner-unavailable']);
    expect(await refused(wayless.userId)).toEqual([403, 'FORBIDDEN', 'owner-unavailable']);
    // A former owner is one who cannot sign in: choosing them is no hand-over.
    expect(await refused(world.owner.userId)).toEqual([403, 'FORBIDDEN', 'owner-unavailable']);
    expect(await refused(stranger.userId)).toEqual([404, 'USER_NOT_FOUND']);
    expect(await refused(NOBODY)).toEqual([404, 'USER_NOT_FOUND']);
    expect(await refused('not-an-id')).toEqual([400, 'VALIDATION_FAILED']);
    expect(await handOversOf(db, world.workspaceId)).toEqual([]);
    expect(await candidateIds(server, world)).toEqual([]);
  });

  test('a workspace that is unknown, malformed or being deleted is not handed over', async () => {
    const world = await aHandoverWorld(server);
    const next = await aMember(server, world, 'ho-gone');
    for (const [workspaceId, expected] of [
      [NOBODY, [404, 'WORKSPACE_NOT_FOUND']],
      ['not-an-id', [400, 'VALIDATION_FAILED']],
    ] as const) {
      expect(await refusal(await handOver(server, { ...world, workspaceId }, next.userId))).toEqual(
        expected,
      );
      expect(await refusal(await candidates(server, { ...world, workspaceId }))).toEqual(expected);
    }
    await db
      .updateTable('workspaces')
      .set({ deleted_at: systemClock.now() })
      .where('id', '=', world.workspaceId)
      .execute();
    const gone = [404, 'WORKSPACE_NOT_FOUND'] as const;
    expect(await refusal(await handOver(server, world, next.userId))).toEqual(gone);
    expect(await refusal(await candidates(server, world))).toEqual(gone);
    expect(await roleIn(db, world.workspaceId, next.userId)).toBe('member');
  });

  test('it asks the server’s administrator, signed in lately', async () => {
    const own = aLinkServer(db);
    const world = await aHandoverWorld(own);
    const next = await aMember(own, world, 'ho-late', { role: 'admin' });
    for (const caller of [next, world.owner]) {
      const as = { ...world, admin: caller };
      expect((await handOver(own, as, next.userId)).status).toBe(404);
      expect((await candidates(own, as)).status).toBe(404);
    }
    own.clock.advance(20 * 60_000);
    expect(await refusal(await handOver(own, world, next.userId))).toEqual([
      403,
      'REAUTHENTICATION_REQUIRED',
    ]);
    expect(await roleIn(db, world.workspaceId, next.userId)).toBe('admin');
    // Reading whom it could go to asks no fresh sign-in.
    expect((await candidates(own, world)).status).toBe(200);
  });

  test('a member a directory alone keeps is not offered, and one also added by hand is', async () => {
    const world = await aHandoverWorld(server);
    const kept = await aMember(server, world, 'ho-kept');
    const byHand = await aMember(server, world, 'ho-byhand');
    const noLonger = await aMember(server, world, 'ho-nolonger');
    await db.transaction().execute(async (transaction) => {
      await sql`set local session_replication_role = replica`.execute(transaction);
      for (const { userId } of [kept, byHand, noLonger])
        await sql`insert into workspace_admission_controls
          (workspace_id, user_id, initialized_at, last_builtin_role, last_access_kind, updated_at)
          values (${world.workspaceId}, ${userId}, now(), 'member', 'member', now())`.execute(
          transaction,
        );
      for (const [{ userId }, state] of [
        [byHand, 'active'],
        [noLonger, 'inactive'],
      ] as const)
        await sql`insert into workspace_access_sources
          (id, workspace_id, user_id, kind, authorization_revision, state, builtin_role, access_kind, admitted_at, created_at, updated_at)
          values (gen_random_uuid(), ${world.workspaceId}, ${userId}, 'manual', gen_random_uuid(), ${state}, 'member', 'member', now(), now(), now())`.execute(
          transaction,
        );
    });
    expect(await candidateIds(server, world)).toEqual([byHand.userId]);
    for (const { userId } of [kept, noLonger])
      expect(await refusal(await handOver(server, world, userId))).toEqual([
        409,
        'WORKSPACE_MEMBERSHIP_MANAGED',
      ]);
  });

  /** More members than are asked about at a time, by name before anybody else's and nothing signs in to them. */
  const hundredsWayless = async ({ workspaceId, slug }: HandoverWorld): Promise<void> => {
    await sql`with made as (insert into users (username, display_name, email)
        select ${slug}::text || n, 'Aaa ' || n, ${slug}::text || n || '@example.test'
        from generate_series(1, 600) n returning id)
      insert into workspace_members (workspace_id, user_id, role)
      select ${workspaceId}, id, 'member' from made`.execute(db);
  };

  test('a page that is not full goes on after the last member asked about', async () => {
    const world = await aHandoverWorld(silent);
    await hundredsWayless(world);
    const first = await aMember(silent, world, 'ho-first');
    await db
      .updateTable('users')
      .set({ display_name: 'Aa' })
      .where('id', '=', first.userId)
      .execute();
    const last = await aMember(silent, world, 'ho-zed');
    const read = async (query: string): Promise<{ data: { id: string }[]; nextCursor: string }> =>
      (await (await candidates(silent, world, query)).json()) as never;
    const page = await read('?limit=2');
    expect(page.data.map(({ id }) => id)).toEqual([first.userId]);
    expect(await read(`?limit=2&after=${page.nextCursor}`)).toMatchObject({
      data: [{ id: last.userId }],
      nextCursor: null,
    });
  });

  test('a page of one, past hundreds nothing signs in to, is asked for in a few steps', async () => {
    const world = await aHandoverWorld(silent);
    await hundredsWayless(world);
    const last = await aMember(silent, world, 'ho-zed');
    let statements = 0;
    const counted = aLinkServer(
      db.withPlugin({
        transformQuery: ({ node }) => node,
        transformResult: ({ result }) => {
          statements += 1;
          return Promise.resolve(result);
        },
      }),
      { mail: false },
    );
    const response = await candidates(counted, world, '?limit=1');
    expect(await response.json()).toMatchObject({ data: [{ id: last.userId }], nextCursor: null });
    expect(statements).toBeLessThan(80);
  });

  test('a search that matches no workspace asks about nobody, and answers an empty page', async () => {
    const { admin } = await aHandoverWorld(server);
    const response = await call(
      server,
      'GET',
      '/api/server/workspaces?q=no-such-workspace-at-all',
      {
        cookie: admin.cookie,
      },
    );
    expect(await response.json()).toMatchObject({ data: [], nextCursor: null });
  });

  test('those who may be chosen are named with their address and role, in pages, by name', async () => {
    const world = await aHandoverWorld(server);
    const named = async (
      name: string,
      shown: string,
      role: 'member' | 'admin',
    ): Promise<Record<string, string>> => {
      const person = await aMember(server, world, name, { role });
      await db
        .updateTable('users')
        .set({ display_name: shown })
        .where('id', '=', person.userId)
        .execute();
      return { id: person.userId, displayName: shown, email: person.email, role };
    };
    const kaan = await named('ho-kaan', 'Kaan Gündoğdu', 'member');
    const defne = await named('ho-defne', 'defne yıldız', 'admin');
    const sukru = await named('ho-sukru', 'Şükrü Büyükkaraağaçlıgil', 'member');
    const all = await (await candidates(server, world)).json();
    expect(Value.Check(ServerWorkspaceCandidatePage, all)).toBe(true);
    expect(all).toEqual({ data: [defne, kaan, sukru], nextCursor: null });
    const walked: unknown[] = [];
    let after: string | null = null;
    for (let turn = 0; turn < 4; turn += 1) {
      const query: string = after === null ? '?limit=1' : `?limit=1&after=${after}`;
      const page = (await (await candidates(server, world, query)).json()) as {
        data: unknown[];
        nextCursor: string | null;
      };
      walked.push(...page.data);
      after = page.nextCursor;
      if (after === null) break;
    }
    expect(walked).toEqual([defne, kaan, sukru]);
    for (const query of ['?limit=0', '?limit=101', '?after=x', '?other=1'])
      expect((await candidates(server, world, query)).status).toBe(400);
  });

  test('a page is not left empty by those it holds who have no way in', async () => {
    const world = await aHandoverWorld(server);
    const shut = await aMember(server, world, 'ho-a', { password: false, verified: false });
    const open = await aMember(server, world, 'ho-b');
    const page = (await (await candidates(server, world, '?limit=1')).json()) as {
      data: { id: string }[];
      nextCursor: string | null;
    };
    expect([page.data.map(({ id }) => id), page.nextCursor]).toEqual([[open.userId], null]);
    expect(page.data.map(({ id }) => id)).not.toContain(shut.userId);
  });

  test('a member whose place a company keeps is changed there too', async () => {
    const world = await aHandoverWorld(server);
    const next = await aMember(server, world, 'ho-kept');
    await sql`insert into workspace_admission_controls
        (workspace_id, user_id, initialized_at, last_builtin_role, last_access_kind, updated_at)
      values (${world.workspaceId}, ${next.userId}, now(), 'member', 'member', now())`.execute(db);
    await sql`insert into workspace_access_sources (id, workspace_id, user_id, kind, authorization_revision, state,
        builtin_role, access_kind, admitted_at, created_at, updated_at)
      values (gen_random_uuid(), ${world.workspaceId}, ${next.userId}, 'manual', gen_random_uuid(), 'active', 'member',
        'member', now(), now(), now())`.execute(db);
    expect((await handOver(server, world, next.userId)).status).toBe(200);
    const kept = await sql<{
      builtin_role: string;
    }>`select builtin_role from workspace_access_sources
      where workspace_id = ${world.workspaceId} and user_id = ${next.userId}`.execute(db);
    expect(kept.rows).toEqual([{ builtin_role: 'owner' }]);
  });
});
