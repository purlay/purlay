/**
 * `bun run check:pr <number>` — the pull-request rules (`check-pull-request.ts`)
 * applied to one pull request, with what they need read through `gh`.
 *
 * CI runs it on every pull request with the number from the event. It refuses
 * rather than passes when it cannot read the pull request: a check that could
 * not look reports nothing about the change (`CONTRIBUTING.md` §6.4).
 */
import {
  addedRuntimeDependencies,
  judge,
  type ChangedFile,
  linkedIssues,
} from './check-pull-request';
import { run, type Run } from './ci-changes';
import { numberClashes, numbersAddedBy, openClaims, numbersOf } from './decisions';
import { OWN } from './repository';

/**
 * `gh`, with three tries. GitHub answers a 504 now and then — measured while
 * running this against merged pull requests — and a transient error at GitHub
 * must not fail a change; a persistent one still does, loudly.
 */
const patiently: Run = (command) => {
  let stderr = '';
  for (let attempt = 1; attempt <= 3; attempt += 1) {
    const result = run(command);
    if (result.exitCode === 0) return result;
    stderr = result.stderr;
    Bun.sleepSync(attempt * 1_000);
  }
  console.error(`${command.join(' ')} failed three times:\n${stderr}`);
  process.exit(1);
};
const gh = (args: readonly string[]): unknown =>
  JSON.parse(patiently(['gh', ...args]).stdout) as unknown;

const number = process.argv[2];
if (number === undefined || !/^\d+$/.test(number)) {
  console.error('usage: bun run check:pr <pull request number>');
  process.exit(1);
}

const pull = gh([
  'pr',
  'view',
  number,
  '--json',
  'body,author,labels,files,baseRefOid,headRefOid',
]) as {
  baseRefOid: string;
  headRefOid: string;
  body: string;
  author: { login: string };
  labels: { name: string }[];
  files: { path: string; additions: number; deletions: number }[];
};

const issueLabels = new Map<number, string[]>();
for (const issue of linkedIssues(pull.body)) {
  const found = gh(['issue', 'view', String(issue), '--json', 'labels']) as {
    labels: { name: string }[];
  };
  issueLabels.set(
    issue,
    found.labels.map((label) => label.name),
  );
}

const files: ChangedFile[] = pull.files.map((file) => ({
  path: file.path,
  additions: file.additions,
  deletions: file.deletions,
}));
/** Each line `gh api` answers to `--jq`, over every page. */
const lines = (path: string, jq: string): string[] =>
  patiently(['gh', 'api', '--paginate', path, '--jq', jq])
    .stdout.split('\n')
    .filter((line) => line !== '');

const subjects = lines(
  `repos/${OWN}/pulls/${number}/commits`,
  '.[].commit.message | split("\\n")[0]',
);

/** The manifests are read only for a change that touches one, at the head and where the branch left the base. */
const addedDependencies = (): string[] => {
  if (!files.some(({ path }) => /(^|\/)package\.json$/.test(path))) return [];
  const [left] = lines(
    `repos/${OWN}/compare/${pull.baseRefOid}...${pull.headRefOid}`,
    '.merge_base_commit.sha',
  );
  const at = (path: string, commit: string): string =>
    patiently([
      'gh',
      'api',
      '-H',
      'Accept: application/vnd.github.raw+json',
      `repos/${OWN}/contents/${path}?ref=${commit}`,
    ]).stdout;
  return lines(
    `repos/${OWN}/pulls/${number}/files`,
    '.[] | [.filename, .status, .previous_filename // .filename] | @tsv',
  ).flatMap((line) => {
    const [path = '', status = '', from = ''] = line.split('\t');
    if (status === 'removed' || !/(^|\/)package\.json$/.test(path)) return [];
    const before = status === 'added' ? undefined : at(from, left ?? pull.baseRefOid);
    return addedRuntimeDependencies(before, at(path, pull.headRefOid));
  });
};

const problems = judge(
  {
    body: pull.body,
    author: pull.author.login,
    labels: pull.labels.map((label) => label.name),
    files,
    subjects,
    addedDependencies: [...new Set(addedDependencies())],
  },
  issueLabels,
);

// The other pull requests are read only for one that touches a decision: a call for each that is open.
if (numbersOf(files.map((file) => file.path)).length > 0) {
  const pullNumber = Number(number);
  problems.push(
    ...numberClashes(pullNumber, numbersAddedBy(pullNumber, patiently), openClaims(patiently)),
  );
}

if (problems.length > 0) {
  console.error(`#${number} does not pass:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `#${number} names ${String(issueLabels.size)} issue(s) and passes the pull request's rules`,
);
