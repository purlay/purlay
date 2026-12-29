/**
 * Who is told that a project's fields changed (#2503, D-514): everyone of the workspace who reaches projects, on their own
 * socket, and nobody else, so no frame says that a project exists to somebody who may not see it. Over real sockets on one
 * application, each request committed as on a server. A ping answered after a request's answer closes what the request told:
 * a socket writes its frames in order.
 *
 * @needs-modules chat, projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  type ClonedDatabase,
  type Executor,
} from '@purlay/db';
import { messageId, parseServerMessage, type ProjectDetail, type ServerFrame } from '@purlay/types';
import { compositionFor, type Composition } from '../../../composition';
import { createApp, type HttpApplication } from '../../../ingress/http/app';
import { systemClock } from '../../../platform/clock';
import type { Auth } from '../../../modules/auth/better-auth';
import { testDependencies } from '../../../testing/doubles';
import { signInCompanyNative } from '../../../testing/company-native-auth';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

const ORIGIN = 'https://purlay.test';
const OPEN = compositionFor(undefined, 'open');
const MANAGED = compositionFor(undefined, 'managed');
const WAIT_MS = 5_000;

let cloned: ClonedDatabase;
let db: Executor;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
  db = cloned.db;
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
  await closeIntegrationDatabase();
}, DROP_HOOK_MS);

const anId = (): string => messageId(systemClock.now());

interface Ear {
  /** Every frame written to the socket since the last call, presence aside, once everything already told has arrived. */
  readonly heard: () => Promise<readonly ServerFrame[]>;
  readonly close: () => void;
}

const listenAs = async (port: number, cookie: string): Promise<Ear> => {
  // Bun's header-bearing overload is absent from the DOM WebSocket type, as in the existing socket suites.
  const socket = new WebSocket(`ws://localhost:${String(port)}/ws`, {
    headers: { cookie, origin: ORIGIN },
  } as unknown as string[]);
  let frames: ServerFrame[] = [];
  let answered: ((refId: string) => void) | undefined;
  socket.addEventListener('message', (event) => {
    const parsed = parseServerMessage(String(event.data));
    if (parsed.kind !== 'frame') return;
    if (parsed.frame.event === 'PONG') answered?.(parsed.frame.refId ?? '');
    // Who is online is heard as sockets open, whatever is written: not what these tests are about.
    else if (parsed.frame.event !== 'PRESENCE') frames.push(parsed.frame);
  });
  await new Promise<void>((resolve, reject) => {
    socket.addEventListener('open', () => {
      resolve();
    });
    socket.addEventListener('error', () => {
      reject(new Error('the socket did not open'));
    });
  });
  const ping = async (): Promise<void> => {
    const id = anId();
    await new Promise<void>((resolve, reject) => {
      const late = setTimeout(() => {
        reject(new Error('the ping was not answered'));
      }, WAIT_MS);
      answered = (refId): void => {
        if (refId !== id) return;
        clearTimeout(late);
        resolve();
      };
      socket.send(JSON.stringify({ id, op: 'PING', payload: {} }));
    });
  };
  // Answered once the socket is listening on its topics, so nothing told from here on is missed.
  await ping();
  return {
    heard: async (): Promise<readonly ServerFrame[]> => {
      await ping();
      const seen = frames;
      frames = [];
      return seen;
    },
    close: (): void => {
      socket.close();
    },
  };
};

interface Answer {
  readonly status: number;
  readonly body: unknown;
}

interface Served {
  readonly app: HttpApplication;
  readonly port: number;
  readonly call: (method: string, path: string, cookie: string, body?: unknown) => Promise<Answer>;
}

const served = (composition: Composition, auth?: Auth): Served => {
  const app = createApp(
    testDependencies({
      database: db,
      clock: systemClock,
      composition,
      ...(auth === undefined ? {} : { auth }),
    }),
  );
  return {
    app,
    port: app.listen(0),
    call: async (method, path, cookie, body): Promise<Answer> => {
      const response = await app.handle(
        new Request(`${ORIGIN}${path}`, {
          method,
          headers: {
            cookie,
            origin: ORIGIN,
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      const text = await response.text();
      return { status: response.status, body: text === '' ? null : (JSON.parse(text) as unknown) };
    },
  };
};

type Kind =
  | 'owner'
  | 'admin'
  | 'lead'
  | 'member'
  | 'guest of projects'
  | 'guest of projects, for a while'
  | 'guest of chat'
  | 'guest whose time ran out'
  | 'guest whose time has not come'
  | 'removed just before'
  | 'account erased'
  | 'of another workspace';

/** Everyone who may be told: whoever reaches projects now. */
const TOLD: readonly Kind[] = [
  'owner',
  'admin',
  'lead',
  'member',
  'guest of projects',
  'guest of projects, for a while',
];
const EVERYONE: readonly Kind[] = [
  ...TOLD,
  'guest of chat',
  'guest whose time ran out',
  'guest whose time has not come',
  'removed just before',
  'account erased',
  'of another workspace',
];

const HOUR_MS = 3_600_000;

interface World {
  readonly workspace: string;
  readonly people: ReadonlyMap<Kind, SignedInUser>;
  readonly project: string;
  /** The project's fields path. */
  readonly fields: string;
}

const cookieOf = (world: World, kind: Kind): string => {
  const person = world.people.get(kind);
  if (person === undefined) throw new Error(`no ${kind}`);
  return person.cookie;
};

const aWorld = async (server: Served, grantProjects = false): Promise<World> => {
  const people = new Map<Kind, SignedInUser>();
  for (const kind of EVERYONE) people.set(kind, await aSignedInUser(db, systemClock, 'canlı'));
  const id = (kind: Kind): string => people.get(kind)?.userId ?? '';
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Canlı', slug: aUniqueSlug('live') })
    .returning('id')
    .executeTakeFirstOrThrow();
  if (grantProjects)
    await db
      .insertInto('workspace_modules')
      .values({
        workspace_id: workspace,
        module: 'projects',
        state: 'on',
        valid_until: null,
        source: 'operator',
        changed_at: systemClock.now(),
      })
      .execute();
  const now = systemClock.now().getTime();
  const guest = (
    kind: Kind,
    modules: string[],
    since: number,
    until: number | null,
  ): {
    workspace_id: string;
    user_id: string;
    role: 'member';
    access_kind: 'guest';
    guest_since: Date;
    guest_expires_at: Date | null;
    guest_modules: string[];
  } => ({
    workspace_id: workspace,
    user_id: id(kind),
    role: 'member',
    access_kind: 'guest',
    guest_since: new Date(since),
    guest_expires_at: until === null ? null : new Date(until),
    guest_modules: modules,
  });
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: id('owner'), role: 'owner' },
      { workspace_id: workspace, user_id: id('admin'), role: 'admin' },
      { workspace_id: workspace, user_id: id('lead'), role: 'member' },
      { workspace_id: workspace, user_id: id('member'), role: 'member' },
      { workspace_id: workspace, user_id: id('removed just before'), role: 'member' },
      { workspace_id: workspace, user_id: id('account erased'), role: 'member' },
    ])
    .execute();
  await db
    .insertInto('workspace_members')
    .values([
      guest('guest of projects', ['projects'], 0, null),
      guest('guest of projects, for a while', ['projects'], 0, now + HOUR_MS),
      guest('guest of chat', ['chat'], 0, null),
      guest('guest whose time ran out', ['projects'], 0, now - HOUR_MS),
      guest('guest whose time has not come', ['projects'], now + HOUR_MS, null),
    ])
    .execute();
  const { id: elsewhere } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('other') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: elsewhere, user_id: id('of another workspace'), role: 'owner' })
    .execute();
  const made = await server.call(
    'POST',
    `/api/workspaces/${workspace}/projects`,
    people.get('owner')?.cookie ?? '',
    { templateId: 'simple-list', name: 'İzmir', leadId: id('lead') },
  );
  expect(made.status).toBe(201);
  const project = (made.body as ProjectDetail).id;
  return {
    workspace,
    people,
    project,
    fields: `/api/workspaces/${workspace}/projects/${project}/fields`,
  };
};

const earsFor = async (server: Served, world: World): Promise<ReadonlyMap<Kind, Ear>> => {
  const ears = new Map<Kind, Ear>();
  for (const kind of EVERYONE) ears.set(kind, await listenAs(server.port, cookieOf(world, kind)));
  // Removed with the socket already open: a member a moment ago, who is told of nothing after it.
  await db
    .deleteFrom('workspace_members')
    .where('workspace_id', '=', world.workspace)
    .where('user_id', '=', world.people.get('removed just before')?.userId ?? '')
    .execute();
  // The account erased the same way, its membership row and its socket still there.
  await db
    .updateTable('users')
    .set({ deleted_at: systemClock.now() })
    .where('id', '=', world.people.get('account erased')?.userId ?? '')
    .execute();
  return ears;
};

/** What each kind of person was told since the last time: only the kinds told something. */
const toldSince = async (
  ears: ReadonlyMap<Kind, Ear>,
): Promise<Partial<Record<Kind, readonly Pick<ServerFrame, 'event' | 'data'>[]>>> => {
  const told: Partial<Record<Kind, readonly Pick<ServerFrame, 'event' | 'data'>[]>> = {};
  for (const [kind, ear] of ears) {
    const frames = await ear.heard();
    if (frames.length > 0) told[kind] = frames.map(({ event, data }) => ({ event, data }));
  }
  return told;
};

/** One frame to each who reaches projects, naming the workspace and the project and nothing else. */
const oneEach = (world: World, what: 'fields' | 'values' = 'fields'): unknown =>
  Object.fromEntries(
    TOLD.map((kind) => [
      kind,
      [
        {
          event: 'PROJECT_CHANGED',
          data: { workspaceId: world.workspace, projectId: world.project, what },
        },
      ],
    ]),
  );

const close = async (server: Served, ears: ReadonlyMap<Kind, Ear>): Promise<void> => {
  for (const ear of ears.values()) ear.close();
  await server.app.stop(true);
};

describe('integration: a change of a project’s fields reaches who sees the project', () => {
  test('each of the eight writes tells everyone who reaches projects once, and nobody else', async () => {
    const server = served(OPEN);
    const world = await aWorld(server);
    const ears = await earsFor(server, world);
    try {
      const lead = cookieOf(world, 'lead');
      const [field, other, first, second, third] = [anId(), anId(), anId(), anId(), anId()];
      const options = `${world.fields}/${field}/options`;
      const writes = [
        [
          'POST',
          world.fields,
          {
            id: field,
            name: 'Aşama',
            kind: 'select',
            options: [
              { id: first, name: 'Teklif' },
              { id: second, name: 'Sözleşme' },
            ],
          },
          201,
        ],
        ['POST', world.fields, { id: other, name: 'Not', kind: 'text' }, 201],
        ['PATCH', `${world.fields}/${field}`, { name: 'Adım' }, 200],
        ['POST', options, { id: third, name: 'İmza' }, 201],
        ['PATCH', `${options}/${third}`, { tone: 'green' }, 200],
        ['PUT', `${options}/order`, { ids: [third, first, second] }, 200],
        ['DELETE', `${options}/${third}`, undefined, 204],
        ['PUT', `${world.fields}/order`, { ids: [other, field] }, 200],
        ['DELETE', `${world.fields}/${other}`, undefined, 204],
      ] as const;
      for (const [method, path, body, status] of writes) {
        const answer = await server.call(method, path, lead, body);
        expect({ method, path, status: answer.status }).toEqual({ method, path, status });
        expect({ method, path, told: await toldSince(ears) }).toEqual({
          method,
          path,
          // A delete takes items' values with it: the one kind that says so.
          told: oneEach(world, method === 'DELETE' ? 'values' : 'fields') as never,
        });
      }
    } finally {
      await close(server, ears);
    }
  });

  test('a write that is refused, or made before, tells nobody', async () => {
    const server = served(OPEN);
    const world = await aWorld(server);
    const ears = await earsFor(server, world);
    try {
      const lead = cookieOf(world, 'lead');
      const made = { id: anId(), name: 'Aşama', kind: 'select' };
      expect((await server.call('POST', world.fields, lead, made)).status).toBe(201);
      const option = { id: anId(), name: 'Teklif' };
      const options = `${world.fields}/${made.id}/options`;
      expect((await server.call('POST', options, lead, option)).status).toBe(201);
      await toldSince(ears);
      const quiet = async (
        method: string,
        path: string,
        kind: Kind,
        status: number,
        body?: unknown,
      ): Promise<void> => {
        const answer = await server.call(method, path, cookieOf(world, kind), body);
        expect({ kind, method, status: answer.status }).toEqual({ kind, method, status });
        expect({ kind, method, told: await toldSince(ears) }).toEqual({ kind, method, told: {} });
      };
      await quiet('POST', world.fields, 'lead', 200, made);
      await quiet('POST', options, 'lead', 200, option);
      // A write that leaves the fields as they were.
      await quiet('PATCH', `${world.fields}/${made.id}`, 'lead', 200, { name: 'Aşama' });
      await quiet('PATCH', `${options}/${option.id}`, 'lead', 200, { name: 'Teklif' });
      await quiet('PUT', `${world.fields}/order`, 'lead', 200, { ids: [made.id] });
      await quiet('PUT', `${options}/order`, 'lead', 200, { ids: [option.id] });
      await quiet('POST', world.fields, 'guest of projects', 403, { ...made, id: anId() });
      await quiet('POST', world.fields, 'member', 403, { ...made, id: anId(), name: 'Tür' });
      await quiet('POST', world.fields, 'of another workspace', 404, { ...made, id: anId() });
      await quiet('PATCH', `${world.fields}/${made.id}`, 'lead', 400, { name: '' });
      await quiet('DELETE', `${world.fields}/${anId()}`, 'lead', 404);
      await db
        .updateTable('projects')
        .set({ archived_at: systemClock.now() })
        .where('id', '=', world.project)
        .execute();
      await quiet('DELETE', `${world.fields}/${made.id}`, 'owner', 409);
    } finally {
      await close(server, ears);
    }
  });

  test('a workspace without the projects module is told nothing, for its write is refused', async () => {
    const server = served(MANAGED);
    const world = await aWorld(server, true);
    const ears = await earsFor(server, world);
    try {
      const lead = cookieOf(world, 'lead');
      const field = { id: anId(), name: 'Aşama', kind: 'text' };
      expect((await server.call('POST', world.fields, lead, field)).status).toBe(201);
      expect(await toldSince(ears)).toEqual(oneEach(world) as never);
      await db
        .updateTable('workspace_modules')
        .set({ state: 'off' })
        .where('workspace_id', '=', world.workspace)
        .execute();
      expect(
        (await server.call('PATCH', `${world.fields}/${field.id}`, lead, { name: 'Tür' })).status,
      ).toBe(404);
      expect(await toldSince(ears)).toEqual({});
    } finally {
      await close(server, ears);
    }
  });

  test('a company sign-in hears of its own company’s workspace and of no other the person is in', async () => {
    const company = await signInCompanyNative(db);
    const server = served(OPEN, company.auth);
    const person = company.companySession.userId;
    const own = company.fixture.member.context.workspaceId;
    // Made through the same application, so the frame it would send is one this socket could hear.
    const elsewhere = await aWorld(server);
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: elsewhere.workspace, user_id: person, role: 'member' })
      .execute();
    await db
      .updateTable('workspace_members')
      .set({ role: 'owner' })
      .where('workspace_id', '=', own)
      .where('user_id', '=', person)
      .execute();
    const ear = await listenAs(server.port, company.cookie);
    try {
      const other = await server.call('POST', elsewhere.fields, cookieOf(elsewhere, 'owner'), {
        id: anId(),
        name: 'Gizli',
        kind: 'text',
      });
      expect(other.status).toBe(201);
      expect(await ear.heard()).toEqual([]);
      const made = await server.call('POST', `/api/workspaces/${own}/projects`, company.cookie, {
        templateId: 'simple-list',
        name: 'Şirket',
      });
      expect(made.status).toBe(201);
      const project = (made.body as ProjectDetail).id;
      const field = await server.call(
        'POST',
        `/api/workspaces/${own}/projects/${project}/fields`,
        company.cookie,
        { id: anId(), name: 'Aşama', kind: 'text' },
      );
      expect(field.status).toBe(201);
      expect((await ear.heard()).map(({ event, data }) => ({ event, data }))).toEqual([
        {
          event: 'PROJECT_CHANGED',
          data: { workspaceId: own, projectId: project, what: 'fields' },
        },
      ]);
    } finally {
      ear.close();
      await server.app.stop(true);
    }
  });
});
