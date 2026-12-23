/**
 * How a script opens an issue: with everything every issue has (D-474), so nobody has to fill it in later.
 * `release-prepare.ts` and `file-issue.ts` use it, and hand it their `gh`.
 */
import { versionUnderWay } from './board-rules';

/** Runs `gh` and returns what it wrote, or throws. */
export type Gh = (...args: readonly string[]) => string;

/** The organization's fields, by their names there. */
type Weight = Readonly<Partial<Record<'Priority' | 'Effort', string>>>;

export interface NewIssue {
  readonly title: string;
  readonly milestone: string;
  readonly labels: readonly string[];
  readonly body: string;
}

/**
 * Opens the issue and returns its number. `completeIssue` is the other half, and a step of its own: asked for a type here,
 * `gh` makes the issue first and can then fail without saying which one it made (cli/cli#14703).
 */
export const createIssue = (gh: Gh, { title, milestone, labels, body }: NewIssue): string => {
  const said = gh(
    'issue',
    'create',
    '--title',
    title,
    '--milestone',
    milestone,
    ...labels.flatMap((label) => ['--label', label]),
    '--body',
    body,
  );
  const number = /\/issues\/(\d+)\s*$/.exec(said.trim())?.[1];
  if (number === undefined) throw new Error('gh issue create did not say which issue it made');
  return number;
};

interface Choice {
  readonly id: string;
  readonly name: string;
}

interface FieldsAnswer {
  readonly data: {
    readonly repository: {
      readonly issue: { readonly id: string };
      /** A field that is no single choice comes back as an empty object. */
      readonly issueFields: {
        readonly nodes: readonly (Partial<Choice> & { readonly options?: readonly Choice[] })[];
      };
    };
  };
}

/**
 * Sets the issue's priority, its effort or both. The fields are read through the repository: a workflow's own token is
 * refused the organization's list of them, and may read them there and set them (measured 2026-12-23).
 */
export const weighIssue = (gh: Gh, issue: string, weight: Weight): void => {
  const { data } = JSON.parse(
    gh(
      'api',
      'graphql',
      '-F',
      'owner={owner}',
      '-F',
      'name={repo}',
      '-F',
      `number=${issue}`,
      '-f',
      'query=query($owner:String!,$name:String!,$number:Int!){repository(owner:$owner,name:$name){issue(number:$number){id} issueFields(first:50){nodes{... on IssueFieldSingleSelect{id name options{id name}}}}}}',
    ),
  ) as FieldsAnswer;
  const { issue: node, issueFields } = data.repository;
  const choices = Object.entries(weight).map(([name, value]) => {
    const field = issueFields.nodes.find((candidate) => candidate.name === name);
    const option = field?.options?.find((candidate) => candidate.name === value);
    if (field?.id === undefined || option === undefined)
      throw new Error(`there is no issue field ${name} with the value ${value}`);
    return `{fieldId:"${field.id}",singleSelectOptionId:"${option.id}"}`;
  });
  gh(
    'api',
    'graphql',
    '-f',
    `query=mutation{setIssueFieldValue(input:{issueId:"${node.id}",issueFields:[${choices.join(',')}]}){issue{number}}}`,
  );
};

/** Makes the issue a task with its priority and its effort. */
export const completeIssue = (gh: Gh, issue: string, weight: Required<Weight>): void => {
  // GitHub leaves out a type the caller may not set and reports success, so the answer is read.
  const type = gh(
    'api',
    '-X',
    'PATCH',
    `repos/{owner}/{repo}/issues/${issue}`,
    '-f',
    'type=Task',
    '--jq',
    '.type.name',
  ).trim();
  if (type !== 'Task') throw new Error(`#${issue} is open, and did not become a Task`);
  weighIssue(gh, issue, weight);
};

/** The titles of the open milestones. */
export const openMilestones = (gh: Gh): string[] =>
  gh(
    'api',
    'repos/{owner}/{repo}/milestones?state=open&per_page=100',
    '--paginate',
    '--jq',
    '.[].title',
  )
    .split('\n')
    .filter((title) => title !== '');

/** The version under way among the open milestones; it is an error to have none. */
export const currentVersion = (milestones: readonly string[]): string => {
  const version = versionUnderWay(milestones);
  if (version === undefined) throw new Error('no version but a patch has an open milestone');
  return version;
};
