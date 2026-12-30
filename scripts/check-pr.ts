/**
 * `bun run check:pr <number>` — the pull-request rules (`check-pull-request.ts`)
 * applied to one pull request, with what they need read through `gh`.
 *
 * CI runs it on every pull request with the number from the event. It refuses
 * rather than passes when it cannot read the pull request: a check that could
 * not look reports nothing about the change (`CONTRIBUTING.md` §6.4).
 *
 * `bun run check:pr --text <file> [<base>]` judges the branch checked out, with the text in that file, before it is opened:
 * a text CI refuses turns the run red, and mending it starts no other.
 */
import { readFileSync } from 'node:fs';
import { addedRuntimeDependencies, judge, linkedIssues } from './check-pull-request';
import { run, type Run } from './ci-changes';
import {
  numberClashes,
  numbersAddedBy,
  numbersOf,
  openClaims,
  placeHere,
  spawnGit,
} from './decisions';
import { type PullRequestHere, pullRequestHere } from './pull-request-here';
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

/** Each line `gh api` answers to `--jq`, over every page. */
const lines = (path: string, jq: string): string[] =>
  patiently(['gh', 'api', '--paginate', path, '--jq', jq])
    .stdout.split('\n')
    .filter((line) => line !== '');

/** An opened pull request, as GitHub has it. */
const opened = (number: string): PullRequestHere => {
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
  const files = pull.files.map(({ path, additions, deletions }) => ({
    path,
    additions,
    deletions,
  }));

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

  return {
    pull: {
      body: pull.body,
      author: pull.author.login,
      labels: pull.labels.map((label) => label.name),
      files,
      subjects: lines(
        `repos/${OWN}/pulls/${number}/commits`,
        '.[].commit.message | split("\\n")[0]',
      ),
      addedDependencies: [...new Set(addedDependencies())],
    },
    // Asked of GitHub only for one that touches a decision.
    numbers:
      numbersOf(files.map((file) => file.path)).length > 0
        ? numbersAddedBy(Number(number), patiently)
        : [],
  };
};

const [asked = '', text, base] = process.argv.slice(2);
const isOpened = /^\d+$/.test(asked);
if (!isOpened && (asked !== '--text' || text === undefined)) {
  console.error('usage: bun run check:pr <pull request number> | --text <file> [<base>]');
  process.exit(1);
}
const name = isOpened ? `#${asked}` : 'This branch, opened with that text,';
const { pull, numbers } = isOpened
  ? opened(asked)
  : pullRequestHere(readFileSync(text ?? '', 'utf8'), base);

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
const problems = judge(pull, issueLabels);

// The other pull requests are read only for one that adds a decision: a call for each that is open. A branch judged
// by its text stands where its own open pull request does, and after them all while it has none.
if (numbers.length > 0) {
  const place = isOpened ? Number(asked) : placeHere(spawnGit, patiently);
  problems.push(...numberClashes(place, numbers, openClaims(patiently)));
}

if (problems.length > 0) {
  console.error(`${name} does not pass:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
  process.exit(1);
}
console.log(
  `${name} names ${String(issueLabels.size)} issue(s) and passes the pull request's rules`,
);
