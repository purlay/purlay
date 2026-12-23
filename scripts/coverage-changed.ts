/**
 * `bun run coverage:changed [test file…]` — whether the source files this branch changes are over the coverage floor, before
 * the push. CI says it some 25 minutes after.
 *
 * It runs the tests that the changes reach through imports (`bun test --changed`), or only those whose path holds one of
 * the arguments, each area's in a process of its own, as CI does (D-341). `coverage-floor.ts` judges, against the
 * one floor in `bunfig.toml`.
 *
 * A narrow run mostly shows less of a file than all of its area's tests do, so CI's `coverage:floor` has the last word. A
 * file that only a process of its own runs, as a command's entry file, is measured by neither.
 *
 * It reads no `.env` file. A test that needs a database gets the `DATABASE_URL` of whoever starts this, or nothing is run:
 * the address in `.env.test` is a developer's own database, and nobody asked for that one here.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { named, needsDatabase, sourcesOf, verdicts } from './coverage-changed-run';
import { parseLcov } from './coverage-floor';
import { reachable } from './database-reachable';
import {
  type Area,
  AREAS,
  areaOfTest,
  ownerOf,
  readFloor,
  testFilesOnDisk,
  withoutFloor,
} from './test-area';

const git = (...args: string[]): string => {
  const ran = Bun.spawnSync(['git', ...args], { stderr: 'pipe' });
  if (ran.exitCode !== 0) throw new Error(`git ${args.join(' ')}: ${ran.stderr.toString()}`);
  return ran.stdout.toString();
};

const testCommand = (args: readonly string[]): string[] => [
  'bun',
  '--no-env-file',
  'test',
  '--isolate',
  ...args,
];

/** Whether the changes reach one of these tests. Bun says how many it chose before it starts the first, and is stopped there. */
const reachesAny = async (files: readonly string[], base: string): Promise<boolean> => {
  if (files.length === 0) return false;
  const child = Bun.spawn(testCommand([...files, `--changed=${base}`, '-t', '^$']), {
    stdout: 'ignore',
    stderr: 'pipe',
  });
  const decoder = new TextDecoder();
  let said = '';
  for await (const chunk of child.stderr) {
    said += decoder.decode(chunk, { stream: true });
    const chosen = /^--changed: .* running (\d+)\/\d+ test files?/m.exec(said)?.[1];
    if (chosen !== undefined) {
      child.kill();
      return chosen !== '0';
    }
  }
  // It ended without saying: only a run of no file at all is surely one that needs nothing.
  return !/^Ran 0 tests across 0 files/m.test(said);
};

/** Why there is no database to run a test on; undefined when there is one. */
const noDatabase = async (url: string): Promise<string | undefined> => {
  if (url === '') return 'DATABASE_URL is not set';
  return (await reachable(url)) ? undefined : `nothing answers at ${new URL(url).host}`;
};

const DIRECTORY = 'coverage/changed';

const main = async (names: readonly string[]): Promise<number> => {
  const base = git('merge-base', 'origin/main', 'HEAD').trim();
  const sources = sourcesOf(
    [
      ...git('diff', '--name-only', '--diff-filter=d', base).split('\n'),
      ...git('ls-files', '--others', '--exclude-standard').split('\n'),
    ].sort(),
  );
  if (sources.length === 0) {
    console.log('coverage:changed — no source file that the floor is held to is changed');
    return 0;
  }
  const onDisk = testFilesOnDisk();
  const asked = named(names, onDisk);
  if (names.length > 0 && asked.length === 0) {
    console.error(`coverage:changed — no test file has ${names.join(' or ')} in its path`);
    return 2;
  }
  const areas = AREAS.filter((area) => sources.some((path) => ownerOf(path) === area));
  const testsOf = (area: Area): string[] =>
    (names.length > 0 ? asked : onDisk).filter((file) => areaOfTest(file) === area);

  const missing = await noDatabase(process.env['DATABASE_URL'] ?? '');
  if (missing !== undefined) {
    const stored = areas.flatMap(testsOf).filter(needsDatabase);
    if (names.length > 0 ? stored.length > 0 : await reachesAny(stored, base)) {
      console.error(
        `coverage:changed — a test that is to run needs a database, and ${missing}. Nothing is run. Set DATABASE_URL to a database for tests, or name the test files that need none.`,
      );
      return 2;
    }
  }

  const bunfig = readFileSync('bunfig.toml', 'utf8');
  const floor = readFloor(bunfig);
  // What an earlier run measured must not be judged for one that ended before it wrote.
  rmSync(DIRECTORY, { recursive: true, force: true });
  let failed = false;
  let under = false;
  for (const area of areas) {
    const own = sources.filter((path) => ownerOf(path) === area);
    const directory = `${DIRECTORY}/${area}`;
    mkdirSync(directory, { recursive: true });
    writeFileSync(`${directory}/bunfig.toml`, withoutFloor(bunfig));
    const files = testsOf(area);
    const ran =
      files.length === 0
        ? 0
        : Bun.spawnSync(
            testCommand([
              ...files,
              ...(names.length > 0 ? [] : [`--changed=${base}`]),
              '--parallel=2',
              '--only-failures',
              '--pass-with-no-tests',
              `--config=${directory}/bunfig.toml`,
              '--coverage-reporter=lcov',
              `--coverage-dir=${directory}`,
              ...((process.env['REDIS_URL'] ?? '') === ''
                ? ['--path-ignore-patterns', '**/*.redis.integration.test.ts']
                : []),
            ]),
            { stdout: 'inherit', stderr: 'inherit' },
          ).exitCode;
    failed ||= ran !== 0;
    const lcov = Bun.file(`${directory}/lcov.info`);
    const measured = parseLcov((await lcov.exists()) ? await lcov.text() : '');
    console.log(`\ncoverage:changed — ${area}`);
    for (const { path, said, detail } of verdicts(own, measured, floor)) {
      under ||= said === 'under';
      console.log(`  ${said.padEnd(10)}  ${path}${detail === '' ? '' : `: ${detail}`}`);
    }
  }
  console.log(
    '\nOnly some of the tests ran, so a file can be better covered than it says here. CI has the last word.',
  );
  if (failed) console.error('coverage:changed — a test failed: the figures are not to be trusted');
  return failed || under ? 1 : 0;
};

process.exit(await main(process.argv.slice(2)));
