/**
 * An item's comments (D-366, design §6.16): plain text a member writes on an item, read oldest first. A mention is `<@` and a
 * member's id and `>`; each must name a member the item reaches (else `400` on `body`), at most `MENTIONS_PER_COMMENT_MAX`,
 * and is told once (`work_item_mentioned`) and made to follow. Whoever comments follows; every other follower who may be told
 * is told of the comment (`work_item_commented`), the actor never. A comment is edited by its author only, and deleted by its
 * author or whoever holds `projects.delete-any`, which the trail records. A finishing reason (`override_reason`, design §6.12)
 * is neither edited nor deleted on its own and is not counted against `COMMENTS_PER_ITEM_MAX`.
 *
 * A write holds the item's row for no key update first (`lockItemForFollowers`), then writes the rows that hang off it, in the
 * lock order (`lock-order.ts`); the count of comments is taken under it, so two comments at the bound cannot both be the last.
 */
import { commentReferences, replaceReferences, requireReferable } from './references';
import { Value } from '@sinclair/typebox/value';
import {
  COMMENTS_PER_ITEM_MAX,
  MENTIONS_PER_COMMENT_MAX,
  Uuid,
  messageId as newId,
  type WorkItemComment,
  type WorkItemCommentPage,
  type WorkItemCommentQuery,
} from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import type { Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { PermissionTable } from '../../platform/module-kit/permissions';
import { limitOf } from '../../platform/pagination';
import type { NotificationSink, WrittenNotice } from '../../platform/ports/notification-sink';
import type { WorkspaceContext } from '../../platform/tenancy';
import {
  followAutomatically,
  followersToTell,
  lockItemForFollowers,
  whoReachTheItem,
} from './followers';
import { invalid, itemNotFound, requireItemId, requireWriter } from './item-row';
import { liveItems } from './live-items';
import type { ProjectsTx } from './schema';
import { PROJECTS_DELETE_ANY } from './work-items';

const COMMENT_COLUMNS = [
  'id',
  'item_id',
  'kind',
  'author_id',
  'body',
  'created_at',
  'edited_at',
] as const;

interface CommentRow {
  readonly id: string;
  readonly item_id: string;
  readonly kind: WorkItemComment['kind'];
  readonly author_id: string | null;
  readonly body: string;
  readonly created_at: Date;
  readonly edited_at: Date | null;
}

const toComment = (row: CommentRow): WorkItemComment => ({
  id: row.id,
  itemId: row.item_id,
  kind: row.kind,
  authorId: row.author_id,
  body: row.body,
  createdAt: row.created_at.toISOString(),
  editedAt: row.edited_at?.toISOString() ?? null,
});

const commentNotFound = (): AppError =>
  new AppError({ code: 'COMMENT_NOT_FOUND', message: 'Comment not found.' });

const forbidden = (message: string): AppError => new AppError({ code: 'FORBIDDEN', message });

const MENTION = /<@([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})>/g;

/** The people a comment mentions, each once, in the order first mentioned. */
const mentionsIn = (body: string): readonly string[] => [
  ...new Set([...body.matchAll(MENTION)].map((match) => match[1] ?? '')),
];

/** What a comment's write tells the build to announce after its commit, and the comment. */
export interface CommentWrite {
  readonly comment: WorkItemComment;
  readonly told: readonly WrittenNotice[];
}

/** The item's comments, oldest first, from the one after `query.after`. */
export const commentPage = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  itemId: string,
  query: WorkItemCommentQuery,
): Promise<WorkItemCommentPage> => {
  requireItemId(itemId);
  const item = await transaction
    .selectFrom(liveItems())
    .select('id')
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  const limit = limitOf(query);
  let rows = transaction
    .selectFrom('work_item_comments')
    .select(COMMENT_COLUMNS)
    .where('item_id', '=', itemId)
    .orderBy('id')
    .limit(limit + 1);
  if (query.after !== undefined) rows = rows.where('id', '>', query.after);
  const found = await rows.execute();
  const page = found.slice(0, limit);
  return {
    data: page.map(toComment),
    nextCursor: found.length > limit ? (page[page.length - 1]?.id ?? null) : null,
  };
};

/**
 * The mentions of a body, held to the bound, and the ones not in `already` held to members the item reaches, or the body
 * refused: an edit keeps a mention of somebody who has since left, as the words were written, and checks only what it adds.
 */
const requireMentions = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  body: string,
  already: ReadonlySet<string> = new Set(),
): Promise<readonly string[]> => {
  const mentioned = mentionsIn(body);
  if (mentioned.length > MENTIONS_PER_COMMENT_MAX)
    throw invalid('body', `A comment mentions at most ${String(MENTIONS_PER_COMMENT_MAX)} people.`);
  const added = mentioned.filter((id) => !already.has(id));
  const reached = await whoReachTheItem(transaction, context.workspaceId, added);
  if (reached.length !== added.length)
    throw invalid('body', 'Mention only members of this workspace who can see this item.');
  return added;
};

export const createComment = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  itemId: string,
  body: string,
  inbox: NotificationSink,
): Promise<CommentWrite> => {
  requireWriter(context);
  const item = await lockItemForFollowers(transaction, context, itemId);
  const mentioned = await requireMentions(transaction, context, body);
  // The items it refers to, each of this workspace (D-391).
  const references = commentReferences(body);
  await requireReferable(transaction, context.workspaceId, references);
  const held = await transaction
    .selectFrom('work_item_comments')
    .select((builder) => builder.fn.countAll<string>().as('count'))
    .where('item_id', '=', item.id)
    .where('kind', '=', 'comment')
    .executeTakeFirstOrThrow();
  if (Number(held.count) >= COMMENTS_PER_ITEM_MAX) {
    throw new AppError({
      code: 'COMMENTS_LIMIT',
      message: `An item holds at most ${String(COMMENTS_PER_ITEM_MAX)} comments.`,
    });
  }
  const now = clock.now();
  const row = await transaction
    .insertInto('work_item_comments')
    .values({
      id: newId(now),
      workspace_id: context.workspaceId,
      item_id: item.id,
      kind: 'comment',
      author_id: context.userId,
      body,
      created_at: now,
    })
    .returning(COMMENT_COLUMNS)
    .executeTakeFirstOrThrow();
  await replaceReferences(
    transaction,
    { workspaceId: context.workspaceId, itemId: item.id, commentId: row.id },
    references,
    context.userId,
    now,
  );
  await countComments(transaction, item.id, 1);
  // Told who follows before those mentioned join them: a mention is told once, as a mention.
  const followers = (await followersToTell(transaction, context, item.id)).filter(
    (id) => !mentioned.includes(id),
  );
  await followAutomatically(transaction, context, item.id, [context.userId, ...mentioned]);
  const params = { title: item.title };
  const subject = { type: 'work_item', id: item.id };
  const told = await inbox.notifyMany(transaction, context, [
    ...mentioned.map((recipientId) => ({
      kind: 'work_item_mentioned',
      recipientId,
      subject,
      params,
    })),
    ...followers.map((recipientId) => ({
      kind: 'work_item_commented',
      recipientId,
      subject,
      params,
    })),
  ]);
  return { comment: toComment(row), told };
};

/**
 * The item's count of comments moved by one (design §6.26), under the item's row the write holds (`lockItemForFollowers`). Not a
 * change of the item: its time and author of change stay, as they do for the comment itself.
 */
const countComments = async (
  transaction: ProjectsTx,
  itemId: string,
  by: 1 | -1,
): Promise<void> => {
  await transaction
    .updateTable('work_items')
    .set((builder) => ({ comment_count: builder('comment_count', '+', by) }))
    .where('id', '=', itemId)
    .execute();
};

/** A comment of this workspace, its row and its item's held; a comment of another, or none, is not found. */
const lockedComment = async (
  transaction: ProjectsTx,
  context: WorkspaceContext,
  commentId: string,
): Promise<CommentRow> => {
  if (!Value.Check(Uuid, commentId)) throw commentNotFound();
  const found = await transaction
    .selectFrom('work_item_comments')
    .innerJoin(liveItems(), 'work_items.id', 'work_item_comments.item_id')
    .select('work_item_comments.item_id')
    .where('work_item_comments.id', '=', commentId)
    .where('work_item_comments.workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (found === undefined) throw commentNotFound();
  // The item before the comment, as every writer of rows that hang off an item takes them.
  await lockItemForFollowers(transaction, context, found.item_id);
  const row = await transaction
    .selectFrom('work_item_comments')
    .select(COMMENT_COLUMNS)
    .where('id', '=', commentId)
    .forUpdate()
    .executeTakeFirst();
  if (row === undefined) throw commentNotFound();
  return row;
};

const REASON_STAYS =
  'This is the reason the item was finished over an open blocker: it stays as written, with the item.';

export const updateComment = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  commentId: string,
  body: string,
  inbox: NotificationSink,
): Promise<CommentWrite> => {
  requireWriter(context);
  const row = await lockedComment(transaction, context, commentId);
  if (row.kind === 'override_reason') throw forbidden(REASON_STAYS);
  if (row.author_id !== context.userId)
    throw forbidden('Only the one who wrote a comment can change it.');
  // A save of what is there changes nothing, its time of edit included.
  if (row.body === body) return { comment: toComment(row), told: [] };
  const mentioned = await requireMentions(
    transaction,
    context,
    body,
    new Set(mentionsIn(row.body)),
  );
  // An item it did not refer to is asked as a new comment's is; one it did is kept (D-391).
  const source = { workspaceId: context.workspaceId, itemId: row.item_id, commentId: row.id };
  const references = commentReferences(body);
  await requireReferable(
    transaction,
    context.workspaceId,
    references,
    new Set(commentReferences(row.body)),
  );
  const now = clock.now();
  const updated = await transaction
    .updateTable('work_item_comments')
    .set({ body, edited_at: now })
    .where('id', '=', row.id)
    .returning(COMMENT_COLUMNS)
    .executeTakeFirstOrThrow();
  await replaceReferences(transaction, source, references, context.userId, now);
  await followAutomatically(transaction, context, row.item_id, mentioned);
  const item = await transaction
    .selectFrom(liveItems())
    .select('title')
    .where('id', '=', row.item_id)
    .executeTakeFirstOrThrow();
  // Only someone newly mentioned is told: an edit is not a new comment.
  const told = await inbox.notifyMany(
    transaction,
    context,
    mentioned.map((recipientId) => ({
      kind: 'work_item_mentioned',
      recipientId,
      subject: { type: 'work_item', id: row.item_id },
      params: { title: item.title },
    })),
  );
  return { comment: toComment(updated), told };
};

export const deleteComment = async (
  transaction: ProjectsTx,
  clock: Clock,
  context: WorkspaceContext,
  permissions: PermissionTable,
  commentId: string,
): Promise<void> => {
  requireWriter(context);
  const row = await lockedComment(transaction, context, commentId);
  if (row.kind === 'override_reason') throw forbidden(REASON_STAYS);
  const own = row.author_id === context.userId;
  if (!own && !permissions.holds(context.role, PROJECTS_DELETE_ANY))
    throw forbidden('Only the one who wrote a comment, or an owner or an admin, can delete it.');
  await transaction.deleteFrom('work_item_comments').where('id', '=', row.id).execute();
  await countComments(transaction, row.item_id, -1);
  // Somebody else's words taken away are on the trail, by id; one's own are not (design §6.21).
  if (!own) {
    await recordAudit(transaction, clock, {
      workspaceId: context.workspaceId,
      actorUserId: context.userId,
      action: 'comment.deleted',
      targetType: 'comment',
      targetId: row.id,
      metadata: { item: row.item_id },
    });
  }
};
