/**
 * A person's own marks on an idea (D-450 §2, §9): their vote, their follow, and when they last opened it. One row a person and
 * idea each, put and taken away idempotently: the same mark again changes nothing and answers the same. Any full member marks
 * any idea of the workspace; they are the person's, so they go when the person leaves the workspace or is erased.
 *
 * Each is written under the idea held for key share (`holdIdea`), so the idea is there for the row's key and a delete of it
 * waits for the mark.
 */
import type { Clock } from '../../../platform/clock';
import type { WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsTx } from '../schema';
import { holdIdea } from './idea-row';

/** The tables of a person's on/off marks: one row is the mark, none is its absence. */
const MARK_TABLES = { vote: 'idea_votes', follow: 'idea_followers' } as const;
export type IdeaMark = keyof typeof MARK_TABLES;

/** A vote or a follow put on (`on`) or taken off; either again is a no-op. */
export const setIdeaMark = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  mark: IdeaMark,
  on: boolean,
): Promise<void> => {
  const idea = await holdIdea(transaction, context, ideaId);
  const table = MARK_TABLES[mark];
  if (on) {
    await transaction
      .insertInto(table)
      .values({
        workspace_id: context.workspaceId,
        idea_id: idea.id,
        user_id: context.userId,
        created_at: clock.now(),
      })
      .onConflict((conflict) => conflict.columns(['idea_id', 'user_id']).doNothing())
      .execute();
    return;
  }
  await transaction
    .deleteFrom(table)
    .where('idea_id', '=', idea.id)
    .where('user_id', '=', context.userId)
    .execute();
};

/** The caller opened the idea now: the rail stops counting it until it returns from Sonra after this (D-450 §9). */
export const markIdeaSeen = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
): Promise<void> => {
  const idea = await holdIdea(transaction, context, ideaId);
  const now = clock.now();
  await transaction
    .insertInto('idea_views')
    .values({
      workspace_id: context.workspaceId,
      idea_id: idea.id,
      user_id: context.userId,
      seen_at: now,
    })
    .onConflict((conflict) =>
      conflict.columns(['idea_id', 'user_id']).doUpdateSet({ seen_at: now }),
    )
    .execute();
};
