/**
 * A note under an idea (D-450 §2): written by any full member, under an id the client made, as an idea is captured. The same id
 * again from the same person on the same idea with the same words is `200` with the note; any other holder of the id is `409
 * IDEA_ID_REUSED`, the same answer whatever holds it.
 *
 * A note is an idea's first look: a new idea is evaluating once somebody writes under it (spec §2), as a score would make it.
 */
import type { AddIdeaNoteRequest, IdeaNote } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import type { WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsTx } from '../schema';
import { NOTE_COLUMNS, toNote } from './idea-read';
import { holdIdea, ideaIdReused } from './idea-row';

/** What a note's write answers: the note, and whether this request wrote it (`201`) or the same request had (`200`). */
export interface WrittenNote {
  readonly note: IdeaNote;
  readonly made: boolean;
}

/** The note this workspace holds under the id, when it is this very request's; another holder is refused. */
const writtenBefore = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  input: AddIdeaNoteRequest,
): Promise<IdeaNote | null> => {
  const stored = await transaction
    .selectFrom('idea_notes')
    .select(NOTE_COLUMNS)
    .where('id', '=', input.id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (stored === undefined) return null;
  if (
    stored.idea_id !== ideaId ||
    stored.author_id !== context.userId ||
    stored.body !== input.body
  )
    throw ideaIdReused();
  return toNote(stored);
};

export const addIdeaNote = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  ideaId: string,
  input: AddIdeaNoteRequest,
): Promise<WrittenNote> => {
  const idea = await holdIdea(transaction, context, ideaId);
  const before = await writtenBefore(transaction, context, idea.id, input);
  if (before !== null) return { note: before, made: false };
  const now = clock.now();
  const row = await transaction
    .insertInto('idea_notes')
    .values({
      id: input.id,
      workspace_id: context.workspaceId,
      idea_id: idea.id,
      author_id: context.userId,
      body: input.body,
      created_at: now,
    })
    // The id held by another workspace's note, or written by the same request a moment ago: read again below.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning(NOTE_COLUMNS)
    .executeTakeFirst();
  if (row === undefined) {
    const raced = await writtenBefore(transaction, context, idea.id, input);
    if (raced === null) throw ideaIdReused();
    return { note: raced, made: false };
  }
  if (idea.status === 'new')
    await transaction
      .updateTable('ideas')
      .set({ status: 'evaluating', updated_at: now })
      .where('id', '=', idea.id)
      .where('status', '=', 'new')
      .execute();
  return { note: toNote(row), made: true };
};
