/**
 * Deciding on an idea (D-450 §6, §7): Yap, Sonra or Hayır, by an owner or an admin, and "reconsider now" of a Sonra.
 *
 * - **First decision** from new or evaluating (a bug may skip evaluating): a reason on Sonra and Hayır, optional on Yap; a Sonra
 *   carries the workspace's day it returns on (`revisitDay`, two weeks, one month or three months on by the workspace's
 *   calendar). **A change** of a decided idea needs a reason, whatever it changes to, and is written as `decision_changed`
 *   with the decision before and after. Work an idea already became is left as it is: a change never closes it, and the idea's
 *   `works` says what is still open.
 * - **`basedOn` guards a decision made over one the client never saw**: it must be the line of the decision the idea holds
 *   (`decisionLineOf`), or `null` when it holds none. Anything else is `409 IDEA_DECISION_CHANGED` naming the line it holds now. The
 *   same request repeated after its answer was lost (the latest line is the caller's, with this decision and reason) is answered
 *   with what it did, not refused.
 * - **Reconsider now** brings a Sonra back to evaluating before its day, as the day itself would (`idea-return.ts`): its old
 *   reason stays on the line, it is marked returned, and its author is told. The one who brought it back has seen it.
 * - Each of these lines keeps the decision columns before it as `undo_state`, which the toast's Undo puts back (`idea-undo.ts`).
 *
 * The idea is held for update before anything is read of it (`holdIdeaForChange`), so two deciders take turns and the second
 * sees the first's line: one is answered, the other refused.
 */
import { Value } from '@sinclair/typebox/value';
import { Type, type Static } from '@sinclair/typebox';
import {
  messageId as newId,
  revisitDay,
  zoneOfDays,
  type DecideIdeaRequest,
  type IdeaChange,
} from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { NotificationSink, WrittenNotice } from '../../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { dayOf } from '../dates';
import { invalid } from '../item-row';
import type { ProjectsTx } from '../schema';
import { tellDecided, tellReturned } from './idea-notices';
import { decisionLineOf, ideaById } from './idea-read';
import {
  holdIdeaForChange,
  ideaStateConflict,
  isAwaiting,
  nextLineAt,
  type HeldIdea,
} from './idea-row';

const OptionalText = Type.Union([Type.String(), Type.Null()]);

/**
 * The decision columns of an idea as a line's `undo_state` keeps them: what an undo of a decision, a change or a "reconsider
 * now" writes back, whole, so the table's checks hold after it as they held before.
 */
export const DecisionSnapshot = Type.Object(
  {
    status: Type.Union([Type.Literal('new'), Type.Literal('evaluating'), Type.Literal('decided')]),
    decision: Type.Union([
      Type.Literal('do'),
      Type.Literal('later'),
      Type.Literal('no'),
      Type.Null(),
    ]),
    reason: OptionalText,
    decidedBy: OptionalText,
    decidedAt: OptionalText,
    revisitOn: OptionalText,
    returnedAt: OptionalText,
  },
  { additionalProperties: false },
);
export type DecisionSnapshot = Static<typeof DecisionSnapshot>;

/** The decision columns of a held idea, as `undo_state` keeps them. */
const snapshotOf = (idea: HeldIdea): DecisionSnapshot => {
  const snapshot = {
    status: idea.status,
    decision: idea.decision,
    reason: idea.decision_reason,
    decidedBy: idea.decided_by,
    decidedAt: idea.decided_at?.toISOString() ?? null,
    revisitOn: dayOf(idea.revisit_on),
    returnedAt: idea.returned_at?.toISOString() ?? null,
  };
  if (!Value.Check(DecisionSnapshot, snapshot))
    throw new Error(`idea ${idea.id} is ${idea.status}, which no decision line starts from`);
  return snapshot;
};

/** The decision columns of an idea as an update writes them. */
export interface DecisionColumns {
  readonly status: DecisionSnapshot['status'];
  readonly decision: DecisionSnapshot['decision'];
  readonly decision_reason: string | null;
  readonly decided_by: string | null;
  readonly decided_at: string | null;
  readonly revisit_on: string | null;
  readonly returned_at: string | null;
}

/** The columns a snapshot writes back onto its idea. */
export const columnsOf = (snapshot: DecisionSnapshot): DecisionColumns => ({
  status: snapshot.status,
  decision: snapshot.decision,
  decision_reason: snapshot.reason,
  decided_by: snapshot.decidedBy,
  decided_at: snapshot.decidedAt,
  revisit_on: snapshot.revisitOn,
  returned_at: snapshot.returnedAt,
});

/** What a decision is answered with, and the notices to announce once it has committed. */
export interface DecidedIdea {
  readonly change: IdeaChange;
  readonly told: readonly WrittenNotice[];
}

/** The workspace's zone of days, as its settings name it (UTC when they name none the runtime knows). */
const zoneOf = async (transaction: ProjectsTx, workspaceId: string): Promise<string> => {
  const workspace = await transaction
    .selectFrom('workspaces')
    .select('time_zone')
    .where('id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  return zoneOfDays(workspace.time_zone);
};

/** The idea's latest history line: what an undo names, and what tells a repeated request from another's. */
export const latestLineOf = async (
  transaction: ProjectsTx,
  ideaId: string,
): Promise<
  | {
      readonly id: string;
      readonly kind: string;
      readonly actor_id: string | null;
      readonly occurred_at: Date;
      readonly to_value: string | null;
      readonly reason: string | null;
      readonly other_idea_id: string | null;
      readonly undo_state: unknown;
    }
  | undefined
> =>
  await transaction
    .selectFrom('idea_events')
    .select([
      'id',
      'kind',
      'actor_id',
      'occurred_at',
      'to_value',
      'reason',
      'other_idea_id',
      'undo_state',
    ])
    .where('idea_id', '=', ideaId)
    .orderBy('occurred_at', 'desc')
    .orderBy('id', 'desc')
    .limit(1)
    .executeTakeFirst();

/** `basedOn` is not the decision the idea holds: this very request answered before, or a refusal naming the idea as it is. */
const answerStale = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  idea: HeldIdea,
  input: DecideIdeaRequest,
): Promise<IdeaChange> => {
  const line = await decisionLineOf(transaction, idea);
  const latest = await latestLineOf(transaction, idea.id);
  if (
    line !== null &&
    latest?.id === line &&
    latest.actor_id === context.userId &&
    latest.to_value === input.value &&
    latest.reason === (input.reason ?? null) &&
    (input.value !== 'later' ||
      dayOf(idea.revisit_on) ===
        revisitDay(
          latest.occurred_at,
          await zoneOf(transaction, context.workspaceId),
          input.revisitIn,
        ))
  )
    return { idea: await ideaById(transaction, context, idea.id), eventId: line };
  throw new AppError({
    code: 'IDEA_DECISION_CHANGED',
    message: 'This idea’s decision changed since it was read: look at it again before deciding.',
    details: { eventId: line },
  });
};

export const decideIdea = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  ideaId: string,
  input: DecideIdeaRequest,
  inbox: NotificationSink,
): Promise<DecidedIdea> => {
  const idea = await holdIdeaForChange(transaction, context, ideaId);
  if (idea.status === 'merged')
    throw ideaStateConflict('This idea was merged into another: decide on that one instead.');
  if (input.basedOn !== (await decisionLineOf(transaction, idea)))
    return { change: await answerStale(transaction, context, idea, input), told: [] };
  const changing = !isAwaiting(idea);
  if (changing && input.reason === undefined)
    throw invalid('reason', 'A change of a decision says why.');
  const now = await nextLineAt(transaction, idea.id, clock.now());
  const revisitOn =
    input.value === 'later'
      ? revisitDay(now, await zoneOf(transaction, context.workspaceId), input.revisitIn)
      : null;
  await transaction
    .updateTable('ideas')
    .set({
      status: 'decided',
      decision: input.value,
      decision_reason: input.reason ?? null,
      decided_by: context.userId,
      decided_at: now,
      revisit_on: revisitOn,
      updated_at: now,
    })
    .where('id', '=', idea.id)
    .execute();
  const eventId = newId(now);
  await transaction
    .insertInto('idea_events')
    .values({
      id: eventId,
      workspace_id: context.workspaceId,
      idea_id: idea.id,
      occurred_at: now,
      kind: changing ? 'decision_changed' : 'decided',
      actor_id: context.userId,
      from_value: changing ? idea.decision : idea.status,
      to_value: input.value,
      reason: input.reason ?? null,
      undo_state: snapshotOf(idea),
    })
    .execute();
  const told = await tellDecided(transaction, inbox, context, idea, input.value);
  return { change: { idea: await ideaById(transaction, context, idea.id), eventId }, told };
};

/** `POST …/reconsider` — a Sonra back to evaluating now, as its day would bring it, with its old reason on the line. */
export const reconsiderIdea = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  ideaId: string,
  inbox: NotificationSink,
): Promise<DecidedIdea> => {
  const idea = await holdIdeaForChange(transaction, context, ideaId);
  if (idea.status !== 'decided' || idea.decision !== 'later') {
    const latest = await latestLineOf(transaction, idea.id);
    // The same request again, its answer lost: the idea is back, by this person's line.
    if (
      idea.status === 'evaluating' &&
      latest?.kind === 'reconsidered' &&
      latest.actor_id === context.userId
    )
      return {
        change: { idea: await ideaById(transaction, context, idea.id), eventId: latest.id },
        told: [],
      };
    throw ideaStateConflict('Only an idea on Sonra is brought back for a decision.');
  }
  const now = await nextLineAt(transaction, idea.id, clock.now());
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
    .where('id', '=', idea.id)
    .execute();
  const eventId = newId(now);
  await transaction
    .insertInto('idea_events')
    .values({
      id: eventId,
      workspace_id: context.workspaceId,
      idea_id: idea.id,
      occurred_at: now,
      kind: 'reconsidered',
      actor_id: context.userId,
      from_value: 'later',
      to_value: 'evaluating',
      reason: idea.decision_reason,
      undo_state: snapshotOf(idea),
    })
    .execute();
  // The one who brought it back has seen it: the rail does not count it for them.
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
  const told = await tellReturned(transaction, inbox, context, idea);
  return { change: { idea: await ideaById(transaction, context, idea.id), eventId }, told };
};
