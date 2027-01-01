/**
 * The three requests of many work items (D-511) as a test sends them, over the world of the trash's tests (`trash-world.ts`), and what
 * a workspace's projects hold after one, for the tests that compare two ways to the same end (`features/projects/http/many-*`).
 */
import { expect } from 'bun:test';
import type { TSchema } from '@sinclair/typebox';
import { Value } from '@sinclair/typebox/value';
import { sql, type Executor } from '@purlay/db';
import {
  ChangedWorkItems,
  DeletedWorkItems,
  RestoredWorkItems,
  type ChangeWorkItemsRequest,
  type WorkItem,
} from '@purlay/types';
import { person, statusId, typeId, type Answer, type World } from './trash-world';

/** `count` items at the top of the project, by Bob, as rows: a request names up to five hundred. */
export const itemRows = async (world: World, count: number): Promise<readonly string[]> => {
  const { rows } = await sql<{ id: string }>`
    insert into work_items (id, workspace_id, title, project_id, type_id, status_id, number, depth, rank, created_by)
    select gen_random_uuid(), ${world.workspaceId}::uuid, 'İş ' || n, ${world.project.id}::uuid,
           ${typeId(world.project, false)}::uuid, ${statusId(world.project, 'open')}::uuid, 1000 + n, 1,
           'b' || lpad(n::text, 4, '0') || '1', ${person(world, 'bob').userId}::uuid
      from generate_series(1, ${count}::int) as n
    returning id`.execute(world.db);
  return rows.map(({ id }) => id);
};

export type ItemChange = ChangeWorkItemsRequest['changes'][number];
export type ItemResult = ChangedWorkItems['results'][number];
export type DeletedResult = DeletedWorkItems['results'][number];
export type RestoredResult = RestoredWorkItems['results'][number];

/** Sends one of the three requests, holds its answer to its contract, and answers a result for each item in the order asked. */
const sendMany = async <Result extends { readonly itemId: string }>(
  world: Pick<World, 'call'>,
  who: string,
  path: string,
  body: unknown,
  contract: TSchema,
  itemIds: readonly string[],
): Promise<readonly Result[]> => {
  const answer = await world.call(who, 'POST', path, body);
  expect({ status: answer.status, body: answer.status === 200 ? null : answer.body }).toEqual({
    status: 200,
    body: null,
  });
  expect(
    [...Value.Errors(contract, answer.body)].map(({ path: at, message, value }) => ({
      at,
      message,
      value,
    })),
  ).toEqual([]);
  const { results } = answer.body as { readonly results: readonly Result[] };
  expect(results.map(({ itemId }) => itemId)).toEqual([...itemIds]);
  return results;
};

export const changeMany = async (
  world: Pick<World, 'call'>,
  who: string,
  changes: readonly ItemChange[],
): Promise<readonly ItemResult[]> =>
  await sendMany<ItemResult>(
    world,
    who,
    '/work-items/changes',
    { changes },
    ChangedWorkItems,
    changes.map(({ itemId }) => itemId),
  );

export const deleteMany = async (
  world: Pick<World, 'call'>,
  who: string,
  itemIds: readonly string[],
): Promise<readonly DeletedResult[]> =>
  await sendMany<DeletedResult>(
    world,
    who,
    '/work-items/deletions',
    { itemIds },
    DeletedWorkItems,
    itemIds,
  );

/** What an Undo of a delete of many sends: each item that went, with the deletion it went with. */
export const deletionsOf = (
  results: readonly DeletedResult[],
): readonly { readonly itemId: string; readonly deletionId: string }[] =>
  results.flatMap((result) =>
    result.outcome === 'refused' ? [] : [{ itemId: result.itemId, deletionId: result.deletionId }],
  );

export const restoreMany = async (
  world: Pick<World, 'call'>,
  who: string,
  deletions: readonly { readonly itemId: string; readonly deletionId: string }[],
): Promise<readonly RestoredResult[]> =>
  await sendMany<RestoredResult>(
    world,
    who,
    '/trash/restorations',
    { deletions },
    RestoredWorkItems,
    deletions.map(({ itemId }) => itemId),
  );

/** What became of each item: `changed`, `unchanged`, or the code it was refused with. */
export const outcomes = (
  results: readonly {
    readonly outcome: string;
    readonly error?: { readonly code: string };
  }[],
): readonly string[] => results.map(({ outcome, error }) => error?.code ?? outcome);

/** One item's own request, as the requests of many are held to. */
export interface OwnRequest {
  readonly itemId: string;
  readonly send: () => Promise<Answer>;
}

/** Sends the items' own requests in turn, each refused one again while another went through; answers the refusals that stayed. */
const oneByOne = async (
  world: Pick<World, 'db'>,
  requests: readonly OwnRequest[],
): Promise<Readonly<Record<string, unknown>>> => {
  const refused = new Map<string, unknown>();
  let waiting = [...requests];
  for (let went = true; went;) {
    went = false;
    const left: OwnRequest[] = [];
    for (const request of waiting) {
      await sql`savepoint own_request`.execute(world.db);
      const answer = await request.send();
      if (answer.status === 200) {
        refused.delete(request.itemId);
        went = true;
        continue;
      }
      await sql`rollback to savepoint own_request`.execute(world.db);
      refused.set(request.itemId, (answer.body as { error: unknown }).error);
      left.push(request);
    }
    waiting = left;
  }
  return Object.fromEntries(refused);
};

/**
 * Runs a request of many and the items' own requests from one savepoint and holds the two to one end: the same refusals, word for
 * word, and the same workspace (`standing`), with who was told of what kind and each project's last health. Answers the results of
 * the request of many.
 */
export const bothWays = async <
  Result extends { readonly itemId: string; readonly outcome: string },
>(
  world: World,
  many: () => Promise<readonly Result[]>,
  requests: readonly OwnRequest[],
): Promise<readonly Result[]> => {
  const state = async (): Promise<unknown> => await standing(world.db, world.workspaceId);
  await sql`savepoint two_ways`.execute(world.db);
  const results = await many();
  const refused = results.flatMap((result) =>
    'error' in result ? [[result.itemId, result.error] as const] : [],
  );
  const afterMany = await state();
  await sql`rollback to savepoint two_ways`.execute(world.db);
  expect(Object.fromEntries(refused)).toEqual(await oneByOne(world, requests));
  expect(afterMany).toEqual(await state());
  return results;
};

export const itemNow = async (world: Pick<World, 'call'>, id: string): Promise<WorkItem> => {
  const answer = await world.call('oz', 'GET', `/work-items/${id}`);
  expect(answer.status).toBe(200);
  return answer.body as WorkItem;
};

/**
 * Everything a write of items leaves in a workspace, in an order that does not depend on when it ran: the items with their place
 * among their siblings in the stead of their keys, what hangs off them, and what was said of them. Times and made ids are left out.
 */
export const standing = async (
  db: Executor,
  workspaceId: string,
): Promise<Readonly<Record<string, readonly unknown[]>>> => {
  const read = async (query: ReturnType<typeof sql>): Promise<readonly unknown[]> =>
    (await query.execute(db)).rows;
  return {
    items: await read(sql`
      select id, title, project_id, type_id, status_id, state, priority, assignee_id, updated_by, parent_id, parent_depth, depth,
             starts_on::text, due_on::text, completed_at is null as open, deleted_at is not null as deleted, deleted_by,
             deleted_from_parent_id,
             case when deletion_id is null then null
                  else first_value(id) over (partition by deletion_id order by depth, id) end as deleted_with,
             row_number() over (partition by project_id, parent_id, deleted_at is null order by rank, id) as place
        from work_items where workspace_id = ${workspaceId} order by id`),
    labels: await read(sql`
      select work_item_id, label_id, position from work_item_labels where workspace_id = ${workspaceId}
       order by work_item_id, position`),
    values: await read(sql`
      select work_item_id, field_id, kind, text_value, number_value, date_value::text, user_id from work_item_field_values
       where workspace_id = ${workspaceId} order by work_item_id, field_id`),
    choices: await read(sql`
      select work_item_id, field_id, option_id, position from work_item_field_choices where workspace_id = ${workspaceId}
       order by work_item_id, field_id, position`),
    followers: await read(sql`
      select item_id, user_id from work_item_followers where workspace_id = ${workspaceId} order by item_id, user_id`),
    placements: await read(sql`
      select work_item_id, user_id from my_work_placements where workspace_id = ${workspaceId} order by work_item_id, user_id`),
    links: await read(sql`
      select source_id, target_id, kind from work_item_links where workspace_id = ${workspaceId} order by source_id, target_id`),
    trail: await read(sql`
      select action, actor_user_id, target_type, target_id, metadata from audit_log where workspace_id = ${workspaceId}
       order by target_id, action, metadata::text`),
    facts: await read(sql`
      select type, consumer, payload from outbox where workspace_id = ${workspaceId} order by payload::text, consumer`),
    dates: await read(sql`
      select project_id, kind, cause_ref, subject_number, from_date::text, to_date::text, actor_id from project_events
       where workspace_id = ${workspaceId} and to_health is null order by project_id, cause_ref, to_date`),
    health: await read(sql`
      select distinct on (project_id) project_id, to_health from project_events
       where workspace_id = ${workspaceId} and to_health is not null order by project_id, occurred_at desc, id desc`),
    // Who is told what, and not how often: a request of many tells a person once of each kind, a single one once an item.
    told: await read(sql`
      select distinct user_id, kind from inbox_entries where workspace_id = ${workspaceId} order by user_id, kind`),
    ideas: await read(sql`
      select idea_id, work_item_id from idea_work_items where workspace_id = ${workspaceId} order by work_item_id`),
  };
};
