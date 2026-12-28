/**
 * A workspace whose items go to the trash and come back (D-508): its people, a project of three levels, and the four acts, for the
 * tests of the trash and of what every reader says of it (`features/projects/http/trash*.integration.test.ts`).
 */
import { expect } from 'bun:test';
import { Value } from '@sinclair/typebox/value';
import { sql, type Executor } from '@purlay/db';
import {
  RestoredWorkItem,
  type DeletedWorkItem,
  type ProjectDetail,
  type UserRole,
  type WorkItem,
} from '@purlay/types';
import { composition } from '../composition';
import { createApp } from '../ingress/http/app';
import { fixedClock } from '../platform/clock';
import { NOW, testDependencies } from './doubles';
import { aSignedInUser, type SignedInUser } from './signed-in';
import { aUniqueSlug } from './users';

let tick = 0;
export const nextClock = (): ReturnType<typeof fixedClock> =>
  fixedClock(new Date(NOW.getTime() + (tick += 5)));

export interface Answer {
  readonly status: number;
  readonly body: unknown;
  readonly etag: string | null;
  readonly retryAfter: string | null;
}

export interface World {
  readonly db: Executor;
  readonly base: string;
  readonly workspaceId: string;
  /** The owner, an admin, two members, the project's lead (a member), a guest let into projects, and a stranger. */
  readonly people: Readonly<Record<string, SignedInUser>>;
  readonly project: ProjectDetail;
  readonly call: (
    who: string,
    method: string,
    path: string,
    body?: unknown,
    ifNoneMatch?: string,
  ) => Promise<Answer>;
}

export const person = (world: Pick<World, 'people'>, name: string): SignedInUser => {
  const found = world.people[name];
  if (found === undefined) throw new Error(`no ${name}`);
  return found;
};

/** What an answer says: its status, and the code of a refusal. */
export const code = (answer: Answer): unknown => [
  answer.status,
  (answer.body as { error?: { code?: string } } | null)?.error?.code,
];

const ROLES: Readonly<Record<string, UserRole>> = {
  oz: 'owner',
  ada: 'admin',
  bob: 'member',
  mel: 'member',
  lena: 'member',
};

export const aWorld = async (db: Executor): Promise<World> => {
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Çöp', slug: aUniqueSlug('trash') })
    .returning('id')
    .executeTakeFirstOrThrow();
  const people: Record<string, SignedInUser> = {};
  for (const [name, role] of Object.entries(ROLES)) {
    const someone = await aSignedInUser(db, nextClock(), name);
    people[name] = someone;
    await db
      .insertInto('workspace_members')
      .values({ workspace_id: workspaceId, user_id: someone.userId, role })
      .execute();
  }
  const gul = await aSignedInUser(db, nextClock(), 'gul');
  people['gul'] = gul;
  await db
    .insertInto('workspace_members')
    .values({
      workspace_id: workspaceId,
      user_id: gul.userId,
      role: 'member',
      access_kind: 'guest',
      guest_since: new Date(0),
      guest_expires_at: null,
      guest_modules: ['projects'],
    })
    .execute();
  people['stranger'] = await aSignedInUser(db, nextClock(), 'stranger');
  const base = `/api/workspaces/${workspaceId}`;
  // One application, whose clock goes on by a step a request: a walk over every read asks some four hundred.
  let now = nextClock().now();
  const app = createApp(
    testDependencies({ database: db, clock: { now: () => new Date(now) }, composition }),
  );
  const call: World['call'] = async (who, method, path, body, ifNoneMatch) => {
    now = nextClock().now();
    const response = await app.handle(
      new Request(`https://purlay.test${path.startsWith('/api') ? path : base + path}`, {
        method,
        headers: {
          cookie: person({ people }, who).cookie,
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(ifNoneMatch === undefined ? {} : { 'if-none-match': ifNoneMatch }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      }),
    );
    const text = await response.text();
    // A trail downloaded as a file is no JSON: read as it is written.
    const json = response.headers.get('content-type')?.includes('json') === true;
    return {
      status: response.status,
      body: text === '' ? null : json ? (JSON.parse(text) as unknown) : text,
      etag: response.headers.get('etag'),
      retryAfter: response.headers.get('retry-after'),
    };
  };
  const made = await call('oz', 'POST', '/projects', {
    templateId: 'staged-delivery',
    name: 'Kurulum',
    leadId: person({ people }, 'lena').userId,
    startsOn: '2026-09-07',
  });
  expect(made.status).toBe(201);
  // The template's own items would only be in the way of what a test counts.
  await db.deleteFrom('work_items').where('workspace_id', '=', workspaceId).execute();
  return { db, base, workspaceId, people, project: made.body as ProjectDetail, call };
};

export const typeId = (project: ProjectDetail, contains: boolean): string => {
  const type = project.types.find((each) => each.contains === contains);
  if (type === undefined) throw new Error('no such type');
  return type.id;
};

export const statusId = (project: ProjectDetail, category: 'open' | 'done'): string => {
  const status = project.statuses.find((each) => each.category === category);
  if (status === undefined) throw new Error('no such status');
  return status.id;
};

export const anItem = async (
  world: World,
  title: string,
  more: Record<string, unknown> = {},
  who = 'bob',
): Promise<WorkItem> => {
  const made = await world.call(who, 'POST', '/work-items', {
    title,
    projectId: world.project.id,
    ...more,
  });
  expect({ title, answer: code(made) }).toEqual({ title, answer: [201, undefined] });
  return made.body as WorkItem;
};

/** A stage, a task in it and a sub-task in that. */
export const aBranch = async (
  world: World,
): Promise<{ readonly stage: WorkItem; readonly task: WorkItem; readonly sub: WorkItem }> => {
  const stage = await anItem(world, 'Aşama', { typeId: typeId(world.project, true) }, 'lena');
  const task = await anItem(world, 'Görev', { parentId: stage.id });
  const sub = await anItem(world, 'Alt görev', { parentId: task.id });
  return { stage, task, sub };
};

export const deleted = async (
  world: World,
  item: Pick<WorkItem, 'id'>,
  who = 'oz',
): Promise<string> => {
  const answer = await world.call(who, 'DELETE', `/work-items/${item.id}`);
  expect(answer.status).toBe(200);
  return (answer.body as DeletedWorkItem).deletionId;
};

/** Puts `items` deletions of one item each in the trash of the project, or of the items in none, as rows. */
export const fillTheTrash = async (
  world: World,
  items: number,
  projectId: string | null,
): Promise<void> => {
  const [type, status] =
    projectId === null
      ? [null, null]
      : [typeId(world.project, false), statusId(world.project, 'open')];
  await sql`
    insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, rank, deleted_at, deletion_id)
    select gen_random_uuid(), ${world.workspaceId}::uuid, 'Çöpteki ' || n, ${projectId}::uuid, ${type}::uuid, ${status}::uuid,
           case when ${projectId}::uuid is null then null else 10000 + n end,
           case when ${projectId}::uuid is null then null else 'a1' end, ${NOW}, gen_random_uuid()
      from generate_series(1, ${items}::int) as n`.execute(world.db);
};

export const restore = async (world: World, deletionId: string, who = 'oz'): Promise<Answer> =>
  await world.call(who, 'POST', `/trash/${deletionId}/restore`);

export const restored = async (
  world: World,
  deletionId: string,
  who = 'oz',
): Promise<RestoredWorkItem> => {
  const answer = await restore(world, deletionId, who);
  expect(code(answer)).toEqual([200, undefined]);
  expect(Value.Check(RestoredWorkItem, answer.body)).toBe(true);
  return answer.body as RestoredWorkItem;
};
