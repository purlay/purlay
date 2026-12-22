/**
 * A work item's GitHub issue through HTTP (D-454): `work-items/:itemId/github` (what the item's GitHub row and the step that
 * opens an issue show, and the opening) and `…/github/link` (an issue or pull request that exists, linked). Who may ask is
 * settled before the body is read: a session, the membership (a stranger `404 WORKSPACE_NOT_FOUND`), a full member, not a
 * guest (`403 FORBIDDEN`); a write is an owner's or an admin's (`403 IDEA_DECIDERS_ONLY`), as every decision on an idea, and
 * passes the one rule of `../write-rule.ts` (an item of an archived project `409 PROJECT_ARCHIVED`). GitHub is spoken to
 * through the core's connection (`modules/github/`, D-461), never inside a transaction.
 */
import {
  CreateWorkItemGitHubIssueRequest,
  LinkWorkItemGitHubRequest,
  type WorkItemGitHub,
  type WorkItemGitHubIssueOutcome,
  type WorkItemGitHubLink,
} from '@purlay/types';
import { requireLiveSession } from '../../../modules/auth/sessions';
import { requireWorkspaceMembership, type WorkspaceContext } from '../../../platform/tenancy';
import { atomicallyOn } from '../../../platform/transactions';
import type { ModuleRouteDependencies } from '../../../ingress/http/module-routes';
import { requireSession } from '../../../ingress/http/session';
import { validated } from '../../../ingress/http/validate';
import { requireIdeaDecider, requireIdeasMember } from '../ideas/idea-row';
import type { ProjectsDb } from '../schema';
import {
  createWorkItemIssue,
  linkWorkItemGitHub,
  workItemGitHub,
  type WorkItemGitHubDependencies,
} from '../work-item-github';
import { requireItemInUse } from '../write-rule';

type Dependencies = ModuleRouteDependencies<ProjectsDb>;

/** What status each outcome is answered with, as chat's issue from a thread: made `201`, being made or not known `202`, refused `200`. */
export const STATUS_OF_OUTCOME: Readonly<
  Record<WorkItemGitHubIssueOutcome['status'], 200 | 201 | 202>
> = {
  created: 201,
  pending: 202,
  unknown: 202,
  refused: 200,
};

/** The core's GitHub App connection as this request reads it: the settings' App now, the API and its addresses. */
const githubOf = (dependencies: Dependencies): WorkItemGitHubDependencies => ({
  database: dependencies.database,
  clock: dependencies.clock,
  log: dependencies.log,
  cipher: dependencies.cipher,
  app: dependencies.githubAppSettings(),
  api: dependencies.githubAppApi,
  urls: dependencies.githubUrls,
  appUrl: dependencies.config.APP_URL,
});

/** A decider's write: a session, a full member who decides on ideas, the session still live and the item's project in use. */
const deciderFor = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<WorkspaceContext> => {
  const { auth, database, clock } = dependencies;
  const { userId, sessionId } = await requireSession(auth, request);
  const context = await requireWorkspaceMembership(database, userId, workspaceId);
  requireIdeasMember(context);
  requireIdeaDecider(context);
  await atomicallyOn(database)(async (transaction) => {
    await requireLiveSession(transaction, clock, sessionId);
    await requireItemInUse(transaction, context, itemId);
  });
  return context;
};

/** `GET …/work-items/:itemId/github` — any full member. */
export const getWorkItemGitHub = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
): Promise<WorkItemGitHub> => {
  const { userId } = await requireSession(dependencies.auth, request);
  const context = await requireWorkspaceMembership(dependencies.database, userId, workspaceId);
  requireIdeasMember(context);
  return await workItemGitHub(githubOf(dependencies), context, itemId);
};

/** `POST …/work-items/:itemId/github` — a decider opens the item's issue. */
export const postWorkItemGitHubIssue = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
  body: unknown,
): Promise<WorkItemGitHubIssueOutcome> => {
  const context = await deciderFor(dependencies, request, workspaceId, itemId);
  const input = validated(CreateWorkItemGitHubIssueRequest, body);
  return await createWorkItemIssue(githubOf(dependencies), context, itemId, input);
};

/** `POST …/work-items/:itemId/github/link` — a decider links an issue or pull request that exists. */
export const postWorkItemGitHubLink = async (
  dependencies: Dependencies,
  request: Request,
  workspaceId: string,
  itemId: string,
  body: unknown,
): Promise<{ readonly link: WorkItemGitHubLink; readonly created: boolean }> => {
  const context = await deciderFor(dependencies, request, workspaceId, itemId);
  const input = validated(LinkWorkItemGitHubRequest, body);
  return await linkWorkItemGitHub(githubOf(dependencies), context, itemId, input);
};
