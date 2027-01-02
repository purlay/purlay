/**
 * Prepare a release: the version, the release notes, and the pull request that carries them (D-185).
 * The command is `scripts/release.ts`, which only starts `cli` below:
 *
 *   bun run release -- <patch|minor|major|x.y.z> [--dry-run] [--despite-flaky "<why>"]
 *
 * It is refused while a flaky test known for more than seven days is open (D-46); `--despite-flaky` is the exception, and
 * its reason is in the pull request and in the release's issue.
 *
 * A release is a pull request, because `main` is protected and nothing lands on it any other
 * way. This opens it: a `chore/release-v<x.y.z>` branch from `origin/main` that
 *
 * - gathers the entries waiting in `docs/changelog/unreleased/`, one file each, into
 *   `docs/changelog/v<x.y.z>.md` and deletes those files, and no other (D-424), and
 * - sets `"version"` in the root `package.json` — the one home of the version, and
 * - writes the manifests of the modules as this release ships them to `released-manifests.json` and clears its
 *   exceptions, which is what the next release's manifests and the schema fingerprints of its facts are held against
 *   (`module-compat.test.ts`, D-250, D-288 §5).
 *
 * **Merging it is the release.** Once that exact commit's `ci` and `image` push runs have both succeeded,
 * the `deploy` workflow, on a hosted runner, tags it and publishes a GitHub Release
 * (`scripts/release-publish.sh`) when the version in `package.json` has no tag yet; `release-image` then
 * names the commit's tested image `v<x.y.z>` and `release`, which Dockhand polls (D-262). No workflow
 * touches the server. A merge that does not change the version publishes nothing: version numbers mark
 * moments, they are not a count of merges.
 *
 * What it judges comes from `origin/main`, read with `git show`, never from whatever is on disk:
 * a local copy that is behind would otherwise release a version that already exists.
 */
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  type Fragment,
  fragmentProblems,
  gather,
  problemsIn,
  UNRELEASED,
  unrecorded,
} from './changelog';
import type { BoardIssue } from './board-rules';
import { namedIssues } from './check-pull-request';
import { numbersOf, RECORD } from './decisions';
import { completeIssue, createIssue, openMilestones, type Gh } from './file-issue-run';
import { holdingTheRelease } from './flaky';

/** Where `bun run manifests:snapshot` writes; staged with the release. */
const MANIFEST_SNAPSHOT = 'apps/api/src/released-manifests.json';

export interface ExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** Runs a command in the repository. Injected, so the git and GitHub half can be watched without either. */
export type Exec = (command: string, args: readonly string[]) => ExecResult;

type Triple = readonly [number, number, number];

const PLAIN_VERSION = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;

const parse = (version: string): Triple | undefined => {
  const match = PLAIN_VERSION.exec(version);
  if (match === null) return undefined;
  return [Number(match[1]), Number(match[2]), Number(match[3])];
};

const newer = (candidate: Triple, current: Triple): boolean => {
  for (const index of [0, 1, 2] as const) {
    if (candidate[index] !== current[index]) return candidate[index] > current[index];
  }
  return false;
};

const VERSION_LINE = /^ {2}"version":\s*"([^"]+)"/m;

/** The version the root package.json holds. */
export const readVersion = (packageJson: string): string => {
  const match = VERSION_LINE.exec(packageJson);
  if (match?.[1] === undefined) throw new Error('package.json has no "version" line');
  return match[1];
};

/** The package.json with its version replaced; every other byte is as it was. */
export const setVersion = (packageJson: string, version: string): string => {
  if (!VERSION_LINE.test(packageJson)) throw new Error('package.json has no "version" line');
  return packageJson.replace(VERSION_LINE, `  "version": "${version}"`);
};

/** `patch`, `minor`, `major`, or a plain x.y.z that is newer than the one released. */
export const nextVersion = (current: string, request: string): string => {
  const base = parse(current);
  if (base === undefined) throw new Error(`the current version '${current}' is not a plain x.y.z`);
  const [major, minor, patch] = base;
  if (request === 'patch') return [major, minor, patch + 1].map(String).join('.');
  if (request === 'minor') return [major, minor + 1, 0].map(String).join('.');
  if (request === 'major') return [major + 1, 0, 0].map(String).join('.');
  const wanted = parse(request);
  if (wanted === undefined) {
    throw new Error(
      `'${request}' is neither patch, minor or major, nor a plain x.y.z (no leading v, no suffix)`,
    );
  }
  if (!newer(wanted, base)) throw new Error(`${request} is not newer than ${current}`);
  return request;
};

/**
 * The release's notes: the entries waiting, gathered by category under the release's heading (`./changelog`).
 * Every entry must be the standard shape, and so must what they make together (Featured holds three at most,
 * which no single entry shows), and every decision an entry names must be in `recorded`, the record's numbers, so
 * every release's notes read alike and send a reader to a decision that is there.
 */
export const notesFrom = (
  fragments: readonly Fragment[],
  version: string,
  date: string,
  recorded: ReadonlySet<number>,
): string => {
  if (fragments.length === 0) throw new Error('nothing is unreleased: there is nothing to release');
  const body = gather(fragments);
  const problems = [
    ...fragments.flatMap(fragmentProblems),
    ...problemsIn(body),
    ...unrecorded(fragments, recorded),
  ];
  if (problems.length > 0) {
    throw new Error(`the entries are not in the standard shape:\n  ${problems.join('\n  ')}`);
  }
  return `# Purlay v${version} — ${date}\n\n${body}\n`;
};

/**
 * The release pull request's answers to `check:pr`'s failure modes (CONTRIBUTING.md §6.9). They
 * describe what merging does (docs/DEPLOY.md, D-262), not the code: a release changes none. Publication and
 * the server's update are separate: the workflows never reach the server, so they promise nothing about it.
 */
const failureModes = (version: string): readonly string[] => [
  '## Failure modes',
  '',
  '- **Refused input:** the version must be newer than the last and the notes in the standard shape; `bun run release` refuses both before it opens this pull request. There is no user input.',
  '- **Authority:** merging needs the same rights as any pull request to `main`; no code or permission changes.',
  '- **Concurrency:** publication is serialized (`deploy`) and so is image promotion (`release-image`); a version already published is not published again, and `release` never moves back to an older release.',
  `- **Partial failure:** if this commit's \`ci\` or \`image\` push run fails, nothing is published: no tag v${version}, no GitHub Release, and \`release\` does not move. No workflow rolls anything back (no database restore, no return to an earlier image): Dockhand migrates as the new API starts, and going back is the operator's (the stack's hourly dump and the earlier release's tag, docs/DEPLOY.md).`,
  '- **Network and time:** publication waits for both push runs of this exact commit, whichever finishes last, and never reaches the server; a run of `deploy` by hand retries publication of a tested commit on `main`. Dockhand pulls `release` on its own schedule, so the running revision and readiness are checked on the host: publication is not a deployment receipt.',
  `- **Volume:** no code changes; the entries waiting in docs/changelog/unreleased/ become docs/changelog/v${version}.md.`,
];

/**
 * What the release says of the flaky tests it goes out with, and nothing when there is none. Throws when there is one and
 * nobody said why it may: a deadline that nothing holds is not kept (D-46).
 */
const flakySaid = (
  issues: readonly BoardIssue[],
  now: Date,
  despite: string | undefined,
): readonly string[] => {
  const old = holdingTheRelease(issues, now).map(({ number }) => `#${String(number)}`);
  if (old.length === 0) {
    if (despite === undefined) return [];
    throw new Error('no flaky test is older than seven days: leave --despite-flaky out');
  }
  if (despite === undefined) {
    throw new Error(
      `known flaky tests are open for more than seven days: ${old.join(', ')}. Remove their causes, or say why this release may go out with them: --despite-flaky "<why>" (D-46)`,
    );
  }
  return [
    `Released with flaky tests known for more than seven days (${old.join(', ')}): ${despite}`,
  ];
};

const DOORS = 'apps/api/src/testing/suspension-doors.ts';

/** Throws while a part of suspending a workspace is still owed (D-569): what is there alone would lose what people wrote. */
const nothingOwed = (exec: Exec): void => {
  // The file whole, and not a search of it: a file that was moved owes nothing to a search.
  const doors = exec('git', ['show', `origin/main:${DOORS}`]);
  if (doors.code !== 0)
    throw new Error(`what is owed in ${DOORS} could not be read: ${doors.stderr}`);
  const owed = [...doors.stdout.matchAll(/owed: '(piece \d+)'/g)].map((match) => match[1]);
  const pieces = [...new Set(owed)].sort();
  if (pieces.length > 0)
    throw new Error(
      `suspending a workspace is not whole yet: ${pieces.join(', ')} of #2518 owed, by name in ${DOORS} (D-569)`,
    );
};

export interface PrepareOptions {
  readonly root: string;
  /** `patch`, `minor`, `major` or x.y.z. */
  readonly request: string;
  /** Its day, by UTC, is the release's date in the heading of its notes. */
  readonly now: Date;
  /** Every open issue. Throws when GitHub cannot be read, and then nothing is released. */
  readonly openIssues: () => readonly BoardIssue[];
  /** Why it goes out although a flaky test is older than seven days. */
  readonly despiteFlaky?: string | undefined;
  readonly exec: Exec;
  /** Judge and report; change nothing. */
  readonly dryRun: boolean;
}

export interface Prepared {
  readonly version: string;
  /** What `docs/changelog/v<version>.md` holds, or would on a dry run. */
  readonly notes: string;
  /** The pull request's address; absent on a dry run. */
  readonly pullRequest?: string;
}

export const prepare = (options: PrepareOptions): Prepared => {
  const { root, request, now, exec, dryRun } = options;
  const run = (command: string, ...args: readonly string[]): string => {
    const result = exec(command, args);
    if (result.code !== 0) {
      throw new Error(
        `${[command, ...args].join(' ')} failed: ${result.stderr.trim() || `exit ${String(result.code)}`}`,
      );
    }
    return result.stdout;
  };

  if (run('git', 'status', '--porcelain').trim() !== '') {
    throw new Error('the working tree is not clean; commit or stash what is there, then release');
  }
  run('git', 'fetch', 'origin', 'main');
  const packageJson = run('git', 'show', 'origin/main:package.json');
  const waiting = run('git', 'ls-tree', '--name-only', 'origin/main', `${UNRELEASED}/`)
    .split('\n')
    .filter((path) => path !== '');
  const fragments = waiting.map((path) => ({
    name: path.slice(UNRELEASED.length + 1),
    text: run('git', 'show', `origin/main:${path}`),
  }));

  const recorded = new Set(
    numbersOf(run('git', 'ls-tree', '-r', '--name-only', 'origin/main', RECORD).split('\n')),
  );

  const version = nextVersion(readVersion(packageJson), request);
  const notes = notesFrom(fragments, version, now.toISOString().slice(0, 10), recorded);
  if (run('git', 'ls-remote', '--tags', 'origin', `refs/tags/v${version}`).trim() !== '') {
    throw new Error(`the tag v${version} already exists on the remote`);
  }
  nothingOwed(exec);
  const flaky = flakySaid(options.openIssues(), now, options.despiteFlaky);
  if (dryRun) return { version, notes };

  const branch = `chore/release-v${version}`;
  run('git', 'switch', '-c', branch, 'origin/main');
  let pushed = false;
  let issue: string | undefined;
  try {
    writeFileSync(join(root, 'package.json'), setVersion(packageJson, version));
    writeFileSync(join(root, `docs/changelog/v${version}.md`), notes);
    // Only what was gathered: an entry merged to main since is not on this branch, and waits for the next release.
    for (const path of waiting) rmSync(join(root, path));
    // After the switch: the manifests are those of origin/main, which is what the release ships.
    run('bun', 'run', 'manifests:snapshot');
    run('git', 'add', 'package.json', 'docs/changelog', MANIFEST_SNAPSHOT);
    run('git', 'commit', '-m', `chore(release): v${version}`);
    run('git', 'push', '-u', 'origin', branch);
    pushed = true;
    // Every pull request names the issue it serves (`check:pr`), and a release is no exception: it
    // gets one of its own, labelled `infra`, which is not held to an area of the code. A patch is
    // planned by nobody, so its version may have no milestone yet (`issues:check`, D-474).
    const gh: Gh = (...args) => run('gh', ...args);
    if (!openMilestones(gh).includes(`v${version}`)) {
      gh('api', 'repos/{owner}/{repo}/milestones', '-f', `title=v${version}`);
    }
    issue = createIssue(gh, {
      title: `Release v${version}`,
      milestone: `v${version}`,
      labels: ['infra'],
      body: [
        `Cut v${version}: the version in package.json and the notes in docs/changelog/v${version}.md. Done when the pull request that carries them is merged, the server runs that commit, and the GitHub Release is published.`,
        ...flaky,
      ].join('\n\n'),
    });
    completeIssue(gh, issue, { Priority: 'High', Effort: 'Low' });
    const body = [
      `Releases v${version}: the version, and the entries waiting in docs/changelog/unreleased/ gathered into docs/changelog/v${version}.md.`,
      '',
      `Closes #${issue}`,
      '',
      ...flaky.flatMap((line) => [line, '']),
      `Merging this publishes v${version} once this exact commit's ci and image push runs have succeeded: the`,
      `deploy workflow tags it and publishes the GitHub Release, then release-image names its tested image v${version}`,
      'and `release`, which Dockhand pulls on its own schedule (D-262). No workflow touches the server, so the',
      'publication is not a deployment receipt: the running revision is checked on the host.',
      '',
      ...failureModes(version),
    ].join('\n');
    const created = run(
      'gh',
      'pr',
      'create',
      '--base',
      'main',
      '--head',
      branch,
      '--title',
      `chore(release): v${version}`,
      '--body',
      body,
    );
    const address = created.trim().split('\n').at(-1);
    return address === undefined || address === ''
      ? { version, notes }
      : { version, notes, pullRequest: address };
  } catch (error) {
    // Leave the checkout where it was found, with no half-made release branch in it — and none on the
    // remote if it got that far. A step of the clean-up that fails is said, not swallowed.
    const steps: readonly (readonly [string, readonly string[]])[] = [
      ['git', ['reset', '--hard']],
      ['git', ['clean', '-f', '--', `docs/changelog/v${version}.md`]],
      ['git', ['switch', '-']],
      ['git', ['branch', '-D', branch]],
      ...(pushed ? ([['git', ['push', 'origin', '--delete', branch]]] as const) : []),
      ...(issue === undefined
        ? []
        : ([
            [
              'gh',
              ['issue', 'close', issue, '--comment', 'The release pull request could not be made.'],
            ],
          ] as const)),
    ];
    const left = steps
      .filter(([command, args]) => exec(command, args).code !== 0)
      .map(([command, args]) => [command, ...args].join(' '));
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(
      left.length === 0
        ? reason
        : `${reason}\n  and the clean-up could not run: ${left.join('; ')}. Look at ${branch}.`,
    );
  }
};

/** `exec` for real: runs the command in `cwd` and says what came out. */
export const spawnIn =
  (cwd: string): Exec =>
  (command, args) => {
    const run = Bun.spawnSync([command, ...args], { cwd, stdout: 'pipe', stderr: 'pipe' });
    return {
      code: run.exitCode ?? 1,
      stdout: run.stdout.toString(),
      stderr: run.stderr.toString(),
    };
  };

export interface CliIo {
  readonly root: string;
  readonly exec: Exec;
  readonly now: Date;
  readonly openIssues: () => readonly BoardIssue[];
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
}

const DESPITE = '--despite-flaky';

/** `--despite-flaky minor` left its reason out: taken as one, it would release a patch where a minor was asked for. */
const A_VERSION = /^(?:patch|minor|major|v?\d+\.\d+\.\d+)$/i;

/** The reason taken out of the arguments: `null` when it is asked for and none is given. */
const reasonIn = (
  argv: readonly string[],
): { readonly rest: readonly string[]; readonly reason: string | null | undefined } => {
  const at = argv.indexOf(DESPITE);
  if (at === -1) return { rest: argv, reason: undefined };
  const said = (argv[at + 1] ?? '').replace(/\s+/g, ' ').trim();
  return {
    rest: argv.toSpliced(at, 2),
    reason: said === '' || said.startsWith('--') || A_VERSION.test(said) ? null : said,
  };
};

/** What `bun run release` does, as the exit code it ends with. */
export const cli = (argv: readonly string[], io: CliIo): number => {
  const { rest: args, reason } = reasonIn(argv);
  const dryRun = args.includes('--dry-run');
  const rest = args.filter((arg) => arg !== '--dry-run');
  // Every release moves the last number unless somebody asks for more (D-263): left out, it is a patch.
  const [request = 'patch', extra] = rest;
  if (
    reason === null ||
    extra !== undefined ||
    request.startsWith('-') ||
    args.filter((arg) => arg === '--dry-run').length > 1
  ) {
    io.err(
      'usage: bun run release -- [patch|minor|major|x.y.z] [--dry-run] [--despite-flaky "<why>"]   (patch when left out)',
    );
    return 2;
  }
  // GitHub closes what a merged pull request says it fixes, and the flaky test would be closed unmended.
  if (namedIssues(reason ?? '').length > 0) {
    io.err('FAIL: the reason reads as "this closes #n" to GitHub; name the issue in other words');
    return 2;
  }
  try {
    const result = prepare({
      root: io.root,
      request,
      now: io.now,
      exec: io.exec,
      openIssues: io.openIssues,
      despiteFlaky: reason,
      dryRun,
    });
    io.out(
      dryRun
        ? `would release v${result.version}: nothing was changed`
        : `release v${result.version} is prepared: ${result.pullRequest ?? 'the pull request'}`,
    );
    if (dryRun) io.out(result.notes);
    return 0;
  } catch (error) {
    io.err(`FAIL: ${error instanceof Error ? error.message : String(error)}`);
    return 1;
  }
};
