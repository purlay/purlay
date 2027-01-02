/**
 * What happens beside a suspension (D-569), with connections held at chosen points:
 *
 * - **an act that waited for it** asks again under the lock, is refused and has written nothing (the locks the guard follows,
 *   D3 of the sites' list, each once);
 * - **an act it waited for** is done, and the suspension after it;
 * - **another act of the server's administrators**: they go one after the other, and each finds what the one before left.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  createDatabase,
  sql,
  type ClonedDatabase,
  type Executor,
  type Transaction,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
} from '@purlay/db';
import { messageId } from '@purlay/types';
import { serializeServerAdministrators } from '../../modules/auth/server-administrator';
import { holdWorkspace, holdWorkspacesAlone } from '../../modules/auth/person-locks';
import { somebodyWaits } from '../../testing/at-work';
import { aMember, handOver, roleIn, suspended } from '../../testing/handover-world';
import {
  aLinkPerson,
  aLinkServer,
  call,
  errorOf,
  inTurn,
  type LinkPerson,
  type LinkTestServer,
} from '../../testing/password-link-server';
import {
  aSuspensionWorld,
  markSuspended,
  REASON,
  restore,
  suspend,
  suspensionOf,
  suspensionTrails,
  type SuspensionWorld,
} from '../../testing/suspension-world';

setDefaultTimeout(20_000);

let cloned: ClonedDatabase;
let pool: ReturnType<typeof createDatabase>;
let holder: ClonedDatabase['db'];
let db: Executor;
let server: LinkTestServer;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  holder = cloned.db;
  pool = createDatabase({ connectionString: cloned.connectionString, poolSize: 8 });
  db = pool;
  server = aLinkServer(db);
}, CLONE_HOOK_MS);

afterAll(async () => {
  await pool.destroy();
  await cloned.drop();
}, DROP_HOOK_MS);

/**
 * Sends the act while `held` is done and not yet committed, lets go once it waits, and answers it. One that does not wait is
 * answered already, which ends the wait too: what it left is for the test to see.
 */
const beside = async (
  held: (transaction: Transaction) => Promise<void>,
  act: () => Promise<Response>,
): Promise<Response> => {
  const sent: Promise<Response>[] = [];
  await holder.transaction().execute(async (transaction) => {
    await held(transaction);
    const response = act();
    sent.push(response);
    // Nobody hears of it here if it fails: it is awaited below.
    await Promise.race([somebodyWaits(db), response.catch(() => undefined)]);
  });
  const [response] = await Promise.all(sent);
  if (response === undefined) throw new Error('the act was not sent');
  return response;
};

/** The workspace closed as the act closes it, by a transaction the test holds. */
const closing =
  (workspaceId: string) =>
  async (transaction: Transaction): Promise<void> => {
    await holdWorkspacesAlone(transaction, [workspaceId]);
    await markSuspended(transaction, workspaceId, server.clock.now());
  };

/** How many rows each table holds of the workspace, and the newest write among them. */
const everythingOf = async (workspaceId: string): Promise<Record<string, unknown>> => {
  const { rows: tables } = await sql<{ name: string }>`
    select c.table_name as name from information_schema.columns c
      join information_schema.tables t using (table_schema, table_name)
     where c.table_schema = 'public' and c.column_name = 'workspace_id' and t.table_type = 'BASE TABLE'
     order by 1`.execute(holder);
  const found: Record<string, unknown> = {};
  for (const { name } of tables) {
    const { rows } = await sql`
      select count(*)::int as rows, max(xmin::text::bigint)::text as newest from ${sql.table(name)}
       where workspace_id = ${workspaceId}`.execute(holder);
    found[name] = rows[0];
  }
  const workspace = await holder
    .selectFrom('workspaces')
    .selectAll()
    .where('id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  return { ...found, workspaces: { ...workspace, suspended_at: null, suspension_reason: null } };
};

interface Inside extends SuspensionWorld {
  readonly channelId: string;
  readonly messageId: string;
  readonly reportId: string;
  readonly token: string;
}

const made = async (
  as: LinkPerson,
  method: string,
  path: string,
  body?: unknown,
): Promise<{ readonly id: string }> => {
  const response = await call(server, method, path, {
    cookie: as.cookie,
    ...(body === undefined ? {} : { body }),
  });
  if (!response.ok) throw new Error(`${path}: ${await response.text()}`);
  const text = await response.text();
  return (text === '' ? {} : JSON.parse(text)) as { id: string };
};

/** With a second owner, so that the first may leave. */
const inside = async (): Promise<Inside> => {
  const world = await aSuspensionWorld(server);
  const { owner, member, workspaceId } = world;
  await aMember(server, world, 'sr-second', { role: 'owner' });
  const { id: channelId } = await made(owner, 'POST', `/api/workspaces/${workspaceId}/channels`, {
    name: 'ops',
  });
  await made(member, 'POST', `/api/channels/${channelId}/join`);
  const { id } = await made(member, 'POST', `/api/channels/${channelId}/messages`, {
    id: messageId(server.clock.now()),
    content: 'words',
  });
  const report = await made(owner, 'POST', `/api/messages/${id}/report`, { reason: 'spam' });
  const invitation = (await made(
    owner,
    'POST',
    `/api/workspaces/${workspaceId}/invitations`,
  )) as unknown as { token: string };
  return {
    ...world,
    channelId,
    messageId: id,
    reportId: report.id,
    token: invitation.token,
  };
};

type Who = 'owner' | 'member' | 'stranger';
type Act = readonly [
  method: string,
  path: (world: Inside) => string,
  body?: (world: Inside) => unknown,
  who?: Who,
];

const of =
  (rest: string) =>
  ({ workspaceId }: Inside): string =>
    `/api/workspaces/${workspaceId}${rest}`;

/** Each with the code it is refused with: the workspace's own, or the one of what the act names. */
const ACTS: Readonly<Record<string, readonly [Act, number, string]>> = {
  'the name': [['PATCH', of(''), (): object => ({ name: 'Other' })], 403, 'WORKSPACE_SUSPENDED'],
  'the time zone': [
    ['PUT', of('/time-zone'), (): object => ({ timeZone: 'Europe/Istanbul' })],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  'urgent messages': [
    ['PUT', of('/urgent-messages'), (): object => ({ enabled: false })],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  'the forbidden words': [
    ['PATCH', of('/forbidden-words'), (): object => ({ add: ['word'] })],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  retention: [
    ['PUT', of('/retention'), (): object => ({ retentionDays: 90 })],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  'its deletion': [
    ['POST', of('/deletion'), (): object => ({ confirm: 'Liman Basım' })],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  leaving: [['DELETE', of('/membership')], 403, 'WORKSPACE_SUSPENDED'],
  'a role': [
    [
      'PATCH',
      (world): string => of(`/members/${world.member.userId}`)(world),
      (): object => ({ role: 'admin' }),
    ],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  'a member taken out': [
    ['DELETE', (world): string => of(`/members/${world.member.userId}`)(world)],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  'a work item': [
    ['POST', of('/work-items'), (): object => ({ title: 'Work' }), 'member'],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  'the company’s domain': [
    ['POST', of('/identity/domains'), (): object => ({ domain: 'race.example' })],
    403,
    'WORKSPACE_SUSPENDED',
  ],
  'the security page': [['GET', of('/security/access')], 403, 'WORKSPACE_SUSPENDED'],
  'the groups of the directory': [['GET', of('/access/groups')], 403, 'WORKSPACE_SUSPENDED'],
  'a message': [
    [
      'POST',
      ({ channelId }): string => `/api/channels/${channelId}/messages`,
      (): object => ({ id: messageId(server.clock.now()), content: 'late' }),
      'member',
    ],
    404,
    'CHANNEL_NOT_FOUND',
  ],
  'a report decided': [
    [
      'PUT',
      ({ reportId }): string => `/api/reports/${reportId}/decision`,
      (): object => ({ outcome: 'dismissed' }),
    ],
    404,
    'REPORT_NOT_FOUND',
  ],
  'an invitation taken': [
    [
      'POST',
      (): string => '/api/invitations/accept',
      ({ token }): object => ({ token }),
      'stranger',
    ],
    404,
    'INVITATION_NOT_FOUND',
  ],
};

describe('integration: an act inside that waited while the workspace was suspended', () => {
  test.each(Object.entries(ACTS))('%s: refused, and nothing written', async (_name, entry) => {
    const [[method, path, body, who = 'owner'], status, code] = entry;
    const world = await inside();
    const before = await everythingOf(world.workspaceId);
    const response = await beside(
      closing(world.workspaceId),
      async () =>
        await call(server, method, path(world), {
          cookie: world[who].cookie,
          ...(body === undefined ? {} : { body: body(world) }),
        }),
    );
    expect([response.status, (await errorOf(response)).code]).toEqual([status, code]);
    // Only to those in it, and only where the workspace is what was asked for.
    expect((await response.text()).includes(REASON)).toBe(code === 'WORKSPACE_SUSPENDED');
    expect(await everythingOf(world.workspaceId)).toEqual(before);
  });
});

describe('integration: a suspension beside what goes on inside', () => {
  test('waits for who is at work, whose act is done and kept', async () => {
    const world = await aSuspensionWorld(server);
    const { workspaceId } = world;
    const sent: Promise<Response>[] = [];
    // Read before the hold is let go: once it is, the suspension may be done.
    const meanwhile = await holder.transaction().execute(async (transaction) => {
      await holdWorkspace(transaction, workspaceId);
      await transaction
        .updateTable('workspace_members')
        .set({ role: 'admin' })
        .where('workspace_id', '=', workspaceId)
        .where('user_id', '=', world.member.userId)
        .execute();
      const response = suspend(server, world);
      sent.push(response);
      await Promise.race([somebodyWaits(db), response.catch(() => undefined)]);
      return (await suspensionOf(db, workspaceId)).suspended_at;
    });
    const [response] = await Promise.all(sent);
    expect([response?.status, meanwhile]).toEqual([204, null]);
    expect(await roleIn(db, workspaceId, world.member.userId)).toBe('admin');
    expect((await suspensionOf(db, workspaceId)).suspended_at).not.toBeNull();
  });

  test('is refused as busy where that does not end, with nothing done and nobody told', async () => {
    const world = await aSuspensionWorld(server);
    const told = server.published.length;
    const response = await holder.transaction().execute(async (transaction) => {
      await holdWorkspace(transaction, world.workspaceId);
      return await suspend(server, world);
    });
    expect([response.status, (await errorOf(response)).code]).toEqual([
      503,
      'DATABASE_UNAVAILABLE',
    ]);
    expect((await suspensionOf(db, world.workspaceId)).suspended_at).toBeNull();
    expect(await suspensionTrails(db, world.workspaceId)).toEqual({ workspace: [], server: [] });
    expect(server.published).toHaveLength(told);
  });

  test.each([
    ['suspending', suspend],
    ['lifting', restore],
  ] as const)('%s one deleted meanwhile finds none, and leaves no line', async (_name, act) => {
    const world = await aSuspensionWorld(server);
    const { workspaceId } = world;
    if (act === restore) await markSuspended(db, workspaceId, server.clock.now());
    const before = await suspensionOf(db, workspaceId);
    const response = await beside(
      async (transaction) => {
        await holdWorkspacesAlone(transaction, [workspaceId]);
        await transaction
          .updateTable('workspaces')
          .set({ deleted_at: server.clock.now() })
          .where('id', '=', workspaceId)
          .execute();
      },
      async () => await act(server, world),
    );
    expect([response.status, (await errorOf(response)).code]).toEqual([404, 'WORKSPACE_NOT_FOUND']);
    expect(await suspensionOf(db, workspaceId)).toEqual(before);
    expect(await suspensionTrails(db, workspaceId)).toEqual({ workspace: [], server: [] });
  });
});

describe('integration: two acts of the server’s administrators', () => {
  const second = async (world: SuspensionWorld): Promise<SuspensionWorld> => ({
    ...world,
    admin: await aLinkPerson(server, 'sr-admin', { administers: true }),
  });
  const actions = async (workspaceId: string): Promise<readonly unknown[]> =>
    (await suspensionTrails(db, workspaceId)).server.map(
      (line) => (line as { action: string }).action,
    );

  test('both suspend: the first one’s reason stays, on one line', async () => {
    const world = await aSuspensionWorld(server);
    const other = await second(world);
    const answers = await inTurn(
      holder,
      async () => await suspend(server, world, 'the first'),
      async () => await suspend(server, other, 'the second'),
    );
    expect(answers.map(({ status }) => status)).toEqual([204, 204]);
    expect(await suspensionOf(db, world.workspaceId)).toMatchObject({
      suspended_by: world.admin.userId,
      suspension_reason: 'the first',
    });
    expect(await actions(world.workspaceId)).toEqual(['server.workspace_suspended']);
  });

  test('one suspends and one lifts: what came last stands', async () => {
    for (const lastLifts of [true, false]) {
      const world = await aSuspensionWorld(server);
      const other = await second(world);
      if (!lastLifts) await markSuspended(db, world.workspaceId, server.clock.now());
      const [first, last] = lastLifts ? [suspend, restore] : [restore, suspend];
      const answers = await inTurn(
        holder,
        async () => await first(server, world),
        async () => await last(server, other),
      );
      expect(answers.map(({ status }) => status)).toEqual([204, 204]);
      const { suspended_at } = await suspensionOf(db, world.workspaceId);
      expect(suspended_at === null).toBe(lastLifts);
      expect(await actions(world.workspaceId)).toHaveLength(2);
    }
  });

  test('one suspends and one hands over, in either order: both are done', async () => {
    for (const suspendsFirst of [true, false]) {
      const world = await aSuspensionWorld(server);
      await suspended(db, world.owner.userId, server.clock.now());
      const other = await second(world);
      const acts = [
        async (): Promise<Response> => await suspend(server, world),
        async (): Promise<Response> => await handOver(server, other, world.member.userId),
      ] as const;
      const [first, last] = suspendsFirst ? acts : ([acts[1], acts[0]] as const);
      const answers = await inTurn(holder, first, last);
      expect(answers.map(({ status }) => status).sort()).toEqual([200, 204]);
      expect(await roleIn(db, world.workspaceId, world.member.userId)).toBe('owner');
      expect((await suspensionOf(db, world.workspaceId)).suspended_at).not.toBeNull();
    }
  });

  const ENDS: readonly [string, number, (t: Transaction, admin: LinkPerson) => Promise<unknown>][] =
    [
      [
        'an administrator no longer',
        404,
        async (transaction, { userId }): Promise<unknown> =>
          await transaction
            .updateTable('users')
            .set({ is_server_admin: false })
            .where('id', '=', userId)
            .execute(),
      ],
      [
        'signed out',
        404,
        async (transaction, { sessionId }): Promise<unknown> =>
          await transaction.deleteFrom('sessions').where('id', '=', sessionId).execute(),
      ],
    ];

  test.each(ENDS)('whoever is %s by their turn closes nothing', async (_name, status, end) => {
    const world = await aSuspensionWorld(server);
    const response = await beside(
      async (transaction) => {
        await serializeServerAdministrators(transaction);
        await end(transaction, world.admin);
      },
      async () => await suspend(server, world),
    );
    expect(response.status).toBe(status);
    expect((await suspensionOf(db, world.workspaceId)).suspended_at).toBeNull();
    expect(await actions(world.workspaceId)).toEqual([]);
  });
});
