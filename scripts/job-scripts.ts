/**
 * Which files a job of `ci.yml` can run: the commands its steps give, followed through `package.json`, through every import,
 * and through every process a file that is loaded starts; for a job that runs Playwright, through its configuration as well,
 * and the tests that names (D-496). It is worked out from the repository each time and listed nowhere, so a measurement's new
 * script is covered on the day it is written (D-488).
 *
 * It errs towards too many: a script whose path is only named counts as run. What it cannot follow is an error and not a
 * shorter answer, for whoever asks leaves the rest of the folder out of a comparison. Of a file that is not source
 * (`isFollowed`) it says nothing: a script can read data in ways that are not looked for here.
 */
import { existsSync, readFileSync, realpathSync, statSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';

const WORKFLOW = '.github/workflows/ci.yml';
const SOURCE = /\.(ts|tsx|js|mjs)$/;

/** The folders a caller may leave the rest of out (`ci-proof.ts`): a name worked out in one of them could be any of its files. */
export const NARROWED = ['scripts/', 'apps/web/e2e/', 'apps/api/src/testing/'] as const;

/** The files whose use is looked for: source, by its extension. */
const FOLLOWED = '(?:ts|tsx|js|mjs|sh|py)';
const FOLLOWED_FILE = new RegExp(`\\.${FOLLOWED}$`);

/** Whether a file absent from `filesOfJob` is known not to be run. Data (`.json`, `.sql`) never is: its readers are not looked for. */
export const isFollowed = (path: string): boolean => FOLLOWED_FILE.test(path);

/** In a shell line: a file by its path, and a command of `package.json`. */
const SHELL_FILE = new RegExp(`(?:^|[\\s'"=])(?:\\./)?([\\w./-]+\\.${FOLLOWED})\\b`, 'g');
const SHELL_COMMAND = /\bbun run ([\w:-]+)/g;

/** In a source file: a file named in quotes, a command given as a spawn's arguments, and Bun's shell. */
const QUOTED_FILE = new RegExp(`['"\`]([\\w./-]+\\.${FOLLOWED})['"\`]`, 'g');
const SPAWNED_COMMAND = /['"`]run['"`],\s*['"`]([\w:-]+)['"`]/g;
const BUN_SHELL = /\$`([^`]*)`/g;
/** In Playwright's configuration: the line that starts its server, and the tests it names. */
const SERVER_LINE = /['"`](bun [^'"`]*)/g;
const NAMED_TEST = /['"`]\*\*\/([\w-]+\.e2e\.ts)['"`]/g;
const COMMENT = /^\s*(\/\/|\/?\*)/;
/** An import whose name is worked out while it runs. */
const COMPUTED_IMPORT = /\bimport\(\s*(?!['"`][^$'"`]*['"`]\s*[,)])/;

const objectOf = (value: unknown, what: string): Readonly<Record<string, unknown>> => {
  if (typeof value !== 'object' || value === null) throw new Error(`${what} is not there`);
  return value as Readonly<Record<string, unknown>>;
};

/** The shell lines of a job's steps. */
const shellOf = (workflow: string, job: string): string => {
  const jobs = objectOf(objectOf(Bun.YAML.parse(workflow), 'the workflow')['jobs'], 'its jobs');
  const steps = objectOf(jobs[job], `the job ${job}`)['steps'];
  if (!Array.isArray(steps)) throw new Error(`the job ${job} has no steps`);
  return steps
    .map((step: unknown) => objectOf(step, 'a step')['run'])
    .filter((run) => typeof run === 'string')
    .join('\n');
};

/** A source without the lines that are comments. */
const codeOf = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !COMMENT.test(line))
    .join('\n');

const firstOf = (text: string, pattern: RegExp): string[] =>
  [...text.matchAll(pattern)].map((match) => match[1] ?? '');

/**
 * The files of the repository at `root` that `job` can run, as paths in it. `playwright` is the configuration of the browser
 * tests the job runs, if it does: `bun run --filter` hides it from the walk, and it names its tests by pattern.
 */
export const filesOfJob = (job: string, playwright?: string, root = '.'): ReadonlySet<string> => {
  const top = realpathSync(root);
  const read = (path: string): string => readFileSync(join(top, path), 'utf8');
  const commands = objectOf(
    objectOf(JSON.parse(read('package.json')), 'package.json')['scripts'],
    'its commands',
  );
  const seen = new Set<string>();
  const pending: string[] = [];
  const followed = new Set<string>();

  /** A file by the name it was given: from the top of the repository, or from the folder of the file that names it. */
  const add = (name: string, folder: string): void => {
    for (const path of [relative(top, join(top, name)), relative(top, join(top, folder, name))]) {
      const whole = join(top, path);
      if (!path.startsWith('..') && existsSync(whole) && statSync(whole).isFile())
        pending.push(path);
    }
  };
  const command = (name: string): void => {
    const line = commands[name];
    if (typeof line !== 'string' || followed.has(name)) return;
    followed.add(name);
    shell(line, '.');
  };
  const shell = (text: string, folder: string): void => {
    for (const name of firstOf(text, SHELL_FILE)) add(name, folder);
    for (const name of firstOf(text, SHELL_COMMAND)) command(name);
  };

  shell(shellOf(read(WORKFLOW), job), '.');
  if (pending.length === 0) throw new Error(`the job ${job} runs no file of this repository`);
  if (playwright !== undefined) {
    const code = codeOf(read(playwright));
    const tests = firstOf(code, NAMED_TEST);
    if (tests.length === 0) throw new Error(`${playwright} names no test`);
    pending.push(playwright);
    for (const name of tests) add(join('e2e', name), dirname(playwright));
    for (const line of firstOf(code, SERVER_LINE)) shell(line, dirname(playwright));
  }

  for (let path = pending.pop(); path !== undefined; path = pending.pop()) {
    if (seen.has(path)) continue;
    seen.add(path);
    const text = read(path);
    const folder = dirname(path);
    // Data a source imports (`package.json`) runs nothing by being read.
    if (path.endsWith('.py')) throw new Error(`${path} is Python, whose imports are not followed`);
    if (path.endsWith('.sh')) shell(text, folder);
    if (!SOURCE.test(path)) continue;
    const code = codeOf(text);
    for (const name of firstOf(code, QUOTED_FILE)) add(name, folder);
    for (const name of firstOf(code, SPAWNED_COMMAND)) command(name);
    for (const line of firstOf(code, BUN_SHELL)) shell(line, folder);
    if (NARROWED.some((folder) => path.startsWith(folder)) && COMPUTED_IMPORT.test(code))
      throw new Error(`${path} imports a name it works out, which cannot be followed`);
    const loader = path.endsWith('.tsx') ? 'tsx' : path.endsWith('.ts') ? 'ts' : 'js';
    for (const { path: name } of new Bun.Transpiler({ loader }).scanImports(text)) {
      const target = Bun.resolveSync(name, join(top, folder));
      // A runtime's own module (`bun`, `node:fs`) resolves to its name, not to a file.
      if (!target.startsWith('/')) continue;
      const file = relative(top, realpathSync(target));
      if (!file.startsWith('..') && !file.split('/').includes('node_modules')) pending.push(file);
    }
  }
  return seen;
};
