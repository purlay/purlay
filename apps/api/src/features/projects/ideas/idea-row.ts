/**
 * What every file of Fikirler shares (D-450): the refusals, who may come in, and how an idea is found by its id or its `F-n` key.
 *
 * - **Who.** Ideas are for the workspace's full members: a guest is refused every route of them, reads included, before
 *   anything is read for them (`403 FORBIDDEN`), as the place is never drawn for a guest.
 * - **Found.** An idea of another workspace, none, and an id that is neither a UUID nor a key are one answer, `404
 *   IDEA_NOT_FOUND`: never a 500 for an id the database would refuse, and never a hint that another workspace holds it.
 */
import { Value } from '@sinclair/typebox/value';
import { Uuid, canDecideIdeas, parseIdeaKey, type IdeaEventKind } from '@purlay/types';
import { AppError } from '../../../platform/errors';
import { requireFullMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { notInTrash } from '../live-items';
import type { ProjectsTx } from '../schema';

export const ideaNotFound = (): AppError =>
  new AppError({ code: 'IDEA_NOT_FOUND', message: 'Idea not found.' });

/** The one refusal of an id already taken, whoever holds it and whatever it holds. */
export const ideaIdReused = (): AppError =>
  new AppError({
    code: 'IDEA_ID_REUSED',
    message: 'This id is already taken: send the content again under a new id.',
  });

/** An idea that became work is converted once, and is not deleted from under its work (D-450 §11). */
export const alreadyConverted = (): AppError =>
  new AppError({
    code: 'IDEA_ALREADY_CONVERTED',
    message: 'This idea already became work: open the work it became.',
  });

/** The idea is not where the request asks it to be (merged, not awaiting, not on Sonra): `409`, saying where it is. */
export const ideaStateConflict = (message: string): AppError =>
  new AppError({ code: 'IDEA_STATE_CONFLICT', message });

/** The history lines that write a decision. */
export const DECISION_EVENT_KINDS = [
  'decided',
  'decision_changed',
] as const satisfies readonly IdeaEventKind[];

/**
 * The lines whose undo puts a decision back: a change undone restores the one before it, a "reconsider now" its Sonra. The read of
 * a decision's `eventId` (`idea-read.ts`) and the undo of these lines (`idea-undo.ts`) both follow this one list, so they cannot
 * drift apart.
 */
export const DECISION_RESTORING_KINDS = [
  ...DECISION_EVENT_KINDS,
  'reconsidered',
] as const satisfies readonly IdeaEventKind[];

/** Whether a stored line kind is one an undo puts a decision back from. */
export const isDecisionRestoringKind = (kind: string): boolean =>
  DECISION_RESTORING_KINDS.some((restoring) => restoring === kind);

/** A guest never reaches Fikirler: not its lists, not an idea, not a write (D-450). */
export const requireIdeasMember = (context: Pick<WorkspaceContext, 'guest'>): void => {
  requireFullMembership(context, 'Ideas are open to the workspace’s members, not to guests.');
};

/** Deciding, reconsidering, merging and undoing them are an owner's or an admin's, with no setting (D-450 §2). */
export const requireIdeaDecider = (context: Pick<WorkspaceContext, 'role'>): void => {
  if (!canDecideIdeas(context.role))
    throw new AppError({
      code: 'IDEA_DECIDERS_ONLY',
      message: 'Decisions on ideas are made by the workspace’s owners and admins.',
    });
};

/** What a change of an idea reads of it under its row lock: where it stands, and what a notice says of it. */
export interface HeldIdea {
  readonly id: string;
  readonly title: string;
  readonly status: string;
  readonly decision: string | null;
  readonly decision_reason: string | null;
  readonly decided_by: string | null;
  readonly decided_at: Date | null;
  readonly revisit_on: Date | null;
  readonly returned_at: Date | null;
  readonly merged_into_id: string | null;
  readonly impact: number | null;
  readonly effort: number | null;
  readonly confidence: number | null;
  readonly author_id: string | null;
}

/**
 * The workspace's ideas a change names, held for update until it commits, taken in the order of their ids so that two changes
 * of the same two ideas (a merge and its undo, two merges of a pair) take them in one order and never wait on each other. Each
 * is read after its lock, so what the change checks is what it changes. An id that is no UUID, another workspace's or none is
 * `404 IDEA_NOT_FOUND`.
 */
export const holdIdeasForChange = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ideaIds: readonly string[],
): Promise<ReadonlyMap<string, HeldIdea>> => {
  if (ideaIds.some((ideaId) => !Value.Check(Uuid, ideaId))) throw ideaNotFound();
  const held = new Map<string, HeldIdea>();
  for (const ideaId of [...new Set(ideaIds)].sort()) {
    const idea = await transaction
      .selectFrom('ideas')
      .select([
        'id',
        'title',
        'status',
        'decision',
        'decision_reason',
        'decided_by',
        'decided_at',
        'revisit_on',
        'returned_at',
        'merged_into_id',
        'impact',
        'effort',
        'confidence',
        'author_id',
      ])
      .where('id', '=', ideaId)
      .where('workspace_id', '=', context.workspaceId)
      .forUpdate()
      .executeTakeFirst();
    if (idea === undefined) throw ideaNotFound();
    held.set(ideaId, idea);
  }
  return held;
};

/** One idea a change names, held for update until it commits (`holdIdeasForChange`). */
export const holdIdeaForChange = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ideaId: string,
): Promise<HeldIdea> => {
  const idea = (await holdIdeasForChange(transaction, context, [ideaId])).get(ideaId);
  if (idea === undefined) throw ideaNotFound();
  return idea;
};

/**
 * When a change's line is written: now, or a millisecond after the idea's latest line when that is not before now. A history is
 * read newest first by its time (and its random id only at a tie), and an undo is of the latest line: two changes of one idea
 * in one millisecond, or under a clock that stepped back, must still read in the order they were made. Called under the idea's
 * row lock, so no other change writes a line between this read and the caller's.
 */
export const nextLineAt = async (
  transaction: ProjectsTx,
  ideaId: string,
  now: Date,
): Promise<Date> => {
  const { latest } = await transaction
    .selectFrom('idea_events')
    // No line yet is a null, which the builder's type of `max` does not say.
    .select((eb) => eb.fn.max<Date | null>('occurred_at').as('latest'))
    .where('idea_id', '=', ideaId)
    .executeTakeFirstOrThrow();
  return latest === null || latest < now ? now : new Date(latest.getTime() + 1);
};

/** The later of two instants: a change of two ideas writes both its lines after each idea's latest. */
export const laterOf = (left: Date, right: Date): Date => (left < right ? right : left);

/** Whether the idea became work that is in use: a convert's links to it (`idea_work_items`), what is in the trash left out. */
export const hasWork = async (transaction: ProjectsTx, ideaId: string): Promise<boolean> =>
  (await transaction
    .selectFrom('idea_work_items')
    .select('idea_work_items.work_item_id')
    .where('idea_work_items.idea_id', '=', ideaId)
    .where((where) => notInTrash(where.ref('idea_work_items.work_item_id')))
    .limit(1)
    .executeTakeFirst()) !== undefined;

/** Whether the idea still awaits a decision: new or evaluating, the only ideas that are decided from scratch or merged. */
export const isAwaiting = (idea: Pick<HeldIdea, 'status'>): boolean =>
  idea.status === 'new' || idea.status === 'evaluating';

/** How a path names an idea: by its id, or by its key's number (`F-59` is 59). */
export type IdeaName = { readonly id: string } | { readonly number: number };

/** What a path's id or key names; anything else names no idea (`404`), before the database is asked. */
export const ideaNameOf = (idOrKey: string): IdeaName => {
  const number = parseIdeaKey(idOrKey);
  if (number !== null) return { number };
  if (Value.Check(Uuid, idOrKey)) return { id: idOrKey };
  throw ideaNotFound();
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
