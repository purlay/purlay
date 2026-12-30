/**
 * A project's own fields through HTTP (D-457): who makes, renames, re-formats, orders and deletes them and their options, the
 * limits, the one folding of a name, the values an item holds (each kind's own, its project's fields alone), that a change of
 * them is a change of the item and an equal one is none, that a move takes them off, that a field's or an option's delete takes
 * them off every item without changing it, and the snapshot that names the fields once and each value compactly. Every request
 * is the real application's, on the harness's rolled-back transaction.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  closeIntegrationDatabase,
  withRollback,
  type Executor,
} from '@purlay/db';
import {
  FIELD_OPTIONS_MAX,
  FIELDS_PER_PROJECT_MAX,
  messageId,
  type ChangedWorkItem,
  type ChangedWorkItems,
  type ItemFieldValues,
  type LabelledWorkItem,
  type ProjectDetail,
  type ProjectField,
  type ProjectFieldOption,
  type ProjectFields,
  type ProjectSnapshot,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn, snapshotOn } from '../../../platform/transactions';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { countStatements } from '../../../testing/statement-counter';
import { aUniqueSlug } from '../../../testing/users';
import { createProject } from '../projects';
import { shippedTemplate, type ShippedTemplate } from '../shipped-templates';
import { projectSnapshot } from '../snapshot';
import { withoutRequest } from '../../../platform/logging';

afterAll(async () => {
  await closeIntegrationDatabase();
});

/**
 * A test on a database of its own, where each request commits as it does on a server: the snapshot's validator holds the
 * transaction that last wrote a row, which one rolled-back transaction around the whole test would make one for every row.
 */
const committed = async (run: (db: Executor) => Promise<void>): Promise<void> => {
  const cloned = await cloneIntegrationDatabase();
  try {
    await run(cloned.db);
  } finally {
    await cloned.drop();
  }
};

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

/** Requests against the application: each on a later instant, or every one at `clock`'s. */
const caller =
  (db: Executor, clock?: ReturnType<typeof fixedClock>) =>
  async (
    method: string,
    path: string,
    who: SignedInUser,
    body?: unknown,
    headers: Record<string, string> = {},
  ): Promise<Answer> => {
    const app = createApp(
      testDependencies({ database: db, clock: clock ?? nextClock(), composition }),
    );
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

/** The field a `400` names: its first, without the place in a record or a list (`fieldValues/…` is `fieldValues`). */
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
  /** The project's fields path. */
  readonly fields: string;
}

const aWorld = async (db: Executor): Promise<World> => {
  const call = caller(db);
  const { id: workspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Alan', slug: aUniqueSlug('fl') })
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
      leadId: lea.userId,
    })
  ).body as ProjectDetail;
  const { id: otherWorkspace } = await db
    .insertInto('workspaces')
    .values({ name: 'Başka', slug: aUniqueSlug('fl2') })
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
    fields: `/api/workspaces/${workspace}/projects/${project.id}/fields`,
  };
};

const fieldsOf = (world: World, project: ProjectDetail, workspace = world.workspace): string =>
  `/api/workspaces/${workspace}/projects/${project.id}/fields`;

/** Makes a field and answers it; the make must succeed. */
const made = async (
  world: World,
  body: Record<string, unknown>,
  who: SignedInUser = world.lea,
  path: string = world.fields,
): Promise<ProjectField> => {
  const answer = await world.call('POST', path, who, { id: anId(), ...body });
  expect({ body, ...outcome(answer) }).toEqual({ body, status: 201, code: undefined });
  return answer.body as ProjectField;
};

/** The options a select or multi-select field was made with. */
const optionsOf = (field: ProjectField): readonly ProjectFieldOption[] =>
  'options' in field ? field.options : [];

/** The key the values' tests name a field of each kind by. */
type KindKey =
  'text' | 'number' | 'date' | 'select' | 'multi' | 'person' | 'checkbox' | 'url' | 'email';

/** What a field of each kind is made with; a select's and a multi-select's options under new ids each time. */
const FIELD_OF_KIND: Readonly<Record<KindKey, () => Record<string, unknown>>> = {
  text: () => ({ name: 'Müşteri', kind: 'text' }),
  number: () => ({
    name: 'Tutar',
    kind: 'number',
    number: { style: 'currency', currency: 'TRY', decimals: 2 },
  }),
  date: () => ({ name: 'Gözden geçirme', kind: 'date' }),
  select: () => ({
    name: 'Aşama',
    kind: 'select',
    options: [
      { id: anId(), name: 'Teklif', tone: 'blue' },
      { id: anId(), name: 'Sözleşme' },
    ],
  }),
  multi: () => ({
    name: 'Ekipler',
    kind: 'multi_select',
    options: [
      { id: anId(), name: 'Hukuk' },
      { id: anId(), name: 'Satış' },
      { id: anId(), name: 'İK' },
    ],
  }),
  person: () => ({ name: 'İsteyen', kind: 'person' }),
  checkbox: () => ({ name: 'Hukuk onayı', kind: 'checkbox' }),
  url: () => ({ name: 'Sözleşme bağlantısı', kind: 'url' }),
  email: () => ({ name: 'İletişim', kind: 'email' }),
};

/** Every kind but e-mail: the eight fields a project holds (`FIELDS_PER_PROJECT_MAX`), so nine kinds never share one. */
const EIGHT_KINDS: readonly KindKey[] = [
  'text',
  'number',
  'date',
  'select',
  'multi',
  'person',
  'checkbox',
  'url',
];

/** A field of each kind named, made in that order in the project at `path`: what the values' tests write into. */
const fieldsOfKinds = async (
  world: World,
  keys: readonly KindKey[] = EIGHT_KINDS,
  path: string = world.fields,
): Promise<Readonly<Record<string, ProjectField>>> => {
  const fields: Record<string, ProjectField> = {};
  for (const key of keys) fields[key] = await made(world, FIELD_OF_KIND[key](), world.lea, path);
  return fields;
};

/** The field of `kinds` by its key: every key named is made by `fieldsOfKinds`. */
const one = (kinds: Readonly<Record<string, ProjectField>>, key: string): ProjectField => {
  const field = kinds[key];
  if (field === undefined) throw new Error(`no ${key} field`);
  return field;
};

const optionIds = (field: ProjectField): string[] => optionsOf(field).map((option) => option.id);

/** The id of a field's option at a place: the field must have been made with it. */
const optionAt = (field: ProjectField, at: number): string => {
  const id = optionIds(field)[at];
  if (id === undefined) throw new Error(`no option at ${String(at)}`);
  return id;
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
    { title, projectId: project.id },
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
): Promise<ProjectSnapshot> =>
  (await world.call('GET', `/api/workspaces/${world.workspace}/projects/${project.id}/items`, who))
    .body as ProjectSnapshot;

const names = (snapshot: ProjectSnapshot): readonly string[] =>
  (snapshot.fields ?? []).map((field) => field.name);

const recorded = async (world: World): Promise<readonly Readonly<Record<string, unknown>>[]> =>
  (
    await world.db
      .selectFrom('audit_log')
      .select(['metadata', 'target_id'])
      .where('workspace_id', '=', world.workspace)
      .where('action', '=', 'project.fields_changed')
      .orderBy('id')
      .execute()
  ).map((row) => {
    expect(row.target_id).toBe(world.project.id);
    const metadata = row.metadata as Record<string, unknown>;
    return {
      from: metadata['from'],
      to: metadata['to'],
      option: metadata['option'] !== undefined,
    };
  });

describe('integration: a project’s fields (D-457)', () => {
  test('its lead makes a field, last in the project’s order, its name trimmed; the same id again answers it; a number keeps its look and a select its first options', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const id = anId();
      const first = await world.call('POST', world.fields, world.lea, {
        id,
        name: '  Müşteri  ',
        kind: 'text',
      });
      expect(first.status).toBe(201);
      expect(first.body).toEqual({ id, name: 'Müşteri', kind: 'text' });
      const again = await world.call('POST', world.fields, world.lea, {
        id,
        name: 'Başka',
        kind: 'date',
      });
      expect(again.status).toBe(200);
      expect(again.body).toEqual(first.body);
      // The id of another project's field is never answered, nor is it a 500.
      expect(
        outcome(
          await world.call('POST', fieldsOf(world, world.second), world.lea, {
            id,
            name: 'X',
            kind: 'text',
          }),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      const amount = await made(world, {
        name: 'Tutar',
        kind: 'number',
        number: { style: 'currency', currency: 'EUR', decimals: 2 },
      });
      expect(amount).toEqual({
        id: amount.id,
        name: 'Tutar',
        kind: 'number',
        number: { style: 'currency', currency: 'EUR', decimals: 2 },
      });
      const [a, b] = [anId(), anId()];
      const stage = await made(world, {
        name: 'Aşama',
        kind: 'select',
        options: [
          { id: a, name: ' Teklif ', tone: 'amber' },
          { id: b, name: 'Sözleşme' },
        ],
      });
      expect(stage).toEqual({
        id: stage.id,
        name: 'Aşama',
        kind: 'select',
        options: [
          { id: a, name: 'Teklif', tone: 'amber' },
          { id: b, name: 'Sözleşme', tone: 'neutral' },
        ],
      });
      const snapshot = await snapshotOf(world);
      expect(snapshot.fields).toEqual([first.body as ProjectField, amount, stage]);
      // A name of more than forty characters, or none; a kind no field is; a look on a text; a currency with no code.
      for (const body of [
        { name: '', kind: 'text' },
        { name: 'ş'.repeat(41), kind: 'text' },
        { name: '   ', kind: 'text' },
        { name: 'Renk', kind: 'colour' },
        { name: 'Metin', kind: 'text', number: { style: 'plain', decimals: 0 } },
        { name: 'Para', kind: 'number', number: { style: 'currency', decimals: 2 } },
        { name: 'Para', kind: 'number', number: { style: 'plain', decimals: 5 } },
        { name: 'Para', kind: 'number' },
        { name: 'Seçenekli', kind: 'text', options: [] },
      ]) {
        const refused = await world.call('POST', world.fields, world.lea, { id: anId(), ...body });
        expect({ body, ...outcome(refused) }).toEqual({
          body,
          status: 400,
          code: 'VALIDATION_FAILED',
        });
      }
      // Two first options with one id, or one name in two spellings, make nothing.
      const twice = anId();
      expect(
        outcome(
          await world.call('POST', world.fields, world.lea, {
            id: anId(),
            name: 'İkiz',
            kind: 'multi_select',
            options: [
              { id: twice, name: 'Bir' },
              { id: twice, name: 'İki' },
            ],
          }),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(
        outcome(
          await world.call('POST', world.fields, world.lea, {
            id: anId(),
            name: 'İkiz',
            kind: 'multi_select',
            options: [
              { id: anId(), name: 'İzmir' },
              { id: anId(), name: 'IZMIR' },
            ],
          }),
        ),
      ).toEqual({ status: 409, code: 'FIELD_OPTION_NAME_TAKEN' });
      expect(names(await snapshotOf(world))).toEqual(['Müşteri', 'Tutar', 'Aşama']);
      // A field made with its first options records each option too, as an option made later is; the lines of one request
      // share a moment, so their order among themselves is not held. Its repeat records nothing again.
      const repeated = await world.call('POST', world.fields, world.lea, {
        id: stage.id,
        name: 'Aşama',
        kind: 'select',
        options: [
          { id: a, name: 'Teklif' },
          { id: b, name: 'Sözleşme' },
        ],
      });
      expect(repeated.status).toBe(200);
      const lines = await recorded(world);
      expect(lines.slice(0, 2)).toEqual([
        { from: '', to: 'Müşteri', option: false },
        { from: '', to: 'Tutar', option: false },
      ]);
      expect(
        lines
          .slice(2)
          .toSorted((one, other) => String(one['to']).localeCompare(String(other['to']))),
      ).toEqual([
        { from: '', to: 'Aşama', option: false },
        { from: '', to: 'Sözleşme', option: true },
        { from: '', to: 'Teklif', option: true },
      ]);
    });
  });

  test('an id another workspace made is answered as an id another project made: the same refusal, naming nothing of the field', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const theirs = await made(world, { name: 'Gizli', kind: 'text' });
      const sameWorkspace = await world.call('POST', fieldsOf(world, world.second), world.lea, {
        id: theirs.id,
        name: 'Gizli',
        kind: 'text',
      });
      const otherWorkspace = await world.call(
        'POST',
        fieldsOf(world, world.elsewhere.project, world.elsewhere.workspace),
        world.stranger,
        { id: theirs.id, name: 'Gizli', kind: 'text' },
      );
      expect(outcome(otherWorkspace)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(otherWorkspace.body).toEqual(sameWorkspace.body);
      expect(JSON.stringify(otherWorkspace.body)).not.toContain('Gizli');
      const theirSnapshot = await world.call(
        'GET',
        `/api/workspaces/${world.elsewhere.workspace}/projects/${world.elsewhere.project.id}/items`,
        world.stranger,
      );
      expect((theirSnapshot.body as ProjectSnapshot).fields ?? []).toEqual([]);
    });
  });

  test('a name is one a project, whatever its case, its Turkish dotted or dotless i, or its spaces; an option’s one a field; another project or field may hold it', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await made(world, { name: 'İzmir şubesi', kind: 'text' });
      for (const name of [
        'IZMIR ŞUBESI',
        'izmir şubesi',
        'ızmir şubesi',
        'İzmir  şubesi',
        'İZMİR ŞUBESİ',
      ]) {
        const refused = await world.call('POST', world.fields, world.lea, {
          id: anId(),
          name,
          kind: 'date',
        });
        expect({ name, ...outcome(refused) }).toEqual({
          name,
          status: 409,
          code: 'FIELD_NAME_TAKEN',
        });
      }
      await made(
        world,
        { name: 'İzmir şubesi', kind: 'text' },
        world.lea,
        fieldsOf(world, world.second),
      );
      const renamed = await made(world, { name: 'Yeni', kind: 'text' });
      expect(
        outcome(
          await world.call('PATCH', `${world.fields}/${renamed.id}`, world.lea, {
            name: 'izmir Şubesi',
          }),
        ),
      ).toEqual({ status: 409, code: 'FIELD_NAME_TAKEN' });
      // Its own name in other letters is no clash with itself.
      const recased = await world.call('PATCH', `${world.fields}/${renamed.id}`, world.lea, {
        name: 'YENİ',
      });
      expect(recased.body).toEqual({ id: renamed.id, name: 'YENİ', kind: 'text' });
      const stage = await made(world, {
        name: 'Aşama',
        kind: 'select',
        options: [{ id: anId(), name: 'İş' }],
      });
      const options = `${world.fields}/${stage.id}/options`;
      expect(
        outcome(await world.call('POST', options, world.lea, { id: anId(), name: 'IŞ' })),
      ).toEqual({ status: 409, code: 'FIELD_OPTION_NAME_TAKEN' });
      const other = await made(world, { name: 'Tür', kind: 'multi_select' });
      expect(
        (
          await world.call('POST', `${world.fields}/${other.id}/options`, world.lea, {
            id: anId(),
            name: 'IŞ',
          })
        ).status,
      ).toBe(201);
    });
  });

  test(`a project holds ${String(FIELDS_PER_PROJECT_MAX)} fields and a field ${String(FIELD_OPTIONS_MAX)} options; one more is refused until one is deleted`, async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      await db
        .insertInto('project_fields')
        .values(
          Array.from({ length: FIELDS_PER_PROJECT_MAX - 1 }, (_, at) => ({
            id: anId(),
            workspace_id: world.workspace,
            project_id: world.project.id,
            name: `Alan ${String(at)}`,
            name_key: `alan ${String(at)}`,
            kind: 'text',
            position: at,
          })),
        )
        .execute();
      const options = Array.from({ length: FIELD_OPTIONS_MAX }, (_, at) => ({
        id: anId(),
        name: `Seçenek ${String(at)}`,
      }));
      const full = await made(world, { name: 'Dolu', kind: 'multi_select', options });
      expect(optionsOf(full)).toHaveLength(FIELD_OPTIONS_MAX);
      expect(
        outcome(
          await world.call('POST', world.fields, world.lea, {
            id: anId(),
            name: 'Fazla',
            kind: 'text',
          }),
        ),
      ).toEqual({ status: 409, code: 'FIELDS_LIMIT' });
      const optionsPath = `${world.fields}/${full.id}/options`;
      expect(
        outcome(await world.call('POST', optionsPath, world.lea, { id: anId(), name: 'Fazla' })),
      ).toEqual({ status: 409, code: 'FIELD_OPTIONS_LIMIT' });
      // More than fifty at a make is the contract's.
      expect(
        outcome(
          await world.call('POST', fieldsOf(world, world.second), world.lea, {
            id: anId(),
            name: 'Taşkın',
            kind: 'select',
            options: [
              ...options.map((option) => ({ ...option, id: anId() })),
              { id: anId(), name: 'Bir fazla' },
            ],
          }),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      const gone = optionsOf(full)[0]?.id ?? '';
      expect((await world.call('DELETE', `${optionsPath}/${gone}`, world.lea)).status).toBe(204);
      expect(
        (await world.call('POST', optionsPath, world.lea, { id: anId(), name: 'Son' })).status,
      ).toBe(201);
      const first = (await snapshotOf(world)).fields?.[0]?.id ?? '';
      expect((await world.call('DELETE', `${world.fields}/${first}`, world.lea)).status).toBe(204);
      const last = await made(world, { name: 'Fazla', kind: 'text' });
      const after = await snapshotOf(world);
      expect(after.fields).toHaveLength(FIELDS_PER_PROJECT_MAX);
      expect(after.fields?.at(-1)).toEqual(last);
    });
  });

  test('the fields are read alone as the snapshot carries them, and refused as the snapshot is: a guest let in, a guest not, an ended access, another workspace', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // Two selects with their options, so each option is read under its own field.
      for (const name of ['Aşama', 'İkinci'])
        await made(world, {
          name,
          kind: 'select',
          options: [
            { id: anId(), name: `${name} ilk` },
            { id: anId(), name: `${name} son` },
          ],
        });
      const both = async (
        who: SignedInUser,
        workspace = world.workspace,
        project = world.project,
      ): Promise<{ alone: Answer; whole: Answer }> => ({
        alone: await world.call('GET', fieldsOf(world, project, workspace), who),
        whole: await world.call(
          'GET',
          `/api/workspaces/${workspace}/projects/${project.id}/items`,
          who,
        ),
      });
      const refusedAlike = async (
        answers: Promise<{ alone: Answer; whole: Answer }>,
        status: number,
      ): Promise<void> => {
        const { alone, whole } = await answers;
        expect(outcome(alone)).toEqual(outcome(whole));
        expect(alone.status).toBe(status);
        expect(JSON.stringify(alone.body)).not.toContain('Aşama');
      };
      for (const who of [world.mel, world.gul]) {
        const { alone, whole } = await both(who);
        expect(alone.status).toBe(200);
        expect(alone.body).toEqual({
          projectId: world.project.id,
          fields: (whole.body as ProjectSnapshot).fields ?? [],
        });
      }
      // Another workspace's person at this workspace, and this project asked for in theirs.
      await refusedAlike(both(world.stranger), 404);
      await refusedAlike(both(world.stranger, world.elsewhere.workspace), 404);
      const guest = db
        .updateTable('workspace_members')
        .where('workspace_id', '=', world.workspace)
        .where('user_id', '=', world.gul.userId);
      // A guest who is let into no module of projects.
      await guest.set({ guest_modules: ['chat'] }).execute();
      await refusedAlike(both(world.gul), 404);
      // A guest whose access has ended.
      await guest.set({ guest_modules: ['projects'], guest_expires_at: new Date(1) }).execute();
      await refusedAlike(both(world.gul), 404);
    });
  });

  test('who may do what: the project’s lead, an owner or an admin; a member and a guest nothing; another workspace finds nothing', async () => {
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
        const field = await made(world, {
          name: `Ortak ${role}`,
          kind: 'select',
          options: [{ id: anId(), name: 'İlk' }],
        });
        const path = `${world.fields}/${field.id}`;
        const option = `${path}/options/${optionIds(field)[0] ?? ''}`;
        const create = (
          await world.call('POST', world.fields, who, {
            id: anId(),
            name: `Yeni ${role}`,
            kind: 'text',
          })
        ).status;
        const all = (await snapshotOf(world)).fields ?? [];
        matrix[role] = {
          create,
          rename: (await world.call('PATCH', path, who, { name: `Adı ${role}` })).status,
          reorder: (
            await world.call('PUT', `${world.fields}/order`, who, {
              ids: [...all.map((each) => each.id)].reverse(),
            })
          ).status,
          optionReorder: (
            await world.call('PUT', `${path}/options/order`, who, { ids: optionIds(field) })
          ).status,
          optionCreate: (
            await world.call('POST', `${path}/options`, who, { id: anId(), name: 'İkinci' })
          ).status,
          optionRename: (await world.call('PATCH', option, who, { tone: 'green' })).status,
          optionDelete: (await world.call('DELETE', option, who)).status,
          delete: (await world.call('DELETE', path, who)).status,
        };
      }
      const steers = {
        create: 201,
        rename: 200,
        reorder: 200,
        optionCreate: 201,
        optionRename: 200,
        optionReorder: 200,
        optionDelete: 204,
        delete: 204,
      };
      const refused = (status: number): Record<string, number> =>
        Object.fromEntries(Object.keys(steers).map((act) => [act, status]));
      expect(matrix).toEqual({
        owner: steers,
        admin: steers,
        lead: steers,
        member: refused(403),
        guest: refused(403),
        stranger: refused(404),
      });
      // A guest reads the fields with the project.
      expect(names(await snapshotOf(world, world.project, world.gul))).toContain('Ortak member');
    });
  });

  test('another project’s or workspace’s field or option is not there; options are a select’s; a kind never changes; an archived project’s fields are read and never changed', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await made(world, {
        name: 'Benim',
        kind: 'select',
        options: [{ id: anId(), name: 'A' }],
      });
      const text = await made(world, { name: 'Metin', kind: 'text' });
      const theirs = await made(
        world,
        { name: 'Onların', kind: 'select', options: [{ id: anId(), name: 'B' }] },
        world.stranger,
        fieldsOf(world, world.elsewhere.project, world.elsewhere.workspace),
      );
      const seconds = await made(
        world,
        { name: 'İkinci', kind: 'select' },
        world.lea,
        fieldsOf(world, world.second),
      );
      for (const id of [theirs.id, seconds.id, 'not-an-id']) {
        expect(
          outcome(await world.call('PATCH', `${world.fields}/${id}`, world.oz, { name: 'X' })),
        ).toEqual({
          status: 404,
          code: 'FIELD_NOT_FOUND',
        });
        expect(outcome(await world.call('DELETE', `${world.fields}/${id}`, world.oz))).toEqual({
          status: 404,
          code: 'FIELD_NOT_FOUND',
        });
        expect(
          outcome(
            await world.call('POST', `${world.fields}/${id}/options`, world.oz, {
              id: anId(),
              name: 'X',
            }),
          ),
        ).toEqual({ status: 404, code: 'FIELD_NOT_FOUND' });
      }
      // An option of another field, of another workspace, or none, is not this field's.
      for (const id of [optionIds(theirs)[0] ?? '', anId(), 'not-an-id'])
        expect(
          outcome(
            await world.call('PATCH', `${world.fields}/${mine.id}/options/${id}`, world.oz, {
              tone: 'red',
            }),
          ),
        ).toEqual({ status: 404, code: 'FIELD_OPTION_NOT_FOUND' });
      // A text has no options, and no look; a kind is never changed.
      const textOptions = await world.call('POST', `${world.fields}/${text.id}/options`, world.oz, {
        id: anId(),
        name: 'X',
      });
      expect([outcome(textOptions), fieldOf(textOptions)]).toEqual([
        { status: 400, code: 'VALIDATION_FAILED' },
        'fieldId',
      ]);
      const look = await world.call('PATCH', `${world.fields}/${text.id}`, world.oz, {
        number: { style: 'plain', decimals: 0 },
      });
      expect([outcome(look), fieldOf(look)]).toEqual([
        { status: 400, code: 'VALIDATION_FAILED' },
        'number',
      ]);
      expect(
        outcome(
          await world.call('PATCH', `${world.fields}/${text.id}`, world.oz, { kind: 'number' }),
        ),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      // Another workspace's project, named under this workspace, is no project of it.
      expect(
        outcome(
          await world.call('POST', fieldsOf(world, world.elsewhere.project), world.oz, {
            id: anId(),
            name: 'Sızma',
            kind: 'text',
          }),
        ),
      ).toEqual({ status: 404, code: 'PROJECT_NOT_FOUND' });
      const project = `/api/workspaces/${world.workspace}/projects/${world.project.id}`;
      expect((await world.call('PATCH', project, world.oz, { archived: true })).status).toBe(200);
      const option = optionIds(mine)[0] ?? '';
      for (const [method, path, body] of [
        ['POST', world.fields, { id: anId(), name: 'Arşiv', kind: 'text' }],
        ['PATCH', `${world.fields}/${mine.id}`, { name: 'Arşiv' }],
        ['DELETE', `${world.fields}/${mine.id}`, undefined],
        ['PUT', `${world.fields}/order`, { ids: [mine.id, text.id] }],
        ['POST', `${world.fields}/${mine.id}/options`, { id: anId(), name: 'Arşiv' }],
        ['PATCH', `${world.fields}/${mine.id}/options/${option}`, { name: 'Arşiv' }],
        ['DELETE', `${world.fields}/${mine.id}/options/${option}`, undefined],
        ['PUT', `${world.fields}/${mine.id}/options/order`, { ids: [option] }],
      ] as const)
        expect({
          method,
          path,
          ...outcome(await world.call(method, path, world.oz, body)),
        }).toEqual({
          method,
          path,
          status: 409,
          code: 'PROJECT_ARCHIVED',
        });
      expect(names(await snapshotOf(world))).toEqual(['Benim', 'Metin']);
    });
  });

  test('a currency is one that exists: another is refused where it is written; a code stored before is read and kept', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const amount = (currency: string, decimals = 2): Record<string, unknown> => ({
        style: 'currency',
        currency,
        decimals,
      });
      const refused = async (method: string, path: string, body: unknown): Promise<void> => {
        const answer = await world.call(method, path, world.lea, body);
        expect([outcome(answer), fieldOf(answer)]).toEqual([
          { status: 400, code: 'VALIDATION_FAILED' },
          'number',
        ]);
      };
      await refused('POST', world.fields, {
        id: anId(),
        name: 'Uydurma',
        kind: 'number',
        number: amount('QQQ'),
      });
      const field = await made(world, { name: 'Tutar', kind: 'number', number: amount('TRY') });
      const path = `${world.fields}/${field.id}`;
      await refused('PATCH', path, { number: amount('QQQ') });

      // As a field made before this rule may stand.
      await db
        .updateTable('project_fields')
        .set({ currency: 'QQQ' })
        .where('id', '=', field.id)
        .execute();
      expect((await snapshotOf(world)).fields).toMatchObject([{ number: amount('QQQ') }]);
      for (const body of [{ name: 'Bedel' }, { number: amount('QQQ', 0) }])
        expect(outcome(await world.call('PATCH', path, world.lea, body)).status).toBe(200);
      await refused('PATCH', path, { number: amount('ZZQ') });
      const moved = await world.call('PATCH', path, world.lea, { number: amount('EUR', 0) });
      expect(moved.body).toMatchObject({ name: 'Bedel', number: amount('EUR', 0) });
    });
  });

  test('an order names every field, or every option, once; one made or deleted since is refused, nothing moved; renames are recorded, looks and orders are not', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const [a, b] = [
        await made(world, { name: 'A', kind: 'text' }),
        await made(world, { name: 'B', kind: 'date' }),
      ];
      const c = await made(world, {
        name: 'C',
        kind: 'number',
        number: { style: 'plain', decimals: 0 },
      });
      const order = `${world.fields}/order`;
      const answer = await world.call('PUT', order, world.lea, { ids: [c.id, a.id, b.id] });
      expect(answer.status).toBe(200);
      expect((answer.body as ProjectFields).fields.map((field) => field.name)).toEqual([
        'C',
        'A',
        'B',
      ]);
      for (const ids of [[c.id, a.id], [c.id, a.id, b.id, anId()], []])
        expect(outcome(await world.call('PUT', order, world.lea, { ids }))).toEqual({
          status: 409,
          code: 'FIELDS_CHANGED',
        });
      expect(names(await snapshotOf(world))).toEqual(['C', 'A', 'B']);
      const stage = await made(world, {
        name: 'Aşama',
        kind: 'select',
        options: [
          { id: anId(), name: 'Bir' },
          { id: anId(), name: 'İki' },
        ],
      });
      const [one, two] = optionIds(stage);
      const optionsOrder = `${world.fields}/${stage.id}/options/order`;
      const reordered = await world.call('PUT', optionsOrder, world.lea, { ids: [two, one] });
      expect(optionsOf(reordered.body as ProjectField).map((option) => option.name)).toEqual([
        'İki',
        'Bir',
      ]);
      for (const ids of [[two], [two, one, anId()]])
        expect(outcome(await world.call('PUT', optionsOrder, world.lea, { ids }))).toEqual({
          status: 409,
          code: 'FIELD_OPTIONS_CHANGED',
        });
      // A number's new look changes nothing of its values and is not recorded; nor is a tone.
      const relooked = await world.call('PATCH', `${world.fields}/${c.id}`, world.lea, {
        number: { style: 'percent', decimals: 1 },
      });
      expect(relooked.body).toEqual({
        id: c.id,
        name: 'C',
        kind: 'number',
        number: { style: 'percent', decimals: 1 },
      });
      await world.call('PATCH', `${world.fields}/${stage.id}/options/${one ?? ''}`, world.lea, {
        tone: 'pink',
      });
      await world.call('PATCH', `${world.fields}/${a.id}`, world.lea, { name: 'Ä' });
      await world.call('PATCH', `${world.fields}/${stage.id}/options/${one ?? ''}`, world.lea, {
        name: 'Birinci',
      });
      await world.call('DELETE', `${world.fields}/${stage.id}/options/${two ?? ''}`, world.lea);
      await world.call('DELETE', `${world.fields}/${b.id}`, world.lea);
      // Four fields made and the select's two first options, then the changes in their order.
      expect((await recorded(world)).slice(6)).toEqual([
        { from: 'A', to: 'Ä', option: false },
        { from: 'Bir', to: 'Birinci', option: true },
        { from: 'İki', to: '', option: true },
        { from: 'B', to: '', option: false },
      ]);
    });
  });
});

describe('integration: the values an item holds (D-457)', () => {
  test('each kind is set, read back by id and in the snapshot by place, and is a change of the item; the same again, a number in other digits, changes nothing', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const kinds = await fieldsOfKinds(world);
      const item = await anItem(world, 'Sözleşme');
      const path = itemPath(world, item.id);
      const teklif = optionAt(one(kinds, 'select'), 0);
      const multi = one(kinds, 'multi');
      const [hukuk, satis, ik] = [optionAt(multi, 0), optionAt(multi, 1), optionAt(multi, 2)];
      const given: ItemFieldValues = {
        [one(kinds, 'text').id]: '  Acme A.Ş.  ',
        [one(kinds, 'number').id]: 1250.5,
        [one(kinds, 'date').id]: '2027-01-04',
        [one(kinds, 'select').id]: teklif,
        [one(kinds, 'multi').id]: [ik, hukuk],
        [one(kinds, 'person').id]: world.mel.userId,
        [one(kinds, 'checkbox').id]: true,
        [one(kinds, 'url').id]: 'https://örnek.com.tr/sözleşme?id=7',
      };
      const first = await world.call('PATCH', path, world.lea, {
        fieldValues: given,
        expectedUpdatedAt: item.updatedAt,
      });
      expect(first.status).toBe(200);
      const changed = first.body as ChangedWorkItem;
      const stored = { ...given, [one(kinds, 'text').id]: 'Acme A.Ş.' };
      expect(changed.fieldValues).toEqual(stored);
      expect(changed.updatedBy).toBe(world.lea.userId);
      expect(changed.updatedAt).not.toBe(item.updatedAt);
      expect(changed.previousUpdatedBy).toBe(world.mel.userId);
      const read = (await world.call('GET', path, world.gul)).body as LabelledWorkItem;
      expect(read.fieldValues).toEqual(stored);
      expect(read.updatedAt).toBe(changed.updatedAt);
      // The snapshot keys each by its field's place and names an option by its place among its field's.
      const snapshot = await snapshotOf(world);
      expect(snapshot.items.find((each) => each.id === item.id)?.values).toEqual({
        '0': 'Acme A.Ş.',
        '1': 1250.5,
        '2': '2027-01-04',
        '3': 0,
        '4': [2, 0],
        '5': world.mel.userId,
        '6': true,
        '7': 'https://örnek.com.tr/sözleşme?id=7',
      });
      // The same values, the number in other digits and the text with its spaces again: nothing changes, not even the time.
      const same = (
        await world.call('PATCH', path, world.mel, {
          fieldValues: { ...given, [one(kinds, 'number').id]: 1250.5 },
        })
      ).body as ChangedWorkItem;
      expect([same.updatedAt, same.updatedBy]).toEqual([changed.updatedAt, world.lea.userId]);
      expect(same.fieldValues).toEqual(stored);
      // A reading from before the values changed is stale: a conflict sees a change of values.
      expect(
        outcome(
          await world.call('PATCH', path, world.mel, {
            title: 'Eski okuma',
            expectedUpdatedAt: item.updatedAt,
          }),
        ),
      ).toEqual({ status: 409, code: 'WORK_ITEM_CHANGED' });
      // A new order of a multi-select's options is a change; only the fields named are touched.
      const reordered = (
        await world.call('PATCH', path, world.mel, {
          fieldValues: { [one(kinds, 'multi').id]: [hukuk, ik, satis] },
        })
      ).body as ChangedWorkItem;
      expect(reordered.updatedAt).not.toBe(changed.updatedAt);
      expect(reordered.fieldValues).toEqual({
        ...stored,
        [one(kinds, 'multi').id]: [hukuk, ik, satis],
      });
      // Each clears its own way: null, a checkbox false, a multi-select none.
      const cleared = (
        await world.call('PATCH', path, world.mel, {
          fieldValues: {
            [one(kinds, 'text').id]: null,
            [one(kinds, 'checkbox').id]: false,
            [one(kinds, 'multi').id]: [],
            [one(kinds, 'select').id]: null,
          },
        })
      ).body as ChangedWorkItem;
      expect(Object.keys(cleared.fieldValues ?? {}).toSorted()).toEqual(
        [
          one(kinds, 'number').id,
          one(kinds, 'date').id,
          one(kinds, 'person').id,
          one(kinds, 'url').id,
        ].toSorted(),
      );
      // A clear of what holds nothing is nothing to do.
      const nothing = (
        await world.call('PATCH', path, world.mel, {
          fieldValues: { [one(kinds, 'text').id]: null },
        })
      ).body as ChangedWorkItem;
      expect(nothing.updatedAt).toBe(cleared.updatedAt);
      const rows = await db
        .selectFrom('work_item_field_values')
        .select(['kind', 'number_value'])
        .where('work_item_id', '=', item.id)
        .where('kind', '=', 'number')
        .executeTakeFirstOrThrow();
      expect(rows.number_value).toBe('1250.5000');
      // Every other answer of a change says the values too.
      const titled = (await world.call('PATCH', path, world.mel, { title: 'Yeni ad' }))
        .body as ChangedWorkItem;
      expect(titled.fieldValues).toEqual(cleared.fieldValues);
    });
  });

  test('a text’s length is counted in characters: 200 emoji are kept and read back, 201 are refused on fieldValues', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const text = await made(world, { name: 'Metin', kind: 'text' });
      const url = await made(world, { name: 'Bağlantı', kind: 'url' });
      const item = await anItem(world, 'Sınır');
      const path = itemPath(world, item.id);
      // 400 UTF-16 units, 200 characters; and a link of 300 characters whose emoji make it longer than 500 units.
      const given: ItemFieldValues = {
        [text.id]: '🚀'.repeat(200),
        [url.id]: `https://purlay.test/${'🚀'.repeat(280)}`,
      };
      const set = await world.call('PATCH', path, world.mel, { fieldValues: given });
      expect(set.status).toBe(200);
      const read = (await world.call('GET', path, world.mel)).body as LabelledWorkItem;
      expect(read.fieldValues).toEqual(given);
      const over = await world.call('PATCH', path, world.mel, {
        fieldValues: { [text.id]: '🚀'.repeat(201) },
      });
      expect(outcome(over)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      expect(JSON.stringify(over.body)).toContain('"fieldValues"');
    });
  });

  test('a value its field does not take is refused on fieldValues, whatever the kind, and nothing is written', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      // The nine kinds in two projects, as one holds eight; another select of the first, whose option is not the first's.
      const kinds = await fieldsOfKinds(world, ['text', 'number', 'date', 'select', 'multi']);
      const secondFields = fieldsOf(world, world.second);
      const elsewhere = await fieldsOfKinds(
        world,
        ['person', 'checkbox', 'url', 'email'],
        secondFields,
      );
      const other = await made(world, {
        name: 'Başka seçim',
        kind: 'select',
        options: [{ id: anId(), name: 'Öteki' }],
      });
      // A field written with each refused value: the refusal of one value writes none of the others.
      const aside = await made(world, { name: 'Yan not', kind: 'text' });
      const secondAside = await made(
        world,
        { name: 'Yan not', kind: 'text' },
        world.lea,
        secondFields,
      );
      const [doomed, kept] = optionIds(one(kinds, 'select'));
      await world.call(
        'DELETE',
        `${world.fields}/${one(kinds, 'select').id}/options/${doomed ?? ''}`,
        world.lea,
      );
      const item = await anItem(world, 'Sınır');
      const path = itemPath(world, item.id);
      const secondItem = await anItem(world, 'Sınır', world.second);
      const secondPath = itemPath(world, secondItem.id);
      const before = (
        await world.call('PATCH', path, world.mel, {
          fieldValues: { [aside.id]: 'Önce', [one(kinds, 'select').id]: kept },
        })
      ).body as ChangedWorkItem;
      const secondBefore = (
        await world.call('PATCH', secondPath, world.mel, {
          fieldValues: { [secondAside.id]: 'Önce' },
        })
      ).body as ChangedWorkItem;
      /** Where a kind's field is: its project's item, and the text field written beside it. */
      const placeOf = (
        kind: string,
      ): { readonly field: ProjectField; readonly path: string; readonly aside: ProjectField } =>
        kind in kinds
          ? { field: one(kinds, kind), path, aside }
          : { field: one(elsewhere, kind), path: secondPath, aside: secondAside };
      const refusals: readonly (readonly [string, unknown])[] = [
        ['text', ''],
        ['text', 'iki\nsatır'],
        ['text', 'x'.repeat(201)],
        ['text', 12],
        ['number', 1.23456],
        ['number', 100_000_000_000],
        ['number', -100_000_000_000],
        ['number', '12'],
        ['date', '2027-02-29'],
        ['date', '2027-13-01'],
        ['date', '04.01.2027'],
        ['select', optionIds(other)[0]],
        ['select', doomed],
        ['select', anId()],
        ['select', [kept]],
        ['multi', [optionIds(other)[0]]],
        ['multi', [doomed]],
        ['multi', optionIds(one(kinds, 'multi'))[0]],
        ['person', world.stranger.userId],
        ['person', anId()],
        ['person', 'not-an-id'],
        ['checkbox', 'yes'],
        ['url', 'javascript:alert(1)'],
        ['url', 'ftp://example.com/file'],
        ['url', 'http://'],
        ['url', 'https:///path'],
        ['url', 'example.com'],
        ['email', 'not-an-address'],
        ['email', 'hukuk@'],
        // PostgreSQL stores no NUL: let by, this is a 500.
        ['email', 'hu\0kuk@purlay.test'],
        ['email', true],
      ];
      for (const [kind, value] of refusals) {
        const place = placeOf(kind);
        const refused = await world.call('PATCH', place.path, world.mel, {
          fieldValues: { [place.field.id]: value, [place.aside.id]: 'Sonra' },
        });
        expect({ kind, value, ...outcome(refused), field: fieldOf(refused) }).toEqual({
          kind,
          value,
          status: 400,
          code: 'VALIDATION_FAILED',
          field: 'fieldValues',
        });
      }
      // An option of another field written in the same change is still not this field's.
      const crossed = await world.call('PATCH', path, world.mel, {
        fieldValues: {
          [one(kinds, 'select').id]: optionIds(one(kinds, 'multi'))[0],
          [one(kinds, 'multi').id]: [optionIds(one(kinds, 'multi'))[0]],
        },
      });
      expect({ ...outcome(crossed), field: fieldOf(crossed) }).toEqual({
        status: 400,
        code: 'VALIDATION_FAILED',
        field: 'fieldValues',
      });
      const read = (await world.call('GET', path, world.mel)).body as LabelledWorkItem;
      expect([read.fieldValues, read.updatedAt]).toEqual([before.fieldValues, before.updatedAt]);
      const secondRead = (await world.call('GET', secondPath, world.mel)).body as LabelledWorkItem;
      expect([secondRead.fieldValues, secondRead.updatedAt]).toEqual([
        secondBefore.fieldValues,
        secondBefore.updatedAt,
      ]);
      // Edge values are taken: the bounds, four decimals, 29 February of a leap year, 200 characters, a 500-character address.
      const edges = await world.call('PATCH', path, world.mel, {
        fieldValues: {
          [one(kinds, 'number').id]: -99_999_999_999.9999,
          [one(kinds, 'date').id]: '2028-02-29',
          [one(kinds, 'text').id]: 'ş'.repeat(200),
        },
      });
      expect(edges.status).toBe(200);
      expect((edges.body as ChangedWorkItem).fieldValues?.[one(kinds, 'number').id]).toBe(
        -99_999_999_999.9999,
      );
      const longest = `https://e.com/${'a'.repeat(486)}`;
      const secondEdges = await world.call('PATCH', secondPath, world.mel, {
        fieldValues: { [one(elsewhere, 'url').id]: longest },
      });
      expect(secondEdges.status).toBe(200);
      expect((secondEdges.body as ChangedWorkItem).fieldValues?.[one(elsewhere, 'url').id]).toBe(
        longest,
      );
    });
  });

  test('an e-mail field, the ninth kind, beside the other eight’s: set, read back, in the snapshot, the same again nothing, and cleared', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const { email } = await fieldsOfKinds(world, ['email']);
      if (email === undefined) throw new Error('no e-mail field');
      const item = await anItem(world, 'İletişim');
      const path = itemPath(world, item.id);
      const set = (
        await world.call('PATCH', path, world.lea, {
          fieldValues: { [email.id]: 'hukuk@acme.com.tr' },
          expectedUpdatedAt: item.updatedAt,
        })
      ).body as ChangedWorkItem;
      expect(set.fieldValues).toEqual({ [email.id]: 'hukuk@acme.com.tr' });
      expect(set.updatedAt).not.toBe(item.updatedAt);
      const read = (await world.call('GET', path, world.gul)).body as LabelledWorkItem;
      expect(read.fieldValues).toEqual({ [email.id]: 'hukuk@acme.com.tr' });
      const snapshot = await snapshotOf(world);
      expect(snapshot.items.find((each) => each.id === item.id)?.values).toEqual({
        '0': 'hukuk@acme.com.tr',
      });
      const same = (
        await world.call('PATCH', path, world.mel, {
          fieldValues: { [email.id]: 'hukuk@acme.com.tr' },
        })
      ).body as ChangedWorkItem;
      expect(same.updatedAt).toBe(set.updatedAt);
      const cleared = (
        await world.call('PATCH', path, world.mel, { fieldValues: { [email.id]: null } })
      ).body as ChangedWorkItem;
      expect(cleared.fieldValues ?? {}).toEqual({});
      expect(cleared.updatedAt).not.toBe(set.updatedAt);
    });
  });

  test('a field of another project or workspace, an item of another workspace, a guest, and an item in no project: refused, nothing written', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const mine = await made(world, { name: 'Benim', kind: 'text' });
      const seconds = await made(
        world,
        { name: 'İkinci', kind: 'text' },
        world.lea,
        fieldsOf(world, world.second),
      );
      const theirs = await made(
        world,
        { name: 'Onların', kind: 'text' },
        world.stranger,
        fieldsOf(world, world.elsewhere.project, world.elsewhere.workspace),
      );
      const item = await anItem(world, 'Sınır');
      const path = itemPath(world, item.id);
      for (const id of [seconds.id, theirs.id, anId()]) {
        const refused = await world.call('PATCH', path, world.mel, {
          fieldValues: { [id]: 'x', [mine.id]: 'Yazılmaz' },
        });
        expect([outcome(refused), fieldOf(refused)]).toEqual([
          { status: 400, code: 'VALIDATION_FAILED' },
          'fieldValues',
        ]);
        // A clear of another workspace's field is no clear either: it is refused, and names nothing of it.
        const clear = await world.call('PATCH', path, world.mel, { fieldValues: { [id]: null } });
        expect(outcome(clear)).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
        expect(JSON.stringify(clear.body)).not.toContain('Onların');
      }
      const theirValues = await db
        .selectFrom('work_item_field_values')
        .select('work_item_id')
        .where('field_id', 'in', [mine.id, seconds.id, theirs.id])
        .execute();
      expect(theirValues).toEqual([]);
      // A key that is not a field's id is the contract's.
      expect(
        outcome(await world.call('PATCH', path, world.mel, { fieldValues: { müşteri: 'x' } })),
      ).toEqual({ status: 400, code: 'VALIDATION_FAILED' });
      // A guest changes none of them; another workspace's item is not there.
      expect(
        outcome(await world.call('PATCH', path, world.gul, { fieldValues: { [mine.id]: 'x' } })),
      ).toEqual({
        status: 403,
        code: 'FORBIDDEN',
      });
      expect(
        outcome(
          await world.call(
            'PATCH',
            `/api/workspaces/${world.elsewhere.workspace}/work-items/${item.id}`,
            world.stranger,
            { fieldValues: { [theirs.id]: 'x' } },
          ),
        ),
      ).toEqual({ status: 404, code: 'WORK_ITEM_NOT_FOUND' });
      // An item in no project holds none: a value is refused, none is nothing to do.
      const loose = (
        await world.call('POST', `/api/workspaces/${world.workspace}/work-items`, world.mel, {
          title: 'Serbest',
        })
      ).body as WorkItem;
      const refused = await world.call('PATCH', itemPath(world, loose.id), world.mel, {
        fieldValues: { [mine.id]: 'x' },
      });
      expect([outcome(refused), fieldOf(refused)]).toEqual([
        { status: 400, code: 'VALIDATION_FAILED' },
        'fieldValues',
      ]);
      const none = await world.call('PATCH', itemPath(world, loose.id), world.mel, {
        fieldValues: {},
      });
      expect(none.status).toBe(200);
      expect((none.body as ChangedWorkItem).updatedAt).toBe(loose.updatedAt);
      expect((none.body as ChangedWorkItem).fieldValues).toEqual({});
    });
  });

  test('a make gives an item its values at once, by the rules a change has: one refused makes nothing, a guest and a stranger make none', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const kinds = await fieldsOfKinds(world, ['select', 'number', 'checkbox']);
      const select = one(kinds, 'select');
      const elsewhere = await made(
        world,
        FIELD_OF_KIND.select(),
        world.lea,
        fieldsOf(world, world.second),
      );
      const items = `/api/workspaces/${world.workspace}/work-items`;
      const make = async (
        fieldValues: unknown,
        who: SignedInUser = world.mel,
        more: Record<string, unknown> = { projectId: world.project.id },
      ): Promise<Answer> =>
        await world.call('POST', items, who, { title: 'Teklif', ...more, fieldValues });
      const given = { [select.id]: optionAt(select, 0), [one(kinds, 'number').id]: 12.5 };
      // Told to make it with a value of null, as a change clears one, it holds none.
      const answer = await make({ ...given, [one(kinds, 'checkbox').id]: null });
      expect(outcome(answer)).toEqual({ status: 201, code: undefined });
      const item = answer.body as WorkItem;
      const read = (await world.call('GET', itemPath(world, item.id), world.mel))
        .body as LabelledWorkItem;
      expect(read.fieldValues).toEqual(given);
      expect(read.updatedAt).toBe(item.updatedAt);

      const before = (await snapshotOf(world)).items.length;
      const refused = [
        // An option of another field, a value of another kind, another project's field, and no project at all.
        await make({ [select.id]: optionAt(elsewhere, 0) }),
        await make({ [one(kinds, 'number').id]: 'on iki' }),
        await make({ [elsewhere.id]: optionAt(elsewhere, 0) }),
        await make(given, world.mel, {}),
        await make({ 'not-an-id': 1 }),
      ];
      expect(refused.map((each) => [each.status, fieldOf(each)])).toEqual(
        refused.map(() => [400, 'fieldValues']),
      );
      expect(outcome(await make(given, world.gul))).toEqual({ status: 403, code: 'FORBIDDEN' });
      expect((await make(given, world.stranger)).status).toBe(404);
      expect((await snapshotOf(world)).items).toHaveLength(before);
    });
  });

  test('a move to another project, or out of every one, takes its values off in the move; values given with the move are the destination’s', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const here = await made(world, { name: 'Burada', kind: 'text' });
      const tick = await made(world, { name: 'Onay', kind: 'checkbox' });
      const there = await made(
        world,
        { name: 'Orada', kind: 'text' },
        world.lea,
        fieldsOf(world, world.second),
      );
      const item = await anItem(world, 'Gezgin');
      const path = itemPath(world, item.id);
      await world.call('PATCH', path, world.mel, {
        fieldValues: { [here.id]: 'Bir', [tick.id]: true },
      });
      const moved = await world.call('PATCH', path, world.mel, { projectId: world.second.id });
      expect(moved.status).toBe(200);
      expect((moved.body as ChangedWorkItem).fieldValues).toEqual({});
      for (const table of ['work_item_field_values', 'work_item_field_choices'] as const)
        expect(
          await db
            .selectFrom(table)
            .select('field_id')
            .where('work_item_id', '=', item.id)
            .execute(),
        ).toEqual([]);
      expect(
        (await snapshotOf(world, world.second)).items.find((each) => each.id === item.id),
      ).not.toHaveProperty('values');
      // Back, with the second project's field: refused, and the move with it; with the first's: its own.
      const refused = await world.call('PATCH', path, world.mel, {
        projectId: world.project.id,
        fieldValues: { [there.id]: 'İki' },
      });
      expect([outcome(refused), fieldOf(refused)]).toEqual([
        { status: 400, code: 'VALIDATION_FAILED' },
        'fieldValues',
      ]);
      const back = (
        await world.call('PATCH', path, world.mel, {
          projectId: world.project.id,
          fieldValues: { [here.id]: 'Üç' },
        })
      ).body as ChangedWorkItem;
      expect([back.projectId, back.fieldValues]).toEqual([world.project.id, { [here.id]: 'Üç' }]);
      const out = await world.call('PATCH', path, world.mel, { projectId: null });
      expect(out.status).toBe(200);
      expect((out.body as ChangedWorkItem).fieldValues).toEqual({});
    });
  });

  test('a field’s or an option’s delete takes it off every item, leaving their times; a person’s value outlives their leaving', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const note = await made(world, { name: 'Not', kind: 'text' });
      const teams = await made(world, {
        name: 'Ekipler',
        kind: 'multi_select',
        options: [
          { id: anId(), name: 'Hukuk' },
          { id: anId(), name: 'Satış' },
        ],
      });
      const asker = await made(world, { name: 'İsteyen', kind: 'person' });
      const [hukuk, satis] = [optionAt(teams, 0), optionAt(teams, 1)];
      const item = await anItem(world, 'Silinecek');
      const path = itemPath(world, item.id);
      const set = (
        await world.call('PATCH', path, world.mel, {
          fieldValues: {
            [note.id]: 'Kalmaz',
            [teams.id]: [hukuk, satis],
            [asker.id]: world.lea.userId,
          },
        })
      ).body as ChangedWorkItem;
      expect(
        (await world.call('DELETE', `${world.fields}/${teams.id}/options/${hukuk}`, world.lea))
          .status,
      ).toBe(204);
      expect((await world.call('DELETE', `${world.fields}/${note.id}`, world.lea)).status).toBe(
        204,
      );
      await db
        .deleteFrom('workspace_members')
        .where('workspace_id', '=', world.workspace)
        .where('user_id', '=', world.lea.userId)
        .execute();
      const read = (await world.call('GET', path, world.mel)).body as LabelledWorkItem;
      expect(read.fieldValues).toEqual({ [teams.id]: [satis], [asker.id]: world.lea.userId });
      expect([read.updatedAt, read.updatedBy]).toEqual([set.updatedAt, set.updatedBy]);
      expect((await snapshotOf(world)).items.find((each) => each.id === item.id)?.values).toEqual({
        '0': [0],
        '1': world.lea.userId,
      });
      // Set again as it is, the person who left is not taken: a person's value is checked when it is written.
      const again = await world.call('PATCH', path, world.mel, {
        fieldValues: { [asker.id]: world.lea.userId },
      });
      expect([outcome(again), fieldOf(again)]).toEqual([
        { status: 400, code: 'VALIDATION_FAILED' },
        'fieldValues',
      ]);
    });
  });

  /** Reads the project's snapshot, by a validator where one is given. */
  const reader =
    (world: World) =>
    async (etag?: string | null): Promise<Answer> =>
      await world.call(
        'GET',
        `/api/workspaces/${world.workspace}/projects/${world.project.id}/items`,
        world.mel,
        undefined,
        etag === undefined || etag === null ? {} : { 'if-none-match': etag },
      );
  /** A text and a multi-select of two options, and two items that hold nothing yet. */
  const twoFieldsAndItems = async (
    world: World,
  ): Promise<{
    readonly text: ProjectField;
    readonly stage: ProjectField;
    readonly a: string;
    readonly b: string;
    readonly first: WorkItem;
    readonly second: WorkItem;
  }> => {
    const text = await made(world, { name: 'Metin', kind: 'text' });
    const stage = await made(world, {
      name: 'Aşama',
      kind: 'multi_select',
      options: [
        { id: anId(), name: 'A' },
        { id: anId(), name: 'B' },
      ],
    });
    const first = await anItem(world, 'Bir');
    const second = await anItem(world, 'İki');
    return { text, stage, a: optionAt(stage, 0), b: optionAt(stage, 1), first, second };
  };

  test('the snapshot’s validator moves with every change of a field, an option or a value, and with nothing else', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const read = reader(world);
      expect(((await read()).body as ProjectSnapshot).fields).toEqual([]);
      const { text, stage, a, b, first } = await twoFieldsAndItems(world);
      let etag = (await read()).etag;
      const fields = world.fields;
      const steps: readonly (readonly [string, () => Promise<Answer>])[] = [
        [
          'value',
          (): Promise<Answer> =>
            world.call('PATCH', itemPath(world, first.id), world.mel, {
              fieldValues: { [text.id]: 'x' },
            }),
        ],
        [
          'tick',
          (): Promise<Answer> =>
            world.call('PATCH', itemPath(world, first.id), world.mel, {
              fieldValues: { [stage.id]: [a, b] },
            }),
        ],
        [
          'rename',
          (): Promise<Answer> =>
            world.call('PATCH', `${fields}/${text.id}`, world.lea, { name: 'Yazı' }),
        ],
        [
          'option rename',
          (): Promise<Answer> =>
            world.call('PATCH', `${fields}/${stage.id}/options/${a}`, world.lea, {
              name: 'Ä',
            }),
        ],
        [
          'option tone',
          (): Promise<Answer> =>
            world.call('PATCH', `${fields}/${stage.id}/options/${a}`, world.lea, {
              tone: 'red',
            }),
        ],
        [
          'make',
          (): Promise<Answer> =>
            world.call('POST', fields, world.lea, { id: anId(), name: 'Gün', kind: 'date' }),
        ],
        [
          'clear',
          (): Promise<Answer> =>
            world.call('PATCH', itemPath(world, first.id), world.mel, {
              fieldValues: { [text.id]: null },
            }),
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
    });
  });

  test('the snapshot’s validator moves when two values or two options only trade places, each time', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const read = reader(world);
      const { text, stage, a, b, first, second } = await twoFieldsAndItems(world);
      let etag = (await read()).etag;
      const fields = world.fields;
      for (let round = 0; round < 6; round += 1) {
        const [mine, yours] = round % 2 === 0 ? ['x', 'y'] : ['y', 'x'];
        const swaps: readonly (readonly [string, () => Promise<Answer>])[] = [
          [
            'two items trade a value',
            async (): Promise<Answer> => {
              await world.call('PATCH', itemPath(world, first.id), world.mel, {
                fieldValues: { [text.id]: mine },
              });
              return await world.call('PATCH', itemPath(world, second.id), world.mel, {
                fieldValues: { [text.id]: yours },
              });
            },
          ],
          [
            'two options trade places',
            (): Promise<Answer> =>
              world.call('PUT', `${fields}/${stage.id}/options/order`, world.lea, {
                ids: round % 2 === 0 ? [b, a] : [a, b],
              }),
          ],
          [
            'an item’s options trade places',
            (): Promise<Answer> =>
              world.call('PATCH', itemPath(world, first.id), world.mel, {
                fieldValues: { [stage.id]: round % 2 === 0 ? [b, a] : [a, b] },
              }),
          ],
        ];
        for (const [step, change] of swaps) {
          expect({ step, ...outcome(await change()) }).toEqual({
            step,
            status: 200,
            code: undefined,
          });
          const answer = await read(etag);
          expect({ step, round, status: answer.status }).toEqual({ step, round, status: 200 });
          etag = answer.etag;
        }
      }
    });
  });

  test('the snapshot names the fields once and loses what a deleted option or field held; its statements do not grow with the items', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const read = reader(world);
      const { text, stage, a, b, first, second } = await twoFieldsAndItems(world);
      await made(world, { name: 'Gün', kind: 'date' });
      for (const [item, fieldValues] of [
        [first, { [text.id]: 'y', [stage.id]: [a, b] }],
        [second, { [text.id]: 'x' }],
      ] as const)
        expect(
          (await world.call('PATCH', itemPath(world, item.id), world.mel, { fieldValues })).status,
        ).toBe(200);
      let etag = (await read()).etag;
      const fields = world.fields;
      // An option's delete, and a field's, take their values off without moving the items' times: the options' and the
      // fields' own shares of the validator answer 200, as the values are not hashed.
      const optionGone = await world.call(
        'DELETE',
        `${fields}/${stage.id}/options/${b}`,
        world.lea,
      );
      expect(optionGone.status).toBeLessThan(300);
      const afterOption = await read(etag);
      expect(afterOption.status).toBe(200);
      expect(
        (afterOption.body as ProjectSnapshot).items.find((each) => each.id === first.id)?.values,
      ).toEqual({ '0': 'y', '1': [0] });
      etag = afterOption.etag;
      await world.call('DELETE', `${fields}/${text.id}`, world.lea);
      const after = await read(etag);
      expect(after.status).toBe(200);
      const snapshot = after.body as ProjectSnapshot;
      expect(names(snapshot)).toEqual(['Aşama', 'Gün']);
      expect(snapshot.items.find((each) => each.id === first.id)?.values).toEqual({ '0': [0] });
      expect(snapshot.items.find((each) => each.id === second.id)).not.toHaveProperty('values');
      // The full read is as many statements for two items holding values as for twelve.
      const context = await requireWorkspaceMembership(db, world.mel.userId, world.workspace);
      const statementsOfFullRead = async (): Promise<number> => {
        const { db: counted, count } = countStatements(db);
        await snapshotOn(counted)((transaction) =>
          projectSnapshot(transaction, context, world.project.id, () => false),
        );
        return count();
      };
      const few = await statementsOfFullRead();
      for (let at = 0; at < 10; at += 1) {
        const more = await anItem(world, `Daha ${String(at)}`);
        await world.call('PATCH', itemPath(world, more.id), world.mel, {
          fieldValues: { [stage.id]: [a], [snapshot.fields?.[1]?.id ?? '']: '2027-01-04' },
        });
      }
      expect(await statementsOfFullRead()).toBe(few);
    });
  });

  for (const clock of ['a clock that moves', 'one instant for every request'] as const)
    test(`two people writing one field’s value at once, on ${clock}: from one reading the second is refused; unguarded, both land and one stays`, async () => {
      await committed(async (db) => {
        const world = await aWorld(db);
        const text = await made(world, { name: 'Metin', kind: 'text' });
        const call =
          clock === 'a clock that moves'
            ? world.call
            : caller(db, fixedClock(new Date(NOW.getTime() + (tick += 5))));
        const write = async (
          who: SignedInUser,
          item: WorkItem,
          value: string,
          guard: { expectedUpdatedAt?: string },
        ): Promise<Answer> =>
          await call('PATCH', itemPath(world, item.id), who, {
            fieldValues: { [text.id]: value },
            ...guard,
          });
        const anItemRead = async (): Promise<WorkItem> =>
          (
            await call('POST', `/api/workspaces/${world.workspace}/work-items`, world.mel, {
              title: 'Bir',
              projectId: world.project.id,
            })
          ).body as WorkItem;
        const valueOf = async (item: WorkItem): Promise<unknown> =>
          (await snapshotOf(world)).items.find((each) => each.id === item.id)?.values?.['0'];

        const guarded = await anItemRead();
        const reading = { expectedUpdatedAt: guarded.updatedAt };
        const answers = await Promise.all([
          write(world.mel, guarded, 'Mel', reading),
          write(world.lea, guarded, 'Lea', reading),
        ]);
        expect(answers.map(outcome).toSorted((a, b) => a.status - b.status)).toEqual([
          { status: 200, code: undefined },
          { status: 409, code: 'WORK_ITEM_CHANGED' },
        ]);
        expect(await valueOf(guarded)).toBe(answers[0].status === 200 ? 'Mel' : 'Lea');

        // The same through a request of many, which stamps and judges by its own code.
        const inMany = await anItemRead();
        const many = async (who: SignedInUser, value: string): Promise<ChangedWorkItems> =>
          (
            await call('POST', `/api/workspaces/${world.workspace}/work-items/changes`, who, {
              changes: [
                {
                  itemId: inMany.id,
                  expectedUpdatedAt: inMany.updatedAt,
                  set: { fieldValues: { [text.id]: value } },
                },
              ],
            })
          ).body as ChangedWorkItems;
        const first = await many(world.mel, 'Mel');
        const second = await many(world.lea, 'Lea');
        expect([first.results[0]?.outcome, second.results[0]?.outcome]).toEqual([
          'changed',
          'refused',
        ]);
        expect(first.results[0]).toMatchObject({
          updatedAt: await call('GET', itemPath(world, inMany.id), world.mel).then(
            (answer) => (answer.body as WorkItem).updatedAt,
          ),
        });
        expect(await valueOf(inMany)).toBe('Mel');

        const open = await anItemRead();
        const both = await Promise.all([
          write(world.mel, open, 'Mel', {}),
          write(world.lea, open, 'Lea', {}),
        ]);
        expect(both.map((answer) => answer.status)).toEqual([200, 200]);
        expect(['Mel', 'Lea'] as unknown[]).toContain(await valueOf(open));
      });
    }, 60_000);

  test('two changes of one item’s values by one person at the same instant are two changes, to the item and to the validator: the second is stamped a millisecond later, and a reader of the first is answered 200', async () => {
    await committed(async (db) => {
      const world = await aWorld(db);
      const text = await made(world, { name: 'Metin', kind: 'text' });
      const item = await anItem(world, 'Bir');
      const sameInstant = createApp(
        testDependencies({ database: db, clock: nextClock(), composition }),
      );
      const patch = async (value: string): Promise<{ status: number; updatedAt: unknown }> => {
        const response = await sameInstant.handle(
          new Request(`${ORIGIN}${itemPath(world, item.id)}`, {
            method: 'PATCH',
            headers: { cookie: world.mel.cookie, 'content-type': 'application/json' },
            body: JSON.stringify({ fieldValues: { [text.id]: value } }),
          }),
        );
        const body = (await response.json()) as { updatedAt?: unknown };
        return { status: response.status, updatedAt: body.updatedAt };
      };
      const snapshotPath = `/api/workspaces/${world.workspace}/projects/${world.project.id}/items`;
      const once = await patch('x');
      const { etag } = await world.call('GET', snapshotPath, world.mel);
      const twice = await patch('y');
      const aMillisecondLater = new Date(Date.parse(String(once.updatedAt)) + 1).toISOString();
      expect([once.status, twice.status, twice.updatedAt]).toEqual([200, 200, aMillisecondLater]);
      const after = await world.call('GET', snapshotPath, world.mel, undefined, {
        'if-none-match': etag ?? '',
      });
      expect(after.status).toBe(200);
      expect(
        (after.body as ProjectSnapshot).items.find((each) => each.id === item.id)?.values,
      ).toEqual({ '0': 'y' });
    });
  }, 60_000);

  for (const clock of ['a clock that moves', 'one instant for every request'] as const)
    test(`a field or an option deleted and made again with the same id, name and place answers 200, on ${clock}: its values went without stamping the items`, async () => {
      await committed(async (db) => {
        const world = await aWorld(db);
        const frozen = createApp(
          testDependencies({ database: db, clock: nextClock(), composition }),
        );
        // Every request of this test, the first makes too, at one instant when the clock does not move.
        const call = async (
          method: string,
          path: string,
          who: SignedInUser,
          body?: unknown,
          headers: Record<string, string> = {},
        ): Promise<Answer> => {
          if (clock === 'a clock that moves')
            return await world.call(method, path, who, body, headers);
          const sent: Record<string, string> = { cookie: who.cookie, ...headers };
          if (body !== undefined) sent['content-type'] = 'application/json';
          const response = await frozen.handle(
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
        const fields = world.fields;
        const [stageId, textId, a, b] = [anId(), anId(), anId(), anId()];
        const stage = await call('POST', fields, world.lea, {
          id: stageId,
          name: 'Aşama',
          kind: 'multi_select',
          options: [
            { id: a, name: 'A' },
            { id: b, name: 'B' },
          ],
        });
        const text = await call('POST', fields, world.lea, {
          id: textId,
          name: 'Metin',
          kind: 'text',
        });
        expect([stage.status, text.status]).toEqual([201, 201]);
        const item = await anItem(world, 'Bir');
        const set = await call('PATCH', itemPath(world, item.id), world.mel, {
          fieldValues: { [stageId]: [a, b], [textId]: 'x' },
        });
        expect(set.status).toBe(200);
        const snapshotPath = `/api/workspaces/${world.workspace}/projects/${world.project.id}/items`;
        const valuesOf = (answer: Answer): unknown =>
          (answer.body as ProjectSnapshot).items.find((each) => each.id === item.id)?.values;
        let etag = (await call('GET', snapshotPath, world.mel)).etag;
        const again = async (gone: string, make: () => Promise<Answer>): Promise<Answer> => {
          expect((await call('DELETE', gone, world.lea)).status).toBeLessThan(300);
          expect((await make()).status).toBe(201);
          const answer = await call('GET', snapshotPath, world.mel, undefined, {
            'if-none-match': etag ?? '',
          });
          expect(answer.status).toBe(200);
          etag = answer.etag;
          return answer;
        };
        const afterOption = await again(`${fields}/${stageId}/options/${b}`, () =>
          call('POST', `${fields}/${stageId}/options`, world.lea, { id: b, name: 'B' }),
        );
        expect(valuesOf(afterOption)).toEqual({ '0': [0], '1': 'x' });
        const afterField = await again(`${fields}/${textId}`, () =>
          call('POST', fields, world.lea, { id: textId, name: 'Metin', kind: 'text' }),
        );
        expect(valuesOf(afterField)).toEqual({ '0': [0] });
      });
    }, 60_000);
});

/**
 * A template with fields (D-457 point 14). The shipped ones carry a few of their own, which may change (D-523), so the test
 * gives `createProject` one: Simple list's shape, one ready-made item, and fields of four kinds.
 */
const WITH_FIELDS: ShippedTemplate = ((): ShippedTemplate => {
  const simple = shippedTemplate('simple-list');
  if (simple === undefined) throw new Error('Simple list is not shipped');
  return {
    id: 'with-fields',
    name: { en: 'With fields', tr: 'Alanlı' },
    definition: {
      ...simple.definition,
      items: [
        { key: 'offer', typeKey: 'task', title: { en: 'Write the offer', tr: 'Teklif yaz' } },
      ],
      fields: [
        { key: 'customer', name: { en: 'Customer', tr: 'Müşteri' }, kind: 'text' },
        {
          key: 'amount',
          name: 'Tutar',
          kind: 'number',
          number: { style: 'currency', currency: 'TRY', decimals: 2 },
        },
        {
          key: 'city',
          name: { en: 'City', tr: 'İl' },
          kind: 'select',
          options: [{ name: 'IĞDIR', tone: 'amber' }, { name: 'İzmir' }],
        },
        {
          key: 'teams',
          name: 'Ekipler',
          kind: 'multi_select',
          options: [{ name: 'Hukuk', tone: 'violet' }, { name: 'Satış' }],
        },
      ],
    },
  };
})();

/** The same template without its fields: what a project made from it costs is the measure of what the fields add. */
const WITHOUT_FIELDS: ShippedTemplate = {
  ...WITH_FIELDS,
  id: 'without-fields',
  definition: { ...WITH_FIELDS.definition, fields: [] },
};

describe('integration: a project made from a template with fields (D-457 point 14)', () => {
  test('starts with them and their options in order, in its maker’s words, holding no value; one statement each, recorded as the project’s making', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const templateOf = (id: string): ShippedTemplate | undefined =>
        [WITH_FIELDS, WITHOUT_FIELDS].find((template) => template.id === id);
      const make = async (
        executor: Executor,
        templateId: string,
        name: string,
      ): Promise<ProjectDetail> =>
        await withoutRequest(
          async () =>
            await atomicallyOn(executor)(
              async (transaction) =>
                await createProject(
                  transaction,
                  nextClock(),
                  await memberAtWork(transaction, world.oz.userId, world.workspace),
                  { templateId, name, leadId: world.lea.userId, locale: 'tr' },
                  templateOf,
                ),
            ),
        );
      const project = await make(db, WITH_FIELDS.id, 'Şablondan');
      const snapshot = await snapshotOf(world, project);
      expect(
        (snapshot.fields ?? []).map((field) => ({
          ...field,
          id: typeof field.id,
          ...('options' in field
            ? { options: field.options.map((option) => ({ ...option, id: typeof option.id })) }
            : {}),
        })),
      ).toEqual([
        { id: 'string', name: 'Müşteri', kind: 'text' },
        {
          id: 'string',
          name: 'Tutar',
          kind: 'number',
          number: { style: 'currency', currency: 'TRY', decimals: 2 },
        },
        {
          id: 'string',
          name: 'İl',
          kind: 'select',
          options: [
            { id: 'string', name: 'IĞDIR', tone: 'amber' },
            { id: 'string', name: 'İzmir', tone: 'neutral' },
          ],
        },
        {
          id: 'string',
          name: 'Ekipler',
          kind: 'multi_select',
          options: [
            { id: 'string', name: 'Hukuk', tone: 'violet' },
            { id: 'string', name: 'Satış', tone: 'neutral' },
          ],
        },
      ]);
      // The ready-made item is made, and holds no value: a template carries none.
      expect(snapshot.items.map((item) => [item.title, 'values' in item])).toEqual([
        ['Teklif yaz', false],
      ]);
      const held = async (
        table: 'work_item_field_values' | 'work_item_field_choices',
      ): Promise<number> =>
        (
          await db
            .selectFrom(table)
            .select('work_item_id')
            .where('project_id', '=', project.id)
            .execute()
        ).length;
      expect([await held('work_item_field_values'), await held('work_item_field_choices')]).toEqual(
        [0, 0],
      );
      // The names are keyed as the API keys them: İ, I and ı are one letter, so "IL" is the İl the template made.
      expect(
        outcome(
          await world.call('POST', fieldsOf(world, project), world.lea, {
            id: anId(),
            name: 'IL',
            kind: 'text',
          }),
        ),
      ).toEqual({ status: 409, code: 'FIELD_NAME_TAKEN' });
      // Its fields are its own from now on: its lead renames one, and the rename is recorded as any field's.
      const city = snapshot.fields?.[2];
      if (city === undefined) throw new Error('no city field');
      expect(
        outcome(
          await world.call('PATCH', `${fieldsOf(world, project)}/${city.id}`, world.lea, {
            name: 'Şehir',
          }),
        ),
      ).toEqual({ status: 200, code: undefined });
      // Made with the project, as its types and statuses are: recorded once, as its making, and not field by field.
      const trail = await db
        .selectFrom('audit_log')
        .select('action')
        .where('workspace_id', '=', world.workspace)
        .where('target_id', '=', project.id)
        .orderBy('id')
        .execute();
      expect(trail.map((row) => row.action)).toEqual(['project.created', 'project.fields_changed']);
      // Two statements more than the same template without fields, whatever their number: one for the fields, one for the options.
      const statementsOf = async (templateId: string, name: string): Promise<number> => {
        const { db: counted, count } = countStatements(db);
        await make(counted, templateId, name);
        return count();
      };
      expect(await statementsOf(WITH_FIELDS.id, 'Alanlı')).toBe(
        (await statementsOf(WITHOUT_FIELDS.id, 'Alansız')) + 2,
      );
    });
  });
});
