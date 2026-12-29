/**
 * Links written at the same moment (plan G2, design §6.12, §6.24): every link's write takes the workspace's row first, so two
 * links that would close a cycle together, two links at an item's bound, a link and a parent change that close a cycle together,
 * and a link racing its project's archive or its item's delete take turns, and the second finds what the first committed. On a
 * cloned database, because commit order is the behaviour under test and the harness's one rolled-back transaction has none
 * (D-46).
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import { WORK_ITEM_LINKS_PER_ITEM_MAX, messageId } from '@purlay/types';
import { fixedClock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import { permissionTable } from '../../../platform/module-kit/permissions';
import type { FactPublisher } from '../../../platform/ports/fact-publisher';
import type { NotificationSink } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { memberAtWork } from '../../../testing/at-work';
import { atomicallyOn } from '../../../platform/transactions';
import { NOW } from '../../../testing/doubles';
import { aUniqueSlug, aUserRow } from '../../../testing/users';
import { createLink } from '../links';
import { updateProject } from '../projects';
import type { ProjectsTx } from '../schema';
import { deleteWorkItem } from '../trash';
import { updateWorkItem } from '../work-items';

/** The owner of the workspace makes, moves and deletes what they made: no permission is asked of them here. */
const noPermissions = permissionTable([]);
/** Nothing here assigns or finishes anything, so nobody is told and no fact is published. */
const noInbox: NotificationSink = {
  notify: () => Promise.reject(new Error('nobody is assigned here')),
  notifyIn: () => Promise.resolve(undefined),
  notifyMany: () => Promise.reject(new Error('nobody is told here')),
  notifyManyIn: () => Promise.resolve([]),
  announce: () => Promise.resolve(),
};
const noFacts: FactPublisher = () => Promise.reject(new Error('no change of status here'));

const ROUNDS = 50;

let cloned: ClonedDatabase;
let tick = 0;
const anId = (): string => messageId(new Date(NOW.getTime() + (tick += 1)));

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

interface Place {
  readonly userId: string;
  readonly workspaceId: string;
  readonly projectId: string;
  readonly typeId: string;
  readonly statusId: string;
}

const aPlace = async (name: string): Promise<Place> => {
  const user = await aUserRow(cloned.db, name);
  const workspace = await cloned.db
    .insertInto('workspaces')
    .values({ name: 'W', slug: aUniqueSlug(name) })
    .returning('id')
    .executeTakeFirstOrThrow();
  await cloned.db
    .insertInto('workspace_members')
    .values({ workspace_id: workspace.id, user_id: user.userId, role: 'owner' })
    .execute();
  const projectId = anId();
  const typeId = anId();
  const statusId = anId();
  await cloned.db
    .insertInto('projects')
    .values({
      id: projectId,
      workspace_id: workspace.id,
      name: 'Bağ',
      key: 'BAG',
      created_by: user.userId,
    })
    .execute();
  await cloned.db
    .insertInto('project_types')
    .values({
      id: typeId,
      workspace_id: workspace.id,
      project_id: projectId,
      name: 'Task',
      position: 0,
      glyph: 'task',
    })
    .execute();
  await cloned.db
    .insertInto('project_statuses')
    .values({
      id: statusId,
      workspace_id: workspace.id,
      project_id: projectId,
      name: 'To do',
      position: 0,
      category: 'open',
    })
    .execute();
  return { userId: user.userId, workspaceId: workspace.id, projectId, typeId, statusId };
};

/** Items in no project, by id: what a cycle walk sees is the same. */
const items = async (place: Place, count: number): Promise<readonly string[]> => {
  const ids = Array.from({ length: count }, () => anId());
  await cloned.db
    .insertInto('work_items')
    .values(ids.map((id) => ({ id, workspace_id: place.workspaceId, title: 'Eşzamanlı' })))
    .execute();
  return ids;
};

/** An item of the place's project, numbered `number`, under `parent` when given. */
const projectItem = async (
  place: Place,
  number: number,
  parent: { readonly id: string; readonly depth: number } | null = null,
): Promise<string> => {
  const id = anId();
  await cloned.db
    .insertInto('work_items')
    .values({
      id,
      workspace_id: place.workspaceId,
      title: `Öğe ${String(number)}`,
      created_by: place.userId,
      project_id: place.projectId,
      type_id: place.typeId,
      status_id: place.statusId,
      number,
      rank: `V${String(number).padStart(4, '0')}`,
      parent_id: parent?.id ?? null,
      depth: parent === null ? 1 : parent.depth + 1,
      parent_depth: parent?.depth ?? null,
    })
    .execute();
  await cloned.db
    .updateTable('projects')
    .set({ last_item_number: number })
    .where('id', '=', place.projectId)
    .execute();
  return id;
};

/** A write in a transaction of its own, held a moment before it commits so the other has asked meanwhile. */
const together = async (
  place: Place,
  write: (transaction: ProjectsTx, context: WorkspaceContext) => Promise<unknown>,
  done: string,
): Promise<string> =>
  await atomicallyOn(cloned.db)(async (transaction) => {
    const context = await memberAtWork(transaction, place.userId, place.workspaceId);
    await write(transaction, context);
    await new Promise((resolve) => setTimeout(resolve, 60));
    return done;
  }).catch((error: unknown) => (error instanceof AppError ? error.body.code : String(error)));

const blocks =
  (source: string, target: string) =>
  async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
    await createLink(transaction, fixedClock(NOW), context, source, {
      kind: 'blocks',
      otherId: target,
    });

const linksOf = async (
  place: Place,
): Promise<readonly { source_id: string; target_id: string }[]> =>
  await cloned.db
    .selectFrom('work_item_links')
    .select(['source_id', 'target_id'])
    .where('workspace_id', '=', place.workspaceId)
    .execute();

describe('integration: links written together (plan G2)', () => {
  test(`${String(ROUNDS)} rounds of two links over four items that together would close a cycle: one is refused, never both made`, async () => {
    const place = await aPlace('lkcyc');
    for (let round = 0; round < ROUNDS; round += 1) {
      const [a, b, c, d] = await items(place, 4);
      if (a === undefined || b === undefined || c === undefined || d === undefined)
        throw new Error('four items');
      await cloned.db
        .insertInto('work_item_links')
        .values([
          {
            id: anId(),
            workspace_id: place.workspaceId,
            kind: 'blocks',
            source_id: a,
            target_id: b,
          },
          {
            id: anId(),
            workspace_id: place.workspaceId,
            kind: 'blocks',
            source_id: c,
            target_id: d,
          },
        ])
        .execute();
      // b blocks c and d blocks a close a → b → c → d → a only together; each alone sees no cycle.
      const outcomes = await Promise.all([
        together(place, blocks(b, c), 'made'),
        together(place, blocks(d, a), 'made'),
      ]);
      expect(outcomes.toSorted()).toEqual(['LINK_CYCLE', 'made']);
    }
    expect(await linksOf(place)).toHaveLength(ROUNDS * 3);
  }, 120_000);

  test('a link and a parent change that would close a cycle together: one is refused LINK_CYCLE', async () => {
    const place = await aPlace('lkpar');
    const p = await projectItem(place, 1);
    const b = await projectItem(place, 2);
    const [a] = await items(place, 1);
    if (a === undefined) throw new Error('an item');
    await cloned.db
      .insertInto('work_item_links')
      .values({
        id: anId(),
        workspace_id: place.workspaceId,
        kind: 'blocks',
        source_id: p,
        target_id: a,
      })
      .execute();
    // P blocks A; A blocks B and B under P close P → A → B → P only together.
    const move = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
      await updateWorkItem(
        transaction,
        fixedClock(NOW),
        context,
        noPermissions,
        b,
        { parentId: p },
        noInbox,
        noFacts,
      );
    const outcomes = await Promise.all([
      together(place, blocks(a, b), 'linked'),
      together(place, move, 'moved'),
    ]);
    expect(outcomes.filter((one) => one === 'LINK_CYCLE')).toHaveLength(1);
    expect(outcomes.filter((one) => one === 'linked' || one === 'moved')).toHaveLength(1);
  }, 60_000);

  test('two links at one below an item’s bound: one is the last, the other refused LINKS_LIMIT', async () => {
    const place = await aPlace('lkcap');
    const [hub, ...spokes] = await items(place, WORK_ITEM_LINKS_PER_ITEM_MAX + 1);
    if (hub === undefined) throw new Error('a hub');
    await cloned.db
      .insertInto('work_item_links')
      .values(
        spokes.slice(0, WORK_ITEM_LINKS_PER_ITEM_MAX - 1).map((spoke) => ({
          id: anId(),
          workspace_id: place.workspaceId,
          kind: 'blocks' as const,
          source_id: hub,
          target_id: spoke,
        })),
      )
      .execute();
    const [x, y] = await items(place, 2);
    if (x === undefined || y === undefined) throw new Error('two items');
    const outcomes = await Promise.all([
      together(place, blocks(hub, x), 'made'),
      together(place, blocks(hub, y), 'made'),
    ]);
    expect(outcomes.toSorted()).toEqual(['LINKS_LIMIT', 'made']);
    expect(await linksOf(place)).toHaveLength(WORK_ITEM_LINKS_PER_ITEM_MAX);
  }, 60_000);

  test('a link racing its project’s archive lands before it or is refused PROJECT_ARCHIVED: never a link into an archived project', async () => {
    const place = await aPlace('lkarc');
    const inProject = await projectItem(place, 1);
    const [loose] = await items(place, 1);
    if (loose === undefined) throw new Error('an item');
    const archive = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> =>
      await updateProject(
        transaction,
        fixedClock(NOW),
        context,
        noPermissions,
        noInbox,
        place.projectId,
        {
          archived: true,
        },
      );
    const outcomes = await Promise.all([
      together(place, archive, 'archived'),
      together(place, blocks(loose, inProject), 'linked'),
    ]);
    expect(outcomes[0]).toBe('archived');
    expect(['linked', 'PROJECT_ARCHIVED']).toContain(outcomes[1]);
    const project = await cloned.db
      .selectFrom('projects')
      .select('archived_at')
      .where('id', '=', place.projectId)
      .executeTakeFirstOrThrow();
    expect(project.archived_at).not.toBeNull();
  }, 60_000);

  test('a link racing the delete of one of its items: the link waits and finds no item, or goes to the trash with it; never a deadlock', async () => {
    const place = await aPlace('lkdel');
    const [a] = await items(place, 1);
    const b = await projectItem(place, 1);
    const child = await projectItem(place, 2, { id: b, depth: 1 });
    if (a === undefined) throw new Error('an item');
    const remove = async (transaction: ProjectsTx, context: WorkspaceContext): Promise<unknown> => {
      await deleteWorkItem(transaction, fixedClock(NOW), context, noPermissions, b, noInbox);
      return undefined;
    };
    const outcomes = await Promise.all([
      together(place, remove, 'deleted'),
      together(place, blocks(a, child), 'linked'),
    ]);
    expect(outcomes[0]).toBe('deleted');
    expect(['linked', 'WORK_ITEM_NOT_FOUND']).toContain(outcomes[1]);
    // Made first, it is in the trash with its item, which has it again when it is put back (D-508); second, it was never made.
    expect(await linksOf(place)).toEqual(
      outcomes[1] === 'linked' ? [{ source_id: a, target_id: child }] : [],
    );
  }, 60_000);
});
