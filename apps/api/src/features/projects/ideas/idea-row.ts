/**
 * What every file of Fikirler shares (D-450): the refusals, who may come in, and how an idea is found by its id or its `F-n` key.
 *
 * - **Who.** Ideas are for the workspace's full members: a guest is refused every route of them, reads included, before
 *   anything is read for them (`403 FORBIDDEN`), as the place is never drawn for a guest.
 * - **Found.** An idea of another workspace, none, and an id that is neither a UUID nor a key are one answer, `404
 *   IDEA_NOT_FOUND`: never a 500 for an id the database would refuse, and never a hint that another workspace holds it.
 */
import { Value } from '@sinclair/typebox/value';
import { Uuid, parseIdeaKey } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { requireFullMembership, type WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsTx } from '../schema';

export const ideaNotFound = (): AppError =>
  new AppError({ code: 'IDEA_NOT_FOUND', message: 'Idea not found.' });

/** The one refusal of an id already taken, whoever holds it and whatever it holds. */
export const ideaIdReused = (): AppError =>
  new AppError({
    code: 'IDEA_ID_REUSED',
    message: 'This id is already taken: send the content again under a new id.',
  });

/** A guest never reaches Fikirler: not its lists, not an idea, not a write (D-450). */
export const requireIdeasMember = (context: Pick<WorkspaceContext, 'guest'>): void => {
  requireFullMembership(context, 'Ideas are open to the workspace’s members, not to guests.');
};

/** How a path names an idea: by its id, or by its key's number (`F-59` is 59). */
export type IdeaName = { readonly id: string } | { readonly number: number };

/** What a path's id or key names; anything else names no idea (`404`), before the database is asked. */
export const ideaNameOf = (idOrKey: string): IdeaName => {
  if (Value.Check(Uuid, idOrKey)) return { id: idOrKey };
  const number = parseIdeaKey(idOrKey);
  if (number === null) throw ideaNotFound();
  return { number };
};

/**
 * The workspace's idea a write names by its id, held for key share until the write commits: a vote, a follow, a mark or a note
 * then names an idea that is still there, and a delete of it waits for them, as the rows' keys would make it wait anyway.
 */
export const holdIdea = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ideaId: string,
): Promise<{ readonly id: string; readonly status: string }> => {
  if (!Value.Check(Uuid, ideaId)) throw ideaNotFound();
  const idea = await transaction
    .selectFrom('ideas')
    .select(['id', 'status'])
    .where('id', '=', ideaId)
    .where('workspace_id', '=', context.workspaceId)
    .forKeyShare()
    .executeTakeFirst();
  if (idea === undefined) throw ideaNotFound();
  return idea;
};
