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
  everSetIn,
  issueOf,
  waitsOnOf,
  type BlockerNode,
  type Card,
  type IssueRow,
  type PlanEvent,
  type PullNode,
} from './board-nodes';
import type { BoardIssue, Stage } from './board-rules';
import type { Job } from './board-alarm-run';
import type { ClosingPull, Unassigned } from './board-authors-run';
import { weighIssue, type Gh } from './file-issue-run';
import type { Defaults, Field } from './issue-defaults';
import type { Note } from './issues-check-run';
import type { Label } from './labels-sync-run';
import type { Milestone, MilestoneIssue } from './release-milestone-run';
import { TooEarly } from './repairs';
import { OWN, OWNER, REPO } from './repository';

const PROJECT = 1;

const PAGE = 100;

type Env = Readonly<Record<string, string | undefined>>;

/**
 * The environment of the calls that touch the board. In CI the workflow's own token reads the issues and
 * cannot see an organization's project, so BOARD_TOKEN, the organization's App's, stands in for it on these
 * calls and on no other. By hand one `gh` sign-in does both.
 */
const boardEnv = (): Env => {
  const token = process.env['BOARD_TOKEN'];
  return token === undefined || token === '' ? process.env : { ...process.env, GH_TOKEN: token };
};

const gh = (args: readonly string[], env: Env = process.env): string => {
  const result = Bun.spawnSync(['gh', ...args], { stdout: 'pipe', stderr: 'pipe', env });
  if (result.exitCode !== 0) {
    const said = result.stderr.toString();
    const message = `gh ${args.join(' ')} failed: ${said}`;
    // Only the refusal is believed: what `rate_limit` says is left was wrong by the whole hour's (D-474).
    const refused =
      /rate limit/i.test(said) || /"type":\s*"RATE_LIMIT/.test(result.stdout.toString());
    throw refused ? new TooEarly(message) : new Error(message);
  }
  return result.stdout.toString();
};

/** Whether this is the board workflow's daily run, or one started by hand, which does the same. */
export const isDailyRun = (): boolean =>
  ['schedule', 'workflow_dispatch'].includes(process.env['GITHUB_EVENT_NAME'] ?? '');

/** The same as `file-issue-run.ts` takes it. */
export const ghHere: Gh = (...args) => gh(args);

/**
 * Runs what the board workflow repeats at every event and once a day. There, a used-up allowance ends an event's run
 * well and says so: what was left is derived again by the next run. For a person it is an error like any other, and for
 * the daily run too: it is the one that does what the others left, and the alarm counts it by how it ended.
 */
export const orLater = (work: () => void): void => {
  try {
    work();
  } catch (error) {
    if (!(error instanceof TooEarly) || process.env['GITHUB_ACTIONS'] !== 'true' || isDailyRun())
      throw error;
    console.log(
      "::warning::GitHub's hourly allowance is used up. The next event or the daily run does what is left.",
    );
  }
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

/** `IssueRow`, one a line. */
const ISSUE_ROW = `{number, title, state, stateReason: .state_reason, createdAt: .created_at, updatedAt: .updated_at, type: .type.name, milestone: .milestone.title,
  milestoneState: .milestone.state, labels: [.labels[].name], assignees: [.assignees[].login],
  fields: [.issue_field_values[] | {name: .issue_field_name, value: .single_select_option.name}],
  openBlockers: .issue_dependencies_summary.blocked_by, parentUrl: .parent_issue_url}`;

/**
 * The rows, each issue once: the list goes by page number, so an issue opened between two requests moves the
 * last one of a page to the next, and it comes twice.
 */
const rowsOf = (lines: string): IssueRow[] => {
  const rows = lines
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as IssueRow);
  return [...new Map(rows.map((row) => [row.number, row])).values()];
};

/** GitHub allows an issue at most 50 blockers. */
const BLOCKED_BY = 'blockedBy(first:50){nodes{number state repository{nameWithOwner}}}';

/** Issue number → what it waits on, asked in one query for the issues that have an open blocker at all. */
const openBlockers = (rows: readonly IssueRow[]): Map<number, string[]> => {
  const blocked = rows.filter((row) => row.openBlockers > 0).map((row) => row.number);
  if (blocked.length === 0) return new Map();
  const { data } = graphql(
    `query{${REPOSITORY_REF}{${blocked
      .map((number) => `i${String(number)}:issue(number:${String(number)}){${BLOCKED_BY}}`)
      .join(' ')}}}`,
  ) as {
    data: {
      repository: Record<string, { blockedBy: { nodes: (BlockerNode | null)[] } } | undefined>;
    };
  };
  return new Map(
    blocked.map((number) => [
      number,
      waitsOnOf(data.repository[`i${String(number)}`]?.blockedBy.nodes ?? [], OWN),
    ]),
  );
};

/** Issue number → when it was last opened again, asked in one query for the issues that were. */
const reopenings = (rows: readonly IssueRow[]): Map<number, string> => {
  const back = rows.filter((row) => row.stateReason === 'reopened').map((row) => row.number);
  if (back.length === 0) return new Map();
  const { data } = graphql(
    `query{${REPOSITORY_REF}{${back
      .map(
        (number) =>
          `i${String(number)}:issue(number:${String(number)}){timelineItems(last:1,itemTypes:[REOPENED_EVENT]){nodes{... on ReopenedEvent{createdAt}}}}`,
      )
      .join(' ')}}}`,
  ) as {
    data: {
      repository: Record<string, { timelineItems: { nodes: { createdAt: string }[] } } | undefined>;
    };
  };
  return new Map(
    back.flatMap((number) => {
      const at = data.repository[`i${String(number)}`]?.timelineItems.nodes[0]?.createdAt;
      return at === undefined ? [] : [[number, at] as const];
    }),
  );
};

const toIssues = (rows: readonly IssueRow[]): BoardIssue[] => {
  const blockers = openBlockers(rows);
  const reopened = reopenings(rows);
  const closers = openClosers();
  return rows.map((row) =>
    issueOf(
      row,
      blockers.get(row.number) ?? [],
      closers.get(row.number) ?? [],
      OWN,
      reopened.get(row.number),
    ),
  );
};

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

/**
 * Every open issue. A closed one is on no list: GitHub says beside each blocker whether it is still open.
 * By REST, a request for a hundred: the same by GraphQL cost 4 of the hour's 5,000 points a page (D-474).
 */
export const fetchIssues = (): BoardIssue[] =>
  toIssues(
    rowsOf(
      gh([
        'api',
        '--paginate',
        `repos/${OWN}/issues?state=open&per_page=${String(PAGE)}`,
        '--jq',
        `.[] | select(has("pull_request") | not) | ${ISSUE_ROW}`,
      ]),
    ),
  );

/** A fresh read of one issue: a claim decides on this, not on the list it fetched earlier. */
export const fetchIssue = (number: number): BoardIssue => {
  const [issue] = toIssues(
    rowsOf(gh(['api', `repos/${OWN}/issues/${String(number)}`, '--jq', ISSUE_ROW])),
  );
  if (issue === undefined) throw new Error(`there is no issue #${String(number)}`);
  return issue;
};

export const assign = (number: number, user: string): void => {
  gh(['issue', 'edit', String(number), '-R', `${OWNER}/${REPO}`, '--add-assignee', user]);
};

export const unassign = (number: number, user: string): void => {
  gh(['issue', 'edit', String(number), '-R', `${OWNER}/${REPO}`, '--remove-assignee', user]);
};

/** How many issues GitHub itself says are open, to hold a list against. */
export const fetchOpenIssueCount = (): number =>
  (
    graphql(`query{${REPOSITORY_REF}{issues(states:OPEN){totalCount}}}`) as {
      data: { repository: { issues: { totalCount: number } } };
    }
  ).data.repository.issues.totalCount;

const FIELD_NAME = 'issueField{__typename ... on IssueFieldSingleSelect{name}}';

/** The fields of an issue that have or had a value, by GitHub's own history of it. */
export const fetchEverSet = (issue: number): Field[] =>
  everSetIn(
    connection<PlanEvent | null>(
      `query($after:String){${REPOSITORY_REF}{issue(number:${String(issue)}){
      timelineItems(first:${String(PAGE)},after:$after,itemTypes:[ISSUE_FIELD_ADDED_EVENT,ISSUE_FIELD_CHANGED_EVENT,ISSUE_FIELD_REMOVED_EVENT,MILESTONED_EVENT,DEMILESTONED_EVENT]){
      pageInfo{hasNextPage endCursor} nodes{__typename ... on IssueFieldAddedEvent{${FIELD_NAME}}
      ... on IssueFieldChangedEvent{${FIELD_NAME}} ... on IssueFieldRemovedEvent{${FIELD_NAME}}}}}}}`,
      (data) =>
        (data as { data: { repository: { issue: { timelineItems: Page<PlanEvent | null> } } } })
          .data.repository.issue.timelineItems,
    ),
  );

export const giveDefaults = (issue: number, { priority, effort, milestone }: Defaults): void => {
  if (milestone !== undefined)
    gh(['issue', 'edit', String(issue), '-R', OWN, '--milestone', milestone]);
  if (priority !== undefined || effort !== undefined) {
    weighIssue(ghHere, String(issue), {
      ...(priority === undefined ? {} : { Priority: priority }),
      ...(effort === undefined ? {} : { Effort: effort }),
    });
  }
};

interface ClosingNode {
  readonly number: number;
  readonly createdAt: string;
  readonly isCrossRepository: boolean;
  readonly author: { readonly __typename: string; readonly login: string } | null;
  readonly closingIssuesReferences: {
    readonly nodes: readonly {
      readonly number: number;
      readonly state: string;
      readonly repository: { readonly nameWithOwner: string };
      readonly assignees: { readonly totalCount: number };
    }[];
  };
}

/** Every open pull request, with who wrote it and what it closes. */
export const fetchClosingPulls = (): ClosingPull[] =>
  connection<ClosingNode>(
    `query($after:String){${REPOSITORY_REF}{
      pullRequests(states:OPEN,first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{number createdAt isCrossRepository author{__typename login}
      closingIssuesReferences(first:20){nodes{number state repository{nameWithOwner} assignees{totalCount}}}}}}}`,
    (data) =>
      (data as { data: { repository: { pullRequests: Page<ClosingNode> } } }).data.repository
        .pullRequests,
  ).map(({ number, createdAt, isCrossRepository, author, closingIssuesReferences }) => ({
    number,
    createdAt,
    fromFork: isCrossRepository,
    author: author?.login ?? null,
    isBot: author?.__typename === 'Bot',
    closes: closingIssuesReferences.nodes.map((issue) => ({
      number: issue.number,
      repository: issue.repository.nameWithOwner,
      open: issue.state === 'OPEN',
      held: issue.assignees.totalCount > 0,
    })),
  }));

/** Everybody who was ever taken off an issue. */
export const fetchUnassigned = (issue: number): Unassigned[] =>
  gh([
    'api',
    '--paginate',
    `repos/${OWN}/issues/${String(issue)}/events?per_page=${String(PAGE)}`,
    '--jq',
    '.[] | select(.event == "unassigned" and .assignee != null) | {login: .assignee.login, at: .created_at}',
  ])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Unassigned);

/** Whether an issue is open and held by nobody at this moment. */
export const isFree = (issue: number): boolean =>
  gh([
    'api',
    `repos/${OWN}/issues/${String(issue)}`,
    '--jq',
    '.state == "open" and (.assignees | length) == 0',
  ]).trim() === 'true';

/** Whether GitHub lets this person hold an issue of the repository. */
export const mayHold = (login: string): boolean =>
  (
    graphql(
      `query($login:String!){${REPOSITORY_REF}{assignableUsers(first:${String(PAGE)},query:$login){nodes{login}}}}`,
      { login },
    ) as {
      data: { repository: { assignableUsers: { nodes: readonly { readonly login: string }[] } } };
    }
  ).data.repository.assignableUsers.nodes.some((user) => user.login === login);

interface LabelNode {
  readonly name: string;
  readonly issues: { readonly totalCount: number } | null;
  readonly pullRequests: { readonly totalCount: number } | null;
}

/** GitHub's own count, open and closed. A list by label would split a name with a comma, and a search can be behind. */
const LABEL_USES = 'issues{totalCount} pullRequests{totalCount}';

const usesIn = (label: LabelNode | null): number | null =>
  label?.issues == null || label.pullRequests == null
    ? null
    : label.issues.totalCount + label.pullRequests.totalCount;

export const fetchLabels = (): Label[] =>
  connection<LabelNode>(
    `query($after:String){${REPOSITORY_REF}{
      labels(first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor} nodes{name ${LABEL_USES}}}}}`,
    (data) =>
      (data as { data: { repository: { labels: Page<LabelNode> } } }).data.repository.labels,
  ).map((label) => ({ name: label.name, uses: usesIn(label) }));

/** Null for a label that is gone or cannot be read. */
export const fetchLabelUses = (name: string): number | null =>
  usesIn(
    (
      graphql(`query($name:String!){${REPOSITORY_REF}{label(name:$name){name ${LABEL_USES}}}}`, {
        name,
      }) as { data: { repository: { label: LabelNode | null } } }
    ).data.repository.label,
  );

export const createLabel = (label: string): void => {
  gh(['api', `repos/${OWN}/labels`, '-f', `name=${label}`]);
};

export const deleteLabel = (label: string): void => {
  gh(['api', '-X', 'DELETE', `repos/${OWN}/labels/${encodeURIComponent(label)}`]);
};

interface EndedRun {
  readonly id: string;
  readonly at: string;
  readonly byHand: boolean;
}

const endedRuns = (event: 'schedule' | 'workflow_dispatch'): EndedRun[] =>
  gh([
    'api',
    `repos/${OWN}/actions/workflows/board.yml/runs?event=${event}&status=completed&per_page=3`,
    '--jq',
    '.workflow_runs[] | {id: (.id | tostring), at: .created_at, byHand: (.event == "workflow_dispatch")}',
  ])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as EndedRun);

/** The last runs of the daily work that have ended, by GitHub's clock or by hand, the newest first. */
export const fetchDailyRuns = (): EndedRun[] =>
  [...endedRuns('schedule'), ...endedRuns('workflow_dispatch')].sort(
    (a, b) => Date.parse(b.at) - Date.parse(a.at),
  );

export const fetchJobs = (run: string): Job[] =>
  gh([
    'api',
    `repos/${OWN}/actions/runs/${run}/jobs?per_page=${String(PAGE)}`,
    '--jq',
    '.jobs[] | {name, conclusion, steps: (.steps | length)}',
  ])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as Job);

/** The open issue of this title that the workflow itself opened: anybody can write a title. */
export const fetchOwnOpenIssue = (title: string): number | undefined =>
  gh([
    'api',
    '--paginate',
    `repos/${OWN}/issues?state=open&per_page=${String(PAGE)}`,
    '--jq',
    '.[] | select(.user.type == "Bot" and .user.login == "github-actions[bot]") | {number, title}',
  ])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as { number: number; title: string })
    .find((issue) => issue.title === title)?.number;

export const rewriteIssue = (issue: number, body: string): void => {
  gh(['issue', 'edit', String(issue), '-R', OWN, '--body', body]);
};

export const closeIssue = (issue: number): void => {
  gh(['issue', 'close', String(issue), '-R', OWN]);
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
export const fetchWorkflowComments = (number: number): Note[] =>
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

interface MilestoneNode {
  readonly number: number;
  readonly title: string;
  readonly state: 'OPEN' | 'CLOSED';
  readonly issues: { readonly totalCount: number };
}

/** Every milestone, open and closed, with how many issues are still open in it. */
export const fetchMilestones = (): Milestone[] =>
  connection<MilestoneNode>(
    `query($after:String){${REPOSITORY_REF}{
      milestones(first:${String(PAGE)},after:$after){pageInfo{hasNextPage endCursor}
      nodes{number title state issues(states:OPEN){totalCount}}}}}`,
    (data) =>
      (data as { data: { repository: { milestones: Page<MilestoneNode> } } }).data.repository
        .milestones,
  ).map(({ number, title, state, issues }) => ({
    number,
    title,
    openIssues: issues.totalCount,
    closed: state === 'CLOSED',
  }));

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

/** A milestone's issues, open and closed, without the pull requests GitHub lists among them. */
export const fetchMilestoneIssues = (milestone: number): MilestoneIssue[] =>
  gh([
    'api',
    '--paginate',
    `repos/${OWN}/issues?milestone=${String(milestone)}&state=all&per_page=${String(PAGE)}`,
    '--jq',
    '.[] | select(has("pull_request") | not) | {number, title, open: (.state == "open")}',
  ])
    .split('\n')
    .filter((line) => line !== '')
    .map((line) => JSON.parse(line) as MilestoneIssue);

/** The number of the milestone an open issue is in now; null for one in none, and for a closed one. */
export const fetchMilestoneOf = (issue: number): number | null => {
  // In an object, because `gh` prints a bare null as an empty line.
  const { state, milestone } = JSON.parse(
    gh([
      'api',
      `repos/${OWN}/issues/${String(issue)}`,
      '--jq',
      '{state, milestone: .milestone.number}',
    ]),
  ) as { state: string; milestone: number | null };
  return state === 'open' ? milestone : null;
};

export const setMilestone = (issue: number, milestone: number): void => {
  gh([
    'api',
    '-X',
    'PATCH',
    `repos/${OWN}/issues/${String(issue)}`,
    '-F',
    `milestone=${String(milestone)}`,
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
    else {
      const item = addToBoard(projectId, change.number);
      if (change.want !== null) set(item, change.want);
    }
  }
  return changes.length;
};
