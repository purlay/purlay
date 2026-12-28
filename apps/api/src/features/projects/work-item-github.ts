/**
 * A work item's GitHub issue, one way (D-454): the work an idea decided Yap became opens an issue, or links an issue or pull
 * request that exists, through the workspace's installation of the GitHub App and the person's own App token, which are the
 * core's (`modules/github/`, D-461). Nothing GitHub says afterwards is read back in this release.
 *
 * - **Only the idea's first work, only after a Yap.** The item must be the first of the work an idea became — its single item,
 *   or its epic, the shallowest of `idea_work_items` — and the idea still decided Yap; anything else is
 *   `409 WORK_ITEM_NOT_IDEA_WORK`, said before GitHub is asked. An item has one issue: one linked, or one being opened, is
 *   `409 WORK_ITEM_GITHUB_LINKED`; a GitHub item linked to another item of the workspace `409 GITHUB_WORK_LINKED_ELSEWHERE`.
 * - **The words are the server's.** The issue's title is the item's; its body is the idea's (`Purlay: KEY-n · Fikir: F-n`, its
 *   note, a bug's fields, the Yap and its reason, and an epic's sub-items), in the sender's language, made as it is sent, then
 *   the marker of the request's id. The review reads the same text (`workItemGitHub`). What is asked is the item and the
 *   repository: an edit between the click and a retry does not make a lost answer a conflict.
 * - **One request, one issue: D-246 §4's recoverable write**, by the core's rules (`modules/github/issue-operations.ts`,
 *   D-454 §3) that chat's issue from a thread uses too, on Projects' own rows (`work_item_github_operations`). The operation is claimed before GitHub is asked; a click twice, a retry and a second
 *   tab are one; a lost answer is `unknown` and found by its marker through the installation's reads, never posted again; after
 *   fifteen minutes or twenty looks it is refused as not created. One operation of an item may be undecided whoever made it, so a
 *   second decider's click is answered with the first's: pending while it is fresh, and reconciled once it is stale.
 * - **No transaction is held across a call to GitHub.** The claim and a link are each a short transaction that takes the idea
 *   for share and then the item for update (`lock-order.ts`: ideas before items), so "no link and no undecided operation" is
 *   read and the row written at once; the finish takes only the item for update, and links the issue with the operation's end
 *   at once. An operation's end (`unknown`, `refused`) is written only over one still undecided, so a look that raced a finish
 *   never undoes it. The same request id on two items at once is one claim and a `409 GITHUB_REQUEST_CONFLICT`.
 * - **A GitHub slower than the request.** Projects' requests have 8 s (`module.ts`); each call to GitHub may take 10 s
 *   (`platform/github-app-api.ts`). Past the deadline the person is answered `504 REQUEST_TIMEOUT` ("check what it asked for
 *   before repeating it") and the handler is not waited for: GitHub may still make the issue, but nothing the handler asks of
 *   the database after that is done, so the claimed operation stays `pending`. Sent again within two minutes it is `202
 *   pending`; after that it is stale and looked for by its marker, and the issue GitHub made is linked, never posted twice
 *   (`work-item-github.integration.test.ts`). An accepted limit: GitHub's refusal (`403`, `422`) arriving after the deadline
 *   cannot be written either, so the operation stays undecided and, nothing being found by its marker, ends refused as
 *   `not-created` on the give-up path, fifteen minutes on; nothing is posted again meanwhile, and the item may then open one.
 * - **Audited by identifier**: who, which repository, which number — never a title or a body.
 */
import {
  GITHUB_ISSUE_BODY_MAX,
  GITHUB_ISSUE_TITLE_MAX,
  GitHubLink,
  githubIssueMarker,
  itemKeyOf,
  type CreateWorkItemGitHubIssueRequest,
  type LinkWorkItemGitHubRequest,
  type PushLocale,
  type WorkItemGitHub,
  type WorkItemGitHubIssueOutcome,
  type WorkItemGitHubLink,
} from '@purlay/types';
import { recordAudit } from '../../modules/audit/audit';
import {
  asCaller,
  installationOf,
  installationTokenOf,
  personOf,
  repositoriesOf,
} from '../../modules/github/access';
import { requireApp, type GitHubAppDependencies } from '../../modules/github/app';
import {
  answered,
  contentDigest,
  endedRow,
  markedBody,
  post,
  type IssueOnGitHub,
  type IssueOperationStore,
} from '../../modules/github/issue-operations';
import { DAY_MS, type Clock } from '../../platform/clock';
import { AppError } from '../../platform/errors';
import type { WorkspaceContext } from '../../platform/tenancy';
import { atomicallyAsCaller } from '../../modules/auth/sessions';
import { atomicallyOn } from '../../platform/transactions';
import { cutAt, ideaSections, wordsOf } from './ideas/idea-convert';
import { invalid, itemNotFound, requireItemId } from './item-row';
import { liveItems } from './live-items';
import { yieldGitHubWork } from './trash-links';
import { languageOf } from './projects';
import type { ProjectsDb, ProjectsTx } from './schema';

/** The App's connection is the core's (D-461); what Projects writes of an issue is in its own tables, through `ProjectsDb`. */
export interface WorkItemGitHubDependencies extends Omit<GitHubAppDependencies, 'database'> {
  readonly database: ProjectsDb;
}

/** How long an operation is kept after its last change: as long as a lost answer can still be looked for, as chat's. */
export const GITHUB_OPERATIONS_KEPT_DAYS = 30;
/** The most operations one sweep's statement deletes. */
export const GITHUB_OPERATIONS_SWEEP_BATCH = 1_000;

/** The heading of an epic's sub-items in its issue, in the sender's language. */
const SUB_ITEMS: Readonly<Record<PushLocale, string>> = { en: 'Sub-items', tr: 'Alt işler' };

const notIdeaWork = (): AppError =>
  new AppError({
    code: 'WORK_ITEM_NOT_IDEA_WORK',
    message:
      'Only the work an idea decided Do became — its single item or its epic — goes to GitHub.',
  });

const alreadyLinked = (): AppError =>
  new AppError({
    code: 'WORK_ITEM_GITHUB_LINKED',
    message: 'This item already has its GitHub issue, or one is being opened for it.',
  });

const linkedElsewhere = (): AppError =>
  new AppError({
    code: 'GITHUB_WORK_LINKED_ELSEWHERE',
    message: 'That GitHub issue or pull request is already linked to another item.',
  });

const requestConflict = (): AppError =>
  new AppError({
    code: 'GITHUB_REQUEST_CONFLICT',
    message: 'That request id was used for something else. Start again.',
  });

interface Operation {
  readonly id: string;
  readonly workspace_id: string;
  readonly work_item_id: string;
  readonly actor_id: string | null;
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

const LINK_COLUMNS = [
  'work_item_id',
  'repository_id',
  'repository_full_name',
  'kind',
  'number',
  'title',
  'state',
  'origin',
] as const;

interface LinkRow {
  readonly work_item_id: string;
  readonly repository_id: string;
  readonly repository_full_name: string;
  readonly kind: string;
  readonly number: number;
  readonly title: string;
  readonly state: string;
  readonly origin: string;
}

/** A link as the contract says it; the address is built from its parts, never taken from GitHub's words. */
const linkOf = (row: LinkRow): WorkItemGitHubLink => {
  const kind = row.kind === 'pull' ? 'pull' : 'issue';
  return {
    workItemId: row.work_item_id,
    repository: row.repository_full_name,
    kind,
    number: row.number,
    title: row.title,
    state: row.state === 'merged' ? 'merged' : row.state === 'closed' ? 'closed' : 'open',
    origin: row.origin === 'created' ? 'created' : 'linked',
    url: `https://github.com/${row.repository_full_name}/${kind === 'pull' ? 'pull' : 'issues'}/${String(row.number)}`,
  };
};

/** What was asked, never the words: the item and the repository. */
const digestOf = (itemId: string, repositoryId: number): string =>
  contentDigest([itemId, repositoryId]);

type Created = Extract<WorkItemGitHubIssueOutcome, { status: 'created' }>;

/** One of the work an idea became, with its key while it is in a project. */
interface WorkPart {
  readonly id: string;
  readonly title: string;
  readonly key: string | null;
}

/** The idea an item is the work of, and all of that work, its first (the shallowest) first. */
interface IdeaWork {
  readonly idea: {
    readonly id: string;
    readonly status: string;
    readonly decision: string | null;
    readonly decision_reason: string | null;
  };
  readonly items: readonly WorkPart[];
}

const ideaWorkOf = async (
  transaction: ProjectsTx,
  workspaceId: string,
  itemId: string,
): Promise<IdeaWork | null> => {
  const idea = await transaction
    .selectFrom('idea_work_items')
    .innerJoin('ideas', 'ideas.id', 'idea_work_items.idea_id')
    .select(['ideas.id', 'ideas.status', 'ideas.decision', 'ideas.decision_reason'])
    .where('idea_work_items.work_item_id', '=', itemId)
    .where('idea_work_items.workspace_id', '=', workspaceId)
    .executeTakeFirst();
  if (idea === undefined) return null;
  const rows = await transaction
    .selectFrom('idea_work_items')
    .innerJoin(liveItems(), 'work_items.id', 'idea_work_items.work_item_id')
    .leftJoin('projects', 'projects.id', 'work_items.project_id')
    .select(['work_items.id', 'work_items.title', 'work_items.number', 'projects.key'])
    .where('idea_work_items.idea_id', '=', idea.id)
    .orderBy('work_items.depth')
    .orderBy('work_items.number')
    .orderBy('work_items.id')
    .execute();
  return {
    idea,
    items: rows.map((row) => ({
      id: row.id,
      title: row.title,
      key: row.key === null || row.number === null ? null : itemKeyOf(row.key, row.number),
    })),
  };
};

/** Whether the item is the idea's first work, of an idea still decided Yap (D-454 §2). */
const reachesGitHub = (work: IdeaWork | null, itemId: string): work is IdeaWork =>
  work !== null &&
  work.items[0]?.id === itemId &&
  work.idea.status === 'decided' &&
  work.idea.decision === 'do';

/** Where the item stands: there (else `404`), the idea's work it is, its link, and its undecided operation. */
interface Standing {
  readonly projectId: string | null;
  readonly work: IdeaWork | null;
  readonly link: LinkRow | undefined;
  readonly undecided: Operation | undefined;
}

const standingOf = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  itemId: string,
): Promise<Standing> => {
  requireItemId(itemId);
  const item = await transaction
    .selectFrom(liveItems())
    .select('project_id')
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  return {
    projectId: item.project_id,
    work: await ideaWorkOf(transaction, context.workspaceId, itemId),
    link: await transaction
      .selectFrom('work_item_github_links')
      .select(LINK_COLUMNS)
      .where('work_item_id', '=', itemId)
      .executeTakeFirst(),
    undecided: await transaction
      .selectFrom('work_item_github_operations')
      .selectAll()
      .where('work_item_id', '=', itemId)
      .where('status', 'in', ['pending', 'unknown'])
      .executeTakeFirst(),
  };
};

/**
 * The idea, held for share so its decision does not change under the write, then the item for update (`lock-order.ts`: ideas
 * before items), and where the item stands read again under them. Gone is `404`; not the idea's first work decided Yap, `409`.
 */
const holdForGitHub = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  itemId: string,
): Promise<Standing & { readonly work: IdeaWork }> => {
  requireItemId(itemId);
  const seen = await ideaWorkOf(transaction, context.workspaceId, itemId);
  if (seen !== null)
    await transaction
      .selectFrom('ideas')
      .select('id')
      .where('id', '=', seen.idea.id)
      .forShare()
      .execute();
  const item = await transaction
    .selectFrom(liveItems())
    .select('id')
    .where('id', '=', itemId)
    .where('workspace_id', '=', context.workspaceId)
    .forUpdate()
    .executeTakeFirst();
  if (item === undefined) throw itemNotFound();
  const standing = await standingOf(transaction, context, itemId);
  if (!reachesGitHub(standing.work, itemId)) throw notIdeaWork();
  return { ...standing, work: standing.work };
};

/** The issue the item would open: its title, and the idea's words in the sender's language, cut to GitHub's room. */
const issueOf = async (
  transaction: ProjectsTx,
  userId: string,
  work: IdeaWork,
): Promise<{ readonly title: string; readonly body: string }> => {
  const [first, ...under] = work.items;
  if (first === undefined) throw new Error('the work of an idea holds no item');
  const language = await languageOf(transaction, userId);
  const sections = ideaSections(
    await wordsOf(transaction, work.idea.id),
    work.idea.decision_reason,
    language,
  );
  const head = [first.key === null ? 'Purlay' : `Purlay: ${first.key}`, sections.key].join(' · ');
  const subItems =
    under.length === 0
      ? []
      : [
          [
            `${SUB_ITEMS[language]}:`,
            ...under.map((part) => `- ${part.key === null ? '' : `${part.key} `}${part.title}`),
          ].join('\n'),
        ];
  return {
    title: cutAt(first.title, GITHUB_ISSUE_TITLE_MAX),
    body: cutAt(
      [
        head,
        ...(sections.note === null ? [] : [sections.note]),
        ...sections.bug,
        sections.decision,
        ...subItems,
      ].join('\n\n'),
      GITHUB_ISSUE_BODY_MAX,
    ),
  };
};

/**
 * The repository offered first (D-454 §5): the one the newest issue opened for ideas' work in the item's project went to. None
 * for an item in no project, or a project whose ideas' work opened none.
 */
const defaultRepositoryOf = async (
  transaction: ProjectsTx,
  context: Pick<WorkspaceContext, 'workspaceId'>,
  projectId: string | null,
): Promise<WorkItemGitHub['defaultRepository']> => {
  if (projectId === null) return null;
  const last = await transaction
    .selectFrom('work_item_github_links')
    .innerJoin(liveItems(), 'work_items.id', 'work_item_github_links.work_item_id')
    .innerJoin(
      'idea_work_items',
      'idea_work_items.work_item_id',
      'work_item_github_links.work_item_id',
    )
    .select(['work_item_github_links.repository_id', 'work_item_github_links.repository_full_name'])
    .where('work_item_github_links.workspace_id', '=', context.workspaceId)
    .where('work_items.project_id', '=', projectId)
    .where('work_item_github_links.origin', '=', 'created')
    .orderBy('work_item_github_links.created_at', 'desc')
    .orderBy('work_item_github_links.work_item_id', 'desc')
    .limit(1)
    .executeTakeFirst();
  return last === undefined
    ? null
    : { id: Number(last.repository_id), fullName: last.repository_full_name };
};

/** `GET …/work-items/:itemId/github` — the item's link, the repository offered first, and the issue it would open. */
export const workItemGitHub = async (
  dependencies: Pick<WorkItemGitHubDependencies, 'database' | 'app'>,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  itemId: string,
): Promise<WorkItemGitHub> => {
  requireApp(dependencies.app);
  return await atomicallyOn(dependencies.database)(async (transaction) => {
    const standing = await standingOf(transaction, context, itemId);
    return {
      link: standing.link === undefined ? null : linkOf(standing.link),
      defaultRepository: await defaultRepositoryOf(transaction, context, standing.projectId),
      issue:
        standing.link === undefined && reachesGitHub(standing.work, itemId)
          ? await issueOf(transaction, context.userId, standing.work)
          : null,
    };
  });
};

const operationOf = async (
  database: ProjectsDb,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  clientRequestId: string,
): Promise<Operation | undefined> =>
  await database
    .selectFrom('work_item_github_operations')
    .selectAll()
    .where('workspace_id', '=', context.workspaceId)
    .where('actor_id', '=', context.userId)
    .where('client_request_id', '=', clientRequestId)
    .executeTakeFirst();

/**
 * What a created operation came to: the item's link to its issue, or — when the issue was linked to another item while it was
 * being found — the refusal that says so. An item's link and an undecided operation exclude each other, so the item holds no
 * other link.
 */
const createdOutcome = async (
  executor: ProjectsDb,
  operation: Pick<Operation, 'work_item_id' | 'repository_id'>,
  issueNumber: number,
): Promise<Created> => {
  const link = await executor
    .selectFrom('work_item_github_links')
    .select(LINK_COLUMNS)
    .where('work_item_id', '=', operation.work_item_id)
    .executeTakeFirst();
  if (link === undefined) throw linkedElsewhere();
  if (
    link.kind !== 'issue' ||
    link.number !== issueNumber ||
    link.repository_id !== operation.repository_id
  )
    throw alreadyLinked();
  return { status: 'created', link: linkOf(link) };
};

/**
 * The issue exists: the operation is `created`, the item linked and the trail told, all or none, under the item's lock. The
 * link names the operation's actor, whoever's request found it. An item deleted meanwhile took its operation with it: `404`,
 * and the issue stays on GitHub. A GitHub item already linked to another item leaves the operation created and is `409`.
 */
const finish = async (
  dependencies: Pick<WorkItemGitHubDependencies, 'database' | 'clock'>,
  operation: Operation,
  issue: IssueOnGitHub,
): Promise<Created> => {
  const { database, clock } = dependencies;
  const done = await atomicallyAsCaller(database, clock, async (transaction) => {
    const item = await transaction
      .selectFrom(liveItems())
      .select('id')
      .where('id', '=', operation.work_item_id)
      .where('workspace_id', '=', operation.workspace_id)
      .forUpdate()
      .executeTakeFirst();
    if (item === undefined) return 'gone' as const;
    const now = clock.now();
    await transaction
      .updateTable('work_item_github_operations')
      .set({ status: 'created', reason: null, issue_number: issue.number, updated_at: now })
      .where('id', '=', operation.id)
      .execute();
    await yieldGitHubWork(transaction, {
      workspaceId: operation.workspace_id,
      repositoryId: operation.repository_id,
      kind: 'issue',
      number: issue.number,
    });
    const row = await transaction
      .insertInto('work_item_github_links')
      .values({
        work_item_id: operation.work_item_id,
        workspace_id: operation.workspace_id,
        repository_id: operation.repository_id,
        repository_full_name: operation.repository_full_name,
        kind: 'issue',
        number: issue.number,
        title: cutAt(issue.title, GITHUB_ISSUE_TITLE_MAX),
        state: issue.state,
        state_at: issue.updatedAt,
        origin: 'created',
        created_by: operation.actor_id,
        created_at: now,
      })
      // A second finish of one operation, or the issue linked to another item meanwhile: said below, from what is there.
      .onConflict((conflict) => conflict.doNothing())
      .returning(LINK_COLUMNS)
      .executeTakeFirst();
    if (row === undefined) return 'answered' as const;
    await recordAudit(transaction, clock, {
      workspaceId: operation.workspace_id,
      actorUserId: operation.actor_id,
      action: 'work_item.issue_created',
      targetType: 'work_item',
      targetId: operation.work_item_id,
      metadata: {
        repository: operation.repository_full_name,
        number: String(issue.number),
        kind: 'issue',
      },
    });
    return linkOf(row);
  });
  if (done === 'gone') throw itemNotFound();
  if (done === 'answered') return await createdOutcome(database, operation, issue.number);
  return { status: 'created', link: done };
};

/** Projects' operations and links, as the core's rules of a recoverable issue keep them (D-454 §3). */
const storeOf = (
  dependencies: Pick<WorkItemGitHubDependencies, 'database' | 'clock'>,
): IssueOperationStore<Operation, Created> => ({
  settle: async (operation, end): Promise<void> => {
    await dependencies.database
      .updateTable('work_item_github_operations')
      .set(endedRow(end, dependencies.clock.now()))
      .where('id', '=', operation.id)
      // A finish made meanwhile, by another request that found the issue, stands.
      .where('status', 'in', ['pending', 'unknown'])
      .execute();
  },
  drop: async (operation): Promise<void> => {
    await dependencies.database
      .deleteFrom('work_item_github_operations')
      .where('id', '=', operation.id)
      .execute();
  },
  finish: async (operation, issue) => await finish(dependencies, operation, issue),
  created: async (operation) =>
    await createdOutcome(dependencies.database, operation, operation.issue_number ?? 0),
});

/**
 * An operation already made, answered as it stands; never asks whether the caller may write to GitHub. `digest` is the
 * caller's own request's: the same id with another item or repository is a conflict. Another decider's undecided operation of
 * the item is answered with no digest: theirs is the one being made.
 */
const replay = async (
  dependencies: WorkItemGitHubDependencies,
  callerId: string,
  operation: Operation,
  digest: string | null,
): Promise<WorkItemGitHubIssueOutcome> => {
  if (digest !== null && operation.content_digest !== digest) throw requestConflict();
  return await answered(dependencies, storeOf(dependencies), callerId, operation);
};

/**
 * Claims the item's operation, under the idea's and the item's locks: the caller's own request made meanwhile is answered as
 * it stands, another decider's undecided operation is answered as theirs, a link is `409`; otherwise the operation is inserted
 * `pending` with the words it sends.
 */
const claim = async (
  dependencies: Pick<WorkItemGitHubDependencies, 'database' | 'clock'>,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  itemId: string,
  input: CreateWorkItemGitHubIssueRequest,
  repository: { readonly id: number; readonly fullName: string },
  digest: string,
): Promise<
  | { readonly mine: Operation }
  | { readonly theirs: Operation }
  | {
      readonly claimed: Operation;
      readonly issue: { readonly title: string; readonly body: string };
    }
> =>
  await atomicallyOn(dependencies.database)(async (transaction) => {
    const held = await holdForGitHub(transaction, context, itemId);
    const mine = await operationOf(transaction, context, input.clientRequestId);
    if (mine !== undefined) return { mine };
    if (held.link !== undefined) throw alreadyLinked();
    if (held.undecided !== undefined) return { theirs: held.undecided };
    const now = dependencies.clock.now();
    const claimed = await transaction
      .insertInto('work_item_github_operations')
      .values({
        id: crypto.randomUUID(),
        workspace_id: context.workspaceId,
        work_item_id: itemId,
        actor_id: context.userId,
        client_request_id: input.clientRequestId,
        content_digest: digest,
        repository_id: repository.id,
        repository_full_name: repository.fullName,
        marker: githubIssueMarker(input.clientRequestId),
        status: 'pending',
        created_at: now,
        updated_at: now,
      })
      // The same request id claimed for another item at once: that claim, read once it is committed, is the caller's.
      .onConflict((conflict) =>
        conflict.columns(['workspace_id', 'actor_id', 'client_request_id']).doNothing(),
      )
      .returningAll()
      .executeTakeFirst();
    if (claimed === undefined) {
      const raced = await operationOf(transaction, context, input.clientRequestId);
      if (raced === undefined) throw new Error('a claim lost to one that is not there');
      return { mine: raced };
    }
    return { claimed, issue: await issueOf(transaction, context.userId, held.work) };
  });

/**
 * `POST …/work-items/:itemId/github` — an issue opened for the item, as the caller, in the repository they chose. Everything is
 * checked again as it is sent: the item and its idea, the installation, and that GitHub still lists the repository for them.
 */
export const createWorkItemIssue = async (
  dependencies: WorkItemGitHubDependencies,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  itemId: string,
  input: CreateWorkItemGitHubIssueRequest,
): Promise<WorkItemGitHubIssueOutcome> => {
  requireApp(dependencies.app);
  const { database } = dependencies;
  const { userId } = context;
  requireItemId(itemId);
  const digest = digestOf(itemId, input.repositoryId);
  const known = await operationOf(database, context, input.clientRequestId);
  // Before GitHub is asked, or an earlier answer given again: the item is here; then it is the idea's work, has no issue, and none
  // is being opened. An item in the trash keeps its operation and is not here.
  const standing = await atomicallyOn(database)(
    async (transaction) => await standingOf(transaction, context, itemId),
  );
  if (known !== undefined) return await replay(dependencies, userId, known, digest);
  if (!reachesGitHub(standing.work, itemId)) throw notIdeaWork();
  if (standing.link !== undefined) throw alreadyLinked();
  if (standing.undecided !== undefined)
    return await replay(dependencies, userId, standing.undecided, null);

  const installation = await installationOf(database, context.workspaceId);
  const access = await asCaller(dependencies, userId, async () => {
    const person = await personOf(dependencies, userId);
    // Still listed by GitHub for this person now, not only when the step was opened.
    const repositories = await repositoriesOf(dependencies, installation.installationId, person);
    return {
      person,
      repository: repositories.find((candidate) => candidate.id === input.repositoryId),
    };
  });
  if (access.repository === undefined) return { status: 'refused', reason: 'no-access' };
  const claimed = await claim(dependencies, context, itemId, input, access.repository, digest);
  if ('mine' in claimed) return await replay(dependencies, userId, claimed.mine, digest);
  if ('theirs' in claimed) return await replay(dependencies, userId, claimed.theirs, null);

  const operation = claimed.claimed;
  return await post(dependencies, storeOf(dependencies), userId, access.person, operation, {
    title: claimed.issue.title,
    body: markedBody(claimed.issue.body, operation.marker),
  });
};

/** The contract's own pattern for an address, so what is accepted and what is taken apart cannot differ. */
const WORK_ADDRESS = new RegExp(GitHubLink.pattern ?? '^$');

/**
 * Whether a link is to the repository and number named: a number is one issue or pull request of a repository. By name, for
 * the look before GitHub is asked; by id once GitHub has said which repository it is, so a rename does not make it another.
 */
const isNamedWork = (
  link: Pick<LinkRow, 'repository_full_name' | 'number'>,
  fullName: string,
  number: number,
): boolean =>
  link.repository_full_name.toLowerCase() === fullName.toLowerCase() && link.number === number;

const isSameWork = (
  link: Pick<LinkRow, 'repository_id' | 'number'>,
  repositoryId: number,
  number: number,
): boolean => Number(link.repository_id) === repositoryId && link.number === number;

/**
 * `POST …/work-items/:itemId/github/link` — an issue or pull request that exists, linked to the item. Read with the
 * installation's token, so what every member is shown survives the person; the person's own access decides whether they may
 * name it — the repository must be one GitHub lists for them — so a private title is never had by naming it, and the answer is
 * the same whether it does not exist or may not be reached. Nothing is written to GitHub.
 */
export const linkWorkItemGitHub = async (
  dependencies: WorkItemGitHubDependencies,
  context: Pick<WorkspaceContext, 'workspaceId' | 'userId'>,
  itemId: string,
  input: LinkWorkItemGitHubRequest,
): Promise<{ readonly link: WorkItemGitHubLink; readonly created: boolean }> => {
  requireApp(dependencies.app);
  const { database, clock } = dependencies;
  const parts = WORK_ADDRESS.exec(input.url);
  if (parts === null) throw invalid('url', 'That is not an issue or pull request address.');
  const [, owner = '', name = '', , digits = ''] = parts;
  const named = { fullName: `${owner}/${name}`, number: Number(digits) };
  const standing = await atomicallyOn(database)(
    async (transaction) => await standingOf(transaction, context, itemId),
  );
  if (!reachesGitHub(standing.work, itemId)) throw notIdeaWork();
  // Linked by the name asked: answered as it is. Another number is other work, said before GitHub is asked; the same number
  // under another name may be the same work renamed, which only GitHub says. A number is one issue or pull request of a
  // repository, so an issue's address for a pull request's number is not other work.
  if (standing.link !== undefined) {
    if (isNamedWork(standing.link, named.fullName, named.number))
      return { link: linkOf(standing.link), created: false };
    if (standing.link.number !== named.number) throw alreadyLinked();
  }
  if (standing.undecided !== undefined) throw alreadyLinked();

  const installation = await installationOf(database, context.workspaceId);
  const found = await asCaller(dependencies, context.userId, async () => {
    const person = await personOf(dependencies, context.userId);
    const repositories = await repositoriesOf(dependencies, installation.installationId, person);
    const repository = repositories.find(
      (candidate) => candidate.fullName.toLowerCase() === named.fullName.toLowerCase(),
    );
    if (repository === undefined) return undefined;
    const token = await installationTokenOf(dependencies, installation.installationId);
    const work = await dependencies.api.item(token, repository.fullName, named.number);
    return work === 'missing' ? undefined : { repository, work };
  });
  if (found === undefined)
    throw invalid(
      'url',
      'GitHub has no such issue or pull request that you and the App can both reach.',
    );
  const { repository, work } = found;
  return await atomicallyAsCaller(database, clock, async (transaction) => {
    const held = await holdForGitHub(transaction, context, itemId);
    if (held.link !== undefined) {
      if (isSameWork(held.link, repository.id, work.number))
        return { link: linkOf(held.link), created: false };
      throw alreadyLinked();
    }
    if (held.undecided !== undefined) throw alreadyLinked();
    const now = clock.now();
    await yieldGitHubWork(transaction, {
      workspaceId: context.workspaceId,
      repositoryId: repository.id,
      kind: work.kind,
      number: work.number,
    });
    const row = await transaction
      .insertInto('work_item_github_links')
      .values({
        work_item_id: itemId,
        workspace_id: context.workspaceId,
        repository_id: repository.id,
        repository_full_name: repository.fullName,
        kind: work.kind,
        number: work.number,
        title: cutAt(work.title, GITHUB_ISSUE_TITLE_MAX),
        state: work.state,
        state_at: work.updatedAt,
        origin: 'linked',
        created_by: context.userId,
        created_at: now,
      })
      // The item's own link is ruled out above, under its lock: what is left is the GitHub item linked to another item.
      .onConflict((conflict) => conflict.doNothing())
      .returning(LINK_COLUMNS)
      .executeTakeFirst();
    if (row === undefined) throw linkedElsewhere();
    await recordAudit(transaction, clock, {
      workspaceId: context.workspaceId,
      actorUserId: context.userId,
      action: 'work_item.github_linked',
      targetType: 'work_item',
      targetId: itemId,
      metadata: {
        repository: repository.fullName,
        number: String(work.number),
        kind: work.kind,
      },
    });
    return { link: linkOf(row), created: true };
  });
};

/**
 * `sweep:github-operations`: a workspace's operations past `GITHUB_OPERATIONS_KEPT_DAYS` since their last change, a batch at a
 * time; answers how many went. By `idx_work_item_github_operations_updated`.
 */
export const sweepGitHubOperations = async (
  executor: ProjectsDb,
  clock: Clock,
  workspaceId: string,
): Promise<number> => {
  const before = new Date(clock.now().getTime() - GITHUB_OPERATIONS_KEPT_DAYS * DAY_MS);
  const swept = await executor
    .deleteFrom('work_item_github_operations')
    .where('id', 'in', (eb) =>
      eb
        .selectFrom('work_item_github_operations')
        .select('id')
        .where('workspace_id', '=', workspaceId)
        .where('updated_at', '<', before)
        .limit(GITHUB_OPERATIONS_SWEEP_BATCH),
    )
    .executeTakeFirst();
  return Number(swept.numDeletedRows);
};
