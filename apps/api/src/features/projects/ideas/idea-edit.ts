/**
 * An idea edited or deleted (D-450 §2, §3; plan PR 3's permission matrix), by a full member:
 *
 * - **Who.** An owner or an admin edits and deletes any idea of the workspace; its author edits it while it is new, and deletes it
 *   while it is new and nobody else has voted for it or followed it (a capture's own Undo, which a message's capture offers). Anyone
 *   else is `403 IDEA_DECIDERS_ONLY`.
 * - **What.** An edit changes the title, the note and what the idea is (an idea, or a bug with its fields); a bug made an idea
 *   loses a bug's fields, and `detail` given is the whole of them, as at capture. One that changes nothing writes nothing; one that
 *   does writes an `edited` line. A merged idea is neither edited nor deleted: it lives on as the history of the idea it went into
 *   (`409 IDEA_STATE_CONFLICT`), nor is an idea others were merged into deleted.
 * - **A delete is for real** and takes the idea's votes, follows, notes and history with it; its `F-n` is never given again. An
 *   idea that became work is not deleted (`409 IDEA_ALREADY_CONVERTED`): the work keeps its idea, and a delete never closes work.
 *
 * The idea is held for update before anything is read of it (`holdIdeaForChange`), so an edit, a delete, a vote's key share and a
 * decision take turns on it.
 */
import {
  canDecideIdeas,
  messageId as newId,
  type Idea,
  type UpdateIdeaRequest,
} from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { WorkspaceContext } from '../../../platform/tenancy';
import type { ProjectsTx } from '../schema';
import { ideaById } from './idea-read';
import {
  alreadyConverted,
  hasWork,
  holdIdeaForChange,
  ideaStateConflict,
  nextLineAt,
  type HeldIdea,
} from './idea-row';

/** Whoever may edit or delete this idea: a decider, or its author while it is new. */
const requireEditor = (
  context: Pick<WorkspaceContext, 'role' | 'userId'>,
  idea: HeldIdea,
  refusal: string,
): void => {
  if (canDecideIdeas(context.role)) return;
  if (idea.author_id === context.userId && idea.status === 'new') return;
  throw new AppError({ code: 'IDEA_DECIDERS_ONLY', message: refusal });
};

const requireNotMerged = (idea: HeldIdea): void => {
  if (idea.status === 'merged')
    throw ideaStateConflict(
      'This idea was merged into another and lives on in its history: change that one instead.',
    );
};

/** What an edit changes of an idea, as the row keeps it. */
interface EditableContent {
  readonly title: string;
  readonly note: string | null;
  readonly kind: 'idea' | 'bug';
  readonly severity: string | null;
  readonly environment: string | null;
  readonly steps: string[] | null;
  readonly expected: string | null;
  readonly actual: string | null;
}

const contentOf = async (transaction: ProjectsTx, ideaId: string): Promise<EditableContent> => {
  const row = await transaction
    .selectFrom('ideas')
    .select(['title', 'note', 'kind', 'severity', 'environment', 'steps', 'expected', 'actual'])
    .where('id', '=', ideaId)
    .executeTakeFirstOrThrow();
  return { ...row, kind: row.kind === 'bug' ? 'bug' : 'idea' };
};

/** The content after the edit: each field given replaces its own, a one-line field trimmed as a capture keeps it. */
const editedContent = (before: EditableContent, input: UpdateIdeaRequest): EditableContent => {
  const { detail } = input;
  const bug = detail?.kind === 'bug' ? detail : null;
  return {
    title: input.title?.trim() ?? before.title,
    note: input.note === undefined ? before.note : input.note,
    ...(detail === undefined
      ? {
          kind: before.kind,
          severity: before.severity,
          environment: before.environment,
          steps: before.steps,
          expected: before.expected,
          actual: before.actual,
        }
      : {
          kind: detail.kind,
          severity: bug?.severity ?? null,
          environment: bug?.environment?.trim() ?? null,
          steps: bug?.steps?.map((step) => step.trim()) ?? null,
          expected: bug?.expected ?? null,
          actual: bug?.actual ?? null,
        }),
  };
};

const sameSteps = (left: readonly string[] | null, right: readonly string[] | null): boolean =>
  left === null || right === null
    ? left === right
    : left.length === right.length && left.every((step, at) => step === right[at]);

const sameContent = (left: EditableContent, right: EditableContent): boolean =>
  left.title === right.title &&
  left.note === right.note &&
  left.kind === right.kind &&
  left.severity === right.severity &&
  left.environment === right.environment &&
  sameSteps(left.steps, right.steps) &&
  left.expected === right.expected &&
  left.actual === right.actual;

/** `PATCH …/ideas/:ideaId` — `200` with the idea as it is after the edit. */
export const editIdea = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  ideaId: string,
  input: UpdateIdeaRequest,
): Promise<Idea> => {
  const idea = await holdIdeaForChange(transaction, context, ideaId);
  requireEditor(
    context,
    idea,
    'Once an idea is being evaluated, its owners and admins edit it, not its author.',
  );
  requireNotMerged(idea);
  const before = await contentOf(transaction, idea.id);
  const after = editedContent(before, input);
  if (sameContent(before, after)) return await ideaById(transaction, context, idea.id);
  const now = await nextLineAt(transaction, idea.id, clock.now());
  await transaction
    .updateTable('ideas')
    .set({ ...after, updated_at: now })
    .where('id', '=', idea.id)
    .execute();
  await transaction
    .insertInto('idea_events')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      idea_id: idea.id,
      occurred_at: now,
      kind: 'edited',
      actor_id: context.userId,
    })
    .execute();
  return await ideaById(transaction, context, idea.id);
};

/** Whether anybody but its author has voted for the idea or followed it. */
const markedByOthers = async (
  transaction: ProjectsTx,
  idea: Pick<HeldIdea, 'id' | 'author_id'>,
): Promise<boolean> => {
  const marked = await transaction
    .selectFrom('idea_votes')
    .select('user_id')
    .where('idea_id', '=', idea.id)
    .where('user_id', 'is distinct from', idea.author_id)
    .union(
      transaction
        .selectFrom('idea_followers')
        .select('user_id')
        .where('idea_id', '=', idea.id)
        .where('user_id', 'is distinct from', idea.author_id),
    )
    .limit(1)
    .executeTakeFirst();
  return marked !== undefined;
};

/** Whether other ideas were merged into this one: the key from them refuses its delete. */
const mergedInto = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  ideaId: string,
): Promise<boolean> =>
  (await transaction
    .selectFrom('ideas')
    .select('id')
    .where('workspace_id', '=', context.workspaceId)
    .where('merged_into_id', '=', ideaId)
    .limit(1)
    .executeTakeFirst()) !== undefined;

/** `DELETE …/ideas/:ideaId` — `204`; the idea and what hangs off it go, its number is not given again. */
export const deleteIdea = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  ideaId: string,
): Promise<void> => {
  const idea = await holdIdeaForChange(transaction, context, ideaId);
  const refusal = 'Once an idea is evaluated or others mark it, its owners and admins delete it.';
  requireEditor(context, idea, refusal);
  requireNotMerged(idea);
  if (await hasWork(transaction, idea.id)) throw alreadyConverted();
  if (await mergedInto(transaction, context, idea.id))
    throw ideaStateConflict(
      'Other ideas were merged into this one: it holds their history and is not deleted.',
    );
  if (!canDecideIdeas(context.role) && (await markedByOthers(transaction, idea)))
    throw new AppError({ code: 'IDEA_DECIDERS_ONLY', message: refusal });
  await transaction
    .deleteFrom('ideas')
    .where('id', '=', idea.id)
    .where('workspace_id', '=', context.workspaceId)
    .execute();
};
