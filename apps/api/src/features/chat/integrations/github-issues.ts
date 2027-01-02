/**
 * Creating a GitHub issue from a thread, as a write that can be recovered (D-246 §2, §4).
 *
 * - **As the person, and only as the person.** The issue is made with their own App user token, which reaches
 *   what both they and the App can; that token is refreshed under its row's lock (a refresh token is spent by
 *   the refresh that uses it) and forgotten when GitHub stops taking it. Nothing shared is read with it. The token,
 *   the installation and the repositories are the core's to give (`modules/github/access.ts`, D-461).
 * - **Everything is checked again at the moment of sending**, not when the form was opened: the person can still
 *   read the root and is still in its channel (`requireMessageById`, `requireChannelMember`), the installation is
 *   still the workspace's and not suspended, and the repository is still one GitHub lists for this person.
 * - **The words are the person's, as reviewed.** Title and body arrive as the person saw them; the one line added
 *   is a marker made from the request's own id, which the review showed. A conversation that is not public is
 *   copied only when the person said so.
 * - **One request, one issue.** The operation row — keyed by workspace, actor and the client's request id — is
 *   claimed before GitHub is asked, so a double click, a retry and a second tab are one operation. The same id
 *   with other content is a conflict. Only the request that claimed the row posts.
 * - **A lost answer is found, never repeated.** GitHub not answering leaves the operation `unknown`. Sent again,
 *   the request asks GitHub's reads — as the installation, which survives the person — for the issue that ends in
 *   the marker, and only ever posts if no operation was claimed at all. After fifteen minutes of reads that never
 *   show it, or twenty looks, it is refused as not created. A limit is waited out, as `Retry-After` says, by the
 *   client: nothing here sleeps or retries on its own.
 *   The rules of the claim, the post and the finding are the core's (`modules/github/issue-operations.ts`, D-454 §3);
 *   chat keeps them in `github_operations` and `github_links`.
 * - **Linking resolves nothing.** The issue is linked to the root and the thread is told; the question's state
 *   and every notification are untouched (D-12, D-134 §7).
 * - **Audited by identifier**: who, which repository, which issue — never a title or a body.
 */
import type { ChatDb } from '../schema';
import {
  githubIssueMarker,
  GITHUB_ISSUE_TITLE_MAX,
  GITHUB_WORK_PER_THREAD_MAX,
  GitHubLink,
  type CreateGitHubIssueRequest,
  type GitHubIssueOutcome,
  type GitHubLinkRefusal,
  type GitHubWorkLink,
  type LinkGitHubWorkRequest,
} from '@purlay/types';
import { requireChannelMember, requireMessageById, type VisibleMessage } from '../channels/guard';
import { AppError } from '../../../platform/errors';
import type { EventBus } from '../../../platform/events';
import { holdWorkspace } from '../../../modules/auth/person-locks';
import { atomicallyInAsCaller, atomicallyOfWhatIsDone } from '../../../modules/auth/sessions';
import { recordAudit } from '../../../modules/audit/audit';
import { requireApp, type GitHubAppDependencies } from '../../../modules/github/app';
import {
  asCaller,
  installationOf,
  installationTokenOf,
  personOf,
  repositoriesOf,
} from '../../../modules/github/access';
import {
  answered,
  contentDigest,
  endedRow,
  markedBody,
  post,
  type IssueOnGitHub,
  type IssueOperationStore,
} from '../../../modules/github/issue-operations';
import { workLinkOf } from './github-work';
import { announce, tell } from './github-work-events';

/** The App's connection is the core's (D-461); what chat writes of an issue is in its own tables, through `ChatDb`. */
export interface GitHubIssueDependencies extends Omit<GitHubAppDependencies, 'database'> {
  readonly database: ChatDb;
  readonly bus: EventBus;
}

const invalid = (field: string, message: string, reason?: GitHubLinkRefusal): AppError =>
  new AppError({
    code: 'VALIDATION_FAILED',
    message,
    details: { fields: { [field]: message }, ...(reason === undefined ? {} : { reason }) },
  });

interface Operation {
  readonly id: string;
  readonly workspace_id: string;
  readonly root_id: string;
  readonly content_digest: string;
  readonly repository_id: string;
  readonly repository_full_name: string;
  readonly marker: string;
  readonly status: string;
  readonly reason: string | null;
  readonly issue_number: number | null;
  readonly attempts: number;
  readonly created_at: Date;
  readonly updated_at: Date;
}

type Created = Extract<GitHubIssueOutcome, { status: 'created' }>;

const digestOf = (input: CreateGitHubIssueRequest): string =>
  contentDigest([input.repositoryId, input.title, input.body, input.copyPrivateText]);

const operationOf = async (
  database: ChatDb,
  workspaceId: string,
  actorId: string,
  clientRequestId: string,
): Promise<Operation | undefined> =>
  await database
    .selectFrom('github_operations')
    .selectAll()
    .where('workspace_id', '=', workspaceId)
    .where('actor_id', '=', actorId)
    .where('client_request_id', '=', clientRequestId)
    .executeTakeFirst();

/**
 * The issue exists: the operation is `created`, the root is linked, the trail has it and the thread is told —
 * all or none, in one transaction; the thread is told after it commits.
 */
export const finishOperation = async (
  dependencies: Pick<GitHubIssueDependencies, 'database' | 'clock' | 'bus' | 'log'>,
  channelId: string,
  actorId: string,
  operation: Operation,
  issue: IssueOnGitHub,
): Promise<Created> => {
  const { database, clock } = dependencies;
  // The issue is on GitHub, whatever became of the session it was asked for with.
  const done = await atomicallyOfWhatIsDone(database, async (transaction) => {
    await holdWorkspace(transaction, operation.workspace_id);
    const now = clock.now();
    await transaction
      .updateTable('github_operations')
      .set({ status: 'created', reason: null, issue_number: issue.number, updated_at: now })
      .where('id', '=', operation.id)
      .execute();
    const link = await transaction
      .insertInto('github_links')
      .values({
        id: crypto.randomUUID(),
        workspace_id: operation.workspace_id,
        channel_id: channelId,
        root_id: operation.root_id,
        repository_id: operation.repository_id,
        repository_full_name: operation.repository_full_name,
        kind: 'issue',
        number: issue.number,
        title: issue.title.slice(0, GITHUB_ISSUE_TITLE_MAX),
        state: issue.state,
        state_at: issue.updatedAt,
        origin: 'created',
        created_by: actorId,
        created_at: now,
      })
      // A second finish of one operation — a reconciliation racing its own answer, or the delivery that saw the
      // issue first — links once.
      .onConflict((conflict) =>
        conflict.columns(['root_id', 'repository_id', 'kind', 'number']).doUpdateSet({
          title: issue.title.slice(0, GITHUB_ISSUE_TITLE_MAX),
        }),
      )
      .returning(['id', 'repository_full_name', 'kind', 'number', 'title', 'state', 'origin'])
      .executeTakeFirstOrThrow();
    await recordAudit(transaction, clock, {
      workspaceId: operation.workspace_id,
      actorUserId: actorId,
      action: 'integration.issue_created',
      targetType: 'message',
      targetId: operation.root_id,
      metadata: {
        repository: operation.repository_full_name,
        issue: String(issue.number),
        channelId,
      },
    });
    return {
      link: workLinkOf(link),
      notice: await announce(transaction, channelId, operation.root_id),
    };
  });
  await tell(dependencies, [done.notice]);
  return { status: 'created', link: done.link };
};

/** Chat's operations and links, as the core's rules of a recoverable issue keep them (D-454 §3). */
const storeOf = (
  dependencies: GitHubIssueDependencies,
  channelId: string,
  actorId: string,
): IssueOperationStore<Operation, Created> => ({
  settle: async (operation, end): Promise<void> => {
    await dependencies.database
      .updateTable('github_operations')
      .set(endedRow(end, dependencies.clock.now()))
      .where('id', '=', operation.id)
      .execute();
  },
  drop: async (operation): Promise<void> => {
    await dependencies.database
      .deleteFrom('github_operations')
      .where('id', '=', operation.id)
      .execute();
  },
  finish: async (operation, issue) =>
    await finishOperation(dependencies, channelId, actorId, operation, issue),
  created: async (operation): Promise<Created> => {
    const link = await dependencies.database
      .selectFrom('github_links')
      .select(['id', 'repository_full_name', 'kind', 'number', 'title', 'state', 'origin'])
      .where('root_id', '=', operation.root_id)
      .where('repository_id', '=', operation.repository_id)
      .where('kind', '=', 'issue')
      .where('number', '=', operation.issue_number ?? 0)
      .executeTakeFirstOrThrow();
    return { status: 'created', link: workLinkOf(link) };
  },
});

/** A request this person already made, answered as it was; never asks GitHub whether they may. */
const replay = async (
  dependencies: GitHubIssueDependencies,
  target: VisibleMessage,
  actorId: string,
  operation: Operation,
  digest: string,
): Promise<GitHubIssueOutcome> => {
  if (operation.content_digest !== digest || operation.root_id !== target.messageId) {
    throw new AppError({
      code: 'GITHUB_REQUEST_CONFLICT',
      message: 'That request id was used for something else. Start again.',
    });
  }
  return await answered(
    dependencies,
    storeOf(dependencies, target.context.channelId, actorId),
    actorId,
    operation,
  );
};

/**
 * `POST /api/messages/:messageId/github-issue`. Everything the person reviewed, checked again as it is sent;
 * the outcome is one of the four the contract names, or an error for what the person must put right first.
 */
export const createIssue = async (
  dependencies: GitHubIssueDependencies,
  userId: string,
  rootId: string,
  input: CreateGitHubIssueRequest,
): Promise<GitHubIssueOutcome> => {
  requireApp(dependencies.app);
  const { database, clock } = dependencies;
  const target = await requireMessageById(database, userId, rootId);
  await requireChannelMember(
    database,
    target.context,
    'Join the channel to create an issue from it.',
  );
  if (target.parentId !== null) {
    throw invalid('messageId', 'Only the message that started a thread can become an issue.');
  }
  if (target.context.channelType !== 'public' && !input.copyPrivateText) {
    throw invalid(
      'copyPrivateText',
      'Say that the words of this conversation may be copied to GitHub.',
    );
  }
  const workspaceId = target.context.workspaceId;
  const digest = digestOf(input);
  const known = await operationOf(database, workspaceId, userId, input.clientRequestId);
  if (known !== undefined) return await replay(dependencies, target, userId, known, digest);

  const installation = await installationOf(database, workspaceId);
  const marker = githubIssueMarker(input.clientRequestId);
  const sent = await asCaller(dependencies, userId, async () => {
    const person = await personOf(dependencies, userId);
    // Still listed by GitHub for this person now, not only when the form was opened.
    const repositories = await repositoriesOf(dependencies, installation.installationId, person);
    const repository = repositories.find((candidate) => candidate.id === input.repositoryId);
    if (repository === undefined) return { refused: 'no-access' as const };
    const now = clock.now();
    const claimed = await database
      .insertInto('github_operations')
      .values({
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        actor_id: userId,
        client_request_id: input.clientRequestId,
        content_digest: digest,
        root_id: rootId,
        repository_id: repository.id,
        repository_full_name: repository.fullName,
        marker,
        status: 'pending',
        created_at: now,
        updated_at: now,
      })
      .onConflict((conflict) => conflict.doNothing())
      .returningAll()
      .executeTakeFirst();
    return { person, repository, claimed };
  });
  if ('refused' in sent) return { status: 'refused', reason: sent.refused };
  // Another click claimed it between the look above and the insert: theirs is the one that posts.
  if (sent.claimed === undefined) {
    const raced = await operationOf(database, workspaceId, userId, input.clientRequestId);
    if (raced === undefined) throw new Error('an operation claimed twice is not there');
    return await replay(dependencies, target, userId, raced, digest);
  }
  return await post(
    dependencies,
    storeOf(dependencies, target.context.channelId, userId),
    userId,
    sent.person,
    sent.claimed,
    { title: input.title, body: markedBody(input.body, marker) },
  );
};

/** The contract's own pattern for an address, so what is accepted and what is taken apart cannot differ. */
const WORK_ADDRESS = new RegExp(GitHubLink.pattern ?? '^$');

/**
 * `POST /api/messages/:messageId/github-link` — an issue or pull request that exists, pointed at from a root.
 *
 * Read with the **installation's** token, never the person's: what a thread shows of it is the workspace's, the
 * same for everybody, and survives the person. The person's own access still decides whether they may point at
 * it — the repository must be one GitHub lists for them inside the installation — so a title cannot be had by
 * naming a private repository one cannot see; the answer is the same whether it does not exist or may not be
 * reached. Nothing is written to GitHub and nothing is resolved.
 */
export const linkWork = async (
  dependencies: GitHubIssueDependencies,
  userId: string,
  rootId: string,
  input: LinkGitHubWorkRequest,
): Promise<{ readonly link: GitHubWorkLink; readonly created: boolean }> => {
  requireApp(dependencies.app);
  const { database, clock } = dependencies;
  const target = await requireMessageById(database, userId, rootId);
  await requireChannelMember(
    database,
    target.context,
    'Join the channel to link GitHub work to it.',
  );
  if (target.parentId !== null) {
    throw invalid('messageId', 'Only the message that started a thread can point at GitHub work.');
  }
  const parts = WORK_ADDRESS.exec(input.url);
  if (parts === null) throw invalid('url', 'That is not an issue or pull request address.');
  const [, owner = '', name = '', , number = ''] = parts;
  const workspaceId = target.context.workspaceId;
  const installation = await installationOf(database, workspaceId);
  const unreachable = invalid(
    'url',
    'GitHub has no such issue or pull request that you and the App can both reach.',
    'unreachable',
  );
  const found = await asCaller(dependencies, userId, async () => {
    const person = await personOf(dependencies, userId);
    const repositories = await repositoriesOf(dependencies, installation.installationId, person);
    const repository = repositories.find(
      (candidate) => candidate.fullName.toLowerCase() === `${owner}/${name}`.toLowerCase(),
    );
    if (repository === undefined) return undefined;
    const token = await installationTokenOf(dependencies, installation.installationId);
    const work = await dependencies.api.item(token, repository.fullName, Number(number));
    return work === 'missing' ? undefined : { repository, work };
  });
  if (found === undefined) throw unreachable;
  const { repository, work } = found;
  const made = await atomicallyInAsCaller(database, clock, target.context, async (transaction) => {
    const existing = await transaction
      .selectFrom('github_links')
      .select(['id', 'repository_full_name', 'kind', 'number', 'title', 'state', 'origin'])
      .where('root_id', '=', rootId)
      .orderBy('created_at')
      .execute();
    const same = existing.find(
      (row) =>
        row.kind === work.kind &&
        row.number === work.number &&
        row.repository_full_name === repository.fullName,
    );
    if (same !== undefined) return { link: workLinkOf(same), created: false, notice: undefined };
    if (existing.length >= GITHUB_WORK_PER_THREAD_MAX) {
      throw invalid(
        'url',
        'This thread already points at as much GitHub work as it can.',
        'thread-full',
      );
    }
    const now = clock.now();
    const row = await transaction
      .insertInto('github_links')
      .values({
        id: crypto.randomUUID(),
        workspace_id: workspaceId,
        channel_id: target.context.channelId,
        root_id: rootId,
        repository_id: repository.id,
        repository_full_name: repository.fullName,
        kind: work.kind,
        number: work.number,
        title: work.title.slice(0, GITHUB_ISSUE_TITLE_MAX),
        state: work.state,
        state_at: work.updatedAt,
        origin: 'linked',
        created_by: userId,
        created_at: now,
      })
      .onConflict((conflict) => conflict.doNothing())
      .returning(['id', 'repository_full_name', 'kind', 'number', 'title', 'state', 'origin'])
      .executeTakeFirst();
    // Linked by another click in the same instant: theirs stands, and this is the same answer.
    if (row === undefined) {
      const raced = await transaction
        .selectFrom('github_links')
        .select(['id', 'repository_full_name', 'kind', 'number', 'title', 'state', 'origin'])
        .where('root_id', '=', rootId)
        .where('repository_id', '=', String(repository.id))
        .where('kind', '=', work.kind)
        .where('number', '=', work.number)
        .executeTakeFirstOrThrow();
      return { link: workLinkOf(raced), created: false, notice: undefined };
    }
    await recordAudit(transaction, clock, {
      workspaceId,
      actorUserId: userId,
      action: 'integration.work_linked',
      targetType: 'message',
      targetId: rootId,
      metadata: {
        repository: repository.fullName,
        number: String(work.number),
        channelId: target.context.channelId,
      },
    });
    return {
      link: workLinkOf(row),
      created: true,
      notice: await announce(transaction, target.context.channelId, rootId),
    };
  });
  if (made.notice !== undefined) await tell(dependencies, [made.notice]);
  return { link: made.link, created: made.created };
};
