/**
 * An idea's one shared score (D-450 §4): Impact, Effort and Confidence, each on three steps, set together by any full member. A
 * new idea is evaluating once it is scored (spec §2), as a note makes it. Each change is a history line (`scored`, the three
 * steps before and after as `impact/effort/confidence`); the same score again changes nothing and writes no line, so a repeated
 * request answers the same. A merged idea is not scored: its votes and its people went to the idea it was merged into.
 *
 * The idea is held for update (`holdIdeaForChange`), so two scores take turns and the line's "before" is the score each replaced.
 */
import type { Idea, ScoreIdeaRequest } from '@purlay/types';
import { messageId as newId } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import type { WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsTx } from '../schema';
import { ideaById } from './idea-read';
import { holdIdeaForChange, ideaStateConflict, nextLineAt, type HeldIdea } from './idea-row';

/** A score as a history line holds it: `impact/effort/confidence`, or `null` for none. */
const scoreLine = (score: Pick<HeldIdea, 'impact' | 'effort' | 'confidence'>): string | null =>
  score.impact === null || score.effort === null || score.confidence === null
    ? null
    : `${String(score.impact)}/${String(score.effort)}/${String(score.confidence)}`;

export const scoreIdea = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  input: ScoreIdeaRequest,
): Promise<Idea> => {
  const idea = await holdIdeaForChange(transaction, context, ideaId);
  if (idea.status === 'merged')
    throw ideaStateConflict('This idea was merged into another: score that one instead.');
  const before = scoreLine(idea);
  const after = scoreLine(input);
  if (before === after) return await ideaById(transaction, context, idea.id);
  const now = await nextLineAt(transaction, idea.id, clock.now());
  await transaction
    .updateTable('ideas')
    .set({
      impact: input.impact,
      effort: input.effort,
      confidence: input.confidence,
      scored_by: context.userId,
      scored_at: now,
      status: idea.status === 'new' ? 'evaluating' : idea.status,
      updated_at: now,
    })
    .where('id', '=', idea.id)
    .execute();
  await transaction
    .insertInto('idea_events')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      idea_id: idea.id,
      occurred_at: now,
      kind: 'scored',
      actor_id: context.userId,
      from_value: before,
      to_value: after,
    })
    .execute();
  return await ideaById(transaction, context, idea.id);
};
