/**
 * The dashboard and the overview are kept by the browser and asked for again with their validator (`version-hash.ts`): each column
 * an answer is made of, changed alone, must answer `200`, or the reader keeps a stale copy; what it is not made of leaves it `304`.
 * Every change is made against both reads, so a column one of them forgets is seen beside the other that has it.
 *
 * An item's project is the one column read and not listed: it cannot change alone, for its type and status are that project's too.
 *
 * @needs-modules projects
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, withRollback, type Database, type Executor } from '@purlay/db';
import { messageId } from '@purlay/types';
import { composition } from '../../../composition';
import { createApp } from '../../../ingress/http/app';
import { fixedClock } from '../../../platform/clock';
import { NOW, testDependencies } from '../../../testing/doubles';
import { aProjectWorld } from '../../../testing/projects-volume';
import { aSignedInUser, type SignedInUser } from '../../../testing/signed-in';
import { setColumn } from '../../../testing/swap-column';
import { aUniqueSlug, aUserRow } from '../../../testing/users';

afterAll(async () => {
  await closeIntegrationDatabase();
});

const ORIGIN = 'https://purlay.test';
/** The doubles' `NOW` is on this day. */
const TODAY = '2026-09-09';
const DASHBOARD = `project-dashboard?today=${TODAY}&zone=Europe%2FIstanbul`;
const OVERVIEW = `project-overview?today=${TODAY}`;
const READS = [DASHBOARD, OVERVIEW] as const;
type Read = (typeof READS)[number];

interface World {
  readonly workspaceId: string;
  readonly reader: SignedInUser;
  /** A member beside the reader. */
  readonly memberId: string;
  readonly projectId: string;
  readonly otherProjectId: string;
  readonly stageTypeId: string;
  /** Statuses of the project no item is in: one to change, and one to give an item. */
  readonly spareStatusId: string;
  readonly otherStatusId: string;
  /** Two stages, then three tasks under each, in the order of their ids. */
  readonly items: readonly string[];
  readonly links: readonly [string, string];
}

const aWorld = async (db: Executor): Promise<World> => {
  const reader = await aSignedInUser(db, fixedClock(NOW), 'ada');
  const { userId: memberId } = await aUserRow(db, 'bob');
  const { id: workspaceId } = await db
    .insertInto('workspaces')
    .values({ name: 'Validators', slug: aUniqueSlug('validators') })
    .returning('id')
    .executeTakeFirstOrThrow();
  await db
    .insertInto('workspace_members')
    .values([
      { workspace_id: workspaceId, user_id: reader.userId, role: 'owner' },
      { workspace_id: workspaceId, user_id: memberId, role: 'member' },
    ])
    .execute();
  const into = { workspaceId, ownerId: reader.userId };
  const project = await aProjectWorld(db, { stages: 2, tasks: 3, subTasks: 0 }, into);
  const other = await aProjectWorld(db, { stages: 1, tasks: 1, subTasks: 0 }, into);
  const statuses = await db
    .insertInto('project_statuses')
    .values(
      [3, 4].map((position) => ({
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        project_id: project.projectId,
        name: `Ek ${String(position)}`,
        position,
        category: 'open' as const,
      })),
    )
    .returning('id')
    .execute();
  const items = (
    await db
      .selectFrom('work_items')
      .select('id')
      .where('project_id', '=', project.projectId)
      .orderBy('id')
      .execute()
  ).map((item) => item.id);
  const at = (index: number): string => items[index] ?? '';
  const links = [messageId(NOW), messageId(NOW)] as const;
  await db
    .insertInto('work_item_links')
    .values([
      {
        id: links[0],
        workspace_id: workspaceId,
        kind: 'blocks',
        source_id: at(2),
        target_id: at(3),
      },
      {
        id: links[1],
        workspace_id: workspaceId,
        kind: 'blocks',
        source_id: at(4),
        target_id: at(5),
      },
    ])
    .execute();
  return {
    workspaceId,
    reader,
    memberId,
    projectId: project.projectId,
    otherProjectId: other.projectId,
    stageTypeId: project.types.stage,
    spareStatusId: statuses[0]?.id ?? '',
    otherStatusId: statuses[1]?.id ?? '',
    items,
    links,
  };
};

interface Change {
  readonly table: keyof Database;
  readonly column: string;
  readonly row: (world: World) => string;
  readonly to: string | number | ((world: World) => string);
  /** The reads made of this column. */
  readonly seenBy: readonly Read[];
}

const project = (world: World): string => world.projectId;
const status = (world: World): string => world.spareStatusId;
const task = (world: World): string => world.items[7] ?? '';
const member = (world: World): string => world.memberId;
const MOMENT = '2026-09-01T09:00:00Z';

const CHANGES: readonly Change[] = [
  { table: 'projects', column: 'key', row: project, to: 'YENI', seenBy: READS },
  { table: 'projects', column: 'template_name', row: project, to: 'Other', seenBy: [DASHBOARD] },
  { table: 'projects', column: 'name', row: project, to: 'Işık', seenBy: [OVERVIEW] },
  { table: 'projects', column: 'lead_id', row: project, to: member, seenBy: [OVERVIEW] },
  { table: 'projects', column: 'due_on', row: project, to: '2027-03-01', seenBy: [OVERVIEW] },
  { table: 'projects', column: 'description', row: project, to: 'Not', seenBy: [] },
  { table: 'project_statuses', column: 'position', row: status, to: 9, seenBy: [DASHBOARD] },
  { table: 'project_statuses', column: 'glyph', row: status, to: 'half', seenBy: [DASHBOARD] },
  { table: 'project_statuses', column: 'category', row: status, to: 'done', seenBy: [DASHBOARD] },
  {
    table: 'project_statuses',
    column: 'project_id',
    row: status,
    to: (world) => world.otherProjectId,
    seenBy: [DASHBOARD],
  },
  {
    table: 'project_types',
    column: 'contains',
    row: (world) => world.stageTypeId,
    to: 'false',
    seenBy: READS,
  },
  { table: 'work_items', column: 'title', row: task, to: 'Çağrı', seenBy: READS },
  { table: 'work_items', column: 'number', row: task, to: 900, seenBy: READS },
  { table: 'work_items', column: 'assignee_id', row: task, to: member, seenBy: READS },
  { table: 'work_items', column: 'due_on', row: task, to: '2027-01-05', seenBy: READS },
  {
    table: 'work_items',
    column: 'type_id',
    row: task,
    to: (world) => world.stageTypeId,
    seenBy: READS,
  },
  {
    table: 'work_items',
    column: 'parent_id',
    row: task,
    to: (world) => world.items[0] ?? '',
    seenBy: READS,
  },
  {
    table: 'work_items',
    column: 'status_id',
    row: task,
    to: (world) => world.otherStatusId,
    seenBy: [DASHBOARD],
  },
  { table: 'work_items', column: 'state', row: task, to: 'done', seenBy: READS },
  { table: 'work_items', column: 'completed_at', row: task, to: MOMENT, seenBy: READS },
  { table: 'work_items', column: 'created_at', row: task, to: MOMENT, seenBy: READS },
  { table: 'work_items', column: 'estimate_minutes', row: task, to: 90, seenBy: [OVERVIEW] },
  { table: 'work_items', column: 'remaining_minutes', row: task, to: 30, seenBy: [OVERVIEW] },
  { table: 'work_items', column: 'body', row: task, to: 'Not', seenBy: [] },
  {
    table: 'work_item_links',
    column: 'kind',
    row: (world) => world.links[0],
    to: 'relates',
    seenBy: READS,
  },
  {
    table: 'work_item_links',
    column: 'source_id',
    row: (world) => world.links[1],
    to: (world) => world.items[6] ?? '',
    seenBy: READS,
  },
  {
    table: 'work_item_links',
    column: 'target_id',
    row: (world) => world.links[1],
    to: (world) => world.items[7] ?? '',
    seenBy: READS,
  },
  { table: 'users', column: 'username', row: member, to: aUniqueSlug('yeni'), seenBy: READS },
  { table: 'users', column: 'display_name', row: member, to: 'İrem', seenBy: READS },
  {
    table: 'users',
    column: 'avatar_url',
    row: member,
    to: 'https://example.test/a.png',
    seenBy: READS,
  },
  { table: 'users', column: 'deleted_at', row: member, to: MOMENT, seenBy: READS },
  {
    table: 'users',
    column: 'locale',
    row: (world) => world.reader.userId,
    to: 'tr',
    seenBy: [OVERVIEW],
  },
  { table: 'projects', column: 'archived_at', row: project, to: MOMENT, seenBy: READS },
];

describe('integration: the validators of the dashboard and the overview', () => {
  test('each column an answer is made of, changed alone, answers anew, and no other does', async () => {
    await withRollback(async (db) => {
      const world = await aWorld(db);
      const app = createApp(
        testDependencies({ database: db, clock: fixedClock(NOW), composition }),
      );
      const ask = async (read: Read, held = ''): Promise<{ status: number; etag: string }> => {
        const response = await app.handle(
          new Request(`${ORIGIN}/api/workspaces/${world.workspaceId}/${read}`, {
            headers: { cookie: world.reader.cookie, 'if-none-match': held },
          }),
        );
        return { status: response.status, etag: response.headers.get('etag') ?? '' };
      };
      const held = new Map<Read, string>();
      for (const read of READS) {
        const first = await ask(read);
        expect(first.status).toBe(200);
        held.set(read, first.etag);
      }
      for (const { table, column, row, to, seenBy } of CHANGES) {
        await setColumn(db, table, column, row(world), typeof to === 'function' ? to(world) : to);
        for (const read of READS) {
          const { status: answered, etag } = await ask(read, held.get(read));
          expect({ change: `${table}.${column}`, read, answered }).toEqual({
            change: `${table}.${column}`,
            read,
            answered: seenBy.includes(read) ? 200 : 304,
          });
          held.set(read, etag);
        }
      }
    });
  });
});
