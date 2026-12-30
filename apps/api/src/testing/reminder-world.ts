/** Reminders on items (D-522) as people set them, and what the worker that tells them, `deliver:item-reminders`, leaves. */
import { sql, type Executor } from '@purlay/db';
import type { ItemReminder, WorkItem } from '@purlay/types';
import { expect } from 'bun:test';
import { NOW } from './doubles';
import { anId } from './make-world';
import { VOLUME_DAY_ZERO, type ProjectWorld } from './projects-volume';
import { code, person, type World } from './trash-world';

const HOUR_MS = 3_600_000;

/** So many hours after `NOW`, which is noon of 9 September 2026, a Wednesday, UTC. */
export const inHours = (hours: number): string =>
  new Date(NOW.getTime() + hours * HOUR_MS).toISOString();

/** A reminder of `who`'s on the item, set through the application. */
export const remind = async (
  world: World,
  item: Pick<WorkItem, 'id'>,
  when: { readonly remindAt: string } | { readonly daysBefore: number },
  who = 'bob',
): Promise<ItemReminder> => {
  const answer = await world.call(who, 'POST', `/work-items/${item.id}/reminders`, {
    id: anId(),
    ...when,
  });
  expect({ when, answer: code(answer) }).toEqual({ when, answer: [201, undefined] });
  return answer.body as ItemReminder;
};

/** The owner reminded of every item of the workspace so many times, by turns at a moment and days before it is due; in one statement. */
export const remindedOfEach = async (
  db: Executor,
  { workspaceId, ownerId }: Pick<ProjectWorld, 'workspaceId' | 'ownerId'>,
  times: number,
): Promise<void> => {
  await sql`
    insert into work_item_reminders (id, workspace_id, user_id, item_id, days_before, remind_at)
    select gen_random_uuid(), ${workspaceId}::uuid, ${ownerId}::uuid, id,
           case when time % 2 = 0 then time end,
           case when time % 2 = 1 then ${VOLUME_DAY_ZERO}::date + time * interval '1 hour' end
      from work_items, generate_series(1, ${times}::int) as time
     where workspace_id = ${workspaceId}::uuid`.execute(db);
};

/** Changes an item, through the application. */
export const changed = async (
  world: World,
  item: Pick<WorkItem, 'id'>,
  body: Record<string, unknown>,
): Promise<void> => {
  const answer = await world.call('oz', 'PATCH', `/work-items/${item.id}`, body);
  expect({ body, answer: code(answer) }).toEqual({ body, answer: [200, undefined] });
};

interface ToldOf {
  readonly to: string;
  readonly actor: string | null;
  readonly item: string;
  readonly params: unknown;
}

const nameOf = (world: World, userId: string): string =>
  Object.entries(world.people).find(([, someone]) => someone.userId === userId)?.[0] ?? userId;

/** The reminders the people of the workspace were told, in the order of their lines. */
export const toldOf = async (world: World): Promise<readonly ToldOf[]> =>
  (
    await world.db
      .selectFrom('inbox_entries')
      .select(['user_id', 'actor_id', 'subject_id', 'params'])
      .where('workspace_id', '=', world.workspaceId)
      .where('kind', '=', 'work_item_reminder')
      .orderBy('id')
      .execute()
  ).map((row) => ({
    to: nameOf(world, row.user_id),
    actor: row.actor_id,
    item: row.subject_id,
    params: row.params,
  }));

/** The reminders there are in the workspace: whose, and the due date each was told for. */
export const kept = async (
  db: Executor,
  world: World,
): Promise<readonly { readonly of: string; readonly toldFor: string | null }[]> =>
  (
    await db
      .selectFrom('work_item_reminders')
      .select('user_id')
      .select((builder) =>
        builder.cast<string | null>(builder.ref('told_for'), 'text').as('told_for'),
      )
      .where('workspace_id', '=', world.workspaceId)
      .orderBy('id')
      .execute()
  ).map((row) => ({ of: nameOf(world, row.user_id), toldFor: row.told_for }));

export const suspended = async (world: World, name: string, at: Date | null): Promise<void> => {
  await world.db
    .updateTable('users')
    .set({ suspended_at: at })
    .where('id', '=', person(world, name).userId)
    .execute();
};
