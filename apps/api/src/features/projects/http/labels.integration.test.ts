/**
 * A project's labels through HTTP (D-439, plan PR 11): who makes, renames, recolours, deletes and orders them, the limits, the one
 * folding of a name, the labels an item wears (whole, in order, its project's alone), that a change of them is a change of the
 * item, that a move out of the project takes them off, and the snapshot that names them once. Every request is the real
 * application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Executor } from '@purlay/db';
import {
  LABELS_PER_ITEM_MAX,
  LABELS_PER_PROJECT_MAX,
  messageId,
  type ChangedWorkItem,
  type LabelledWorkItem,
  type ProjectDetail,
  type ProjectLabel,
  type ProjectLabels,
  type ProjectSnapshot,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { aUniqueSlug } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
let tick = 0;
const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
}

const caller =
  (db: Executor) =>
  async (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Answer> => {
    const app = createApp(testDependencies({ database: db, clock: nextClock(), composition }));
    const sent: Record<string, string> = { cookie: who.cookie, ...headers };
    if (body !== undefined) sent['content-type'] = 'application/json';
    const response = await app.handle(
      new Request(`${ORIGIN}${path}`, {
        method,
        headers: sent,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    return {
      status: response.status,
      body: text === '' ? null : (JSON.parse(text) as unknown),
      etag: response.headers.get('etag'),
    };
  };

const outcome = (answer: Answer): { status: number; code: unknown } => ({
  status: answer.status,
  code: (answer.body as { error?: { code?: string } } | null)?.error?.code,
});

/** The field a `400` names: its first, without the place in a list (`labelIds/1` is `labelIds`). */
const fieldOf = (answer: Answer): unknown =>
  Object.keys(
    (answer.body as { error?: { details?: { fields?: Record<string, string> } } } | null)?.error
      ?.details?.fields ?? {},
  ).map((field) => field.split('/')[0])[0];

interface World {
  readonly db: Executor;
  readonly call: ReturnType<typeof caller>;
  /** The owner, who holds `projects.delete-any`. */
  readonly oz: SignedInUser;
  /** An admin, who holds it too. */
  readonly ada: SignedInUser;
  /** A member who leads the project. */
  readonly lea: SignedInUser;
  /** A member. */
  readonly mel: SignedInUser;
  /** A guest let into projects. */
  readonly gul: SignedInUser;
  /** Somebody of another workspace, who owns it. */
  readonly stranger: SignedInUser;
  readonly workspace: string;
  readonly project: ProjectDetail;
  readonly second: ProjectDetail;
  readonly elsewhere: { readonly workspace: string; readonly project: ProjectDetail };
  /** The project's labels path. */
  readonly labels: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Etiket', slug: aUniqueSlug('lb') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people = await Promise.all(
    ['oz', 'ada', 'lea', 'mel', 'gul', 'stranger'].map(
      async (name) => await aSignedInUser(db, nextClock(), name),
    ),
  );
  const [oz, ada, lea, mel, gul, stranger] = people;
  if (
    oz === undefined ||
    ada === undefined ||
    lea === undefined ||
    mel === undefined ||
    gul === undefined ||
    stranger === undefined
  )
    throw new Error('six people');
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspace, user_id: oz.userId, role: 'owner' },
      { workspace_id: workspace, user_id: ada.userId, role: 'admin' },
      { workspace_id: workspace, user_id: lea.userId, role: 'member' },
      { workspace_id: workspace, user_id: mel.userId, role: 'member' },
      {
        workspace_id: workspace,
        user_id: gul.userId,
        role: 'member',
        access_kind: 'guest',
        guest_since: new Date(0),
        guest_expires_at: null,
        guest_modules: ['projects'],
      },
    ])
    .execute();
  const project = (
    await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
      templateId: 'simple-list',
      name: 'İzmir',
      leadId: lea.userId,
    })
  ).body as ProjectDetail;
  const second = (
    await call('POST', `/api/workspaces/${workspace}/projects`, oz, {
      templateId: 'simple-list',
      name: 'Iğdır',
    })
  ).body as ProjectDetail;
  const { id: otherWorkspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('lb2') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values({ workspace_id: otherWorkspace, user_id: stranger.userId, role: 'owner' })
    .execute();
  const otherProject = (
    await call('POST', `/api/workspaces/${otherWorkspace}/projects`, stranger, {
      templateId: 'simple-list',
      name: 'Öteki',
    })
  ).body as ProjectDetail;
  return {
    db,
    call,
    oz,
    ada,
    lea,
    mel,
    gul,
    stranger,
    workspace,
    project,
    second,
    elsewhere: { workspace: otherWorkspace, project: otherProject },
    labels: `/api/workspaces/${workspace}/projects/${project.id}/labels`,
  };
};

const labelsOf = (world: World, project: ProjectDetail, workspace = world.workspace): string =>
  `/api/workspaces/${workspace}/projects/${project.id}/labels`;

/** Makes a label and answers it; the make must succeed. */
const made = async (
  world: World,
  name: string,
  who: SignedInUser = world.mel,
  path: string = world.labels,
  tone?: string,
): Promise<ProjectLabel> => {
  const answer = await world.call('POST', path, who, {
    id: anId(),
    name,
    ...(tone === undefined ? {} : { tone }),
  });
  expect(outcome(answer)).toEqual({ status: 201, code: undefined });
  return answer.body as ProjectLabel;
};

/** Makes an item in a project and answers it. */
const anItem = async (
  world: World,
  title: string,
  project: ProjectDetail = world.project,
): Promise<WorkItem> => {
  const answer = await world.call(
    'POST',
    `/api/workspaces/${world.workspace}/work-items`,
    world.mel,
    {
      title,
      projectId: project.id,
    },
  );
  expect(answer.status).toBe(201);
  return answer.body as WorkItem;
};

const itemPath = (world: World, itemId: string): string =>
  `/api/workspaces/${world.workspace}/work-items/${itemId}`;

const snapshotOf = async (
  world: World,
  project: ProjectDetail = world.project,
  who: SignedInUser = world.mel,
): Promise<Answer> =>
  await world.call('GET', `/api/workspaces/${world.workspace}/projects/${project.id}/items`, who);

const names = (snapshot: ProjectSnapshot): readonly string[] =>
  (snapshot.labels ?? []).map((label) => label.name);

/** The names an item of the snapshot wears, in its order, read through its `labelRefs`. */
const worn = (snapshot: ProjectSnapshot, itemId: string): readonly string[] => {
  const item = snapshot.items.find((each) => each.id === itemId);
  return (item?.labelRefs ?? []).map((ref) => snapshot.labels?.[ref]?.name ?? '?');
};

const recorded = async (
  world: World,
): Promise<readonly { readonly from: unknown; readonly to: unknown }[]> =>
  (
    await world.db
      .selectFrom('audit_log')
      .select(['metadata', 'target_id'])
      .where('workspace_id', '=', world.workspace)
      .where('action', '=', 'project.labels_changed')
      .orderBy('id')
      .execute()
  ).map((row) => {
    const metadata = row.metadata as Record<string, unknown>;
    expect(row.target_id).toBe(world.project.id);
    return { from: metadata['from'], to: metadata['to'] };
  });

describe('integration: a project’s labels (D-439)', () => {
  test('a member makes a label, last in the project’s order, its name trimmed and its tone neutral unless given; the same id again answers it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = anId();
      const first = await world.call('POST', world.labels, world.mel, { id, name: '  Acil  ' });
      expect(first.status).toBe(201);
      expect(first.body).toEqual({ id, name: 'Acil', tone: 'neutral' });
      const again = await world.call('POST', world.labels, world.mel, { id, name: 'Başka' });
      expect(again.status).toBe(200);
      expect(again.body).toEqual(first.body);
      // The id of another project's label is never answered, nor is it a 500.
      expect(
        outcome(
          await world.call('POST', labelsOf(world, world.second), world.mel, { id, name: 'X' }),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      await made(world, 'Bekliyor', world.mel, world.labels, 'amber');
      const snapshot = (await snapshotOf(world)).body as ProjectSnapshot;
      expect(snapshot.labels).toEqual([
        { id, name: 'Acil', tone: 'neutral' },
        expect.objectContaining({ name: 'Bekliyor', tone: 'amber' }),
      ]);
      // A name of more than forty characters, or none, is refused on `name`.
      for (const name of ['', 'ş'.repeat(41), '   ']) {
        const refused = await world.call('POST', world.labels, world.mel, { id: anId(), name });
        expect({ name, ...outcome(refused) }).toEqual({
          name,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
      expect(await recorded(world)).toEqual([
        { from: '', to: 'Acil' },
        { from: '', to: 'Bekliyor' },
      ]);
    });
  });

  test('an id another workspace made is answered as an id another project made: the same refusal, naming nothing of the label', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const theirs = await made(world, 'Gizli', world.mel, world.labels);
      const elsewhere = labelsOf(world, world.elsewhere.project, world.elsewhere.workspace);
      const sameWorkspace = await world.call('POST', labelsOf(world, world.second), world.mel, {
        id: theirs.id,
        name: 'Gizli',
      });
      const otherWorkspace = await world.call('POST', elsewhere, world.stranger, {
        id: theirs.id,
        name: 'Gizli',
      });
      expect(outcome(otherWorkspace)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(otherWorkspace.body).toEqual(sameWorkspace.body);
      // Nothing of the label is in the answer, and the stranger's project holds none.
      expect(JSON.stringify(otherWorkspace.body)).not.toContain('Gizli');
      const theirSnapshot = await world.call(
        'GET',
        `/api/workspaces/${world.elsewhere.workspace}/projects/${world.elsewhere.project.id}/items`,
        world.stranger,
      );
      expect((theirSnapshot.body as ProjectSnapshot).labels ?? []).toEqual([]);
    });
  });

  test('a name is one a project, whatever its case, its Turkish dotted or dotless i, or its spaces; another project may hold it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await made(world, 'İş akışı');
      for (const name of ['iş akışı', 'IŞ AKIŞI', 'ış akışı', 'İş  akışı', 'İŞ AKIŞI']) {
        const refused = await world.call('POST', world.labels, world.mel, { id: anId(), name });
        expect({ name, ...outcome(refused) }).toEqual({
          name,
          status: 409,
          code: 'LABEL_NAME_TAKEN',
        });
      }
      await made(world, 'İş akışı', world.mel, labelsOf(world, world.second));
      // Not the same word: an s without its cedilla.
      await made(world, 'İs akışı');
      const renamed = await made(world, 'Yeni');
      expect(
        outcome(
          await world.call('PATCH', `${world.labels}/${renamed.id}`, world.lea, {
            name: 'is akışı',
          }),
        ),
      ).toEqual({ status: 409, code: 'LABEL_NAME_TAKEN' });
      // Its own name in other letters is no clash with itself.
      const recased = await world.call('PATCH', `${world.labels}/${renamed.id}`, world.lea, {
        name: 'YENİ',
      });
      expect(recased.status).toBe(200);
      expect(recased.body).toEqual({ id: renamed.id, name: 'YENİ', tone: 'neutral' });
    });
  });

  test(`a project holds ${String(LABELS_PER_PROJECT_MAX)} labels; one more is refused until one is deleted`, async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await db
        .insertInto('project_labels')
        .values(
          Array.from({ length: LABELS_PER_PROJECT_MAX }, (_, at) => ({
            id: anId(),
            workspace_id: world.workspace,
            project_id: world.project.id,
            name: `Etiket ${String(at)}`,
            name_key: `etiket ${String(at)}`,
            tone: 'blue',
            position: at,
          })),
        )
        .execute();
      expect(
        outcome(await world.call('POST', world.labels, world.mel, { id: anId(), name: 'Fazla' })),
      ).toEqual({ status: 409, code: 'LABELS_LIMIT' });
      const first = (await snapshotOf(world)).body as ProjectSnapshot;
      const gone = first.labels?.[0]?.id ?? '';
      expect((await world.call('DELETE', `${world.labels}/${gone}`, world.lea)).status).toBe(204);
      const last = await made(world, 'Fazla');
      const after = (await snapshotOf(world)).body as ProjectSnapshot;
      expect(after.labels).toHaveLength(LABELS_PER_PROJECT_MAX);
      expect(after.labels?.at(-1)).toEqual(last);
    });
  });

  test('who may do what: any member makes a label; its lead, an owner or an admin renames, recolours, orders and deletes; a guest reads; another workspace finds nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const people = [
        ['owner', world.oz],
        ['admin', world.ada],
        ['lead', world.lea],
        ['member', world.mel],
        ['guest', world.gul],
        ['stranger', world.stranger],
      ] as const;
      const matrix: Record<string, Record<string, number>> = {};
      for (const [role, who] of people) {
        const label = await made(world, `Ortak ${role}`, world.lea);
        const path = `${world.labels}/${label.id}`;
        const create = (
          await world.call('POST', world.labels, who, { id: anId(), name: `Yeni ${role}` })
        ).status;
        const all = ((await snapshotOf(world)).body as ProjectSnapshot).labels ?? [];
        matrix[role] = {
          create,
          rename: (await world.call('PATCH', path, who, { name: `Adı ${role}` })).status,
          recolour: (await world.call('PATCH', path, who, { tone: 'green' })).status,
          reorder: (
            await world.call('PUT', `${world.labels}/order`, who, {
              ids: [...all.map((each) => each.id)].reverse(),
            })
          ).status,
          delete: (await world.call('DELETE', path, who)).status,
        };
      }
      expect(matrix).toEqual({
        owner: { create: 201, rename: 200, recolour: 200, reorder: 200, delete: 204 },
        admin: { create: 201, rename: 200, recolour: 200, reorder: 200, delete: 204 },
        lead: { create: 201, rename: 200, recolour: 200, reorder: 200, delete: 204 },
        member: { create: 201, rename: 403, recolour: 403, reorder: 403, delete: 403 },
        guest: { create: 403, rename: 403, recolour: 403, reorder: 403, delete: 403 },
        stranger: { create: 404, rename: 404, recolour: 404, reorder: 404, delete: 404 },
      });
      // A guest reads the labels with the project.
      const read = await snapshotOf(world, world.project, world.gul);
      expect(read.status).toBe(200);
      expect(names(read.body as ProjectSnapshot)).toContain('Ortak member');
    });
  });

  test('another project’s or workspace’s label is not there; an archived project’s labels are read and never changed', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await made(world, 'Benim');
      const theirs = await made(
        world,
        'Onların',
        world.stranger,
        labelsOf(world, world.elsewhere.project, world.elsewhere.workspace),
      );
      const secondsLabel = await made(world, 'İkinci', world.mel, labelsOf(world, world.second));
      for (const id of [theirs.id, secondsLabel.id, 'not-an-id']) {
        expect(
          outcome(await world.call('PATCH', `${world.labels}/${id}`, world.oz, { tone: 'red' })),
        ).toEqual({
          status: 404,
          code: 'LABEL_NOT_FOUND',
        });
        expect(outcome(await world.call('DELETE', `${world.labels}/${id}`, world.oz))).toEqual({
          status: 404,
          code: 'LABEL_NOT_FOUND',
        });
      }
      // Another workspace's project, named under this workspace, is no project of it.
      expect(
        outcome(
          await world.call('POST', labelsOf(world, world.elsewhere.project), world.oz, {
            id: anId(),
            name: 'Sızma',
          }),
        ),
      ).toEqual({ status: 404, code: 'PROJECT_NOT_FOUND' });
      const project = `/api/workspaces/${world.workspace}/projects/${world.project.id}`;
      expect((await world.call('PATCH', project, world.oz, { archived: true })).status).toBe(200);
      for (const [method, path, body] of [
        ['POST', world.labels, { id: anId(), name: 'Arşiv' }],
        ['PATCH', `${world.labels}/${mine.id}`, { name: 'Arşiv' }],
        ['DELETE', `${world.labels}/${mine.id}`, undefined],
        ['PUT', `${world.labels}/order`, { ids: [mine.id] }],
      ] as const)
        expect(outcome(await world.call(method, path, world.oz, body))).toEqual({
          status: 409,
          code: 'PROJECT_ARCHIVED',
        });
      expect(names((await snapshotOf(world)).body as ProjectSnapshot)).toEqual(['Benim']);
    });
  });

  test('an order names every label of the project once; one made or deleted since is refused, nothing moved', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [a, b, c] = [await made(world, 'A'), await made(world, 'B'), await made(world, 'C')];
      const order = `${world.labels}/order`;
      const answer = await world.call('PUT', order, world.lea, { ids: [c.id, a.id, b.id] });
      expect(answer.status).toBe(200);
      expect((answer.body as ProjectLabels).labels.map((label) => label.name)).toEqual([
        'C',
        'A',
        'B',
      ]);
      for (const ids of [[c.id, a.id], [c.id, a.id, b.id, anId()], []])
        expect(outcome(await world.call('PUT', order, world.lea, { ids }))).toEqual({
          status: 409,
          code: 'LABELS_CHANGED',
        });
      expect(names((await snapshotOf(world)).body as ProjectSnapshot)).toEqual(['C', 'A', 'B']);
      // A rename and a delete are recorded; a new tone and a new order, the labels' look and place, are not.
      await world.call('PATCH', `${world.labels}/${a.id}`, world.lea, { name: 'Ä', tone: 'pink' });
      await world.call('PATCH', `${world.labels}/${b.id}`, world.lea, { tone: 'pink' });
      await world.call('DELETE', `${world.labels}/${c.id}`, world.lea);
      expect((await recorded(world)).slice(3)).toEqual([
        { from: 'A', to: 'Ä' },
        { from: 'C', to: '' },
      ]);
    });
  });
});

describe('integration: the labels an item wears (D-439)', () => {
  test('given whole and in order, they replace what it wore and are a change of the item; the same again changes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [urgent, waiting] = [await made(world, 'Acil'), await made(world, 'Bekliyor')];
      const item = await anItem(world, 'Sözleşme');
      const path = itemPath(world, item.id);
      const first = await world.call('PATCH', path, world.lea, {
        labelIds: [waiting.id, urgent.id],
        expectedUpdatedAt: item.updatedAt,
      });
      expect(first.status).toBe(200);
      const changed = first.body as ChangedWorkItem;
      expect(changed.labelIds).toEqual([waiting.id, urgent.id]);
      expect(changed.updatedBy).toBe(world.lea.userId);
      expect(changed.updatedAt).not.toBe(item.updatedAt);
      expect(changed.previousUpdatedBy).toBe(world.mel.userId);
      const read = (await world.call('GET', path, world.gul)).body as LabelledWorkItem;
      expect(read.labelIds).toEqual([waiting.id, urgent.id]);
      expect(read.updatedAt).toBe(changed.updatedAt);
      const snapshot = (await snapshotOf(world)).body as ProjectSnapshot;
      expect(worn(snapshot, item.id)).toEqual(['Bekliyor', 'Acil']);
      // The same labels in the same order: nothing changes, not even the time.
      const same = (
        await world.call('PATCH', path, world.mel, { labelIds: [waiting.id, urgent.id] })
      ).body as ChangedWorkItem;
      expect([same.updatedAt, same.updatedBy]).toEqual([changed.updatedAt, world.lea.userId]);
      // A reading from before the labels changed is stale: a conflict sees a change of labels.
      expect(
        outcome(
          await world.call('PATCH', path, world.mel, {
            title: 'Eski okuma',
            expectedUpdatedAt: item.updatedAt,
          }),
        ),
      ).toEqual({ status: 409, code: 'WORK_ITEM_CHANGED' });
      // A new order is a change; none takes them all off and leaves no refs in the snapshot.
      const reordered = (
        await world.call('PATCH', path, world.mel, { labelIds: [urgent.id, waiting.id] })
      ).body as ChangedWorkItem;
      expect(reordered.labelIds).toEqual([urgent.id, waiting.id]);
      expect(reordered.updatedAt).not.toBe(changed.updatedAt);
      const cleared = (await world.call('PATCH', path, world.mel, { labelIds: [] }))
        .body as ChangedWorkItem;
      expect(cleared.labelIds).toEqual([]);
      const after = (await snapshotOf(world)).body as ProjectSnapshot;
      expect(after.items.find((each) => each.id === item.id)).not.toHaveProperty('labelRefs');
      // Every other answer of a change says the labels too.
      const titled = (await world.call('PATCH', path, world.mel, { title: 'Yeni ad' }))
        .body as ChangedWorkItem;
      expect(titled.labelIds).toEqual([]);
    });
  });

  test(`at most ${String(LABELS_PER_ITEM_MAX)}, each once, each of the item’s project: anything else is refused on labelIds and nothing is written`, async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const own = [];
      for (let at = 0; at <= LABELS_PER_ITEM_MAX; at += 1)
        own.push(await made(world, `E${String(at)}`));
      const other = await made(world, 'Başka proje', world.mel, labelsOf(world, world.second));
      const foreign = await made(
        world,
        'Başka alan',
        world.stranger,
        labelsOf(world, world.elsewhere.project, world.elsewhere.workspace),
      );
      const item = await anItem(world, 'Sınır');
      const path = itemPath(world, item.id);
      const ten = own.slice(0, LABELS_PER_ITEM_MAX).map((label) => label.id);
      expect((await world.call('PATCH', path, world.mel, { labelIds: ten })).status).toBe(200);
      for (const labelIds of [
        own.map((label) => label.id),
        [own[0]?.id, own[0]?.id],
        [other.id],
        [foreign.id],
        [anId()],
        ['acil'],
      ]) {
        const refused = await world.call('PATCH', path, world.mel, { labelIds });
        expect({ labelIds, ...outcome(refused), field: fieldOf(refused) }).toEqual({
          labelIds,
          status: 400,
          code: 'VALIDATION_FAILED',
          field: 'labelIds',
        });
      }
      const read = (await world.call('GET', path, world.mel)).body as LabelledWorkItem;
      expect(read.labelIds).toEqual(ten);
      // A guest changes none of them.
      expect(outcome(await world.call('PATCH', path, world.gul, { labelIds: [] }))).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      // An item in no project wears none: asking for one is refused, none is nothing to do.
      const loose = (
        await world.call('POST', `/api/workspaces/${world.workspace}/work-items`, world.mel, {
          title: 'Serbest',
        })
      ).body as WorkItem;
      const refused = await world.call('PATCH', itemPath(world, loose.id), world.mel, {
        labelIds: [own[0]?.id],
      });
      expect([outcome(refused), fieldOf(refused)]).toEqual([
        { status: 400, code: 'VALIDATION_FAILED' },
        'labelIds',
      ]);
      const none = await world.call('PATCH', itemPath(world, loose.id), world.mel, {
        labelIds: [],
      });
      expect(none.status).toBe(200);
      expect((none.body as ChangedWorkItem).updatedAt).toBe(loose.updatedAt);
      // Another workspace's item is not there.
      expect(
        outcome(
          await world.call(
            'PATCH',
            `/api/workspaces/${world.elsewhere.workspace}/work-items/${item.id}`,
            world.stranger,
            { labelIds: [] },
          ),
        ),
      ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
    });
  });

  test('a make gives an item its labels at once, in their order: one refused makes nothing, a guest and a stranger make none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [acil, depo] = [await made(world, 'Acil'), await made(world, 'Depo')];
      const other = await made(world, 'Başka proje', world.mel, labelsOf(world, world.second));
      const make = (
        labelIds: unknown,
        who: SignedInUser = world.mel,
        more: Record<string, unknown> = { projectId: world.project.id },
      ): Promise<Answer> =>
        world.call('POST', `/api/workspaces/${world.workspace}/work-items`, who, {
          title: 'Teklif',
          ...more,
          labelIds,
        });
      const answer = await make([depo.id, acil.id]);
      expect(outcome(answer)).toEqual({ status: 201, code: undefined });
      const item = answer.body as WorkItem;
      const read = (await world.call('GET', itemPath(world, item.id), world.mel))
        .body as LabelledWorkItem;
      expect(read.labelIds).toEqual([depo.id, acil.id]);

      const count = async (): Promise<number> =>
        ((await snapshotOf(world)).body as ProjectSnapshot).items.length;
      const before = await count();
      const refused = [
        await make([acil.id, other.id]),
        await make([anId()]),
        await make([acil.id, acil.id]),
        await make([acil.id], world.mel, {}),
      ];
      expect(refused.map((each) => [each.status, fieldOf(each)])).toEqual(
        refused.map(() => [400, 'labelIds']),
      );
      expect(outcome(await make([acil.id], world.gul))).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect((await make([acil.id], world.stranger)).status).toBe(404);
      expect(await count()).toBe(before);
    });
  });

  test('a move to another project, or out of every one, takes its labels off in the move; labels given with the move are the destination’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const here = await made(world, 'Burada');
      const there = await made(world, 'Orada', world.mel, labelsOf(world, world.second));
      const item = await anItem(world, 'Gezgin');
      const path = itemPath(world, item.id);
      await world.call('PATCH', path, world.mel, { labelIds: [here.id] });
      const moved = await world.call('PATCH', path, world.mel, { projectId: world.second.id });
      expect(moved.status).toBe(200);
      expect((moved.body as ChangedWorkItem).labelIds).toEqual([]);
      expect(
        worn((await snapshotOf(world, world.second)).body as ProjectSnapshot, item.id),
      ).toEqual([]);
      const stored = await db
        .selectFrom('work_item_labels')
        .select('label_id')
        .where('work_item_id', '=', item.id)
        .execute();
      expect(stored).toEqual([]);
      // Back, with the first project's label: its own; with the second's: refused, and the move with it.
      const refused = await world.call('PATCH', path, world.mel, {
        projectId: world.project.id,
        labelIds: [there.id],
      });
      expect([outcome(refused), fieldOf(refused)]).toEqual([
        { status: 400, code: 'VALIDATION_FAILED' },
        'labelIds',
      ]);
      const back = await world.call('PATCH', path, world.mel, {
        projectId: world.project.id,
        labelIds: [here.id],
      });
      expect((back.body as ChangedWorkItem).labelIds).toEqual([here.id]);
      expect((back.body as ChangedWorkItem).projectId).toBe(world.project.id);
      const out = await world.call('PATCH', path, world.mel, { projectId: null });
      expect(out.status).toBe(200);
      expect((out.body as ChangedWorkItem).labelIds).toEqual([]);
    });
  });

  test('the snapshot names the project’s labels once and an item’s by their places; its validator moves with every change of them and with nothing else', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const read = async (etag?: string | null): Promise<Answer> =>
        await world.call(
          'GET',
          `/api/workspaces/${world.workspace}/projects/${world.project.id}/items`,
          world.mel,
          undefined,
          etag === undefined || etag === null ? {} : { 'if-none-match': etag },
        );
      const empty = await read();
      expect((empty.body as ProjectSnapshot).labels).toEqual([]);
      const [a, b] = [await made(world, 'A'), await made(world, 'B')];
      const item = await anItem(world, 'İş');
      const bare = await anItem(world, 'Çıplak');
      let etag = (await read()).etag;
      const steps: readonly (readonly [string, () => Promise<Answer>])[] = [
        [
          'wear',
          (): Promise<Answer> =>
            world.call('PATCH', itemPath(world, item.id), world.mel, { labelIds: [b.id, a.id] }),
        ],
        [
          'rename',
          (): Promise<Answer> =>
            world.call('PATCH', `${world.labels}/${a.id}`, world.lea, { name: 'Ä' }),
        ],
        [
          'recolour',
          (): Promise<Answer> =>
            world.call('PATCH', `${world.labels}/${a.id}`, world.lea, { tone: 'red' }),
        ],
        [
          'reorder',
          (): Promise<Answer> =>
            world.call('PUT', `${world.labels}/order`, world.lea, { ids: [b.id, a.id] }),
        ],
        [
          'make',
          (): Promise<Answer> =>
            world.call('POST', world.labels, world.mel, { id: anId(), name: 'C' }),
        ],
        [
          'delete',
          (): Promise<Answer> => world.call('DELETE', `${world.labels}/${a.id}`, world.lea),
        ],
      ];
      for (const [step, change] of steps) {
        expect({ step, status: (await read(etag)).status }).toEqual({ step, status: 304 });
        const done = await change();
        expect({ step, done: done.status < 300, code: outcome(done).code }).toEqual({
          step,
          done: true,
          code: undefined,
        });
        const answer = await read(etag);
        expect({ step, status: answer.status }).toEqual({ step, status: 200 });
        etag = answer.etag;
      }
      // A swap moves only places, which a sum of row hashes is blind to unless each row's hash is its own (a plain record hash
      // is linear, so two swapped places sum alike about half the time): each round must answer 200.
      const left = (await read()).body as ProjectSnapshot;
      const [first, second] = (left.labels ?? []).map((label) => label.id);
      if (first === undefined || second === undefined) throw new Error('two labels left');
      for (let round = 0; round < 8; round += 1) {
        const order = round % 2 === 0 ? [second, first] : [first, second];
        const wearing = round % 2 === 0 ? [first, second] : [second, first];
        for (const [step, change] of [
          [
            'swap the labels',
            { method: 'PUT', path: `${world.labels}/order`, body: { ids: order } },
          ],
          [
            'swap what it wears',
            { method: 'PATCH', path: itemPath(world, item.id), body: { labelIds: wearing } },
          ],
        ] as const) {
          expect({
            step,
            ...outcome(await world.call(change.method, change.path, world.lea, change.body)),
          }).toEqual({
            step,
            status: 200,
            code: undefined,
          });
          const answer = await read(etag);
          expect({ step, round, status: answer.status }).toEqual({ step, round, status: 200 });
          etag = answer.etag;
        }
      }
      await world.call('PUT', `${world.labels}/order`, world.lea, { ids: [first, second] });
      await world.call('PATCH', itemPath(world, item.id), world.lea, { labelIds: [first] });
      const snapshot = (await read()).body as ProjectSnapshot;
      expect(names(snapshot)).toEqual(['B', 'C']);
      expect(worn(snapshot, item.id)).toEqual(['B']);
      expect(snapshot.items.find((each) => each.id === bare.id)).not.toHaveProperty('labelRefs');
      expect(snapshot.items.find((each) => each.id === item.id)?.labelRefs).toEqual([0]);
      // A label's delete took it off the item without moving the item's time.
      const after = (await world.call('GET', itemPath(world, item.id), world.mel))
        .body as LabelledWorkItem;
      expect(after.labelIds).toEqual([b.id]);
    });
  });
});
