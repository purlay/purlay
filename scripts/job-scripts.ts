/**
 * Which files a job of `ci.yml` can run: the commands its steps give, followed through `package.json`, through every import,
 * and through every process a file that is loaded starts; for a job that runs Playwright, through its configuration as well,
 * and the tests that names (D-496). It is worked out from the repository each time and listed nowhere, so a measurement's new
 * script is covered on the day it is written (D-488).
 *
 * It errs towards too many: a script whose path is only named counts as run, one that ends as the name does wherever it is
 * (`join(root, 'scripts', 'demo.ts')`), and every one that a name with a hole in it (`scripts/${what}.ts`) could be. What it
 * cannot follow is an error and not a shorter answer, for whoever asks leaves the rest of the folder out of a comparison. A name
 * whose end is not written anywhere (`'scripts/' + name`) it does not see. Of a file that is not source (`isFollowed`) it says
 * nothing: a script can read data in ways that are not looked for here.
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

/** The folders that hold source, for a name that is found neither from the top nor beside the file that gives it. */
const SOURCE_FOLDERS = ['apps', 'packages', 'scripts', '.github'] as const;

/** A path, any part of which may be worked out while it runs: `${…}`, and in a shell `$NAME` and `${{ … }}`. */
const HOLE = String.raw`\$\{\{[^{}\n]*\}\}|\$\{[^{}\n]*\}|\$\w+`;
const PATH = `(?:[\\w./-]|${HOLE})+\\.${FOLLOWED}`;

/** In a shell line: a file by its path, and a command of `package.json`. */
const SHELL_FILE = new RegExp(`(?:^|[\\s'"=])(${PATH})\\b`, 'g');
const SHELL_COMMAND = /\bbun run ([\w:-]+)/g;

/** In a source file: a file named in quotes, a command given as a spawn's arguments, and Bun's shell. */
const QUOTED_FILE = new RegExp(`['"\`]([\\w./-]+\\.${FOLLOWED})['"\`]`, 'g');
const TEMPLATE_FILE = new RegExp(`(${PATH})\\b`, 'g');
const HOLED_LINE = new RegExp(`[\\w}/-]\\.${FOLLOWED}\\b`);
const SPAWNED_COMMAND = /['"`]run['"`],\s*['"`]([\w:-]+)['"`]/g;
const BUN_SHELL = /\$`([^`]*)`/g;
/** In Playwright's configuration: the line that starts its server, the data it imports, and the tests either names. */
const SERVER_LINE = /['"`](bun [^'"`]*)/g;
const IMPORTED_DATA = /\bfrom ['"](\.[^'"]+\.json)['"]/g;
const NAMED_TESTS = /['"`]([^'"`\s$]*(?:\*[^'"`\s$]*|\.e2e\.ts))['"`]/g;
const ANY_TEST_NAME = /\.e2e\\?\./g;
/** The pattern of the whole suite, which the configuration falls back to when it is not asked for the measurements. */
const WHOLE_SUITE = '**/*.e2e.ts';
const COMMENT = /^\s*(\/\/|\/?\*)/;
/** An import whose name is worked out while it runs. */
const COMPUTED_IMPORT = /\bimport\(\s*(?!['"`][^$'"`]*['"`]\s*[,)])/;

const objectOf = (value: unknown, what: string): Readonly<Record<string, unknown>> => {
  if (typeof value !== 'object' || value === null) throw new Error(`${what} is not there`);
  return value as Readonly<Record<string, unknown>>;
};

/** The steps of a job of the workflow. */
const stepsOf = (workflow: string, job: string): unknown => {
  const jobs = objectOf(objectOf(Bun.YAML.parse(workflow), 'the workflow')['jobs'], 'its jobs');
  return objectOf(jobs[job], `the job ${job}`)['steps'];
};

/** A source without the lines that are comments. */
const codeOf = (text: string): string =>
  text
    .split('\n')
    .filter((line) => !COMMENT.test(line))
    .join('\n');

const firstOf = (text: string, pattern: RegExp): string[] =>
  [...text.matchAll(pattern)].map((match) => match[1] ?? '');

/** The names with a hole in them. Only lines that can hold one are searched: the search is slow on the others. */
const holedNamesOf = (code: string): readonly string[] =>
  code
    .split('\n')
    .filter((line) => line.includes('$') && HOLED_LINE.test(line))
    .flatMap((line) => firstOf(line, TEMPLATE_FILE))
    .filter((name) => name.includes('$'));

/** What a name ends with, however it got to its folder: the part after the last `../`, its holes as any text. */
const endingOf = (name: string): RegExp => {
  const after = name.slice(name.lastIndexOf('../') + 1).replace(/^[./]+\//, '');
  const written = after
    .split(new RegExp(HOLE))
    .map((part) => part.replaceAll(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`));
  return new RegExp(`(?:^|/)${written.join('.*')}$`);
};

/**
 * The tests a Playwright configuration names for itself, of `tests`, paths from its folder. The whole suite's pattern says
 * nothing where it stands for the rest of the runs, once; a second one is a list that takes every test.
 */
const testsNamedIn = (code: string, tests: readonly string[]): readonly string[] => {
  const patterns = firstOf(code, NAMED_TESTS);
  const named = patterns.filter((pattern) => pattern.endsWith('.e2e.ts')).length;
  if (named !== [...code.matchAll(ANY_TEST_NAME)].length)
    throw new Error('it names tests in a way that cannot be followed');
  if (patterns.includes(WHOLE_SUITE)) patterns.splice(patterns.indexOf(WHOLE_SUITE), 1);
  if (patterns.length === 0) throw new Error('it names no test');
  return patterns.flatMap((pattern) => {
    const taken = tests.filter((path) => new Bun.Glob(pattern).match(path));
    if (taken.length === 0) throw new Error(`no test is ${pattern}, which cannot be followed`);
    return taken;
  });
};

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

  let listed: readonly string[] | undefined;
  /** The repository's source, listed once and only if a name asks for it. */
  const sources = (): readonly string[] =>
    (listed ??= SOURCE_FOLDERS.filter((folder) => existsSync(join(top, folder))).flatMap((folder) =>
      [
        ...new Bun.Glob(`${folder}/**/*.{ts,tsx,js,mjs,sh,py}`).scanSync({ cwd: top, dot: true }),
      ].filter((path) => !/(^|\/)(node_modules|dist)\//.test(path)),
    ));

  /**
   * A file by the name it was given: from the top of the repository, from the folder of the file that names it, and by how the
   * name ends, for its folder may be given apart. Found beside it, only the folders whose files are left out are looked
   * through as well.
   */
  const add = (name: string, folder: string): void => {
    let beside = false;
    if (!name.includes('$'))
      for (const path of [relative(top, join(top, name)), relative(top, join(top, folder, name))]) {
        const whole = join(top, path);
        if (path.startsWith('..') || !existsSync(whole) || !statSync(whole).isFile()) continue;
        beside = true;
        pending.push(path);
      }
    const ending = endingOf(name);
    for (const path of sources())
      if (ending.test(path) && (!beside || NARROWED.some((narrowed) => path.startsWith(narrowed))))
        pending.push(path);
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

  const run = (steps: unknown, what: string, folder: string): void => {
    if (!Array.isArray(steps)) throw new Error(`${what} has no steps`);
    for (const step of steps) {
      const { run: line, uses } = objectOf(step, 'a step');
      if (typeof line === 'string') shell(line, folder);
      if (typeof uses === 'string' && uses.startsWith('./')) action(uses);
    }
  };
  /** An action of this repository, whose steps are the job's as well. */
  const action = (path: string): void => {
    if (followed.has(path)) return;
    followed.add(path);
    const file = [join(path, 'action.yml'), join(path, 'action.yaml')].find((one) =>
      existsSync(join(top, one)),
    );
    if (file === undefined) throw new Error(`the action ${path} is not there`);
    const runs = objectOf(objectOf(Bun.YAML.parse(read(file)), file)['runs'], `what ${file} runs`);
    if (runs['using'] !== 'composite')
      throw new Error(`${file} is not made of steps, and cannot be followed`);
    run(runs['steps'], file, dirname(file));
  };

  run(stepsOf(read(WORKFLOW), job), `the job ${job}`, '.');
  if (pending.length === 0) throw new Error(`the job ${job} runs no file of this repository`);
  if (playwright !== undefined) {
    const code = codeOf(read(playwright));
    const folder = dirname(playwright);
    const tests = [...new Bun.Glob('e2e/**/*.ts').scanSync(join(top, folder))];
    const data = firstOf(code, IMPORTED_DATA).map((name) => read(join(folder, name)));
    const named = testsNamedIn([code, ...data].join('\n'), tests);
    pending.push(playwright, ...named.map((path) => join(folder, path)));
    for (const line of firstOf(code, SERVER_LINE)) shell(line, folder);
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
    for (const name of holedNamesOf(code)) add(name, folder);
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
