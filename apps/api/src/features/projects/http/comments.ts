/**
 * An item's comments and its followers through HTTP (D-366, design §6.16, §6.20): `work-items/:itemId/comments` (list, make),
 * `work-item-comments/:commentId` (change, delete) and `work-items/:itemId/follow` (read, follow, unfollow). Who may ask is
 * settled by the core's read of the membership, outside the module's share, as the items' routes do; a write that tells
 * people announces what it wrote once it has committed.
 */
import {
  WorkItemCommentQuery,
  WriteCommentRequest,
  type WorkItemComment,
  type WorkItemCommentPage,
  type WorkItemFollow,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { IN_CHARACTERS, queryOf, validated } from '../../../ingress/http/validate';
import { commentPage, createComment, deleteComment, updateComment } from '../comments';
import { followItem, isFollowing, unfollowItem } from '../followers';
import type { ProjectsDb } from '../schema';
import { requireWriter } from '../item-row';
import { requireCommentInUse, requireItemInUse } from '../write-rule';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

export const listComments = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<WorkItemCommentPage> => {
  const { userId } = await requireSession(auth, request);
  const query = validated(
    WorkItemCommentQuery,
    queryOf(new URL(request.url), { numbers: ['limit'] }),
  );
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return await atomicallyOn(database)(
    async (transaction) => await commentPage(transaction, context, itemId, query),
  );
};

export const postComment = async (
  { auth, database, clock, inbox }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
  body: unknown,
): Promise<WorkItemComment> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { comment, told } = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireItemInUse(transaction, context, itemId);
    const input = validated(WriteCommentRequest, body, IN_CHARACTERS);
    return await createComment(transaction, clock, context, itemId, input.body, inbox);
  });
  await inbox.announce(told);
  return comment;
};

export const patchComment = async (
  { auth, database, clock, inbox }: Dependencies,
  request: Request,
  workspaceId: string,
  commentId: string,
  body: unknown,
): Promise<WorkItemComment> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  const { comment, told } = await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireCommentInUse(transaction, context, commentId);
    const input = validated(WriteCommentRequest, body, IN_CHARACTERS);
    return await updateComment(transaction, clock, context, commentId, input.body, inbox);
  });
  await inbox.announce(told);
  return comment;
};

export const removeComment = async (
  { auth, database, clock, permissions }: Dependencies,
  request: Request,
  workspaceId: string,
  commentId: string,
): Promise<void> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireWriter(context);
  await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireCommentInUse(transaction, context, commentId);
    await deleteComment(transaction, clock, context, permissions, commentId);
  });
};

export const getFollow = async (
  { auth, database }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<WorkItemFollow> => {
  const { userId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  return {
    following: await atomicallyOn(database)(
      async (transaction) => await isFollowing(transaction, context, itemId),
    ),
  };
};

/** Follows (`true`) or stops following; either again is the same, and the answer is what now holds. */
export const putFollow = async (
  { auth, database, clock }: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
  following: boolean,
): Promise<WorkItemFollow> => {
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  // A guest follows what they read (design §6.7); nobody follows, or stops following, an item of an archived project (D-371).
  await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireItemInUse(transaction, context, itemId);
    if (following) await followItem(transaction, context, itemId);
    else await unfollowItem(transaction, context, itemId);
  });
  return { following };
};
