/**
 * When an idea ships (D-450 §8, §14, plan PR 5). Its stage is derived from its work and never stored, so the moment it ships is
 * heard from projects' own fact of a status change (`projects.item-status-changed`): an item finished is either work an idea
 * became, or an item above such work (an epic, a milestone). Each idea it reaches is held for update in the order of their ids
 * and read as `ideaStage` reads it (`worksOf`, `ideaWorkShipped`); a Yap whose work has all shipped gets its `shipped` line and
 * its author, voters and followers are told, once.
 *
 * - **Once, whatever is delivered.** The line's dedupe key is `shipped:<idea>`: a fact delivered twice, two items finished at
 *   once, or a reopen and a second finish write no second line and tell nobody again (D-450 §8). A reopened item takes the stage
 *   back to in progress by itself, the stage being derived; the history keeps the first shipping and the people were told
 *   then. The history has no kind for a reopen, and the next wave's GitHub states bring one (W1).
 * - **Late, said by the converter**: a consumer is delivered at least once, after the change committed, and writes at its
 *   delivery's time; its notices name the one who made the idea's work as their actor, who is not told (`seam.notify`), and
 *   the line has no actor.
 * - **Not heard**: work that ships by a delete of its last open item, by a move out from under an open milestone, or an idea
 *   decided Yap again over work already finished, writes no status fact, so no line and no notice until a later finish reaches
 *   the idea; its stage shows shipped regardless.
 */
import {
  ideaWorkShipped,
  messageId as newId,
  type PROJECTS_ITEM_STATUS_CHANGED,
} from '@purlay/types';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import type { FactHandler } from '../../../platform/fact-consumers';
import { liveItems } from '../live-items';
import type { ProjectsTx } from '../schema';
import { tellShipped } from './idea-notices';
import { worksOf } from './idea-read';
import { nextLineAt } from './idea-row';

/**
 * The workspace's ideas whose work is this item, or sits under it as its child or grandchild: read from the item's own branch
 * (its key and the parent index), never from every link of the workspace.
 */
const ideasReachedBy = async (
  transaction: ProjectsTx,
  workspaceId: string,
  itemId: string,
): Promise<readonly string[]> => {
  const rows = await transaction
    .selectFrom('idea_work_items')
    .select('idea_work_items.idea_id')
    .distinct()
    .where('idea_work_items.workspace_id', '=', workspaceId)
    .where('idea_work_items.work_item_id', 'in', (eb) =>
      eb
        .selectFrom(liveItems('below'))
        .select('below.id')
        .where('below.workspace_id', '=', workspaceId)
        .where((where) =>
          where.or([
            where('below.id', '=', itemId),
            where('below.parent_id', '=', itemId),
            where('below.parent_id', 'in', (children) =>
              children
                .selectFrom(liveItems('child'))
                .select('child.id')
                .where('child.parent_id', '=', itemId),
            ),
          ]),
        ),
    )
    .execute();
  return rows.map((row) => row.idea_id);
};

/** The `shipped` line of an idea, unless it has one: whether this wrote it. */
const writeShipped = async (
  transaction: ProjectsTx,
  workspaceId: string,
  ideaId: string,
  itemId: string,
  at: Date,
): Promise<boolean> => {
  const now = await nextLineAt(transaction, ideaId, at);
  const written = await transaction
    .insertInto('idea_events')
    .values({
      id: newId(now),
      workspace_id: workspaceId,
      idea_id: ideaId,
      occurred_at: now,
      kind: 'shipped',
      actor_id: null,
      work_item_id: itemId,
      dedupe_key: `shipped:${ideaId}`,
    })
    .onConflict((conflict) => conflict.column('dedupe_key').doNothing())
    .returning('id')
    .executeTakeFirst();
  return written !== undefined;
};

/** Who made the idea's work (its first link's maker), the one its `idea_shipped` is said by; `null` when they are gone. */
const converterOf = async (transaction: ProjectsTx, ideaId: string): Promise<string | null> => {
  const link = await transaction
    .selectFrom('idea_work_items')
    .select('created_by')
    .where('idea_id', '=', ideaId)
    .orderBy('created_at')
    .orderBy('work_item_id')
    .limit(1)
    .executeTakeFirst();
  return link?.created_by ?? null;
};

export const shipIdeas: FactHandler<typeof PROJECTS_ITEM_STATUS_CHANGED> = async (
  fact,
  transaction,
  _ports,
  seam,
) => {
  const { workspaceId, payload, deliveredAt } = fact;
  // Only a finish ships anything; a reopen takes the stage back by itself.
  if (payload.toState !== 'done') return 'skipped';
  await holdWorkspace(transaction, workspaceId);
  const reached = await ideasReachedBy(transaction, workspaceId, payload.itemId);
  if (reached.length === 0) return 'skipped';
  // Held in the order of their ids, as every writer of two ideas takes them (`lock-order.ts`), and read after the hold.
  const ideas = await transaction
    .selectFrom('ideas')
    .select(['id', 'title', 'author_id', 'status', 'decision'])
    .where('workspace_id', '=', workspaceId)
    .where('id', 'in', reached)
    .orderBy('id')
    .forUpdate()
    .execute();
  const works = await worksOf(
    transaction,
    workspaceId,
    ideas.map((idea) => idea.id),
  );
  for (const idea of ideas) {
    const work = works.get(idea.id);
    if (idea.status !== 'decided' || idea.decision !== 'do' || work === undefined) continue;
    if (!ideaWorkShipped(work.works, work.milestones)) continue;
    if (await writeShipped(transaction, workspaceId, idea.id, payload.itemId, deliveredAt))
      await tellShipped(
        transaction,
        seam,
        workspaceId,
        idea,
        await converterOf(transaction, idea.id),
      );
  }
  return 'done';
};
