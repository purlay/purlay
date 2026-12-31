/**
 * Which scripts a job of the workflow runs (`job-scripts.ts`): on this repository, and on small ones of the test's own, where a
 * measurement gains a script in each way one can be started and nobody writes it into a list.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { filesOfJob } from './job-scripts';

const HERE = join(import.meta.dir, '..');
const PLAYWRIGHT = 'apps/web/playwright.config.ts';

const scriptsOfJob = (job: string, root: string): ReadonlySet<string> =>
  new Set([...filesOfJob(job, undefined, root)].filter((path) => path.startsWith('scripts/')));

describe('the scripts of the latency job, in this repository', () => {
  const ran = scriptsOfJob('api-measurements', HERE);

  test('are the measurements, what they import and what decides whether they run', () => {
    for (const path of [
      'scripts/budget-api.ts',
      'scripts/budget-latency.ts',
      'scripts/database-reachable.ts',
      'scripts/ci-latency-reference.ts',
      'scripts/ci-proof.ts',
      'scripts/job-scripts.ts',
      'scripts/ci-images.ts',
    ])
      expect(ran.has(path), path).toBe(true);
  });

  test('are not the demo, a test or a script of another job', () => {
    for (const path of ['scripts/demo.ts', 'scripts/demo-server.ts', 'scripts/ci-gate.ts'])
      expect(ran.has(path), path).toBe(false);
    expect([...ran].filter((path) => path.endsWith('.test.ts'))).toEqual([]);
  });
});

describe('the files of the browser measurements, in this repository', () => {
  const ran = filesOfJob('browser', PLAYWRIGHT, HERE);

  test('are the measuring tests, what they import, and the server and the seed they start', () => {
    for (const path of [
      PLAYWRIGHT,
      'apps/web/e2e/performance.e2e.ts',
      'apps/web/e2e/feed-scale.e2e.ts',
      'apps/web/e2e/chat-feed-motion.e2e.ts',
      'apps/web/e2e/projects-performance.e2e.ts',
      'apps/web/e2e/projects-performance-plan.e2e.ts',
      'apps/web/e2e/projects-performance-groups.e2e.ts',
      'apps/web/e2e/projects-performance-bands.e2e.ts',
      'apps/web/e2e/projects-measuring.ts',
      'apps/web/e2e/projects-world.ts',
      'apps/web/e2e/fixtures.ts',
      'apps/web/e2e/support.ts',
      'scripts/demo.ts',
      'scripts/demo-server.ts',
      'scripts/ci-proof.ts',
      'apps/api/src/cli/budget-browser.ts',
      'apps/api/src/cli/seed-demo.ts',
      'apps/api/src/index.ts',
      // Named in the text of a process the measuring tests start.
      'apps/api/src/testing/projects-volume.ts',
    ])
      expect(ran.has(path), path).toBe(true);
  });

  test('are not another browser test, a script of another job or a helper of the API’s own tests', () => {
    for (const path of [
      'apps/web/e2e/login.e2e.ts',
      'apps/web/e2e/motion.ts',
      'scripts/budget-latency.ts',
      'apps/api/src/testing/scratch-migrations.ts',
    ])
      expect(ran.has(path), path).toBe(false);
  });
});

describe('the tests a Playwright configuration names', () => {
  const CONFIG =
    "const M = ['**/slow.e2e.ts'];\nconst server = { command: `bun --no-env-file run scripts/serve.ts ${M.length === 0 ? '' : '--fast'}` };\n";
  const files = (config: string): string[] => {
    const root = mkdtempSync(join(tmpdir(), 'job-scripts-playwright-'));
    const made: Readonly<Record<string, string>> = {
      '.github/workflows/ci.yml':
        'jobs:\n  measured:\n    steps:\n      - run: bun scripts/judge.ts\n',
      'package.json': '{"scripts":{}}',
      'scripts/judge.ts': 'export {};\n',
      'scripts/serve.ts': 'export {};\n',
      'apps/web/playwright.config.ts': config,
      'apps/web/e2e/slow.e2e.ts': "import './helper';\n",
      'apps/web/e2e/helper.ts': 'export {};\n',
      'apps/web/e2e/named.json': '{"1":["**/slow.e2e.ts"]}',
      'apps/web/e2e/other.e2e.ts': 'export {};\n',
    };
    try {
      for (const [path, text] of Object.entries(made)) {
        mkdirSync(dirname(join(root, path)), { recursive: true });
        writeFileSync(join(root, path), text);
      }
      return [...filesOfJob('measured', PLAYWRIGHT, root)].sort();
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  };

  test('are followed with what they import, and so is the server it starts', () => {
    expect(files(CONFIG)).toEqual([
      'apps/web/e2e/helper.ts',
      'apps/web/e2e/slow.e2e.ts',
      PLAYWRIGHT,
      'scripts/judge.ts',
      'scripts/serve.ts',
    ]);
  });

  test('are followed when a data file it imports names them (D-498)', () => {
    const config =
      "import named from './e2e/named.json' with { type: 'json' };\nconst other = ['**/other.e2e.ts'];\n";
    expect(files(config)).toEqual([
      'apps/web/e2e/helper.ts',
      'apps/web/e2e/named.json',
      'apps/web/e2e/other.e2e.ts',
      'apps/web/e2e/slow.e2e.ts',
      PLAYWRIGHT,
      'scripts/judge.ts',
    ]);
  });

  test('missing from it are an error, never a shorter answer', () => {
    expect(() => files('export {};\n')).toThrow('names no test');
  });

  // #2489's review: a pattern beside the named tests ran tests nobody followed.
  test('by a pattern beside them are every test it takes', () => {
    for (const pattern of ['**/oth*.e2e.ts', '**/{other,gone}.e2e.ts', 'e2e/other.e2e.ts'])
      expect(files(CONFIG.replace("['", `['${pattern}', '`)), pattern).toContain(
        'apps/web/e2e/other.e2e.ts',
      );
  });

  test('are not those of the whole suite’s own pattern, unless it is there twice', () => {
    const suite = `${CONFIG}export default { testMatch: M.length > 0 ? M : '**/*.e2e.ts' };\n`;
    expect(files(suite)).not.toContain('apps/web/e2e/other.e2e.ts');
    expect(files(suite.replace("['", "['**/*.e2e.ts', '"))).toContain('apps/web/e2e/other.e2e.ts');
  });

  test('in a way that is not read are an error', () => {
    for (const how of ['/slow.*\\.e2e\\.ts/', '`**/${name}.e2e.ts`'])
      expect(() => files(`${CONFIG}const more = ${how};\n`), how).toThrow('cannot be followed');
  });
});

describe('a script a measurement gains', () => {
  const made: string[] = [];
  afterEach(() => {
    for (const root of made.splice(0)) rmSync(root, { recursive: true, force: true });
  });

  const FILES: Readonly<Record<string, string>> = {
    '.github/workflows/ci.yml':
      'jobs:\n  measured:\n    steps:\n      - uses: actions/checkout\n      - run: bun run measure\n  other:\n    steps:\n      - run: bun run demo\n',
    'package.json': JSON.stringify({
      scripts: {
        measure: 'bun --no-env-file run scripts/measure.ts',
        demo: 'bun run scripts/demo.ts',
        helper: 'bun run scripts/helper.ts',
      },
    }),
    'scripts/measure.ts': 'export {};\n',
    'scripts/demo.ts': 'export {};\n',
    'scripts/helper.ts': 'export {};\n',
    'scripts/helper.sh': 'bun run helper\n',
    'apps/api/src/index.ts': 'export {};\n',
  };

  /** A repository of these files, some of them changed. */
  const aRepository = (over: Readonly<Record<string, string>> = {}): string => {
    const root = mkdtempSync(join(tmpdir(), 'job-scripts-'));
    made.push(root);
    for (const [path, text] of Object.entries({ ...FILES, ...over })) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    return root;
  };
  const found = (over: Readonly<Record<string, string>> = {}): string[] =>
    [...scriptsOfJob('measured', aRepository(over))].sort();

  test('starts from what the job’s own steps run, and no other job’s', () => {
    expect(found()).toEqual(['scripts/measure.ts']);
  });

  test('is found when a step is added that runs it, by a command or by its path', () => {
    const steps = (line: string): string =>
      `jobs:\n  measured:\n    steps:\n      - run: bun run measure\n      - run: |\n          set -e\n          ${line}\n`;
    for (const line of ['bun run helper', 'bun scripts/helper.ts', 'bun ./scripts/helper.ts'])
      expect(found({ '.github/workflows/ci.yml': steps(line) }), line).toEqual([
        'scripts/helper.ts',
        'scripts/measure.ts',
      ]);
  });

  test.each([
    ['imported', "import './helper';\n"],
    ['imported while it runs', "await import('./helper');\n"],
    ['spawned by its path', "Bun.spawn(['bun', '--no-env-file', 'scripts/helper.ts']);\n"],
    [
      'spawned by its name beside it',
      "Bun.spawn(['bun', '--no-env-file', join(import.meta.dir, 'helper.ts')]);\n",
    ],
    ['spawned as a command', "Bun.spawn(['bun', '--no-env-file', 'run', 'helper']);\n"],
    ['run in Bun’s shell', 'await $`bun run helper`;\n'],
    [
      'named by the pieces of a path',
      "Bun.spawn(['bun', '--no-env-file', join(root, 'scripts', 'helper.ts')]);\n",
    ],
    ['named in a template', 'Bun.spawn(["bun", `scripts/hel${rest}.ts`]);\n'],
    ['named after a folder worked out', 'Bun.spawn(["bun", `${folder}/helper.ts`]);\n'],
  ])('is found when it is %s', (_how, source) => {
    expect(found({ 'scripts/measure.ts': source })).toEqual([
      'scripts/helper.ts',
      'scripts/measure.ts',
    ]);
  });

  test('is found through a shell script, and through a process of the API', () => {
    expect(found({ 'scripts/measure.ts': "Bun.spawn(['scripts/helper.sh']);\n" })).toEqual([
      'scripts/helper.sh',
      'scripts/helper.ts',
      'scripts/measure.ts',
    ]);
    expect(
      found({
        'scripts/measure.ts': "Bun.spawn(['bun', '--no-env-file', 'apps/api/src/index.ts']);\n",
        'apps/api/src/index.ts': "import '../../../scripts/helper';\n",
      }),
    ).toEqual(['scripts/helper.ts', 'scripts/measure.ts']);
  });

  // #2489's review: each of these ran a script and the walk said nothing.
  test('is found by the pieces of its path from another folder, one with a file of that name too', () => {
    const started = {
      'scripts/measure.ts': "Bun.spawn(['bun', '--no-env-file', 'apps/api/src/index.ts']);\n",
      'apps/api/src/index.ts':
        "Bun.spawn(['bun', '--no-env-file', join(root, 'scripts', 'helper.ts')]);\n",
    };
    const both = ['scripts/helper.ts', 'scripts/measure.ts'];
    expect(found(started)).toEqual(both);
    expect(found({ ...started, 'apps/api/src/helper.ts': 'export {};\n' })).toEqual(both);
    // One that is no input by its folder is followed all the same: it can start one that is.
    expect(
      found({
        'scripts/measure.ts':
          "Bun.spawn(['bun', '--no-env-file', join(root, 'apps/api/src', 'index.ts')]);\n",
        'apps/api/src/index.ts': "import '../../../scripts/helper';\n",
      }),
    ).toEqual(both);
  });

  test('is every script a name with a hole in it could be', () => {
    expect(found({ 'scripts/measure.ts': 'Bun.spawn(["bun", `scripts/${name}.ts`]);\n' })).toEqual([
      'scripts/demo.ts',
      'scripts/helper.ts',
      'scripts/measure.ts',
    ]);
    expect(
      found({
        '.github/workflows/ci.yml':
          'jobs:\n  measured:\n    steps:\n      - run: bun scripts/${WHAT}.ts\n',
      }),
    ).toEqual(['scripts/demo.ts', 'scripts/helper.ts', 'scripts/measure.ts']);
  });

  test('is found in an action of the repository, in one that uses another, and beside the action', () => {
    const uses = (path: string): string =>
      `jobs:\n  measured:\n    steps:\n      - run: bun run measure\n      - uses: ${path}\n`;
    const composite = (step: string): string =>
      `runs:\n  using: composite\n  steps:\n    - ${step}\n`;
    const both = ['scripts/helper.ts', 'scripts/measure.ts'];
    const workflow = { '.github/workflows/ci.yml': uses('./.github/actions/one') };
    expect(
      found({ ...workflow, '.github/actions/one/action.yml': composite('run: bun run helper') }),
    ).toEqual(both);
    expect(
      found({
        ...workflow,
        '.github/actions/one/action.yaml': composite('uses: ./.github/actions/two'),
        '.github/actions/two/action.yml': composite('run: bun scripts/helper.ts'),
      }),
    ).toEqual(both);
    expect(
      found({
        ...workflow,
        '.github/actions/one/action.yml': composite('run: $GITHUB_ACTION_PATH/go.sh'),
        '.github/actions/one/go.sh': 'bun run helper\n',
      }),
    ).toEqual(both);
  });

  test('is not one a comment names', () => {
    expect(
      found({ 'scripts/measure.ts': "/** As `scripts/helper.ts`. */\n// 'scripts/helper.ts'\n" }),
    ).toEqual(['scripts/measure.ts']);
  });
});

describe('what cannot be followed is an error, never a shorter answer', () => {
  const root = (files: Readonly<Record<string, string>>): string => {
    const made = mkdtempSync(join(tmpdir(), 'job-scripts-broken-'));
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(made, path)), { recursive: true });
      writeFileSync(join(made, path), text);
    }
    return made;
  };
  const workflow = 'jobs:\n  measured:\n    steps:\n      - run: bun scripts/measure.ts\n';

  test.each([
    ['a job that is not there', { '.github/workflows/ci.yml': 'jobs: {}\n' }, 'the job measured'],
    [
      'a job that runs nothing of the repository',
      { '.github/workflows/ci.yml': 'jobs:\n  measured:\n    steps:\n      - run: echo\n' },
      'runs no file',
    ],
    ['a workflow that is not one', { '.github/workflows/ci.yml': '' }, 'the workflow'],
    ['a job without steps', { '.github/workflows/ci.yml': 'jobs:\n  measured: {}\n' }, 'no steps'],
    ['an import of nothing', { 'scripts/measure.ts': "import './gone';\n" }, 'gone'],
    [
      'an action that is not there',
      {
        '.github/workflows/ci.yml':
          'jobs:\n  measured:\n    steps:\n      - uses: ./.github/actions/gone\n',
      },
      'the action',
    ],
    [
      'an action that is not made of steps',
      {
        '.github/workflows/ci.yml':
          'jobs:\n  measured:\n    steps:\n      - uses: ./.github/actions/node\n',
        '.github/actions/node/action.yml': 'runs:\n  using: node24\n  main: index.js\n',
      },
      'cannot be followed',
    ],
    ['a computed import', { 'scripts/measure.ts': 'await import(name);\n' }, 'works out'],
    ['a template’s import', { 'scripts/measure.ts': 'await import(`./${name}`);\n' }, 'works out'],
    [
      'a Python script',
      { 'scripts/measure.ts': "Bun.spawn(['scripts/a.py']);\n", 'scripts/a.py': 'import os\n' },
      'Python',
    ],
  ] as const)('%s', (_what, files, message) => {
    const made = root({
      '.github/workflows/ci.yml': workflow,
      'package.json': '{"scripts":{}}',
      'scripts/measure.ts': 'export {};\n',
      ...files,
    });
    try {
      expect(() => scriptsOfJob('measured', made)).toThrow(message);
    } finally {
      rmSync(made, { recursive: true, force: true });
    }
  });
});
