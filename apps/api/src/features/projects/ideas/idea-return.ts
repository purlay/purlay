/**
 * Sonra's return (D-450 §7): on the day a Sonra was given, in the workspace's time zone, the idea goes back to evaluating, marked
 * returned, with its old reason on a `returned` line that has no actor, and its author is told (`idea_returned`, said by the one
 * who gave the Sonra). The worker
 * `return:later` runs this for each workspace every quarter of an hour, so an idea returns within a quarter of an hour of its
 * day's start.
 *
 * Idempotent: what is returned is no longer a Sonra, so the next pass does not find it, and the line is keyed
 * `returned:<idea>:<day>`, so a line is written once even if two passes raced. The ideas due are read by `idx_ideas_later`
 * (`workspace_id, revisit_on WHERE decision = 'later'`) and held for update, skipping any a decider holds right now (it is
 * returned on the next pass if it is still due), a batch at a time.
 */
import { dayInZone, messageId as newId, zoneOfDays } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import type { WorkspaceSeam } from '../../../platform/ports/module-seams';
import { dayOf } from '../dates';
import type { ProjectsTx } from '../schema';
import { tellReturnedOnTheirDay } from './idea-notices';

/** The most ideas one transaction returns: a day's few in one, a backlog in several, none holding locks for long. */
export const RETURN_BATCH_MAX = 200;

/** Returns the workspace's Sonra ideas whose day has come, at most a batch, and answers how many it returned. */
export const returnLaterIdeas = async (
  transaction: ProjectsTx,
  clock: Clock,
  seam: WorkspaceSeam,
  workspaceId: string,
): Promise<number> => {
  const now = clock.now();
  const workspace = await transaction
    .selectFrom('workspaces')
    .select('time_zone')
    .where('id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  const today = dayInZone(zoneOfDays(workspace.time_zone), now);
  const due = await transaction
    .selectFrom('ideas')
    .select(['id', 'title', 'author_id', 'decided_by', 'decision_reason', 'revisit_on'])
    .where('workspace_id', '=', workspaceId)
    .where('decision', '=', 'later')
    .where((eb) => eb('revisit_on', '<=', eb.cast<Date>(eb.val(today), 'date')))
    .orderBy('revisit_on')
    .orderBy('id')
    .limit(RETURN_BATCH_MAX)
    .forUpdate()
    .skipLocked()
    .execute();
  if (due.length === 0) return 0;
  await transaction
    .updateTable('ideas')
    .set({
      status: 'evaluating',
      decision: null,
      decision_reason: null,
      decided_by: null,
      decided_at: null,
      revisit_on: null,
      returned_at: now,
      updated_at: now,
    })
    .where(
      'id',
      'in',
      due.map((idea) => idea.id),
    )
    .execute();
  await transaction
    .insertInto('idea_events')
    .values(
      due.map((idea) => ({
        id: newId(now),
        workspace_id: workspaceId,
        idea_id: idea.id,
        occurred_at: now,
        kind: 'returned',
        actor_id: null,
        from_value: 'later',
        to_value: 'evaluating',
        reason: idea.decision_reason,
        dedupe_key: `returned:${idea.id}:${dayOf(idea.revisit_on) ?? today}`,
      })),
    )
    .onConflict((conflict) => conflict.column('dedupe_key').doNothing())
    .execute();
  await tellReturnedOnTheirDay(transaction, seam, workspaceId, due);
  return due.length;
};
