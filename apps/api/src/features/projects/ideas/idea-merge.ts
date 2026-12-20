/**
 * Merging an idea into another (D-450 §10): by an owner or an admin, of an idea still awaiting a decision (new or evaluating) into
 * another idea of the workspace that is not itself merged, and never an idea that became work (back from a Sonra over it,
 * `409 IDEA_ALREADY_CONVERTED`), so work always ships the idea it came from. The merged idea's voters and followers become the
 * kept idea's too (each person once), its notes stay where they were written, it is marked merged into the kept one, and both
 * histories say so:
 * `merged_into` on the merged idea, `merged_from` on the kept one. The kept idea's line keeps exactly which votes and follows the
 * merge added, so the toast's Undo (`idea-undo.ts`) takes those away and no other: a vote the kept idea had before stays.
 *
 * Both ideas are held for update in the order of their ids (`holdIdeasForChange`), as an undo of the merge holds them, so the
 * two never wait on each other, and a merge of A into B and one of B into A at once leave one merged and refuse the other. The
 * same merge sent again after its answer was lost finds it made and is answered with it.
 */
import { Type, type Static } from '@sinclair/typebox';
import { messageId as newId, type IdeaChange, type MergeIdeaRequest } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { invalid } from '../item-row';
import type { ProjectsTx } from '../schema';
import { ideaById } from './idea-read';
import {
  alreadyConverted,
  hasWork,
  holdIdeasForChange,
  ideaNotFound,
  ideaStateConflict,
  isAwaiting,
  laterOf,
  nextLineAt,
} from './idea-row';

/** What a `merged_from` line keeps for its undo: the merged idea's status before, and the votes and follows the merge added. */
export const MergeSnapshot = Type.Object(
  {
    status: Type.Union([Type.Literal('new'), Type.Literal('evaluating')]),
    votes: Type.Array(Type.String()),
    followers: Type.Array(Type.String()),
  },
  { additionalProperties: false },
);
export type MergeSnapshot = Static<typeof MergeSnapshot>;

/** A person's marks the merged idea's people bring to the kept idea: each table's rows copied, a person the kept idea has kept. */
type MarkTable = 'idea_votes' | 'idea_followers';

/** Copies the merged idea's rows of `table` to the kept idea, and answers who was added (not who was there already). */
const uniteMarks = async (
  transaction: ProjectsTx,
  table: MarkTable,
  workspaceId: string,
  fromId: string,
  intoId: string,
  now: Date,
): Promise<string[]> =>
  (
    await transaction
      .insertInto(table)
      .columns(['workspace_id', 'idea_id', 'user_id', 'created_at'])
      .expression((eb) =>
        eb
          .selectFrom(table)
          .select((inner) => [
            inner.val(workspaceId).as('workspace_id'),
            inner.val(intoId).as('idea_id'),
            'user_id',
            inner.val(now).as('created_at'),
          ])
          .where('idea_id', '=', fromId),
      )
      .onConflict((conflict) => conflict.columns(['idea_id', 'user_id']).doNothing())
      .returning('user_id')
      .execute()
  )
    .map((row) => row.user_id)
    .sort();

/** The `merged_from` line on the kept idea that merged this one into it last: what a repeated request is answered with. */
const mergeLineOf = async (
  transaction: ProjectsTx,
  keptId: string,
  mergedId: string,
): Promise<string> => {
  const line = await transaction
    .selectFrom('idea_events')
    .select('id')
    .where('idea_id', '=', keptId)
    .where('kind', '=', 'merged_from')
    .where('other_idea_id', '=', mergedId)
    .orderBy('occurred_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();
  if (line === undefined) throw new Error(`idea ${mergedId} is merged into ${keptId} with no line`);
  return line.id;
};

export const mergeIdea = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  input: MergeIdeaRequest,
): Promise<IdeaChange> => {
  if (input.into === ideaId) throw invalid('into', 'An idea is merged into another, not itself.');
  const held = await holdIdeasForChange(transaction, context, [ideaId, input.into]);
  const merged = held.get(ideaId);
  const kept = held.get(input.into);
  if (merged === undefined || kept === undefined) throw ideaNotFound();
  if (merged.status === 'merged' && merged.merged_into_id === kept.id)
    return {
      idea: await ideaById(transaction, context, kept.id),
      eventId: await mergeLineOf(transaction, kept.id, merged.id),
    };
  if (!isAwaiting(merged))
    throw ideaStateConflict('Only an idea still awaiting a decision is merged into another.');
  if (kept.status === 'merged')
    throw ideaStateConflict('That idea was merged into another: merge into that one instead.');
  // An idea back from a Sonra over the work it became keeps that work: merged away, the work would ship no idea.
  if (await hasWork(transaction, merged.id)) throw alreadyConverted();
  const now = laterOf(
    await nextLineAt(transaction, merged.id, clock.now()),
    await nextLineAt(transaction, kept.id, clock.now()),
  );
  const snapshot: MergeSnapshot = {
    status: merged.status as MergeSnapshot['status'],
    votes: await uniteMarks(
      transaction,
      'idea_votes',
      context.workspaceId,
      merged.id,
      kept.id,
      now,
    ),
    followers: await uniteMarks(
      transaction,
      'idea_followers',
      context.workspaceId,
      merged.id,
      kept.id,
      now,
    ),
  };
  await transaction
    .updateTable('ideas')
    .set({ status: 'merged', merged_into_id: kept.id, updated_at: now })
    .where('id', '=', merged.id)
    .execute();
  await transaction
    .updateTable('ideas')
    .set({ updated_at: now })
    .where('id', '=', kept.id)
    .execute();
  const eventId = newId(now);
  await transaction
    .insertInto('idea_events')
    .values([
      {
        id: newId(now),
        workspace_id: context.workspaceId,
        idea_id: merged.id,
        occurred_at: now,
        kind: 'merged_into',
        actor_id: context.userId,
        from_value: merged.status,
        to_value: 'merged',
        other_idea_id: kept.id,
      },
      {
        id: eventId,
        workspace_id: context.workspaceId,
        idea_id: kept.id,
        occurred_at: now,
        kind: 'merged_from',
        actor_id: context.userId,
        other_idea_id: merged.id,
        undo_state: snapshot,
      },
    ])
    .execute();
  return { idea: await ideaById(transaction, context, kept.id), eventId };
};
