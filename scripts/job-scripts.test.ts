/**
 * Which scripts a job of the workflow runs (`job-scripts.ts`): on this repository, and on small ones of the test's own, where a
 * measurement gains a script in each way one can be started and nobody writes it into a list.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { scriptsOfJob } from './job-scripts';

const HERE = join(import.meta.dir, '..');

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
