/**
 * A request of many work items against another writer of the same ones (D-511): a single edit, a delete, a move, a restore, its
 * project's archiving, and another request of many. The two take turns, the second judges what the first left, only the item that
 * was met is answered differently, and neither ends as a deadlock's victim. A request refused whole leaves nothing behind.
 *
 * The two are met over a lock by `testing/in-turn.ts`, which leaves nothing to chance or to a clock.
 *
 * @needs-modules projects
 */
import { afterAll, beforeAll, describe, expect, setDefaultTimeout, test } from 'bun:test';
import {
  cloneIntegrationDatabase,
  CLONE_HOOK_MS,
  DROP_HOOK_MS,
  type ClonedDatabase,
} from '@purlay/db';
import type { ProjectDetail, WorkItem } from '@purlay/types';
import { permissionTable } from '../../../platform/module-kit/permissions';
import { NOW } from '../../../testing/doubles';
import {
  heldBehind,
  inTurn,
  noInbox as nobodyAssigned,
  racingWriter,
  type RacingWriter,
} from '../../../testing/in-turn';
import { standing, type ItemChange } from '../../../testing/many-world';
import {
  aWorld,
  anItem,
  code,
  deleted,
  nextClock,
  statusId,
  type Answer,
  type World,
} from '../../../testing/trash-world';
import { changeWorkItems } from '../many/change';
import { deleteWorkItems } from '../many/delete';
import { restoreWorkItems } from '../many/restore';
import { projectsModule } from '../module';
import { updateProject } from '../projects';
import { deleteWorkItem } from '../trash';
import { restoreDeletion } from '../trash-restore';
import { updateWorkItem } from '../work-items';

setDefaultTimeout(60_000);

const permissions = permissionTable(projectsModule.manifest.permissions);
const noFacts = (): Promise<void> => Promise.resolve();
/** Something is finished here; who is told of it is another test's. */
const noInbox: typeof nobodyAssigned = { ...nobodyAssigned, notifyMany: () => Promise.resolve([]) };

let cloned: ClonedDatabase;

beforeAll(async () => {
  cloned = await cloneIntegrationDatabase();
}, CLONE_HOOK_MS);

afterAll(async () => {
  await cloned.drop();
}, DROP_HOOK_MS);

type Results = readonly ({ readonly outcome: string } & (
  | { readonly outcome: 'refused'; readonly error: { readonly code: string } }
  | { readonly outcome: 'changed' | 'unchanged' }
))[];

const said = (results: Results): string =>
  results
    .map((result) => (result.outcome === 'refused' ? result.error.code : result.outcome))
    .join(' ');

type Named = Pick<WorkItem, 'id'>;

const changing = (world: World, changes: readonly ItemChange[]): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    const writer = { clock: nextClock(), inbox: noInbox, publishFact: noFacts };
    const { answer } = await changeWorkItems(transaction, writer, context, permissions, {
      changes: [...changes],
    });
    return said(answer.results);
  });

const settingAll = (world: World, items: readonly Named[], set: ItemChange['set']): RacingWriter =>
  changing(
    world,
    items.map(({ id }) => ({ itemId: id, set })),
  );

const deletingAll = (world: World, items: readonly Named[]): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    const writer = { clock: nextClock(), inbox: noInbox };
    const { answer } = await deleteWorkItems(transaction, writer, context, permissions, {
      itemIds: items.map(({ id }) => id),
    });
    return said(answer.results);
  });

const restoringAll = (
  world: World,
  deletions: readonly { readonly itemId: string; readonly deletionId: string }[],
): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    const { results } = await restoreWorkItems(transaction, nextClock(), context, permissions, {
      deletions: [...deletions],
    });
    return said(results);
  });

const editing = (world: World, item: Named, set: ItemChange['set']): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    await updateWorkItem(
      transaction,
      nextClock(),
      context,
      permissions,
      item.id,
      set,
      noInbox,
      noFacts,
    );
    return 'edited';
  });

const movingTo = (world: World, item: Named, projectId: string | null): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    const input = { projectId };
    await updateWorkItem(
      transaction,
      nextClock(),
      context,
      permissions,
      item.id,
      input,
      noInbox,
      noFacts,
    );
    return 'moved';
  });

const deleting = (world: World, item: Named): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    await deleteWorkItem(transaction, nextClock(), context, permissions, item.id, noInbox);
    return 'deleted';
  });

const archiving = (world: World): RacingWriter =>
  racingWriter(cloned, world, async (transaction, context) => {
    const input = { archived: true };
    await updateProject(
      transaction,
      nextClock(),
      context,
      permissions,
      noInbox,
      world.project.id,
      input,
    );
    return 'archived';
  });

const anotherProject = async (world: World): Promise<string> => {
  const body = { templateId: 'simple-list', name: 'Öbür proje', startsOn: '2026-09-07' };
  return ((await world.call('oz', 'POST', '/projects', body)).body as ProjectDetail).id;
};

type Three = readonly [WorkItem, WorkItem, WorkItem];

const three = async (): Promise<{ readonly world: World; readonly items: Three }> => {
  const world = await aWorld(cloned.db);
  const items = [
    await anItem(world, 'Bir'),
    await anItem(world, 'İki'),
    await anItem(world, 'Üç'),
  ] as const;
  return { world, items };
};

/** Each item's priority, due day and whether it is in use, by its title's place. */
const left = async (world: World): Promise<readonly string[]> =>
  (
    await cloned.db
      .selectFrom('work_items')
      .select(['priority', 'due_on', 'deletion_id'])
      .where('workspace_id', '=', world.workspaceId)
      .orderBy('number')
      .orderBy('id')
      .execute()
  ).map((row) =>
    [
      row.priority,
      row.due_on === null ? 'undated' : 'dated',
      row.deletion_id === null ? 'in use' : 'in the trash',
    ].join(', '),
  );

const high = { priority: 'high' } as const;
const dated = { dueOn: '2026-10-10' } as const;

describe('integration: many changed while one of them is written alone', () => {
  const races: readonly {
    readonly name: string;
    readonly alone: (world: World, item: WorkItem) => RacingWriter;
    /** What each says when the many are first, and when the one is; and the middle item in the end. */
    readonly manyFirst: readonly [string, string];
    readonly aloneFirst: readonly [string, string];
    readonly ends: readonly [string, string];
  }[] = [
    {
      name: 'an edit of something else: both are written, whoever is first',
      alone: (world, item) => editing(world, item, dated),
      manyFirst: ['changed changed changed', 'edited'],
      aloneFirst: ['edited', 'changed changed changed'],
      ends: ['high, dated, in use', 'high, dated, in use'],
    },
    {
      name: 'the same edit: it is as asked already',
      alone: (world, item) => editing(world, item, high),
      manyFirst: ['changed changed changed', 'edited'],
      aloneFirst: ['edited', 'changed unchanged changed'],
      ends: ['high, undated, in use', 'high, undated, in use'],
    },
    {
      name: 'its delete: changed and gone, or not found',
      alone: deleting,
      manyFirst: ['changed changed changed', 'deleted'],
      aloneFirst: ['deleted', 'changed WORK_ITEM_NOT_FOUND changed'],
      ends: ['high, undated, in the trash', 'none, undated, in the trash'],
    },
  ];
  for (const { name, alone, manyFirst, aloneFirst, ends } of races)
    test(name, async () => {
      for (const goesFirst of [true, false]) {
        const { world, items } = await three();
        const many = settingAll(world, items, high);
        const one = alone(world, items[1]);
        const met = goesFirst ? await inTurn(cloned, many, one) : await inTurn(cloned, one, many);
        const [first, second] = goesFirst ? manyFirst : aloneFirst;
        expect({ goesFirst, ...met }).toEqual({ goesFirst, queued: true, first, second });
        expect(await left(world)).toEqual([
          'high, undated, in use',
          ends[goesFirst ? 0 : 1],
          'high, undated, in use',
        ]);
      }
    });

  test('one that was looked at before the edit is refused, and its neighbours are changed', async () => {
    const { world, items } = await three();
    const many = changing(
      world,
      items.map(({ id, updatedAt }) => ({ itemId: id, expectedUpdatedAt: updatedAt, set: high })),
    );
    expect(await inTurn(cloned, editing(world, items[1], dated), many)).toEqual({
      queued: true,
      first: 'edited',
      second: 'changed WORK_ITEM_CHANGED changed',
    });
  });

  test('one moved to another project after the request looked at it is refused, for that project is not held; one in none now is changed', async () => {
    for (const toAnother of [true, false]) {
      const { world, items } = await three();
      const to = toAnother ? await anotherProject(world) : null;
      const met = await inTurn(
        cloned,
        movingTo(world, items[1], to),
        settingAll(world, items, high),
      );
      expect({ toAnother, ...met }).toEqual({
        toAnother,
        queued: true,
        first: 'moved',
        second: toAnother ? 'changed WORK_ITEM_CHANGED changed' : 'changed changed changed',
      });
    }
  });

  test('the project archived meanwhile: every item of it is refused', async () => {
    const { world, items } = await three();
    // An order takes the project's row, as archiving does; a change that takes none ends as one made just before.
    const toTheTop = settingAll(world, items, { after: null });
    expect(await inTurn(cloned, archiving(world), toTheTop)).toEqual({
      queued: true,
      first: 'archived',
      second: 'PROJECT_ARCHIVED PROJECT_ARCHIVED PROJECT_ARCHIVED',
    });
  });

  test('the last places of a status with a hard limit: the request is told of the card that came before it', async () => {
    const { world, items } = await three();
    const done = statusId(world.project, 'done');
    await cloned.db
      .updateTable('project_statuses')
      .set({ wip_limit: 2, wip_mode: 'hard' })
      .where('id', '=', done)
      .execute();
    const other = await anItem(world, 'Dört');
    expect(
      await inTurn(
        cloned,
        editing(world, other, { state: 'done' }),
        settingAll(world, items, { state: 'done' }),
      ),
    ).toEqual({
      queued: true,
      first: 'edited',
      second: 'changed WIP_LIMIT_REACHED WIP_LIMIT_REACHED',
    });
  });
});

describe('integration: two requests of many over the same items', () => {
  test('named in opposite orders they take turns and both finish', async () => {
    const { world, items } = await three();
    expect(
      await inTurn(
        cloned,
        settingAll(world, items, high),
        settingAll(world, items.toReversed(), dated),
      ),
    ).toEqual({
      queued: true,
      first: 'changed changed changed',
      second: 'changed changed changed',
    });
    expect(new Set(await left(world))).toEqual(new Set(['high, dated, in use']));
  });

  test('two that put each other’s items under their own: the second is refused as a circle, not written as one', async () => {
    const { world, items } = await three();
    const [one, two] = items;
    expect(
      await inTurn(
        cloned,
        changing(world, [{ itemId: one.id, set: { parentId: two.id } }]),
        changing(world, [{ itemId: two.id, set: { parentId: one.id } }]),
      ),
    ).toEqual({ queued: true, first: 'changed', second: 'VALIDATION_FAILED' });
  });

  test('changed and deleted: changed and gone, or not found', async () => {
    for (const first of [true, false]) {
      const { world, items } = await three();
      const change = settingAll(world, items, high);
      const remove = deletingAll(world, items);
      const met = first
        ? await inTurn(cloned, change, remove)
        : await inTurn(cloned, remove, change);
      expect(met).toEqual({
        queued: true,
        first: 'changed changed changed',
        second: first
          ? 'changed changed changed'
          : 'WORK_ITEM_NOT_FOUND WORK_ITEM_NOT_FOUND WORK_ITEM_NOT_FOUND',
      });
    }
  });

  test('the same delete and the same restore at once: done once, and the second finds it as asked', async () => {
    const { world, items } = await three();
    expect(
      await inTurn(cloned, deletingAll(world, items), deletingAll(world, items.toReversed())),
    ).toEqual({
      queued: true,
      first: 'changed changed changed',
      second: 'unchanged unchanged unchanged',
    });
    const rows = await cloned.db
      .selectFrom('work_items')
      .select(['id', 'deletion_id'])
      .where('workspace_id', '=', world.workspaceId)
      .execute();
    const deletions = rows.map((row) => ({ itemId: row.id, deletionId: row.deletion_id ?? '' }));
    expect(new Set(deletions.map(({ deletionId }) => deletionId)).size).toBe(3);
    expect(
      await inTurn(
        cloned,
        restoringAll(world, deletions),
        restoringAll(world, deletions.toReversed()),
      ),
    ).toEqual({
      queued: true,
      first: 'changed changed changed',
      second: 'unchanged unchanged unchanged',
    });
  });
});

describe('integration: many deleted or put back while one of them is written alone', () => {
  test('one edited or deleted alone first: gone with the rest, or as asked already', async () => {
    const edited = await three();
    expect(
      await inTurn(
        cloned,
        editing(edited.world, edited.items[1], dated),
        deletingAll(edited.world, edited.items),
      ),
    ).toEqual({ queued: true, first: 'edited', second: 'changed changed changed' });
    const gone = await three();
    expect(
      await inTurn(
        cloned,
        deleting(gone.world, gone.items[1]),
        deletingAll(gone.world, gone.items),
      ),
    ).toEqual({ queued: true, first: 'deleted', second: 'changed unchanged changed' });
  });

  test('one moved under another of them meanwhile goes with it, though the request had looked before', async () => {
    const { world, items } = await three();
    const [above, moved] = items;
    expect(
      await inTurn(
        cloned,
        editing(world, moved, { parentId: above.id }),
        deletingAll(world, [above]),
      ),
    ).toEqual({ queued: true, first: 'edited', second: 'changed' });
    expect(await left(world)).toEqual([
      'none, undated, in the trash',
      'none, undated, in the trash',
      'none, undated, in use',
    ]);
  });

  test('one moved out of its project meanwhile is refused, and is not counted under the wrong trash', async () => {
    const { world, items } = await three();
    const move = movingTo(world, items[1], null);
    expect(await inTurn(cloned, move, deletingAll(world, items))).toEqual({
      queued: true,
      first: 'moved',
      second: 'changed WORK_ITEM_CHANGED changed',
    });
  });

  test('one put back alone first is as asked; and a parent deleted first leaves its item at the top', async () => {
    const { world, items } = await three();
    const [above, one, two] = items;
    const child = await anItem(world, 'Alt', { parentId: above.id });
    const deletions: { readonly itemId: string; readonly deletionId: string }[] = [];
    for (const item of [child, one, two])
      deletions.push({ itemId: item.id, deletionId: await deleted(world, item) });
    const alone = racingWriter(cloned, world, async (transaction, context) => {
      const id = deletions[1]?.deletionId ?? '';
      await restoreDeletion(transaction, nextClock(), context, permissions, id);
      return 'restored';
    });
    expect(await inTurn(cloned, alone, restoringAll(world, deletions.slice(1)))).toEqual({
      queued: true,
      first: 'restored',
      second: 'unchanged changed',
    });
    expect(
      await inTurn(cloned, deleting(world, above), restoringAll(world, deletions.slice(0, 1))),
    ).toEqual({ queued: true, first: 'deleted', second: 'changed' });
    const back = await cloned.db
      .selectFrom('work_items')
      .select(['parent_id', 'depth', 'deletion_id'])
      .where('id', '=', child.id)
      .executeTakeFirstOrThrow();
    expect(back).toEqual({ parent_id: null, depth: 1, deletion_id: null });
  });
});

describe('integration: the order a request of many takes its locks in', () => {
  const requests: readonly (readonly [
    string,
    (world: World, items: readonly Named[]) => Promise<RacingWriter>,
  ])[] = [
    [
      'changes',
      (world, items): Promise<RacingWriter> => Promise.resolve(settingAll(world, items, high)),
    ],
    [
      'deletes',
      (world, items): Promise<RacingWriter> => Promise.resolve(deletingAll(world, items)),
    ],
    [
      'restores',
      async (world, items): Promise<RacingWriter> => {
        const deletions = [];
        // The task before its stage, so that each is a deletion of its own and both are to be locked.
        for (const { id } of items)
          deletions.push({ itemId: id, deletionId: await deleted(world, { id }, 'oz') });
        return restoringAll(world, deletions);
      },
    ],
  ];
  for (const [name, request] of requests)
    test(`${name}: no item before its project, then the deepest first and by id, whatever the order named`, async () => {
      const world = await aWorld(cloned.db);
      const above = await anItem(world, 'Üst');
      const under = await anItem(world, 'Alt', { parentId: above.id });
      const others = [await anItem(world, 'Bir'), await anItem(world, 'İki')];
      const writer = await request(world, [under, ...others.toReversed(), above]);
      // As they are now: each of the deleted ones is at the top of its deletion.
      const rows = await cloned.db
        .selectFrom('work_items')
        .select('id')
        .where('workspace_id', '=', world.workspaceId)
        .orderBy('depth', 'desc')
        .orderBy('id')
        .execute();
      const inOrder = rows.map(({ id }) => id);
      expect(inOrder).toHaveLength(4);
      // Every round is undone, so the next finds the items as they were.
      const undone: RacingWriter = async () =>
        await writer(() => Promise.reject(new Error('undone')));
      const project = { table: 'projects', id: world.project.id } as const;
      expect(await heldBehind(cloned, undone, project, inOrder)).toEqual({
        held: [],
        ended: 'Error: undone',
      });
      for (const [at, id] of inOrder.entries())
        expect(await heldBehind(cloned, undone, { table: 'work_items', id }, inOrder)).toEqual({
          held: inOrder.slice(0, at),
          ended: 'Error: undone',
        });
      expect(await writer()).toBe('changed changed changed changed');
    });
});

describe('integration: a request of many that is refused whole', () => {
  test('of more at once than the workspace may ever queue, it is told so and not to wait; what fits goes, and the next waits', async () => {
    const { world, items } = await three();
    await cloned.db
      .insertInto('workspace_quotas')
      .values({
        workspace_id: world.workspaceId,
        kind: 'deliveries_per_minute',
        limit_value: '2',
        reason: 'a test',
        changed_at: NOW,
      })
      .execute();
    const finish = async (which: readonly { readonly id: string }[]): Promise<Answer> =>
      await world.call('bob', 'POST', '/work-items/changes', {
        changes: which.map(({ id }) => ({ itemId: id, set: { state: 'done' } })),
      });
    const before = await standing(cloned.db, world.workspaceId);
    const refused = await finish(items);
    expect(code(refused)).toEqual([413, 'PAYLOAD_TOO_LARGE']);
    expect(refused.retryAfter).toBeNull();
    // Neither the workspace nor its limit is named.
    expect(refused.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'This workspace does not take that many at once. Send fewer in one request.',
      },
    });
    expect(await standing(cloned.db, world.workspaceId)).toEqual(before);
    expect((await finish(items.slice(0, 2))).status).toBe(200);
    const finished = await standing(cloned.db, world.workspaceId);
    const later = await finish(items.slice(2));
    expect(code(later)).toEqual([429, 'RATE_LIMITED']);
    expect(later.retryAfter).toBe('60');
    expect(await standing(cloned.db, world.workspaceId)).toEqual(finished);
  });
});
