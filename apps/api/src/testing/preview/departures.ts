/**
 * The two ways a person stops being in Önizleme Atölyesi, after items were made by and assigned to them, so the screen shows what
 * each leaves behind. Burak is removed by the owner through the route: the core publishes `core.member-left` and projects'
 * consumer takes his open items off him and leaves his done ones (D-355). Nora erases her own account through the route: her
 * items stay under the anonymised name and her assignments go (D-256). Both are delivered here by the `outbox:consume` worker the
 * served process would run, so the world is settled before anyone opens it, and each outcome is checked: a seed that showed
 * something else would be showing a bug.
 */
import { composition } from '../../composition';
import { deliverPending } from '../fact-delivery';
import type { PreviewContext, PreviewSeeder } from './context';
import { DEPARTING, ERASED, VIEWER } from './people';
import { ITEMS_END } from './work-items';
import { WORKSPACE_PLANS } from './workspaces';

const MINUTE = 60_000;

interface Held {
  readonly open: number;
  readonly done: number;
}

const heldBy = async (
  context: PreviewContext,
  workspaceId: string,
  userId: string,
): Promise<Held> => {
  const rows = await context.database
    .selectFrom('work_items')
    .select('state')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', workspaceId)
    .where('assignee_id', '=', userId)
    .groupBy('state')
    .execute();
  const count = (state: string): number =>
    Number(rows.find((row) => row.state === state)?.count ?? 0);
  return { open: count('open'), done: count('done') };
};

const madeBy = async (
  context: PreviewContext,
  workspaceId: string,
  userId: string,
): Promise<number> =>
  Number(
    (
      await context.database
        .selectFrom('work_items')
        .select((builder) => builder.fn.countAll<string>().as('count'))
        .where('workspace_id', '=', workspaceId)
        .where('created_by', '=', userId)
        .executeTakeFirstOrThrow()
    ).count,
  );

const personOf = (context: PreviewContext, username: string): { userId: string } => {
  const person = context.people.get(username);
  if (person === undefined) throw new Error(`the preview has nobody called ${username}`);
  return person;
};

const removeTheDeparting = async (context: PreviewContext, workspaceId: string): Promise<void> => {
  const { userId } = personOf(context, DEPARTING);
  const before = await heldBy(context, workspaceId, userId);
  context.at(new Date(ITEMS_END.getTime() + 30 * MINUTE));
  await context.expectOk(VIEWER, 'DELETE', `/api/workspaces/${workspaceId}/members/${userId}`);
  await deliverPending(context.database, composition, { clock: context.clock });
  const after = await heldBy(context, workspaceId, userId);
  if (after.open !== 0 || after.done !== before.done || before.open === 0 || before.done === 0) {
    throw new Error(
      `${DEPARTING} left holding ${String(after.open)} open and ${String(after.done)} done items (before: ${String(before.open)} open, ${String(before.done)} done)`,
    );
  }
  context.notes.push(
    `${DEPARTING} was removed: ${String(before.open)} open items were taken off them, ${String(after.done)} done ones still name them.`,
  );
};

const eraseTheErased = async (context: PreviewContext, workspaceId: string): Promise<void> => {
  const person = context.people.get(ERASED);
  if (person === undefined) throw new Error(`the preview has nobody called ${ERASED}`);
  const before = await heldBy(context, workspaceId, person.userId);
  const made = await madeBy(context, workspaceId, person.userId);
  context.at(new Date(ITEMS_END.getTime() + 60 * MINUTE));
  // Erasure asks for a sign-in of the last fifteen minutes (D-139 §5), by the seed's clock.
  context.people.set(ERASED, { ...person, cookie: await context.freshCookie(person.userId) });
  await context.expectOk(ERASED, 'POST', '/api/me/erase', { confirm: ERASED });
  await deliverPending(context.database, composition, { clock: context.clock });
  const after = await heldBy(context, workspaceId, person.userId);
  const stillMade = await madeBy(context, workspaceId, person.userId);
  if (after.open + after.done !== 0 || stillMade !== made || before.open + before.done === 0) {
    throw new Error(
      `the erased account still holds ${String(after.open + after.done)} items and made ${String(stillMade)} of ${String(made)}`,
    );
  }
  context.notes.push(
    `${ERASED} erased their account: ${String(made)} items they made stay under the anonymised name, ${String(before.open + before.done)} assignments went.`,
  );
};

export const seedDepartures: PreviewSeeder = async (context) => {
  const workspace = context.workspaces.get(WORKSPACE_PLANS.onizleme.slug);
  if (workspace === undefined) throw new Error('Önizleme Atölyesi was not made');
  await removeTheDeparting(context, workspace.id);
  await eraseTheErased(context, workspace.id);
};
