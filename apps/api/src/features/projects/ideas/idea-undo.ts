/**
 * The toast's Undo (D-450 §6, §10): a decision, a change of one, a "reconsider now" or a merge taken back by the owner or admin
 * who made it, shortly after. The server holds every rule, so a stale or a forged request changes nothing:
 *
 * - the line named is the idea's **latest** (anything written after it, a score or another decision, ends the undo), it is
 *   **the caller's own**, it is **one an undo belongs to** (it keeps an `undo_state`), and it is at most `IDEA_UNDO_WINDOW_MS`
 *   old **by the server's clock**; anything else is `409 IDEA_UNDO_UNAVAILABLE` and nothing is written;
 * - a decision line's undo writes back the decision columns it kept: a first decision goes back to new or evaluating, a change to
 *   the decision before it, a "reconsider now" to its Sonra;
 * - a merge is undone on the idea kept, by its `merged_from` line, and only while the merged idea's latest line is still that
 *   merge: the votes and follows the merge added go (no other), and the merged idea is back where it was;
 * - the undo is a line of its own, `undone`, naming what it undid (`from`), and keyed `undone:<line>` so that the same undo sent
 *   again after its answer was lost finds it made and is answered with the idea, not refused.
 *
 * Both ideas of a merge are held in the order of their ids, as the merge held them: the line is read first to learn the partner,
 * then read again under the locks, so what is checked is what is undone.
 */
import { Value } from '@sinclair/typebox/value';
import {
  IDEA_UNDO_WINDOW_MS,
  messageId as newId,
  type Idea,
  type UndoIdeaRequest,
} from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsTx } from '../schema';
import { DecisionSnapshot, columnsOf, latestLineOf } from './idea-decisions';
import { MergeSnapshot } from './idea-merge';
import { ideaById } from './idea-read';
import { holdIdeasForChange, ideaNotFound, laterOf, nextLineAt } from './idea-row';

const unavailable = (message: string): AppError =>
  new AppError({ code: 'IDEA_UNDO_UNAVAILABLE', message });

/** The lines an undo puts back the decision columns of. */
const DECISION_LINES: ReadonlySet<string> = new Set([
  'decided',
  'decision_changed',
  'reconsidered',
]);

/** The key of an undo's line: one undo of a line, whoever asks and however often. */
const undoKeyOf = (eventId: string): string => `undone:${eventId}`;

/** The line named, of this idea in this workspace, read before any lock to learn whether it is a merge and of which idea. */
const lineNamed = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ideaId: string,
  eventId: string,
): Promise<{ readonly kind: string; readonly other_idea_id: string | null } | undefined> =>
  await transaction
    .selectFrom('idea_events')
    .select(['kind', 'other_idea_id'])
    .where('id', '=', eventId)
    .where('idea_id', '=', ideaId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();

/** This person's undo of the line, made already: a request repeated after its answer was lost. */
const undoneBefore = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  eventId: string,
): Promise<boolean> => {
  const undo = await transaction
    .selectFrom('idea_events')
    .select('actor_id')
    .where('dedupe_key', '=', undoKeyOf(eventId))
    .where('idea_id', '=', ideaId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  return undo?.actor_id === context.userId;
};

export const undoIdeaLine = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  input: UndoIdeaRequest,
): Promise<Idea> => {
  const named = await lineNamed(transaction, context, ideaId, input.eventId);
  const partner = named?.kind === 'merged_from' ? named.other_idea_id : null;
  const held = await holdIdeasForChange(
    transaction,
    context,
    partner === null ? [ideaId] : [ideaId, partner],
  );
  const idea = held.get(ideaId);
  if (idea === undefined) throw ideaNotFound();
  if (await undoneBefore(transaction, context, idea.id, input.eventId))
    return await ideaById(transaction, context, idea.id);
  const line = await latestLineOf(transaction, idea.id);
  if (named === undefined || line?.id !== input.eventId)
    throw unavailable('Only the idea’s latest change can be undone: change the decision instead.');
  if (line.actor_id !== context.userId) throw unavailable('A change is undone by whoever made it.');
  if (clock.now().getTime() - line.occurred_at.getTime() > IDEA_UNDO_WINDOW_MS)
    throw unavailable('The moment to undo this has passed: change the decision instead.');
  const now = laterOf(
    await nextLineAt(transaction, idea.id, clock.now()),
    partner === null ? clock.now() : await nextLineAt(transaction, partner, clock.now()),
  );
  if (DECISION_LINES.has(line.kind) && Value.Check(DecisionSnapshot, line.undo_state)) {
    await transaction
      .updateTable('ideas')
      .set({ ...columnsOf(line.undo_state), updated_at: now })
      .where('id', '=', idea.id)
      .execute();
  } else if (line.kind === 'merged_from' && Value.Check(MergeSnapshot, line.undo_state)) {
    await undoMerge(transaction, context, idea.id, line.other_idea_id, line.undo_state, now);
  } else {
    throw unavailable('This change has no undo.');
  }
  await transaction
    .insertInto('idea_events')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      idea_id: idea.id,
      occurred_at: now,
      kind: 'undone',
      actor_id: context.userId,
      from_value: line.kind,
      to_value: null,
      other_idea_id: line.other_idea_id,
      dedupe_key: undoKeyOf(line.id),
    })
    .execute();
  return await ideaById(transaction, context, idea.id);
};

/**
 * The merge of `mergedId` into `keptId` taken back, both held: only while the merged idea is still merged into the kept one and
 * the merge is its latest line. The votes and follows it added go from the kept idea; the merged idea is back as it was, and its
 * history says the merge was undone.
 */
const undoMerge = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  keptId: string,
  mergedId: string | null,
  snapshot: MergeSnapshot,
  now: Date,
): Promise<void> => {
  if (mergedId === null) throw unavailable('This change has no undo.');
  const mergedLine = await latestLineOf(transaction, mergedId);
  if (mergedLine?.kind !== 'merged_into' || mergedLine.other_idea_id !== keptId)
    throw unavailable('The merged idea changed since: the merge can no longer be undone.');
  for (const [table, people] of [
    ['idea_votes', snapshot.votes],
    ['idea_followers', snapshot.followers],
  ] as const)
    if (people.length > 0)
      await transaction
        .deleteFrom(table)
        .where('idea_id', '=', keptId)
        .where('user_id', 'in', people)
        .execute();
  await transaction
    .updateTable('ideas')
    .set({ status: snapshot.status, merged_into_id: null, updated_at: now })
    .where('id', '=', mergedId)
    .where('merged_into_id', '=', keptId)
    .execute();
  // The kept idea changed back as the merge changed it: its votes and follows.
  await transaction
    .updateTable('ideas')
    .set({ updated_at: now })
    .where('id', '=', keptId)
    .execute();
  await transaction
    .insertInto('idea_events')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      idea_id: mergedId,
      occurred_at: now,
      kind: 'undone',
      actor_id: context.userId,
      from_value: 'merged_into',
      other_idea_id: keptId,
    })
    .execute();
};
