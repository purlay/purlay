/**
 * An idea captured (D-450 §3, §12): by any full member, from the web or a phone, under an id the client made (UUIDv7), with the
 * workspace's next `F-n`, new, and its first history line.
 *
 * - **Idempotent by the id.** The same id again from the same person in the same workspace with the same content is `200` with
 *   the idea as it is now; any other holder of the id — other content, another person, another workspace — is one refusal,
 *   `409 IDEA_ID_REUSED`, which says nothing of what holds it. Another workspace's row is never read: the insert meets it on the
 *   key, and the refusal rolls the capture back, number included.
 * - **At most `IDEAS_PER_WORKSPACE_MAX` ideas** a workspace: the capture after the last is `409 IDEAS_LIMIT`, counted under the
 *   counter's row, after a repeat is answered.
 * - **Content compared as kept**: a name's edges are trimmed before it is stored, so a faithful repeat compares trimmed too.
 * - **From a chat message** (`source: 'chat'`) is never taken from a client here (`400` on `source`): whether the caller may read
 *   the message is chat's to say, so no message id is stored unasked. Chat asks through the port projects provides
 *   (`captureIdeaFromMessage`, `projects.ideas`, D-460), once it has found the message readable.
 * - **One message, one idea.** A capture from a message that already became an idea answers that idea (`200`), whoever made it,
 *   looked up under the counter's row, so two captures of one message make one idea and never spend a number. The id is answered
 *   first, as any capture's: an id another person's idea holds is `409` still.
 */
import type { CaptureIdeaRequest, Idea } from '@purlay/types';
import { IDEAS_PER_WORKSPACE_MAX, messageId as newId } from '@purlay/types';
import type { Clock } from '../../../platform/clock';
import { AppError } from '../../../platform/errors';
import type { WorkspaceContext } from '../../../platform/tenancy';
import { invalid } from '../item-row';
import type { ProjectsTx } from '../schema';
import { holdIdeaCounter, recordIdeaNumber } from './idea-number';
import { ideaById } from './idea-read';
import { ideaIdReused } from './idea-row';

/** What a capture stores of its content, each field as kept: the form an earlier capture of the same id is compared in. */
interface CapturedContent {
  readonly title: string;
  readonly note: string | null;
  readonly kind: 'idea' | 'bug';
  readonly severity: string | null;
  readonly environment: string | null;
  readonly steps: string[] | null;
  readonly expected: string | null;
  readonly actual: string | null;
  readonly source: string;
  readonly source_message_id: string | null;
}

/** The content as it is kept: one-line fields (`name` format) without the spaces at their edges, the rest as sent. */
const contentOf = (
  input: Extract<CaptureIdeaRequest, { source: 'web' | 'phone' }>,
): CapturedContent => {
  const { detail } = input;
  const bug = detail.kind === 'bug' ? detail : null;
  return {
    title: input.title.trim(),
    note: input.note ?? null,
    kind: detail.kind,
    severity: bug?.severity ?? null,
    environment: bug?.environment?.trim() ?? null,
    steps: bug?.steps?.map((step) => step.trim()) ?? null,
    expected: bug?.expected ?? null,
    actual: bug?.actual ?? null,
    source: input.source,
    source_message_id: null,
  };
};

const sameSteps = (left: readonly string[] | null, right: readonly string[] | null): boolean =>
  left === null || right === null
    ? left === right
    : left.length === right.length && left.every((step, at) => step === right[at]);

const sameContent = (stored: CapturedContent, sent: CapturedContent): boolean =>
  stored.title === sent.title &&
  stored.note === sent.note &&
  stored.kind === sent.kind &&
  stored.severity === sent.severity &&
  stored.environment === sent.environment &&
  sameSteps(stored.steps, sent.steps) &&
  stored.expected === sent.expected &&
  stored.actual === sent.actual &&
  stored.source === sent.source &&
  stored.source_message_id === sent.source_message_id;

/**
 * Whether this workspace already holds the id: by this person with this content (a repeat, `true`), or by anything else (a
 * refusal). `false` when the workspace does not hold it; another workspace's row is not read.
 */
const capturedBefore = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  id: string,
  content: CapturedContent,
): Promise<boolean> => {
  const stored = await transaction
    .selectFrom('ideas')
    .select([
      'author_id',
      'title',
      'note',
      'kind',
      'severity',
      'environment',
      'steps',
      'expected',
      'actual',
      'source',
      'source_message_id',
    ])
    .where('id', '=', id)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (stored === undefined) return false;
  if (stored.author_id !== context.userId || !sameContent(stored as CapturedContent, content))
    throw ideaIdReused();
  return true;
};

/** What a capture answers: the idea, and whether this request made it (`201`) or found it made by the same request (`200`). */
export interface CapturedIdea {
  readonly idea: Idea;
  readonly made: boolean;
}

/**
 * Whether the workspace may hold one more idea, counted under the counter's row that `captureIdea` holds: only a capture adds an
 * idea, so two captures at the limit take turns there and cannot both be the last. A capture repeated after its answer was lost
 * is answered before this, so it is never refused for room.
 */
const requireRoomForIdea = async (transaction: ProjectsTx, workspaceId: string): Promise<void> => {
  const held = await transaction
    .selectFrom('ideas')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('workspace_id', '=', workspaceId)
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= IDEAS_PER_WORKSPACE_MAX)
    throw new AppError({
      code: 'IDEAS_LIMIT',
      message: `A workspace holds at most ${String(IDEAS_PER_WORKSPACE_MAX)} ideas; delete some first.`,
    });
};

/** The idea a message already became in the workspace, if any: the unique index allows one. */
const ideaOfMessageId = async (
  transaction: ProjectsTx,
  workspaceId: string,
  messageId: string,
): Promise<string | undefined> =>
  (
    await transaction
      .selectFrom('ideas')
      .select('id')
      .where('workspace_id', '=', workspaceId)
      .where('source_message_id', '=', messageId)
      .executeTakeFirst()
  )?.id;

export const captureIdea = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  input: CaptureIdeaRequest,
): Promise<CapturedIdea> => {
  if (input.source === 'chat')
    throw invalid(
      'source',
      'An idea from a chat message is captured from the message itself (POST /api/messages/:messageId/idea).',
    );
  return await capture(transaction, clock, context, input.id, contentOf(input));
};

/**
 * A chat message the caller may read, as an idea (D-460): what the port `projects.ideas` runs, once chat has checked the message.
 * Its title as the client chose it, no note, an idea and not a bug.
 */
export const captureIdeaFromMessage = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  input: { readonly id: string; readonly title: string; readonly messageId: string },
): Promise<CapturedIdea> =>
  await capture(transaction, clock, context, input.id, {
    title: input.title.trim(),
    note: null,
    kind: 'idea',
    severity: null,
    environment: null,
    steps: null,
    expected: null,
    actual: null,
    source: 'chat',
    source_message_id: input.messageId,
  });

const capture = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  id: string,
  content: CapturedContent,
): Promise<CapturedIdea> => {
  const last = await holdIdeaCounter(transaction, context.workspaceId);
  if (await capturedBefore(transaction, context, id, content))
    return { idea: await ideaById(transaction, context, id), made: false };
  // Under the counter's row, as every capture of the workspace is: a second capture of the message waits here and finds the first.
  if (content.source_message_id !== null) {
    const became = await ideaOfMessageId(
      transaction,
      context.workspaceId,
      content.source_message_id,
    );
    if (became !== undefined)
      return { idea: await ideaById(transaction, context, became), made: false };
  }
  await requireRoomForIdea(transaction, context.workspaceId);
  const number = last + 1;
  const now = clock.now();
  const made = await transaction
    .insertInto('ideas')
    .values({
      id,
      workspace_id: context.workspaceId,
      number,
      ...content,
      author_id: context.userId,
      created_at: now,
      updated_at: now,
    })
    // The id held by another workspace's idea: refused below, and the transaction with it.
    .onConflict((conflict) => conflict.column('id').doNothing())
    .returning('id')
    .executeTakeFirst();
  if (made === undefined) throw ideaIdReused();
  await recordIdeaNumber(transaction, context.workspaceId, number);
  // Whoever captures an idea follows it (spec: "yazan otomatik izler"); they may stop as anyone may.
  await transaction
    .insertInto('idea_followers')
    .values({
      workspace_id: context.workspaceId,
      idea_id: id,
      user_id: context.userId,
      created_at: now,
    })
    .execute();
  await transaction
    .insertInto('idea_events')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      idea_id: id,
      occurred_at: now,
      kind: 'captured',
      actor_id: context.userId,
    })
    .execute();
  return { idea: await ideaById(transaction, context, id), made: true };
};
