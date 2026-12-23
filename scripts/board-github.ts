/**
 * Every call the board scripts make to GitHub, in one place.
 *
 * `board-rules.ts` decides and `board-nodes.ts` says what an answer means; this reads
 * and writes. It is exercised against the real repository, and the callers take its
 * functions as parameters so their own tests need no network. What a wrong call would
 * cost most, the write of the board, is watched with a stub (`queue-apply.test.ts`).
 */
import {
  cardChanges,
  closersOf,
  waitsOnOf,
  type BlockerNode,
  type Card,
  type PullNode,
} from './board-nodes';
import type { BoardIssue, Stage } from './board-rules';
import type { Note } from './issues-check-run';
import type { OpenMilestone } from './release-milestone-run';

const OWNER = 'purlay';
const REPO = 'purlay';
const OWN = `${OWNER}/${REPO}`;
const PROJECT = 1;

const PAGE = 100;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The environment of the calls that touch the board. In CI the workflow's own token reads the issues and
 * cannot see an organization's project, so BOARD_TOKEN stands in for it on these calls and on no other:
 * it needs the project and nothing of the repository. By hand one `gh` sign-in does both.
 */
const boardEnv = (): Env => {
  const token = process.env['BOARD_TOKEN'];
  return token === undefined || token === '' ? process.env : { ...process.env, GH_TOKEN: token };
};

const gh = (args: readonly string[], env: Env = process.env): string => {
  const result = Bun.spawnSync(['gh', ...args], { stdout: 'pipe', stderr: 'pipe', env });
  if (result.exitCode !== 0) {
    throw new Error(`gh ${args.join(' ')} failed: ${result.stderr.toString()}`);
  }
  return result.stdout.toString();
};

export const currentUser = (): string => gh(['api', 'user', '--jq', '.login']).trim();

const REPOSITORY_REF = `repository(owner:"${OWNER}",name:"${REPO}")`;
const PROJECT_REF = `organization(login:"${OWNER}"){projectV2(number:${String(PROJECT)})`;

const graphql = (
  query: string,
  variables: Readonly<Record<string, string>> = {},
  env?: Env,
): unknown =>
  JSON.parse(
    gh(
      [
        'api',
        'graphql',
        '-f',
        `query=${query}`,
        ...Object.entries(variables).flatMap(([name, value]) => ['-f', `${name}=${value}`]),
      ],
      env,
    ),
  );

interface Page<T> {
  readonly pageInfo: { readonly hasNextPage: boolean; readonly endCursor: string | null };
  readonly nodes: readonly T[];
}

/** Runs a query that returns one connection at `path`, and follows its cursor to the end. */
const connection = <T>(query: string, pick: (data: unknown) => Page<T>, env?: Env): T[] => {
  const nodes: T[] = [];
  let cursor: string | null = null;
  for (;;) {
    const page = pick(graphql(query, cursor === null ? {} : { after: cursor }, env));
    nodes.push(...page.nodes);
    if (!page.pageInfo.hasNextPage || page.pageInfo.endCursor === null) return nodes;
    cursor = page.pageInfo.endCursor;
  }
};

interface IssueNode {
  readonly number: number;
  readonly title: string;
  readonly state: 'OPEN' | 'CLOSED';
  readonly updatedAt: string;
  readonly issueType: { readonly name: string } | null;
  readonly milestone: { readonly title: string } | null;
  readonly labels: { readonly nodes: readonly { readonly name: string }[] };
  readonly assignees: { readonly nodes: readonly { readonly login: string }[] };
  readonly blockedBy: { readonly nodes: readonly (BlockerNode | null)[] };
  /** A value of a field that is not a single choice comes back as an empty object. */
  readonly issueFieldValues: {
    readonly nodes: readonly {
      readonly name?: string;
      readonly field?: { readonly name?: string };
    }[];
  } | null;
}

/** GitHub allows an issue at most 50 blockers. */
const ISSUE_FIELDS = `number title state updatedAt issueType{name} milestone{title}
  labels(first:30){nodes{name}} assignees(first:10){nodes{login}}
  blockedBy(first:50){nodes{number state repository{nameWithOwner}}}
  issueFieldValues(first:20){nodes{... on IssueFieldSingleSelectValue{name field{... on IssueFieldSingleSelect{name}}}}}`;

/** By the field's name: Priority and Effort both have a High, a Medium and a Low. */
const fieldOf = (node: IssueNode, field: 'Priority' | 'Effort'): string | null =>
  node.issueFieldValues?.nodes.find((value) => value.field?.name === field)?.name ?? null;

const toBoardIssue = (node: IssueNode, closing: readonly number[]): BoardIssue => ({
  number: node.number,
  title: node.title,
  state: node.state,
  type: node.issueType?.name ?? null,
  priority: fieldOf(node, 'Priority'),
  effort: fieldOf(node, 'Effort'),
  milestone: node.milestone?.title ?? null,
  labels: node.labels.nodes.map((l) => l.name),
  assignees: node.assignees.nodes.map((a) => a.login),
  waitsOn: waitsOnOf(node.blockedBy.nodes, OWN),
  closingPullRequests: closing,
  updatedAt: node.updatedAt,
});

/** Issue number → the open pull requests that would close it. */
const openClosers = (): Map<number, number[]> =>
  closersOf(
    connection<PullNode>(
      `query($after:String){${REPOSITORY_REF}{
      pullRequests(states:OPEN,first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{number closingIssuesReferences(first:20){nodes{number repository{nameWithOwner}}}}}}}`,
      (data) =>
        (data as { data: { repository: { pullRequests: Page<PullNode> } } }).data.repository
          .pullRequests,
    ),
    OWN,
  );

/** Every open issue. A closed one is on no list: GitHub says beside each blocker whether it is still open. */
export const fetchIssues = (): BoardIssue[] => {
  const closers = openClosers();
  const nodes = connection<IssueNode>(
    `query($after:String){${REPOSITORY_REF}{
      issues(states:OPEN,first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{${ISSUE_FIELDS}}}}}`,
    (data) =>
      (data as { data: { repository: { issues: Page<IssueNode> } } }).data.repository.issues,
  );
  return nodes.map((node) => toBoardIssue(node, closers.get(node.number) ?? []));
};

/** A fresh read of one issue: a claim decides on this, not on the list it fetched earlier. */
export const fetchIssue = (number: number): BoardIssue => {
  const data = graphql(
    `query{${REPOSITORY_REF}{issue(number:${String(number)}){${ISSUE_FIELDS}}}}`,
  ) as { data: { repository: { issue: IssueNode | null } } };
  const node = data.data.repository.issue;
  if (node === null) throw new Error(`there is no issue #${String(number)}`);
  return toBoardIssue(node, openClosers().get(number) ?? []);
};

export const assign = (number: number, user: string): void => {
  gh(['issue', 'edit', String(number), '-R', `${OWNER}/${REPO}`, '--add-assignee', user]);
};

export const unassign = (number: number, user: string): void => {
  gh(['issue', 'edit', String(number), '-R', `${OWNER}/${REPO}`, '--remove-assignee', user]);
};

interface CommentNode extends Note {
  readonly author: { readonly __typename: string; readonly login: string } | null;
}

/** What the workflow's token writes as. The type counts: a person's login could be the same word. */
const isWorkflows = (comment: CommentNode): boolean =>
  comment.author?.__typename === 'Bot' && comment.author.login === 'github-actions';

const COMMENT_FIELDS = 'pageInfo{hasNextPage endCursor} nodes{id body author{__typename login}}';

const workflowsOf = (comments: readonly CommentNode[]): Note[] =>
  comments.filter(isWorkflows).map(({ id, body }) => ({ id, body }));

/** The comments the workflow wrote on one issue: the ones it may rewrite, never a person's. */
const fetchWorkflowComments = (number: number): Note[] =>
  workflowsOf(
    connection<CommentNode>(
      `query($after:String){${REPOSITORY_REF}{issue(number:${String(number)}){
      comments(first:${String(PAGE)},after:$after){${COMMENT_FIELDS}}}}}`,
      (data) =>
        (data as { data: { repository: { issue: { comments: Page<CommentNode> } } } }).data
          .repository.issue.comments,
    ),
  );

/**
 * The workflow's comments on every open issue, a hundred issues a request; an issue with more comments
 * than one page holds, or opened since, is asked about when somebody wants it.
 */
export const workflowComments = (): ((issue: number) => readonly Note[]) => {
  const issues = connection<{
    readonly number: number;
    readonly comments: Page<CommentNode>;
  }>(
    `query($after:String){${REPOSITORY_REF}{
      issues(states:OPEN,first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{number comments(first:${String(PAGE)}){${COMMENT_FIELDS}}}}}}`,
    (data) =>
      (
        data as {
          data: { repository: { issues: Page<{ number: number; comments: Page<CommentNode> }> } };
        }
      ).data.repository.issues,
  );
  const known = new Map(
    issues
      .filter(({ comments }) => !comments.pageInfo.hasNextPage)
      .map(({ number, comments }) => [number, workflowsOf(comments.nodes)]),
  );
  return (issue) => known.get(issue) ?? fetchWorkflowComments(issue);
};

export const addComment = (number: number, body: string): void => {
  gh(['issue', 'comment', String(number), '-R', `${OWNER}/${REPO}`, '--body', body]);
};

export const rewriteComment = (id: string, body: string): void => {
  graphql(
    'mutation($id:ID!,$body:String!){updateIssueComment(input:{id:$id,body:$body}){issueComment{id}}}',
    { id, body },
  );
};

/** Every open milestone, with the issues still open in it. */
export const fetchOpenMilestones = (): OpenMilestone[] =>
  connection<{
    readonly number: number;
    readonly title: string;
    readonly issues: { readonly totalCount: number };
  }>(
    `query($after:String){${REPOSITORY_REF}{
      milestones(states:OPEN,first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{number title issues(states:OPEN){totalCount}}}}}`,
    (data) =>
      (
        data as {
          data: {
            repository: {
              milestones: Page<{ number: number; title: string; issues: { totalCount: number } }>;
            };
          };
        }
      ).data.repository.milestones,
  ).map(({ number, title, issues }) => ({ number, title, openIssues: issues.totalCount }));

/** The tags of the releases that are out: no draft, no pre-release. */
export const fetchReleasedTags = (): string[] =>
  gh([
    'api',
    '--paginate',
    `repos/${OWNER}/${REPO}/releases?per_page=${String(PAGE)}`,
    '--jq',
    '.[] | select((.draft or .prerelease) | not) | .tag_name',
  ])
    .split('\n')
    .filter((tag) => tag !== '');

export const closeMilestone = (number: number): void => {
  gh([
    'api',
    '-X',
    'PATCH',
    `repos/${OWNER}/${REPO}/milestones/${String(number)}`,
    '-f',
    'state=closed',
  ]);
};

interface ItemNode {
  readonly id: string;
  /** Empty for a draft or a pull request, null for what the token may not see. */
  readonly content: {
    readonly number?: number;
    readonly state?: string;
    readonly repository?: { readonly nameWithOwner: string };
  } | null;
  readonly fieldValueByName: { readonly name: string } | null;
}

const toCards = ({ id, content, fieldValueByName }: ItemNode): Card[] =>
  content?.number === undefined || content.repository === undefined
    ? []
    : [
        {
          item: id,
          repository: content.repository.nameWithOwner,
          number: content.number,
          closed: content.state === 'CLOSED',
          status: fieldValueByName?.name ?? null,
        },
      ];

interface StatusField {
  readonly id: string;
  readonly name: string;
  readonly options?: readonly { readonly id: string; readonly name: string }[];
}

interface Project {
  readonly id: string;
  readonly fields: { readonly nodes: readonly StatusField[] };
}

const fetchProject = (): Project => {
  const head = graphql(
    `query{${PROJECT_REF}{id fields(first:30){nodes{... on ProjectV2SingleSelectField{id name options{id name}}}}}}}`,
    {},
    boardEnv(),
  ) as { data: { organization: { projectV2: Project } } };
  return head.data.organization.projectV2;
};

/** The board's own copy of an issue the board does not have yet. Returns its item id. */
const addToBoard = (projectId: string, number: number): string => {
  const issue = graphql(`query{${REPOSITORY_REF}{issue(number:${String(number)}){id}}}`) as {
    data: { repository: { issue: { id: string } } };
  };
  const added = graphql(
    `mutation{addProjectV2ItemById(input:{projectId:"${projectId}",
      contentId:"${issue.data.repository.issue.id}"}){item{id}}}`,
    {},
    boardEnv(),
  ) as { data: { addProjectV2ItemById: { item: { id: string } } } };
  return added.data.addProjectV2ItemById.item.id;
};

/** Writes the stages to the board's Status (`cardChanges` says what), and returns how many cards changed. */
export const writeStages = (stages: ReadonlyMap<number, Stage | null>): number => {
  const { id: projectId, fields } = fetchProject();
  const status = fields.nodes.find((f) => f.name === 'Status');
  if (!status?.options) throw new Error('the board has no Status field');
  const optionId = (name: Stage | 'Done'): string => {
    const found = status.options?.find((o) => o.name === name);
    if (!found) throw new Error(`Status has no option ${name}`);
    return found.id;
  };

  const items = connection<ItemNode>(
    `query($after:String){${PROJECT_REF}{items(first:${String(PAGE)},after:$after){
      pageInfo{hasNextPage endCursor}
      nodes{id content{... on Issue{number state repository{nameWithOwner}}} fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}`,
    (data) =>
      (data as { data: { organization: { projectV2: { items: Page<ItemNode> } } } }).data
        .organization.projectV2.items,
    boardEnv(),
  );

  const set = (itemId: string, want: Stage | 'Done'): void => {
    graphql(
      `mutation{updateProjectV2ItemFieldValue(input:{projectId:"${projectId}",
        itemId:"${itemId}",fieldId:"${status.id}",value:{singleSelectOptionId:"${optionId(want)}"}}){
        projectV2Item{id}}}`,
      {},
      boardEnv(),
    );
  };
  const clear = (itemId: string): void => {
    graphql(
      `mutation{clearProjectV2ItemFieldValue(input:{projectId:"${projectId}",
        itemId:"${itemId}",fieldId:"${status.id}"}){projectV2Item{id}}}`,
      {},
      boardEnv(),
    );
  };

  const changes = cardChanges(items.flatMap(toCards), stages, OWN);
  for (const change of changes) {
    if (change.kind === 'clear') clear(change.item);
    else if (change.kind === 'set') set(change.item, change.want);
    else set(addToBoard(projectId, change.number), change.want);
  }
  return changes.length;
};
