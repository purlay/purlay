/**
 * A workspace's own saved views through HTTP (D-547, #2386): made, read, changed, shared, ordered and deleted; who may do which; what
 * another workspace, a guest and an erased person are to them; what is refused. Every request is the real application's, on the
 * harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  closeIntegrationDatabase,
  withRollback,
  type Executor,
  type Transaction,
} from '@purlay/db';
import {
  WORKSPACE_VIEWS_PER_PART_MAX,
  messageId,
  type WorkspaceView,
  type WorkspaceViews,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { eraseAccount } from '../../../modules/users/erasure';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';
import { PASSWORDS_ONLY } from '../../../testing/passwords-only';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

/** An owner; a member who leads a project; one who makes views; another member; a guest let into projects; another workspace's owner. */
const PEOPLE = ['owner', 'lead', 'maker', 'other', 'guest', 'stranger'] as const;
type Person = (typeof PEOPLE)[number];

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
}

interface World {
  readonly db: Transaction;
  readonly people: Readonly<Record<Person, SignedInUser>>;
  readonly workspace: string;
  readonly elsewhere: string;
  /** A request about the workspace's views, or, with \`at\`, another's. */
  readonly call: (
    who: Person,
    method: string,
    path?: string,
    body?: unknown,
    options?: { readonly at?: string; readonly etag?: string },
  ) => Promise<Answer>;
}

const aWorkspaceRow = async (db: Executor, slug: string): Promise<string> =>
  (
    await db
      .insertInto('workspaces')
      .values({ name: 'Çalışma', slug: aUniqueSlug(slug) })
      .returning('id')
      .executeTakeFirstOrThrow()
  ).id;

const aWorld = async (db: Transaction): Promise<World> => {
  const signedIn = new Map<Person, SignedInUser>();
  for (const name of PEOPLE) signedIn.set(name, await aSignedInUser(db, nextClock(), name));
  const people = Object.fromEntries(signedIn) as Record<Person, SignedInUser>;
  const workspace = await aWorkspaceRow(db, 'wv');
  const elsewhere = await aWorkspaceRow(db, 'wv2');
  const member = (
    name: Person,
    role: 'owner' | 'member',
    at = workspace,
  ): { workspace_id: string; user_id: string; role: 'owner' | 'member' } => ({
    workspace_id: at,
    user_id: people[name].userId,
    role,
  });
  await db
    .insertInto('workspace_members')
    .values([
      member('owner', 'owner'),
      member('lead', 'member'),
      member('maker', 'member'),
      member('other', 'member'),
      member('stranger', 'owner', elsewhere),
    ])
    .execute();
  await db
    .insertInto('workspace_members')
    .values({
      ...member('guest', 'member'),
      access_kind: 'guest',
      guest_since: new Date(0),
      guest_expires_at: null,
      guest_modules: ['projects'],
    })
    .execute();
  // A project the lead leads: what they steer there says nothing of the workspace's views.
  await db
    .insertInto('projects')
    .values({
      id: anId(),
      workspace_id: workspace,
      name: 'İzmir',
      key: 'IZM',
      lead_id: people.lead.userId,
    })
    .execute();
  return {
    db,
    people,
    workspace,
    elsewhere,
    call: async (who, method, path = '', body, { at = workspace, etag } = {}): Promise<Answer> => {
      const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
      const response = await app.handle(
        new Request(`${ORIGIN}/api/workspaces/${at}/item-views${path}`, {
          method,
          headers: {
            cookie: people[who].cookie,
            ...(etag === undefined ? {} : { 'if-none-match': etag }),
            ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
        }),
      );
      const text = await response.text();
      return {
        status: response.status,
        body: text === '' ? null : (JSON.parse(text) as unknown),
        etag: response.headers.get('etag'),
      };
    },
  };
};

/** Runs a test in a world of its own, which is then rolled back. */
const inWorld = async (run: (world: World) => Promise<void>): Promise<void> => {
  await withRollback(async (db) => {
    await run(await aWorld(db));
  });
};

const refusal = ({ status, body }: Answer): string =>
  `${String(status)} ${(body as { error?: { code?: string } } | null)?.error?.code ?? ''}`.trim();

const refusedOn = ({ body }: Answer): readonly string[] =>
  Object.keys(
    (body as { error?: { details?: { fields?: Record<string, string> } } }).error?.details
      ?.fields ?? {},
  );

const aMake = (
  name: string,
  visibility: 'personal' | 'shared' = 'personal',
  definition: unknown = { v: 1 },
): Record<string, unknown> => ({ id: anId(), name, kind: 'list', visibility, definition });

const made = async (
  world: World,
  who: Person,
  name: string,
  visibility: 'personal' | 'shared' = 'personal',
): Promise<WorkspaceView> => {
  const answer = await world.call(who, 'POST', '', aMake(name, visibility));
  expect(refusal(answer)).toBe('201');
  return answer.body as WorkspaceView;
};

const namesIn = (answer: Answer): readonly string[] =>
  (answer.body as WorkspaceViews).views.map((view) => view.name);
const namesFor = async (world: World, who: Person): Promise<readonly string[]> =>
  namesIn(await world.call(who, 'GET'));

describe('integration: a workspace’s own views, made, read, changed and deleted (D-547)', () => {
  test('a view keeps what it was sent, the same id again answers it, and the list is the shared part, then the caller’s own', async () => {
    await inWorld(async (world) => {
      const definition = {
        v: 1,
        filter: {
          projects: [anId(), null],
          assignees: [world.people.other.userId, null],
          any: [
            { priorities: ['urgent'] },
            { makers: [world.people.maker.userId], due: { kind: 'range', range: 'this_week' } },
          ],
        },
        sort: 'created',
        columns: { order: ['project', 'due'], widths: { project: 240 } },
      };
      const make = aMake('Benim', 'personal', definition);
      const first = await world.call('maker', 'POST', '', make);
      expect(first).toMatchObject({
        status: 201,
        body: {
          id: make['id'],
          name: 'Benim',
          kind: 'list',
          visibility: 'personal',
          definition,
          createdBy: world.people.maker.userId,
          position: 0,
        },
      });
      const again = await world.call('maker', 'POST', '', { ...make, name: 'Başka ad' });
      expect(again).toMatchObject({ status: 200, body: first.body });
      await made(world, 'maker', 'İkinci');
      await made(world, 'other', 'Ekip', 'shared');
      expect(await namesFor(world, 'maker')).toEqual(['Ekip', 'Benim', 'İkinci']);
    });
  });

  test('the list carries a validator of what the caller is sent: 304 while it holds', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'Benim');
      const read = await world.call('maker', 'GET');
      const etag = read.etag ?? '';
      expect(etag).not.toBe('');
      expect(await world.call('maker', 'GET', '', undefined, { etag })).toMatchObject({
        status: 304,
        body: null,
      });
      await world.call('maker', 'PATCH', `/${view.id}`, { name: 'Adı değişti' });
      const after = await world.call('maker', 'GET', '', undefined, { etag });
      expect([after.status, namesIn(after)]).toEqual([200, ['Adı değişti']]);
    });
  });

  test('a rename and a save; a save of what it holds keeps its time; a stale one is 409; nothing to change is refused', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'Taslak');
      const path = `/${view.id}`;
      const saved = await world.call('maker', 'PATCH', path, {
        name: 'Gecikenler',
        definition: { v: 1, only: 'overdue' },
        expectedUpdatedAt: view.updatedAt,
      });
      expect(saved).toMatchObject({
        status: 200,
        body: { name: 'Gecikenler', definition: { v: 1, only: 'overdue' } },
      });
      const same = await world.call('maker', 'PATCH', path, {
        name: 'Gecikenler',
        definition: { v: 1, only: 'overdue' },
      });
      expect(same.body).toEqual(saved.body);
      expect(
        refusal(
          await world.call('maker', 'PATCH', path, {
            name: 'Eski okuma',
            expectedUpdatedAt: view.updatedAt,
          }),
        ),
      ).toBe('409 SAVED_VIEW_CHANGED');
      expect(
        refusal(await world.call('maker', 'PATCH', path, { expectedUpdatedAt: view.updatedAt })),
      ).toBe('400 VALIDATION_FAILED');
    });
  });

  test('shared and made personal again it goes last in the part it comes to; there already, nothing changes', async () => {
    await inWorld(async (world) => {
      const first = await made(world, 'maker', 'Bir');
      await made(world, 'maker', 'İki');
      await made(world, 'other', 'Ekip', 'shared');
      const shared = await world.call('maker', 'PUT', `/${first.id}/shared`);
      expect(namesIn(shared)).toEqual(['Ekip', 'Bir', 'İki']);
      expect((await world.call('maker', 'PUT', `/${first.id}/shared`)).body).toEqual(shared.body);
      expect(await namesFor(world, 'other')).toEqual(['Ekip', 'Bir']);
      const personal = await world.call('maker', 'DELETE', `/${first.id}/shared`);
      expect(namesIn(personal)).toEqual(['Ekip', 'İki', 'Bir']);
      expect((await world.call('maker', 'DELETE', `/${first.id}/shared`)).body).toEqual(
        personal.body,
      );
      expect(await namesFor(world, 'other')).toEqual(['Ekip']);
    });
  });

  test('a part takes the order it is sent; a list that is not the part as it stands is 409', async () => {
    await inWorld(async (world) => {
      const [a, b] = [await made(world, 'maker', 'A'), await made(world, 'maker', 'B')];
      const order = async (ids: readonly string[]): Promise<Answer> =>
        await world.call('maker', 'PUT', '/order', { visibility: 'personal', ids });
      expect(namesIn(await order([b.id, a.id]))).toEqual(['B', 'A']);
      expect(refusal(await order([a.id]))).toBe('409 SAVED_VIEW_CHANGED');
      expect(refusal(await order([a.id, anId()]))).toBe('409 SAVED_VIEW_CHANGED');
      // A part with nothing in it is ordered by an empty list.
      const none = await world.call('other', 'PUT', '/order', { visibility: 'personal', ids: [] });
      expect([none.status, namesIn(none)]).toEqual([200, []]);
    });
  });

  test('a row only a later build can draw is left out of the list, not the list refused', async () => {
    await inWorld(async (world) => {
      const later = await made(world, 'maker', 'Sonraki');
      const other = await made(world, 'maker', 'Şeritler');
      await made(world, 'maker', 'Bugünkü');
      const set = async (id: string, change: Record<string, string>): Promise<void> => {
        await world.db
          .updateTable('workspace_saved_views')
          .set(change)
          .where('id', '=', id)
          .execute();
      };
      await set(later.id, { definition: JSON.stringify({ v: 1, yarın: true }) });
      await set(other.id, { kind: 'board' });
      expect(await namesFor(world, 'maker')).toEqual(['Bugünkü']);
    });
  });
});

describe('integration: who may do what with a workspace’s view (D-547)', () => {
  test('a personal view is its maker’s alone: to anybody else, the owner included, it is not there', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'Gizli');
      for (const who of ['owner', 'lead', 'other'] as const) {
        expect(await namesFor(world, who)).toEqual([]);
        for (const [method, path, body] of [
          ['PATCH', `/${view.id}`, { name: 'Benim oldu' }],
          ['DELETE', `/${view.id}`, undefined],
          ['PUT', `/${view.id}/shared`, undefined],
          ['DELETE', `/${view.id}/shared`, undefined],
        ] as const)
          expect([who, method, refusal(await world.call(who, method, path, body))]).toEqual([
            who,
            method,
            '404 SAVED_VIEW_NOT_FOUND',
          ]);
        const taken = await world.call(who, 'POST', '', { ...aMake('Aynı kimlik'), id: view.id });
        expect([refusal(taken), refusedOn(taken)]).toEqual(['400 VALIDATION_FAILED', ['id']]);
      }
      expect(await namesFor(world, 'maker')).toEqual(['Gizli']);
    });
  });

  test('a shared view is changed and deleted by its maker, an owner or an admin; any other member, a project’s lead too, is refused', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'Ekip', 'shared');
      const path = `/${view.id}`;
      const order = { visibility: 'shared', ids: [view.id] };
      for (const who of ['lead', 'other'] as const) {
        expect(await namesFor(world, who)).toEqual(['Ekip']);
        for (const [method, at, body] of [
          ['PATCH', path, { name: 'Başka' }],
          ['DELETE', path, undefined],
          ['DELETE', `${path}/shared`, undefined],
          ['PUT', '/order', order],
        ] as const)
          expect([who, method, refusal(await world.call(who, method, at, body))]).toEqual([
            who,
            method,
            '403 FORBIDDEN',
          ]);
      }
      expect(refusal(await world.call('maker', 'PATCH', path, { name: 'Ekibin' }))).toBe('200');
      // The shared order is an owner's or an admin's, not a maker's; and only the maker makes a view personal.
      expect(refusal(await world.call('maker', 'PUT', '/order', order))).toBe('403 FORBIDDEN');
      expect(refusal(await world.call('owner', 'PUT', '/order', order))).toBe('200');
      expect(refusal(await world.call('owner', 'DELETE', `${path}/shared`))).toBe('403 FORBIDDEN');
      expect(refusal(await world.call('owner', 'PATCH', path, { name: 'Herkesin' }))).toBe('200');
      await world.db
        .updateTable('workspace_members')
        .set({ role: 'admin' })
        .where('workspace_id', '=', world.workspace)
        .where('user_id', '=', world.people.other.userId)
        .execute();
      expect(refusal(await world.call('other', 'DELETE', path))).toBe('204');
      expect(refusal(await world.call('maker', 'DELETE', path))).toBe('404 SAVED_VIEW_NOT_FOUND');
    });
  });

  test('a guest reads the shared views and is refused every write before the body is read; a member made a guest reads no view of their own', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'Ekip', 'shared');
      await made(world, 'other', 'Üyeykenki');
      expect(await namesFor(world, 'guest')).toEqual(['Ekip']);
      for (const [method, path] of [
        ['POST', ''],
        ['PUT', '/order'],
        ['PATCH', `/${view.id}`],
        ['DELETE', `/${view.id}`],
        ['PUT', `/${view.id}/shared`],
        ['DELETE', `/${view.id}/shared`],
      ] as const)
        expect([method, refusal(await world.call('guest', method, path, { bozuk: true }))]).toEqual(
          [method, '403 FORBIDDEN'],
        );
      await world.db
        .updateTable('workspace_members')
        .set({ access_kind: 'guest', guest_since: new Date(0), guest_modules: ['projects'] })
        .where('workspace_id', '=', world.workspace)
        .where('user_id', '=', world.people.other.userId)
        .execute();
      expect(await namesFor(world, 'other')).toEqual(['Ekip']);
    });
  });

  test('across a workspace nothing is there: no list, no view by its id, no name or id taken, though the caller owns another', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'Ekip', 'shared');
      expect(refusal(await world.call('stranger', 'GET'))).toBe('404 WORKSPACE_NOT_FOUND');
      const there = { at: world.elsewhere };
      const names = async (): Promise<readonly string[]> =>
        namesIn(await world.call('stranger', 'GET', '', undefined, there));
      expect(await names()).toEqual([]);
      for (const [method, path, body] of [
        ['PATCH', `/${view.id}`, { name: 'Çalındı' }],
        ['DELETE', `/${view.id}`, undefined],
        ['PUT', `/${view.id}/shared`, undefined],
        ['DELETE', `/${view.id}/shared`, undefined],
      ] as const)
        expect([method, refusal(await world.call('stranger', method, path, body, there))]).toEqual([
          method,
          '404 SAVED_VIEW_NOT_FOUND',
        ]);
      const order = { visibility: 'shared', ids: [view.id] };
      expect(refusal(await world.call('stranger', 'PUT', '/order', order, there))).toBe(
        '409 SAVED_VIEW_CHANGED',
      );
      // Its id and its name are free there, and what is made there under them is another view.
      const same = { ...aMake('Ekip', 'shared'), id: view.id };
      expect(refusal(await world.call('stranger', 'POST', '', same, there))).toBe('201');
      expect(refusal(await world.call('stranger', 'DELETE', `/${view.id}`, undefined, there))).toBe(
        '204',
      );
      expect([await names(), await namesFor(world, 'maker')]).toEqual([[], ['Ekip']]);
    });
  });
});

describe('integration: what a workspace’s view may not be (D-547)', () => {
  test('a definition of what one project alone can answer, or that its shape cannot hold, is refused on definition, at a make and at a save', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'Taslak');
      const people = Array.from({ length: 100 }, () => crypto.randomUUID());
      for (const definition of [
        { v: 1, filter: { statuses: [anId()] } },
        { v: 1, filter: { any: [{ labels: [anId()] }, { priorities: ['low'] }] } },
        { v: 1, filter: { fields: [{ field: anId(), ticked: true }] } },
        { v: 1, columns: { order: [`f:${anId()}`] } },
        { v: 1, filter: { due: { kind: 'between', from: '2027-01-02', to: '2027-01-01' } } },
        { v: 1, filter: { assignees: people, makers: people } },
      ]) {
        const answers = [
          await world.call('maker', 'POST', '', aMake('Yeni', 'personal', definition)),
          await world.call('maker', 'PATCH', `/${view.id}`, { definition }),
        ];
        for (const answer of answers) {
          expect(refusal(answer)).toBe('400 VALIDATION_FAILED');
          expect(refusedOn(answer).every((field) => field.startsWith('definition'))).toBe(true);
        }
      }
      expect(await namesFor(world, 'maker')).toEqual(['Taslak']);
    });
  });

  test('a name is one in its part by one folding, and no standard view’s; the two parts and two people do not meet', async () => {
    await inWorld(async (world) => {
      const view = await made(world, 'maker', 'İstanbul');
      await made(world, 'maker', 'istanbul', 'shared');
      await made(world, 'other', 'ISTANBUL');
      const second = await made(world, 'maker', 'İzmir');
      for (const attempt of [
        world.call('maker', 'POST', '', aMake('ıstanbul')),
        world.call('other', 'POST', '', aMake('  Istanbul ', 'shared')),
        world.call('maker', 'POST', '', aMake('Pano')),
        world.call('maker', 'PATCH', `/${second.id}`, { name: 'istanbul' }),
        world.call('maker', 'PUT', `/${view.id}/shared`),
      ])
        expect(refusal(await attempt)).toBe('409 SAVED_VIEW_NAME_TAKEN');
      // Its own name in other letters is no clash with itself.
      expect(refusal(await world.call('maker', 'PATCH', `/${view.id}`, { name: 'ISTANBUL' }))).toBe(
        '200',
      );
      // One ligature of eighteen letters, sixty times over: too long once spelled out.
      const long = await world.call('maker', 'POST', '', aMake('ﷺ'.repeat(60)));
      expect([refusal(long), refusedOn(long)]).toEqual(['400 VALIDATION_FAILED', ['name']]);
    });
  });

  test('fifty of a part: the next make and a share into it are SAVED_VIEWS_LIMIT, and another part has room', async () => {
    await inWorld(async (world) => {
      const mine = await made(world, 'maker', 'Paylaşılacak');
      await world.db
        .insertInto('workspace_saved_views')
        .values(
          Array.from({ length: WORKSPACE_VIEWS_PER_PART_MAX }, (_, at) => ({
            id: anId(),
            workspace_id: world.workspace,
            visibility: 'shared',
            created_by: world.people.other.userId,
            name: `v${String(at)}`,
            name_key: `v${String(at)}`,
            kind: 'list',
            definition: JSON.stringify({ v: 1 }),
            position: at,
          })),
        )
        .execute();
      expect(refusal(await world.call('maker', 'POST', '', aMake('Fazla', 'shared')))).toBe(
        '409 SAVED_VIEWS_LIMIT',
      );
      expect(refusal(await world.call('maker', 'PUT', `/${mine.id}/shared`))).toBe(
        '409 SAVED_VIEWS_LIMIT',
      );
      await made(world, 'maker', 'Yer var');
    });
  });

  test('an id that is no UUID names no view', async () => {
    await inWorld(async (world) => {
      expect(refusal(await world.call('maker', 'DELETE', '/hepsi'))).toBe(
        '404 SAVED_VIEW_NOT_FOUND',
      );
    });
  });
});

describe('integration: what a workspace’s view leaves on the trail, and of an erased person', () => {
  test('a shared view’s make, rename, making personal, share and delete are on the trail, on the workspace; a personal view never', async () => {
    await inWorld(async (world) => {
      const own = await made(world, 'maker', 'Kendime');
      await world.call('maker', 'PATCH', `/${own.id}`, { name: 'Yine kendime' });
      await world.call('maker', 'DELETE', `/${own.id}`);
      const { id: view } = await made(world, 'maker', 'Ekip', 'shared');
      await world.call('owner', 'PATCH', `/${view}`, { name: 'Ekibin' });
      await world.call('maker', 'DELETE', `/${view}/shared`);
      await world.call('maker', 'PUT', `/${view}/shared`);
      await world.call('owner', 'DELETE', `/${view}`);
      const trail = await world.db
        .selectFrom('audit_log')
        .select(['action', 'actor_user_id', 'target_type', 'target_id', 'metadata'])
        .where('workspace_id', '=', world.workspace)
        .orderBy('created_at')
        .orderBy('id')
        .execute();
      const on = { target_type: 'workspace', target_id: world.workspace };
      const maker = { actor_user_id: world.people.maker.userId, ...on };
      const owner = { actor_user_id: world.people.owner.userId, ...on };
      expect(trail).toEqual([
        { action: 'saved_view.created', ...maker, metadata: { view, name: 'Ekip' } },
        {
          action: 'saved_view.updated',
          ...owner,
          metadata: { view, name: 'Ekibin', from: 'Ekip' },
        },
        {
          action: 'saved_view.shared',
          ...maker,
          metadata: { view, name: 'Ekibin', to: 'false' },
        },
        { action: 'saved_view.shared', ...maker, metadata: { view, name: 'Ekibin', to: 'true' } },
        { action: 'saved_view.deleted', ...owner, metadata: { view, name: 'Ekibin' } },
      ]);
    });
  });

  test('erasing a person deletes their own views; one they shared stays the workspace’s, under the anonymised account', async () => {
    await inWorld(async (world) => {
      const { userId, sessionId } = world.people.maker;
      await made(world, 'maker', 'Benim');
      const shared = await made(world, 'maker', 'Ekip', 'shared');
      await made(world, 'other', 'Başkasının');
      const { username } = await world.db
        .selectFrom('users')
        .select('username')
        .where('id', '=', userId)
        .executeTakeFirstOrThrow();
      await eraseAccount(
        world.db,
        nextClock(),
        { userId, sessionId },
        username,
        composition.userErased,
        PASSWORDS_ONLY,
      );
      const rows = await world.db
        .selectFrom('workspace_saved_views')
        .select(['id', 'name', 'created_by'])
        .where('workspace_id', '=', world.workspace)
        .orderBy('name')
        .execute();
      expect(rows.map(({ name, created_by }) => [name, created_by === userId])).toEqual([
        ['Başkasının', false],
        ['Ekip', true],
      ]);
      expect(refusal(await world.call('owner', 'DELETE', `/${shared.id}`))).toBe('204');
    });
  });
});
