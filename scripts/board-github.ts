/**
 * Every call the board scripts make to GitHub, in one place.
 *
 * `board-rules.ts` decides; this reads and writes. It is exercised against the
 * real repository (a fake of `gh` would only test the fake), and the callers take
 * its functions as parameters so their own tests need no network.
 */
import type { BoardIssue, Stage } from './board-rules';
import type { Note } from './issues-check-run';
import type { OpenMilestone } from './release-milestone-run';

const OWNER = 'purlay';
const REPO = 'purlay';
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
  readonly blockedBy: {
    readonly nodes: readonly { readonly number: number; readonly state: 'OPEN' | 'CLOSED' }[];
  };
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
  blockedBy(first:50){nodes{number state}}
  issueFieldValues(first:20){nodes{... on IssueFieldSingleSelectValue{name field{... on IssueFieldSingleSelect{name}}}}}`;

/** By the field's name: Effort has a High, a Medium and a Low as well. */
const priorityOf = (node: IssueNode): string | null =>
  node.issueFieldValues?.nodes.find((value) => value.field?.name === 'Priority')?.name ?? null;

const toBoardIssue = (node: IssueNode, closing: readonly number[]): BoardIssue => ({
  number: node.number,
  title: node.title,
  state: node.state,
  type: node.issueType?.name ?? null,
  priority: priorityOf(node),
  milestone: node.milestone?.title ?? null,
  labels: node.labels.nodes.map((l) => l.name),
  assignees: node.assignees.nodes.map((a) => a.login),
  waitsOn: node.blockedBy.nodes.filter((b) => b.state === 'OPEN').map((b) => b.number),
  closingPullRequests: closing,
  updatedAt: node.updatedAt,
});

interface PullNode {
  readonly number: number;
  readonly closingIssuesReferences: { readonly nodes: readonly { readonly number: number }[] };
}

/** Open pull requests, as: issue number → the pull requests that would close it. */
const openClosers = (): Map<number, number[]> => {
  const pulls = connection<PullNode>(
    `query($after:String){${REPOSITORY_REF}{
      pullRequests(states:OPEN,first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{number closingIssuesReferences(first:20){nodes{number}}}}}}`,
    (data) =>
      (data as { data: { repository: { pullRequests: Page<PullNode> } } }).data.repository
        .pullRequests,
  );
  const closers = new Map<number, number[]>();
  for (const pull of pulls) {
    for (const { number } of pull.closingIssuesReferences.nodes) {
      closers.set(number, [...(closers.get(number) ?? []), pull.number]);
    }
  }
  return closers;
};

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

/** The comments the workflow wrote on an issue: the ones it may rewrite, never a person's. */
export const fetchWorkflowComments = (number: number): Note[] =>
  connection<CommentNode>(
    `query($after:String){${REPOSITORY_REF}{issue(number:${String(number)}){
      comments(first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{id body author{__typename login}}}}}}`,
    (data) =>
      (data as { data: { repository: { issue: { comments: Page<CommentNode> } } } }).data.repository
        .issue.comments,
  )
    .filter(isWorkflows)
    .map(({ id, body }) => ({ id, body }));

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
  readonly content: { readonly number?: number; readonly state?: string } | null;
  readonly fieldValueByName: { readonly name: string } | null;
}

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

/**
 * Writes the stages to the board's Status. An open issue the board does not hold yet is added first,
 * and an issue already closed is shown as Done (nothing else closes a card). Items already showing the
 * wanted value are left alone. Returns how many items changed.
 */
export const writeStages = (stages: ReadonlyMap<number, Stage>): number => {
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
      nodes{id content{... on Issue{number state}} fieldValueByName(name:"Status"){... on ProjectV2ItemFieldSingleSelectValue{name}}}}}}}`,
    (data) =>
      (data as { data: { organization: { projectV2: { items: Page<ItemNode> } } } }).data
        .organization.projectV2.items,
    boardEnv(),
  );

  let changed = 0;
  const set = (itemId: string, want: Stage | 'Done'): void => {
    graphql(
      `mutation{updateProjectV2ItemFieldValue(input:{projectId:"${projectId}",
        itemId:"${itemId}",fieldId:"${status.id}",value:{singleSelectOptionId:"${optionId(want)}"}}){
        projectV2Item{id}}}`,
      {},
      boardEnv(),
    );
    changed += 1;
  };

  const held = new Set<number>();
  for (const item of items) {
    const number = item.content?.number;
    if (number === undefined) continue;
    held.add(number);
    const want = item.content?.state === 'CLOSED' ? 'Done' : stages.get(number);
    if (want !== undefined && item.fieldValueByName?.name !== want) set(item.id, want);
  }
  for (const [number, want] of stages) {
    if (!held.has(number)) set(addToBoard(projectId, number), want);
  }
  return changed;
};
