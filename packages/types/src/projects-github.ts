/**
 * A work item's GitHub issue (D-454): what Projects opens for the work an idea decided Yap became, or the issue or pull request
 * that exists and is linked to it. One way in this release: nothing GitHub says afterwards is read back.
 *
 * Only the idea's first work item — its single item, or its epic — of an idea decided Yap reaches GitHub, and only an owner or
 * an admin sends it there. Opening is D-246's recoverable write, keyed by the client's request id: `created` — the issue exists
 * and is linked to the item; `pending` — a request for this item is being heard by GitHub now; `unknown` — GitHub did not
 * answer, so whether it was made is not known, and the same request sent again finds it by its marker and never posts twice;
 * `refused` — GitHub said no, with a closed reason.
 */
import { Type, type Static } from '@sinclair/typebox';
import { GITHUB_ISSUE_REFUSALS } from './github-issues';
import { FromClient, GITHUB_ISSUE_TITLE_MAX, GitHubLink, Uuid } from './models';

/**
 * `POST /api/workspaces/:workspaceId/work-items/:itemId/github` — the repository by its number, and the request's own id. The
 * words are the server's, as `WorkItemGitHub.issue` showed them, so an edit between the review and a retry is not a conflict:
 * the same id is the same request, and with another repository or item it is `409 GITHUB_REQUEST_CONFLICT`.
 */
export const CreateWorkItemGitHubIssueRequest = FromClient({
  clientRequestId: Uuid,
  repositoryId: Type.Integer({ minimum: 1 }),
});
export type CreateWorkItemGitHubIssueRequest = Static<typeof CreateWorkItemGitHubIssueRequest>;

/** `POST …/work-items/:itemId/github/link` — an issue or pull request that exists, by its address (D-101's shape). */
export const LinkWorkItemGitHubRequest = FromClient({ url: GitHubLink });
export type LinkWorkItemGitHubRequest = Static<typeof LinkWorkItemGitHubRequest>;

/**
 * An item's GitHub issue or pull request, with its title and state as GitHub said them when it was opened or linked. The
 * address is built from its parts, never taken from GitHub's words.
 */
export const WorkItemGitHubLink = Type.Object({
  workItemId: Uuid,
  repository: Type.String({ minLength: 3, maxLength: 140 }),
  kind: Type.Union([Type.Literal('issue'), Type.Literal('pull')]),
  number: Type.Integer({ minimum: 1 }),
  title: Type.String({ maxLength: GITHUB_ISSUE_TITLE_MAX }),
  state: Type.Union([Type.Literal('open'), Type.Literal('closed'), Type.Literal('merged')]),
  origin: Type.Union([Type.Literal('created'), Type.Literal('linked')]),
  url: Type.String({ pattern: '^https://[^\\s]+$', maxLength: 300 }),
});
export type WorkItemGitHubLink = Static<typeof WorkItemGitHubLink>;

export const WorkItemGitHubIssueOutcome = Type.Union([
  Type.Object({ status: Type.Literal('created'), link: WorkItemGitHubLink }),
  Type.Object({ status: Type.Literal('pending') }),
  Type.Object({ status: Type.Literal('unknown') }),
  Type.Object({
    status: Type.Literal('refused'),
    reason: Type.Union(GITHUB_ISSUE_REFUSALS.map((reason) => Type.Literal(reason))),
  }),
]);
export type WorkItemGitHubIssueOutcome = Static<typeof WorkItemGitHubIssueOutcome>;

/**
 * `GET …/work-items/:itemId/github` — what the item's GitHub row and the step that opens an issue show: its link, if it has one;
 * the repository last used for ideas' work in its project, offered first (none: the picker asks); and the issue that would be
 * sent, title and body without the marker, which the client adds from its request id (`githubIssueMarker`) to show the exact
 * text. `issue` is `null` where no issue may be opened: an item that is not an idea's first work, an idea no longer decided Yap,
 * or an item already linked.
 */
export const WorkItemGitHub = Type.Object({
  link: Type.Union([WorkItemGitHubLink, Type.Null()]),
  defaultRepository: Type.Union([
    Type.Object({
      id: Type.Integer({ minimum: 1 }),
      fullName: Type.String({ minLength: 3, maxLength: 140 }),
    }),
    Type.Null(),
  ]),
  issue: Type.Union([
    Type.Object({
      title: Type.String({ minLength: 1, maxLength: GITHUB_ISSUE_TITLE_MAX }),
      body: Type.String(),
    }),
    Type.Null(),
  ]),
});
export type WorkItemGitHub = Static<typeof WorkItemGitHub>;
