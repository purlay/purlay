/**
 * A job is not run again on inputs a trusted run already proved (D-399): the fingerprint of what a job reads, where a
 * proof of it may come from, and the workflow that wires both.
 */
import { describe, expect, test } from 'bun:test';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative } from 'node:path';
import type { Run } from './ci-changes';
import {
  ALWAYS,
  cli,
  FAMILIES,
  REUSED_STEP,
  DECIDES_WHAT_IS_DRAWN,
  type Context,
  type Family,
  type Proof,
  type TrackedFile,
  excludes,
  fetchArtifact,
  findProof,
  fingerprint,
  isoWeek,
  main,
  measuredBaseIsThis,
  parseIndex,
  proofKey,
  trusts,
} from './ci-proof';
import { filesOfJob } from './job-scripts';

const file = (path: string, blob = 'a'.repeat(40), mode = '100644'): TrackedFile => ({
  mode,
  blob,
  path,
});

/** A small tree with one file of every class an input can be. */
const TREE: readonly TrackedFile[] = [
  file('.github/workflows/ci.yml', '1'.repeat(40)),
  file('.github/actions/browsers/action.yml', '2'.repeat(40)),
  file('bun.lock', '3'.repeat(40)),
  file('package.json', '4'.repeat(40)),
  file('docker-compose.yml', '5'.repeat(40)),
  file('scripts/ci-proof.ts', '6'.repeat(40)),
  file('apps/api/src/index.ts', '7'.repeat(40)),
  file('apps/web/src/main.tsx', '8'.repeat(40)),
  file('apps/web/e2e/login.e2e.ts', '9'.repeat(40)),
  file('apps/web/src/main.test.tsx', 'b'.repeat(40)),
  file('apps/api/src/index.test.ts', 'c'.repeat(40)),
  file('docs/decisions/product/D-1-x.md', 'd'.repeat(40)),
  file('docs/MODULES.md', 'e'.repeat(40)),
  file('packages/db/src/x.ts', 'f'.repeat(40)),
];

const fingerprintOf = (
  files: readonly TrackedFile[],
  family: Family = 'browser',
  leg = 'browser (chromium-dark, suite, 1)',
  runner = 'ubuntu24',
): string => fingerprint({ files, family, leg, runner });

const changed = (path: string, blob = '0'.repeat(40)): TrackedFile[] =>
  TREE.map((entry) => (entry.path === path ? { ...entry, blob } : entry));

describe('the fingerprint of what a job reads', () => {
  test('is the same for the same files in any order', () => {
    expect(fingerprintOf([...TREE].reverse())).toBe(fingerprintOf(TREE));
    expect(fingerprintOf(TREE)).toMatch(/^[0-9a-f]{64}$/);
  });

  test('changes when any input class changes: workflow, actions, lockfile, manifest, services, itself, source', () => {
    const before = fingerprintOf(TREE);
    for (const path of [
      '.github/workflows/ci.yml',
      '.github/actions/browsers/action.yml',
      'bun.lock',
      'package.json',
      'docker-compose.yml',
      'scripts/ci-proof.ts',
      'apps/api/src/index.ts',
      'apps/web/src/main.tsx',
      'packages/db/src/x.ts',
    ]) {
      expect(fingerprintOf(changed(path)), path).not.toBe(before);
    }
  });

  test('changes when a file is added, removed, renamed or made executable', () => {
    const before = fingerprintOf(TREE);
    expect(fingerprintOf([...TREE, file('apps/web/src/new.ts')])).not.toBe(before);
    expect(fingerprintOf(TREE.filter((entry) => entry.path !== 'apps/web/src/main.tsx'))).not.toBe(
      before,
    );
    expect(
      fingerprintOf(
        TREE.map((entry) =>
          entry.path === 'apps/web/src/main.tsx'
            ? { ...entry, path: 'apps/web/src/other.tsx' }
            : entry,
        ),
      ),
    ).not.toBe(before);
    expect(
      fingerprintOf(
        TREE.map((entry) =>
          entry.path === 'apps/web/src/main.tsx' ? { ...entry, mode: '100755' } : entry,
        ),
      ),
    ).not.toBe(before);
  });

  test('changes with the leg, the family and the runner image', () => {
    const before = fingerprintOf(TREE);
    expect(fingerprintOf(TREE, 'browser', 'browser (chromium-dark, suite, 2)')).not.toBe(before);
    expect(fingerprintOf(TREE, 'module-suites')).not.toBe(before);
    expect(fingerprintOf(TREE, 'browser', undefined, 'ubuntu26')).not.toBe(before);
  });

  test('does not change when only a file the family never reads changes', () => {
    // The browser jobs run no `bun test` file and read no decision record.
    expect(fingerprintOf(changed('apps/web/src/main.test.tsx'))).toBe(fingerprintOf(TREE));
    expect(fingerprintOf(changed('docs/decisions/product/D-1-x.md'))).toBe(fingerprintOf(TREE));
    // The module suites run no browser test and load no client.
    expect(fingerprintOf(changed('apps/web/e2e/login.e2e.ts'), 'module-suites')).toBe(
      fingerprintOf(TREE, 'module-suites'),
    );
    expect(fingerprintOf(changed('apps/web/src/main.tsx'), 'module-suites')).toBe(
      fingerprintOf(TREE, 'module-suites'),
    );
  });

  test('the API’s latency does not change for the tokens, the module templates, the browser budget or a top-level document', () => {
    const measured = (files: readonly TrackedFile[]): string =>
      fingerprintOf(files, 'api-measurements', '');
    const tree = [
      ...TREE,
      file('packages/tokens/tokens.json'),
      file('packages/tokens/src/generated/theme.css'),
      file(
        'apps/api/src/testing/module-new/templates/apps/web/src/features/__ID__/manifest.ts.tpl',
      ),
      file('apps/api/src/cli/budget-browser.ts'),
      file('apps/api/src/cli/budget-browser-machine.ts'),
      file('apps/api/src/cli/budget-browser-servers.ts'),
      file('apps/api/src/cli/budget-browser-time.ts'),
      file('apps/api/src/cli/budget-browser-trials.ts'),
      file('apps/api/src/cli/budget-in-turn.ts'),
      file('README.md'),
    ];
    const changedIn = (path: string): TrackedFile[] =>
      tree.map((entry) => (entry.path === path ? { ...entry, blob: '0'.repeat(40) } : entry));
    for (const { path } of tree.slice(TREE.length)) {
      expect(measured(changedIn(path)), path).toBe(measured(tree));
    }
    // Each stays an input of the families that do read it: the tokens are the client's.
    expect(fingerprintOf(changedIn('packages/tokens/tokens.json'))).not.toBe(fingerprintOf(tree));
    expect(fingerprintOf(changedIn('packages/tokens/tokens.json'), 'schema-web')).not.toBe(
      fingerprintOf(tree, 'schema-web'),
    );
    // A document is left out at the top only; the API's own sources around it are inputs.
    expect(excludes('api-measurements', 'apps/api/NOTES.md')).toBe(false);
    // The tokens' manifest is what the job's install reads: it stays an input.
    expect(excludes('api-measurements', 'packages/tokens/package.json')).toBe(false);
    expect(excludes('api-measurements', 'packages/tokens/src/pairs.ts')).toBe(true);
    expect(excludes('api-measurements', 'apps/api/src/cli/budget-latency.ts')).toBe(false);
    expect(excludes('api-measurements', 'apps/api/src/testing/module-new.ts')).toBe(false);
  });

  test('no proven job runs again for a lowered size ceiling, and each does for the script that reads the list', () => {
    const tree = [...TREE, file('scripts/size-ceilings.json'), file('scripts/size-ceilings.mjs')];
    const changedIn = (path: string): TrackedFile[] =>
      tree.map((entry) => (entry.path === path ? { ...entry, blob: '0'.repeat(40) } : entry));
    for (const family of Object.keys(FAMILIES) as Family[]) {
      const before = fingerprintOf(tree, family);
      expect(fingerprintOf(changedIn('scripts/size-ceilings.json'), family), family).toBe(before);
      // The cohort's job names the few scripts it runs, and this is none of them.
      if (family === 'cohort-measurements') continue;
      expect(fingerprintOf(changedIn('scripts/size-ceilings.mjs'), family), family).not.toBe(
        before,
      );
    }
  });

  test('changes for a document a family does read', () => {
    expect(fingerprintOf(changed('docs/MODULES.md'))).not.toBe(fingerprintOf(TREE));
    expect(fingerprintOf(changed('apps/web/e2e/login.e2e.ts'))).not.toBe(fingerprintOf(TREE));
  });

  test('no family leaves out a file every job reads', () => {
    for (const family of Object.keys(FAMILIES) as Family[]) {
      for (const path of ALWAYS) expect(excludes(family, path), `${family}: ${path}`).toBe(false);
    }
  });

  test('every family says why for each thing it leaves out', () => {
    for (const [family, rules] of Object.entries(FAMILIES)) {
      expect(rules.length, family).toBeGreaterThan(0);
      for (const rule of rules)
        expect(rule.why.length, `${family}: ${rule.glob}`).toBeGreaterThan(20);
    }
  });
});

const root = join(import.meta.dir, '..');
const SOURCE = /\.(ts|tsx|js|mjs)$/;
/** A repository source file named in quotes, as a process is when it is spawned. */
const QUOTED_SOURCE = /['"]((?:apps|packages|scripts)\/[\w./-]+\.tsx?)['"]/g;

/**
 * Every repository file reachable from `entries` by a static or literal dynamic import (dependencies are not walked),
 * and every source file those files name in quotes.
 */
const walk = (entries: readonly string[]): { loaded: Set<string>; named: Set<string> } => {
  const seen = new Set<string>();
  const named = new Set<string>();
  const pending = entries.map((entry) => join(root, entry));
  while (pending.length > 0) {
    const path = pending.pop();
    if (path === undefined || seen.has(path)) continue;
    seen.add(path);
    if (!SOURCE.test(path)) continue;
    const text = readFileSync(path, 'utf8');
    for (const [, quoted = ''] of text.matchAll(QUOTED_SOURCE)) named.add(quoted);
    const loader = path.endsWith('.tsx') ? 'tsx' : path.endsWith('.ts') ? 'ts' : 'js';
    for (const { path: specifier } of new Bun.Transpiler({ loader }).scanImports(text)) {
      // A client's file may ask the bundler for another's text (`mark.svg?raw`).
      const target = Bun.resolveSync(specifier.replace(/\?\w+$/, ''), dirname(path));
      // A runtime's own module (`bun`, `node:fs`) resolves to its name, not to a file.
      if (!target.startsWith('/')) continue;
      const workspace = !target.includes('/node_modules/') || target.includes('/@purlay/');
      if (workspace) pending.push(realpathSync(target));
    }
  }
  return { loaded: new Set([...seen].map((path) => relative(root, path))), named };
};

/** What `bun test` loads before every test file, as `bunfig.toml` lists it. */
const PRELOADS: readonly string[] = (
  Bun.TOML.parse(readFileSync(join(root, 'bunfig.toml'), 'utf8')) as {
    test: { preload: string[] };
  }
).test.preload.map((path) => path.replace('./', ''));
/** The preloads and every repository file they import. */
const PRELOADED: ReadonlySet<string> = walk(PRELOADS).loaded;

const COHORT_SUITE = 'apps/api/src/ingress/ws/workspace-delivery-batch.integration.test.ts';
/** What every step of the cohort's job starts: the scripts its commands name, and what `bun test` loads before the suite. */
const COHORT_STARTS = ((): readonly string[] => {
  const read = (path: string): string => readFileSync(join(root, path), 'utf8');
  const { jobs } = Bun.YAML.parse(read('.github/workflows/ci.yml')) as {
    jobs: Record<string, { steps: { run?: string }[] }>;
  };
  const { scripts } = JSON.parse(read('package.json')) as { scripts: Record<string, string> };
  const commands = (jobs['cohort-measurements']?.steps ?? []).flatMap(({ run }) =>
    [...(run ?? '').matchAll(/\bbun run ([\w:-]+)/g)].map(([, name = '']) => scripts[name] ?? ''),
  );
  const files = commands.flatMap((command) => command.match(/[\w./-]+\.ts\b/g) ?? []);
  return [COHORT_SUITE, ...files, ...PRELOADS];
})();
const COHORT = walk(COHORT_STARTS);

/**
 * A tripwire on each family's claims, not a proof of them: no file a family loads names a path the family leaves out,
 * unless it is listed here with why that is no read. A new test that reads a decision, or a client file that reaches into
 * the API, fails here and must either make the path an input again or say why it is not. The weekly re-proof (the week
 * in the key) catches what a name in a string does not show.
 */
describe('what each family leaves out', () => {
  const tracked = Bun.spawnSync(['git', 'ls-files', 'apps', 'packages', 'scripts'])
    .stdout.toString()
    .split('\n')
    .filter((path) => /\.(ts|tsx|mjs|js|py|sh)$/.test(path));
  const isTest = (path: string): boolean => /\.test\.tsx?$/.test(path);

  const MEASURED = filesOfJob('browser', 'apps/web/playwright.config.ts');

  /** The files a family's processes load, roughly: where to look for a name of what it leaves out. */
  const REACH: Readonly<Record<Family, (path: string) => boolean>> = {
    browser: (path) => !isTest(path) && /^(apps\/|packages\/|scripts\/[^/]+$)/.test(path),
    'browser-measurements': (path) => MEASURED.has(path) || path.startsWith('apps/web/src/'),
    'client-measurements': (path) => MEASURED.has(path) || path.startsWith('apps/web/src/'),
    'module-suites': (path) =>
      PRELOADED.has(path) ||
      (/^(apps\/api\/|packages\/)/.test(path) &&
        (!isTest(path) || path.endsWith('.integration.test.ts'))),
    'api-measurements': (path) =>
      !isTest(path) &&
      (/^(apps\/api\/|packages\/)/.test(path) || path.startsWith('scripts/budget-')),
    'cohort-measurements': (path) => COHORT.loaded.has(path),
    'schema-web': (path) =>
      path.startsWith('apps/web/') || (path.startsWith('packages/') && !isTest(path)),
  };

  /** How a file names each left-out path. */
  const NAMED: Readonly<Record<string, RegExp>> = {
    '**/*.test.{ts,tsx}': /from ['"][^'"]*\.test(\.tsx?)?['"]|import\(['"][^'"]*\.test/,
    '**/__snapshots__/*.snap': /\.snap['"`]/,
    'docs/decisions/**': /docs\/decisions/,
    'docs/plans/**': /docs\/plans/,
    'docs/specs/**': /docs\/specs/,
    'docs/spikes/**': /docs\/spikes/,
    'docs/runbooks/**': /docs\/runbooks/,
    'scripts/**/*.{ts,mjs,sh,py}': /['"`/]scripts\//,
    'scripts/mutations/**': /scripts\/mutations\/|['"`]\.\/mutations\//,
    'scripts/size-ceilings.json': /size-ceilings\.json/,
    'apps/web/e2e/**': /apps\/web\/e2e|['"`]\.\.?\/e2e['"`/]/,
    'apps/api/**': /apps\/api\/|@purlay\/api\b/,
    'apps/web/**': /apps\/web\/|@purlay\/web\b/,
    'apps/api/src/**': /apps\/api\/src\/(?!cli\/|testing\/)|@purlay\/api\b/,
    'docs/**': /docs\//,
    '*.md': /['"`/][\w.-]+\.md['"`]/,
    'apps/web/e2e/__snapshots__/**': /toHaveScreenshot\(|toMatchSnapshot\(/,
    'docs/{*.md,design/**,product/**,changelog/unreleased/**}':
      /docs\/([\w-]+\.md|design|product|changelog\/unreleased)/,
    'packages/tokens/{src/**,tokens.json,exceptions.json,scale-debt.json,README.md}':
      /packages\/tokens|@purlay\/tokens/,
    'apps/api/src/testing/module-new/templates/**': /module-new\/templates|['"`]templates['"`]/,
    'apps/api/src/cli/budget-{browser,browser-*,in-turn}.ts': /budget-(browser|in-turn)/,
    'scripts/**/*.test.ts': /from ['"][^'"]*\.test(\.ts)?['"]/,
    '**/*.integration.test.ts': /from ['"][^'"]*integration\.test/,
  };
  /** A directory joined by name, whose files no path above would show. */
  const DOCUMENTS_JOINED = /['"`]docs['"`]\s*[,)]/;

  /** Each name that is not a read of what the family leaves out, and why. */
  const ALLOWED: readonly { family: Family | '*'; files: string; named: string; why: string }[] = [
    {
      family: '*',
      files: 'apps/api/src/contract/bundle.ts',
      named: 'docs',
      why: 'reads the top-level documents it lists, which are inputs',
    },
    {
      family: '*',
      files: 'scripts/{claim-run,issue-labels}.ts',
      named: 'docs',
      why: 'a label called docs',
    },
    {
      family: '*',
      files: 'apps/api/src/table-lifecycle.integration.test.ts',
      named: 'docs',
      why: 'a title called docs',
    },
    {
      family: '*',
      files: 'apps/api/src/testing/module-new{.ts,/edits.ts,.integration.test.ts}',
      named: '*',
      why: 'the module generator, run by `module-new.integration.test.ts` alone, which needs chat and projects: the `api` area runs it, no module cell and no browser does',
    },
    {
      family: '*',
      files:
        'scripts/{check-docs.py,check-docs-copy.ts,decisions.ts,verify-enforcement.ts,restore-rehearsal.sh,mutation-selection.ts}',
      named: '*',
      why: 'the documents check and the copy its tests plant defects in, the decision commands, the enforcement check, the rehearsal and the mutation selection: `static`, `documents` and their own jobs run them, not this family',
    },
    {
      family: '*',
      files: 'scripts/{deploy,move-postgres,move-postgres-rehearsal}.sh',
      named: '*',
      why: 'an operator’s commands, whose messages name the runbook, and the move’s rehearsal, which has a workflow of its own: no job here runs them',
    },
    {
      family: 'browser',
      files: 'scripts/{size-ceilings.mjs,size-ratchet.ts}',
      named: 'scripts/size-ceilings.json',
      why: 'the reader lint imports and the ratchet’s command: `static` runs both, no browser leg does',
    },
    {
      family: 'module-suites',
      files: 'apps/api/src/{testing/fresh-server.ts,cli/budget-browser.ts}',
      named: 'apps/web/**',
      why: 'the browser tests’ server and the browser budget, which no integration suite imports',
    },
    {
      family: 'module-suites',
      files: 'packages/tokens/src/docs.ts',
      named: 'apps/web/**',
      why: 'the tokens’ document generator names a client file in the text it writes',
    },
    {
      family: '*',
      files: 'scripts/ci-proof.ts',
      named: '*',
      why: 'the rules themselves, which name what each family leaves out',
    },
    {
      family: 'api-measurements',
      files: 'apps/api/src/{testing/**,cli/write-env-example.ts,contract/bundle.ts}',
      named: '*',
      why: 'the test harness, the configuration example and the contract bundle: tools and tests, which the latency harness (production code, D-47) does not import',
    },
    {
      family: 'api-measurements',
      files: 'packages/db/src/{client.ts,cli/migrate.ts}',
      named: 'docs/**',
      why: 'an error message names the document that explains it; nothing is read',
    },
    {
      family: 'cohort-measurements',
      files: 'packages/db/src/client.ts',
      named: 'docs/**',
      why: 'an error message names the document that explains it; nothing is read',
    },
    {
      family: 'cohort-measurements',
      files: 'scripts/job-scripts.ts',
      named: '*',
      why: 'the folders a caller may narrow, as text: what the walk makes of them decides whether to measure and is no part of what is',
    },
    {
      family: 'schema-web',
      files: 'packages/tokens/src/{cli,design-cli,exceptions}.ts',
      named: 'docs/decisions/**',
      why: 'the tokens’ commands read the decision record; the client’s tests import the tokens, not these commands (the whole-application test is in `packages/tokens`, an `api` area test)',
    },
    {
      family: 'browser',
      files: 'packages/tokens/src/{cli,design-cli,exceptions}.ts',
      named: 'docs/decisions/**',
      why: 'the tokens’ commands read the decision record (`tokens:check`, `design:check`); the client build imports the tokens, not these commands',
    },
    {
      family: 'module-suites',
      files: 'packages/tokens/src/{cli,design-cli,exceptions}.ts',
      named: '*',
      why: 'the tokens’ commands, run by `tokens:check` and `design:check`: no integration suite loads them',
    },
    {
      family: 'browser',
      files: 'apps/web/e2e/**',
      named: 'docs/spikes/**',
      why: 'a skip names the spike that explains it; nothing is read',
    },
    {
      family: 'browser-measurements',
      files: 'apps/web/e2e/support.ts',
      named: '*',
      why: 'a skip names the spike that explains it; nothing is read',
    },
    {
      family: 'browser-measurements',
      files: 'packages/db/src/{client.ts,cli/migrate.ts}',
      named: 'docs/{*.md,design/**,product/**,changelog/unreleased/**}',
      why: 'an error message names the document that explains it; nothing is read',
    },
    {
      family: 'browser-measurements',
      files: 'apps/web/src/features/administration/backups.tsx',
      named: '*',
      why: 'a link to the document on the web',
    },
    {
      family: 'browser-measurements',
      files:
        'apps/web/src/{features/projects/dashboard/export-dialog.tsx,i18n/catalogue/dashboard-export-*.ts}',
      named: '*.md',
      why: 'the name of the file a person downloads',
    },
    {
      family: 'client-measurements',
      files: '{scripts/demo.ts,apps/api/src/cli/budget-latency.ts}',
      named: 'apps/api/src/**',
      why: 'starts the API: the server itself, which is what this family leaves out',
    },
    {
      family: 'client-measurements',
      files: 'apps/web/e2e/modules-{none,projects}.e2e.ts',
      named: 'apps/api/src/**',
      why: 'the tests of a server with fewer modules, which write no measurement',
    },
    {
      family: 'schema-web',
      files: 'apps/web/playwright.config.ts',
      named: 'apps/web/e2e/**',
      why: 'Playwright’s configuration names its test directory; no `bun test` file of the client runs it',
    },
    {
      family: 'schema-web',
      files: 'apps/web/src/features/chat/composer/paste-shapes.test.ts',
      named: 'apps/api/**',
      why: 'a pasted path, as text',
    },
  ];

  /** The client's own family is the browser's measurements less the server: what is allowed of those is of it. */
  const isOf = (named: Family | '*', family: Family): boolean =>
    named === '*' ||
    named === family ||
    (family === 'client-measurements' && named === 'browser-measurements');
  const allowed = (family: Family, path: string, named: string): boolean =>
    ALLOWED.some(
      (entry) =>
        isOf(entry.family, family) &&
        new Bun.Glob(entry.files).match(path) &&
        (entry.named === '*' || entry.named === named),
    );

  test('every rule has a way to be seen named', () => {
    for (const rules of Object.values(FAMILIES)) {
      for (const rule of rules) expect(NAMED[rule.glob], rule.glob).toBeDefined();
    }
  });

  for (const family of Object.keys(FAMILIES) as Family[]) {
    test(`${family}: nothing it loads names what it leaves out, but what is listed with why`, () => {
      const found: string[] = [];
      for (const path of tracked) {
        if (!REACH[family](path) || excludes(family, path)) continue;
        const lines = readFileSync(path, 'utf8').split('\n');
        lines.forEach((line, index) => {
          const code = line.trim();
          if (/^(\*|\/\/|\/\*|#)/.test(code)) return;
          for (const rule of FAMILIES[family]) {
            if (NAMED[rule.glob]?.test(line) === true && !allowed(family, path, rule.glob)) {
              found.push(`${path}:${String(index + 1)} names ${rule.glob}`);
            }
          }
          if (DOCUMENTS_JOINED.test(line) && !allowed(family, path, 'docs')) {
            found.push(`${path}:${String(index + 1)} joins the docs directory`);
          }
        });
      }
      expect(found).toEqual([]);
    });
  }
});

describe('what the browser measurements load', () => {
  test('is nothing the family leaves out: their tests, the API with its seed, and what judges them (D-496)', () => {
    const ran = filesOfJob('browser', 'apps/web/playwright.config.ts');
    // The walk follows the API's modules and the workspace's packages, or it proves nothing.
    expect(ran).toContain('apps/api/src/features/projects/module.ts');
    expect(ran).toContain('packages/db/src/index.ts');
    // A message of the demo's chat names this test, and the walk takes every name for one that is run.
    expect([...ran].filter((path) => excludes('browser-measurements', path))).toEqual([
      'packages/db/src/retry.test.ts',
    ]);
  });
});

describe('the client the browser measures (D-505)', () => {
  test('is another with a file of the server that decides what is drawn: a flag, a module, a permission, the size of a page', () => {
    for (const path of [
      'apps/api/src/platform/config.ts',
      'apps/api/src/ingress/http/route-context.ts',
      'apps/api/src/composition.ts',
      'apps/api/src/ingress/http/routes/client-routes.ts',
      'apps/api/src/modules/entitlements/edition.ts',
      'apps/api/src/modules/setup/settings.ts',
      'apps/api/src/features/projects/module.ts',
      'apps/api/src/features/chat/channels/access-capabilities.ts',
      'apps/api/src/platform/pagination.ts',
    ]) {
      expect(excludes('client-measurements', path), path).toBe(false);
    }
    for (const path of [
      'apps/api/src/features/projects/work-items.ts',
      'apps/api/src/platform/outbox.ts',
      'apps/api/src/modules/workspaces/members.ts',
    ]) {
      expect(excludes('client-measurements', path), path).toBe(true);
    }
  });

  test('names no file of the server that is not there: a moved one would leave the list in silence', () => {
    for (const pattern of DECIDES_WHAT_IS_DRAWN) {
      const names = /\{([^}]+)\}/.exec(pattern)?.[1]?.split(',') ?? [''];
      for (const name of names) {
        const one = pattern.replace(/\{[^}]+\}/, name);
        const found = [...new Bun.Glob(`apps/api/src/${one}`).scanSync(root)];
        expect(found, one).not.toEqual([]);
      }
    }
  });

  test('is built of nothing its family leaves out: no file of it is the API’s', () => {
    const { loaded } = walk(['apps/web/src/main.tsx', 'apps/web/vite.config.ts']);
    expect(loaded).toContain('packages/types/src/index.ts');
    expect(loaded).toContain('apps/web/src/features/chat/channel/message-feed.tsx');
    expect([...loaded].filter((path) => excludes('client-measurements', path))).toEqual([]);
  });

  test('is another with a file of the client, a contract, a migration, the seed or the budget, and not with one of the server', () => {
    for (const path of [
      'apps/web/src/main.tsx',
      'apps/web/e2e/performance.e2e.ts',
      'packages/types/src/index.ts',
      'packages/db/migrations/0001_init.sql',
      'apps/api/src/cli/demo-seed.ts',
      'apps/api/src/cli/budget-browser.ts',
      'apps/api/src/testing/doubles.ts',
      'apps/api/package.json',
      'scripts/demo.ts',
      'bun.lock',
    ])
      expect(excludes('client-measurements', path), path).toBe(false);
    expect(excludes('client-measurements', 'apps/api/src/features/chat/messages/messages.ts')).toBe(
      true,
    );
    expect(
      excludes('browser-measurements', 'apps/api/src/features/chat/messages/messages.ts'),
    ).toBe(false);
  });
});

describe('what `bun test` loads before every test file', () => {
  /** Whether the family's job runs `bun test`, which reads `bunfig.toml`; a new family has to say. */
  const RUNS_BUN_TEST: Readonly<Record<Family, boolean>> = {
    browser: false,
    'browser-measurements': false,
    'client-measurements': false,
    'module-suites': true,
    'api-measurements': false,
    'cohort-measurements': true,
    'schema-web': true,
  };
  const testing = (Object.keys(FAMILIES) as Family[]).filter((family) => RUNS_BUN_TEST[family]);

  test('is an input of every family whose job runs `bun test`, the preloads’ own imports too', () => {
    // The walk follows a preload's import, or it proves nothing of what is beside a preload.
    expect(PRELOADED).toContain('apps/web/src/testing/dom-first.ts');
    for (const family of testing) {
      expect(
        [...PRELOADED].filter((path) => excludes(family, path)),
        family,
      ).toEqual([]);
    }
  });

  test('is all of the client a family that leaves the client out takes back: no file more', () => {
    const client = [...PRELOADED].filter((path) => path.startsWith('apps/web/')).sort();
    for (const family of testing) {
      const takenBack = (FAMILIES[family] as readonly { glob: string; except?: string }[]).flatMap(
        ({ glob, except }) =>
          glob === 'apps/web/**' && except !== undefined
            ? [...new Bun.Glob(except).scanSync(root)]
            : [],
      );
      if (excludes(family, 'apps/web/src/main.tsx'))
        expect(takenBack.sort(), family).toEqual(client);
    }
  });
});

describe('what the cohort’s job loads (D-505)', () => {
  test('is nothing the family leaves out: its commands, the suite, and what `bun test` loads before it', () => {
    // The walk starts from every command of the job and follows the API's modules, or it proves nothing.
    expect(COHORT_STARTS).toContain('scripts/ci-latency-reference.ts');
    expect(COHORT_STARTS).toContain('apps/api/src/testing/workspace-delivery-measurements.ts');
    expect(COHORT_STARTS).toContain('packages/db/src/testing-preload.ts');
    expect(COHORT.loaded).toContain('apps/api/src/features/chat/module.ts');
    expect(COHORT.loaded).toContain('packages/types/src/index.ts');
    expect([...COHORT.loaded].filter((path) => excludes('cohort-measurements', path))).toEqual([]);
  });

  test('no file is excepted that the job does not load: an exception kept for nothing measures for nothing', () => {
    const excepted = FAMILIES['cohort-measurements'].flatMap((rule) =>
      'except' in rule ? [...new Bun.Glob(rule.except ?? '').scanSync(root)] : [],
    );
    expect(excepted).toHaveLength(10);
    expect(excepted.filter((path) => !COHORT.loaded.has(path))).toEqual([]);
  });
});

/** What a measurement compares itself with main for: a folder nobody has judged yet is in it (D-505). */
describe('the repository’s top folders', () => {
  const MEASUREMENTS = [
    'api-measurements',
    'browser-measurements',
    'client-measurements',
    'cohort-measurements',
  ] as const;
  const tracked = Bun.spawnSync(['git', 'ls-files'], { cwd: root })
    .stdout.toString()
    .split('\n')
    .filter(Boolean);
  /** `apps/api`, `packages/db`, `docs`: the folders a person adds one of. */
  const folderOf = (path: string): string => {
    const [top = '', next] = path.split('/');
    return (top === 'apps' || top === 'packages') && next !== undefined ? `${top}/${next}` : top;
  };
  const folders = [...new Set(tracked.filter((path) => path.includes('/')).map(folderOf))].sort();

  // A mutation's copy of the tree has no git to say what is tracked.
  test.skipIf(!existsSync(join(root, '.git')))(
    'are inputs of every measurement, but the ones named here',
    () => {
      expect(folders).toContain('packages/db');
      const leftOut = (family: Family): readonly string[] =>
        folders.filter((folder) =>
          tracked
            .filter((path) => folderOf(path) === folder)
            .every((path) => excludes(family, path)),
        );
      expect(Object.fromEntries(MEASUREMENTS.map((family) => [family, leftOut(family)]))).toEqual({
        'api-measurements': ['apps/web', 'docs'],
        'browser-measurements': [],
        'client-measurements': [],
        'cohort-measurements': ['docs'],
      });
    },
  );

  test('are inputs when they are new, wherever they are and whatever is in them', () => {
    for (const family of MEASUREMENTS)
      for (const path of ['new/file.ts', 'apps/new/src/index.ts', 'packages/new/x.sql', 'new.toml'])
        expect(excludes(family, path), `${family}: ${path}`).toBe(false);
  });

  test('hold every kind of thing the cohort is measured with', () => {
    for (const path of [
      'bun.lock',
      'package.json',
      'docker-compose.yml',
      '.github/workflows/ci.yml',
      'packages/db/migrations/0001_init.sql',
      'packages/types/src/index.ts',
      COHORT_SUITE,
      'apps/api/src/testing/workspace-delivery-measurements.ts',
      'apps/api/src/cli/budget-in-turn.ts',
      'scripts/ci-images.ts',
    ])
      expect(excludes('cohort-measurements', path), path).toBe(false);
  });
});

/**
 * The `api-measurements` family's claim, checked by imports rather than by names: every source file the latency job's
 * processes can load, followed import by import from what it runs, is an input. A process the job starts is named, as a
 * quoted path, by the file that spawns it: every such path in what is loaded must be one walked from. What a process
 * reads by path rather than imports (the migrations' SQL, `released-manifests.json`) is not walked; none of it is left
 * out by the family.
 */
describe('what the latency job loads', () => {
  /** What `budget:api` and `budget:latency` run, and each process they start, with the file that starts it. */
  const PROCESSES = [
    { file: 'scripts/budget-api.ts', startedBy: 'package.json' },
    { file: 'scripts/budget-latency.ts', startedBy: 'package.json' },
    { file: 'apps/api/src/cli/throwaway-database.ts', startedBy: 'scripts/budget-api.ts' },
    { file: 'apps/api/src/cli/budget-latency.ts', startedBy: 'scripts/budget-latency.ts' },
    { file: 'apps/api/src/index.ts', startedBy: 'scripts/budget-api.ts' },
    { file: 'apps/api/src/index.ts', startedBy: 'apps/api/src/cli/budget-latency.ts' },
  ] as const;

  const walked = walk(PROCESSES.map((process) => process.file));

  test('each process is still started by the file said to start it', () => {
    for (const { file: started, startedBy } of PROCESSES) {
      expect(
        readFileSync(join(root, startedBy), 'utf8'),
        `${startedBy} starts ${started}`,
      ).toContain(started);
    }
  });

  test('every process a loaded file names is one the walk starts from', () => {
    const started = new Set<string>(PROCESSES.map((process) => process.file));
    expect([...walked.named].filter((path) => !started.has(path))).toEqual([]);
  });

  test('nothing it loads is a file the family leaves out', () => {
    // The walk follows the workspace's packages and the API's modules, or it proves nothing.
    expect(walked.loaded).toContain('apps/api/src/features/chat/module.ts');
    expect(walked.loaded).toContain('packages/db/src/index.ts');
    expect([...walked.loaded].filter((path) => excludes('api-measurements', path))).toEqual([]);
  });
});

describe("git's list of tracked files", () => {
  test('is read with each file’s mode, blob and path, a path with spaces included', () => {
    const index = `100644 ${'a'.repeat(40)} 0\tdocs/a b.md\u0000100755 ${'b'.repeat(40)} 0\tscripts/x.sh\u0000`;
    expect(parseIndex(index)).toEqual([
      { mode: '100644', blob: 'a'.repeat(40), path: 'docs/a b.md' },
      { mode: '100755', blob: 'b'.repeat(40), path: 'scripts/x.sh' },
    ]);
  });

  test('refuses a line it cannot read, rather than fingerprinting less than there is', () => {
    expect(() => parseIndex('garbage\u0000')).toThrow();
  });
});

describe('the week a proof belongs to', () => {
  test('is the ISO week, in UTC', () => {
    expect(isoWeek(new Date('2026-12-12T15:00:00Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2027-01-01T12:00:00Z'))).toBe('2026-W53');
    expect(isoWeek(new Date('2024-12-30T00:00:00Z'))).toBe('2025-W01');
    expect(isoWeek(new Date('2026-12-13T23:59:59Z'))).toBe('2026-W50');
    expect(isoWeek(new Date('2026-12-14T00:00:00Z'))).toBe('2026-W51');
  });
});

describe('the key a proof is kept under', () => {
  test('names the week, the leg and the fingerprint, and differs for each', () => {
    const key = proofKey({
      week: '2026-W50',
      leg: 'browser (chromium-dark, suite, 1)',
      fingerprint: 'f'.repeat(64),
    });
    expect(key).toBe(`ci-proof-v1-2026-W50-browser-chromium-dark-suite-1-${'f'.repeat(64)}`);
    expect(
      proofKey({
        week: '2026-W51',
        leg: 'browser (chromium-dark, suite, 1)',
        fingerprint: 'f'.repeat(64),
      }),
    ).not.toBe(key);
    expect(
      proofKey({
        week: '2026-W50',
        leg: 'browser (chromium-dark, suite, 2)',
        fingerprint: 'f'.repeat(64),
      }),
    ).not.toBe(key);
  });
});

describe('whose proofs a run believes', () => {
  const MAIN = 'refs/heads/main';
  const QUEUE = 'refs/heads/gh-readonly-queue/main/pr-12-abc';

  test('every run believes main and the merge queue: what they ran was reviewed and approved', () => {
    for (const context of [
      { event: 'pull_request', number: '5' },
      { event: 'merge_group' },
      { event: 'push' },
    ]) {
      expect(trusts(MAIN, context)).toBe(true);
      expect(trusts(QUEUE, context)).toBe(true);
    }
  });

  test('a pull request believes its own earlier runs and no other pull request’s', () => {
    expect(trusts('refs/pull/5/merge', { event: 'pull_request', number: '5' })).toBe(true);
    expect(trusts('refs/pull/6/merge', { event: 'pull_request', number: '5' })).toBe(false);
    expect(trusts('refs/pull/5/merge', { event: 'pull_request', number: '' })).toBe(false);
  });

  test('the queue and main never believe a pull request: its code could have written anything', () => {
    expect(trusts('refs/pull/5/merge', { event: 'merge_group' })).toBe(false);
    expect(trusts('refs/pull/5/merge', { event: 'push' })).toBe(false);
  });

  test('nobody believes another branch, or a name that only looks like the queue', () => {
    expect(trusts('refs/heads/feature', { event: 'push' })).toBe(false);
    expect(trusts('refs/heads/gh-readonly-queue/other/pr-1', { event: 'push' })).toBe(false);
    expect(trusts('refs/heads/mainline', { event: 'push' })).toBe(false);
  });

  test('the queue’s ref is matched whole: a prefix, a suffix or a deeper path does not make a queue ref', () => {
    for (const ref of [
      'refs/heads/xgh-readonly-queue/main/pr-1',
      'xrefs/heads/gh-readonly-queue/main/pr-1',
      'refs/heads/gh-readonly-queue/main/../evil',
      'refs/heads/gh-readonly-queue/main/pr-1/extra',
      'refs/heads/gh-readonly-queue/main/',
      'refs/heads/gh-readonly-queue/mainx/pr-1',
      'refs/tags/gh-readonly-queue/main/pr-1',
    ]) {
      expect(trusts(ref, { event: 'push' }), ref).toBe(false);
    }
  });
});

/** A GitHub that answers from a table: the `gh api` path picks the answer. */
const github =
  (answers: Record<string, string>): Run =>
  (command) => {
    const path = command[2] ?? '';
    const hit = Object.entries(answers).find(([key]) => path.includes(key));
    return hit === undefined
      ? { exitCode: 1, stdout: '', stderr: `no answer for ${path}` }
      : { exitCode: 0, stdout: hit[1], stderr: '' };
  };

const LEG = 'module-suites (chat)';
const WORK_STEP = 'the suites that belong to no module, in this cell';
const RUNNER = 'ubuntu24/X64';
/** The commit the proving run checked out. */
const COMMIT = 'c'.repeat(40);
const FINGERPRINT = fingerprint({ files: TREE, family: 'module-suites', leg: LEG, runner: RUNNER });
const PREFIX = proofKey({ week: '2026-W50', leg: LEG, fingerprint: FINGERPRINT });
/** The commit the proving run checked out, as GitHub lists its tree. */
const treeOf = (files: readonly TrackedFile[]): string =>
  files
    .map((entry) => JSON.stringify({ mode: entry.mode, sha: entry.blob, path: entry.path }))
    .join('\n');

const cache = (key: string, ref: string): string => JSON.stringify({ key, ref });
/** A moment in the week of `PREFIX` (2026-W50, Monday the 7th to Sunday the 13th), and one in the week before. */
const THIS_WEEK = '2026-12-08T10:00:00Z';
const LAST_WEEK = '2026-12-02T10:00:00Z';
const runOf = (
  event: string,
  repository = 'o/r',
  path = '.github/workflows/ci.yml',
  startedAt = THIS_WEEK,
): string =>
  JSON.stringify({ event, path, repository, head_sha: COMMIT, run_started_at: startedAt });
/** The proving job: it began at 10:05 and ended at 10:45, and the step that does the work ended as `worked` says. */
const jobsOf = (conclusion: string, reused = false, worked = true): string =>
  JSON.stringify({
    name: LEG,
    conclusion,
    reused,
    worked,
    started_at: '2026-12-08T10:05:00Z',
    completed_at: '2026-12-08T10:45:00Z',
  });
/** An artifact the proving job uploaded before it ended. */
const UPLOADED = '2026-12-08T10:44:00Z';

/** A proof kept by run 77, attempt 1, on `ref`, whose run and job say `run` and `jobs`. */
const proofWorld = (
  ref: string,
  run: string,
  jobs: string,
  overrides: Record<string, string> = {},
): Record<string, string> => ({
  'actions/caches': cache(`${PREFIX}-77-1`, ref),
  'actions/runs/77/attempts/1/jobs': jobs,
  'actions/runs/77/artifacts': UPLOADED,
  'actions/runs/77/attempts/1': run,
  [`git/trees/${COMMIT}`]: treeOf(TREE),
  ...overrides,
});

const find = (
  answers: Record<string, string>,
  context: Context = { event: 'merge_group' },
  artifact?: string,
): Proof | null =>
  findProof(
    {
      repository: 'o/r',
      prefix: PREFIX,
      leg: LEG,
      artifact,
      context,
      family: 'module-suites',
      runner: RUNNER,
      fingerprint: FINGERPRINT,
      week: '2026-W50',
      workStep: WORK_STEP,
    },
    github(answers),
  );

describe('a proof', () => {
  test('is found when main kept it, its run is this workflow’s push, and the job succeeded there', () => {
    expect(find(proofWorld('refs/heads/main', runOf('push'), jobsOf('success')))).toEqual({
      run: '77',
      attempt: '1',
    });
  });

  test('is found when the queue kept it', () => {
    expect(
      find(
        proofWorld(
          'refs/heads/gh-readonly-queue/main/pr-3-x',
          runOf('merge_group'),
          jobsOf('success'),
        ),
      ),
    ).toEqual({ run: '77', attempt: '1' });
  });

  test('is not found when the key only begins with the fingerprint: it is exact or nothing', () => {
    expect(
      find(
        proofWorld('refs/heads/main', runOf('push'), jobsOf('success'), {
          'actions/caches': cache(`${PREFIX}0-77-1`, 'refs/heads/main'),
        }),
      ),
    ).toBeNull();
  });

  test('is not believed when the run’s own commit does not have these inputs: a key is an index, not a word', () => {
    // An entry on a ref that looks trusted, naming a real green run of another commit, proves nothing.
    expect(
      find(
        proofWorld('refs/heads/main', runOf('push'), jobsOf('success'), {
          [`git/trees/${COMMIT}`]: treeOf(changed('apps/api/src/index.ts')),
        }),
      ),
    ).toBeNull();
    expect(
      find(
        proofWorld(
          'refs/heads/gh-readonly-queue/main/pr-3-x',
          runOf('merge_group'),
          jobsOf('success'),
          {
            [`git/trees/${COMMIT}`]: 'truncated',
          },
        ),
      ),
    ).toBeNull();
  });

  test('is believed though the run’s commit differs in what the family leaves out', () => {
    expect(
      find(
        proofWorld('refs/heads/main', runOf('push'), jobsOf('success'), {
          [`git/trees/${COMMIT}`]: treeOf(changed('docs/decisions/product/D-1-x.md')),
        }),
      ),
    ).toEqual({ run: '77', attempt: '1' });
  });

  test('is not believed from a pull request by the queue', () => {
    expect(
      find(proofWorld('refs/pull/5/merge', runOf('pull_request'), jobsOf('success'))),
    ).toBeNull();
  });

  test('is believed from the same pull request by that pull request', () => {
    expect(
      find(proofWorld('refs/pull/5/merge', runOf('pull_request'), jobsOf('success')), {
        event: 'pull_request',
        number: '5',
      }),
    ).toEqual({ run: '77', attempt: '1' });
  });

  test('is not believed when the run is not what the ref says: another event, workflow or repository', () => {
    expect(
      find(proofWorld('refs/heads/main', runOf('workflow_dispatch'), jobsOf('success'))),
    ).toBeNull();
    expect(
      find(
        proofWorld(
          'refs/heads/main',
          runOf('push', 'o/r', '.github/workflows/other.yml'),
          jobsOf('success'),
        ),
      ),
    ).toBeNull();
    expect(
      find(proofWorld('refs/heads/main', runOf('push', 'fork/r'), jobsOf('success'))),
    ).toBeNull();
    expect(
      find(
        proofWorld('refs/heads/gh-readonly-queue/main/pr-3-x', runOf('push'), jobsOf('success')),
      ),
    ).toBeNull();
  });

  test('is not believed when the job did not succeed, is still running, or is not there', () => {
    for (const conclusion of ['failure', 'cancelled', 'skipped', 'null']) {
      expect(
        find(proofWorld('refs/heads/main', runOf('push'), jobsOf(conclusion))),
        conclusion,
      ).toBeNull();
    }
    expect(
      find(
        proofWorld(
          'refs/heads/main',
          runOf('push'),
          JSON.stringify({ name: 'module-suites (none)', conclusion: 'success', reused: false }),
        ),
      ),
    ).toBeNull();
  });

  test('is not believed when the step that does the work did not succeed: an all-skipped job is no proof', () => {
    expect(
      find(proofWorld('refs/heads/main', runOf('push'), jobsOf('success', false, false))),
    ).toBeNull();
  });

  test('is not believed when its run began in another week than its key names', () => {
    expect(
      find(
        proofWorld(
          'refs/heads/main',
          runOf('push', 'o/r', '.github/workflows/ci.yml', LAST_WEEK),
          jobsOf('success'),
        ),
      ),
    ).toBeNull();
    expect(
      find(
        proofWorld(
          'refs/heads/main',
          runOf('push', 'o/r', '.github/workflows/ci.yml', 'not a date'),
          jobsOf('success'),
        ),
      ),
    ).toBeNull();
  });

  test('is judged by the attempt its key names: a later attempt’s answers do not stand for an earlier one', () => {
    const attemptTwo = (conclusion: string): Record<string, string> => ({
      'actions/caches': cache(`${PREFIX}-77-2`, 'refs/heads/main'),
      'actions/runs/77/attempts/2/jobs': jobsOf(conclusion),
      'actions/runs/77/attempts/2': runOf('push'),
      'actions/runs/77/attempts/1/jobs': jobsOf('failure'),
      'actions/runs/77/attempts/1': runOf('push'),
      'actions/runs/77/artifacts': UPLOADED,
      [`git/trees/${COMMIT}`]: treeOf(TREE),
    });
    expect(find(attemptTwo('success'))).toEqual({ run: '77', attempt: '2' });
    expect(find(attemptTwo('failure'))).toBeNull();
  });

  test('is not believed when that job itself only reused a proof: a proof is a run, not a chain', () => {
    expect(find(proofWorld('refs/heads/main', runOf('push'), jobsOf('success', true)))).toBeNull();
  });

  test('needs the artifact it stands for, when the job hands one on', () => {
    expect(
      find(proofWorld('refs/heads/main', runOf('push'), jobsOf('success')), undefined, 'area-web'),
    ).toEqual({
      run: '77',
      attempt: '1',
    });
    expect(
      find(
        proofWorld('refs/heads/main', runOf('push'), jobsOf('success'), {
          'actions/runs/77/artifacts': '',
        }),
        undefined,
        'area-web',
      ),
    ).toBeNull();
  });

  test('needs an artifact its job uploaded, not one another attempt of the run left', () => {
    for (const uploaded of ['2026-12-08T10:00:00Z', '2026-12-08T11:00:00Z', 'not a date']) {
      expect(
        find(
          proofWorld('refs/heads/main', runOf('push'), jobsOf('success'), {
            'actions/runs/77/artifacts': uploaded,
          }),
          undefined,
          'area-web',
        ),
        uploaded,
      ).toBeNull();
    }
  });

  test('is not found when GitHub does not answer: the job runs', () => {
    expect(find({})).toBeNull();
    expect(
      find(
        proofWorld('refs/heads/main', runOf('push'), jobsOf('success'), {
          'actions/runs/77/attempts/1': 'not json',
        }),
      ),
    ).toBeNull();
  });

  test('takes a later candidate when the first is not believed', () => {
    const answers = proofWorld('refs/heads/main', runOf('push'), jobsOf('success'), {
      'actions/caches': [
        cache(`${PREFIX}-66-2`, 'refs/pull/9/merge'),
        cache(`${PREFIX}-77-1`, 'refs/heads/main'),
      ].join('\n'),
    });
    expect(find(answers)).toEqual({ run: '77', attempt: '1' });
  });
});

describe('the lines CI reads', () => {
  const INDEX = TREE.map((entry) => `${entry.mode} ${entry.blob} 0\t${entry.path}\u0000`).join('');
  const NOW = new Date('2026-12-12T15:00:00Z');
  const environment = {
    REPOSITORY: 'o/r',
    EVENT: 'merge_group',
    PROOF_FAMILY: 'module-suites',
    PROOF_LEG: LEG,
    PROOF_WORK_STEP: WORK_STEP,
    ImageOS: 'ubuntu24',
    RUNNER_ARCH: 'X64',
  };
  const key = proofKey({
    week: '2026-W50',
    leg: LEG,
    fingerprint: fingerprint({
      files: TREE,
      family: 'module-suites',
      leg: LEG,
      runner: 'ubuntu24/X64',
    }),
  });
  const withIndex =
    (answers: Record<string, string>): Run =>
    (command) =>
      command[0] === 'git' ? { exitCode: 0, stdout: INDEX, stderr: '' } : github(answers)(command);

  test('say the key to keep a proof under, and that nothing was reused when there is no proof', () => {
    expect(main(environment, withIndex({ 'actions/caches': '' }), NOW)).toBe(
      `key=${key}\nreused=false\nrun=`,
    );
  });

  test('say a proof was reused, and which run it was', () => {
    const answers = {
      'actions/caches': cache(`${key}-77-1`, 'refs/heads/main'),
      'actions/runs/77/attempts/1/jobs': jobsOf('success'),
      'actions/runs/77/attempts/1': runOf('push'),
      [`git/trees/${COMMIT}`]: treeOf(TREE),
    };
    expect(main(environment, withIndex(answers), NOW)).toBe(`key=${key}\nreused=true\nrun=77`);
  });

  test('never look when reuse is switched off, and still say the key, so the run proves it again', () => {
    const asked: string[] = [];
    const spawn: Run = (command) => {
      asked.push(command.join(' '));
      return withIndex({})(command);
    };
    expect(main({ ...environment, REUSE: 'off' }, spawn, NOW)).toBe(
      `key=${key}\nreused=false\nrun=`,
    );
    expect(asked.filter((command) => command.startsWith('gh'))).toEqual([]);
  });

  test('a scheduled run never looks: it runs every leg, and says the key all the same', () => {
    const asked: string[] = [];
    const spawn: Run = (command) => {
      asked.push(command.join(' '));
      return withIndex({ 'actions/caches': cache(`${key}-77-1`, 'refs/heads/main') })(command);
    };
    expect(main({ ...environment, EVENT: 'schedule' }, spawn, NOW)).toBe(
      `key=${key}\nreused=false\nrun=`,
    );
    expect(asked.filter((command) => command.startsWith('gh'))).toEqual([]);
  });

  test('refuse a family it does not know, or no leg', () => {
    expect(() =>
      main({ ...environment, PROOF_FAMILY: 'everything' }, withIndex({}), NOW),
    ).toThrow();
    expect(() => main({ ...environment, PROOF_LEG: '' }, withIndex({}), NOW)).toThrow();
    expect(() => main({ ...environment, PROOF_WORK_STEP: '' }, withIndex({}), NOW)).toThrow();
  });
});

describe('a proven leg’s artifact', () => {
  test('is downloaded from the run that proved it, to where this leg would have written it', () => {
    const asked: string[][] = [];
    const spawn: Run = (command) => {
      asked.push([...command]);
      return { exitCode: 0, stdout: '', stderr: '' };
    };
    fetchArtifact(
      {
        REPOSITORY: 'o/r',
        PROOF_RUN: '77',
        PROOF_ARTIFACT: 'area-web',
        PROOF_ARTIFACT_PATH: 'coverage/area-web',
      },
      spawn,
    );
    expect(asked).toEqual([
      [
        'gh',
        'run',
        'download',
        '77',
        '--repo',
        'o/r',
        '--name',
        'area-web',
        '--dir',
        'coverage/area-web',
      ],
    ]);
  });

  test('is a failure of the leg when it cannot be had, never a silent pass', () => {
    const spawn: Run = () => ({ exitCode: 1, stdout: '', stderr: 'gone' });
    expect(() => {
      fetchArtifact(
        {
          REPOSITORY: 'o/r',
          PROOF_RUN: '77',
          PROOF_ARTIFACT: 'area-web',
          PROOF_ARTIFACT_PATH: 'coverage/area-web',
        },
        spawn,
      );
    }).toThrow(/gone/);
    expect(() => {
      fetchArtifact({ REPOSITORY: 'o/r', PROOF_RUN: '', PROOF_ARTIFACT: 'a' }, spawn);
    }).toThrow();
  });
});

describe('a measurement against a base with exactly these inputs', () => {
  const BASE = 'b'.repeat(40);
  const spawnFrom =
    (tree: readonly TrackedFile[], baseTree: readonly TrackedFile[]): Run =>
    (command) =>
      command[0] === 'git'
        ? {
            exitCode: 0,
            stdout: tree
              .map((entry) => `${entry.mode} ${entry.blob} 0\t${entry.path}\u0000`)
              .join(''),
            stderr: '',
          }
        : github({ [`git/trees/${BASE}`]: treeOf(baseTree) })(command);
  const spawnWith = (baseTree: readonly TrackedFile[]): Run => spawnFrom(TREE, baseTree);
  const environment = { REPOSITORY: 'o/r', PROOF_FAMILY: 'api-measurements', BASE_COMMIT: BASE };
  const walks = new Map<string, ReadonlySet<string>>();
  /** The repository's own walk, taken once for every question here: it reads some 700 files each time. */
  const walkedOnce: typeof filesOfJob = (job, playwright) => {
    const asked = JSON.stringify([job, playwright]);
    const files = walks.get(asked) ?? filesOfJob(job, playwright);
    walks.set(asked, files);
    return files;
  };

  test('is not taken: identical code compared with itself measures only noise', () => {
    expect(measuredBaseIsThis(environment, spawnWith(TREE))).toBe('unchanged=true');
  });

  test('is taken when the base differs only in what the API never reads: the client, a test, a document', () => {
    const differs = changed('apps/web/src/main.tsx').map((entry) =>
      entry.path === 'docs/MODULES.md' || entry.path === 'apps/api/src/index.test.ts'
        ? { ...entry, blob: '0'.repeat(40) }
        : entry,
    );
    expect(measuredBaseIsThis(environment, spawnWith(differs))).toBe('unchanged=true');
  });

  test('is taken when an input of the API differs: its source, a package, the lockfile, the workflow', () => {
    for (const path of [
      'apps/api/src/index.ts',
      'packages/db/src/x.ts',
      'bun.lock',
      '.github/workflows/ci.yml',
    ]) {
      expect(measuredBaseIsThis(environment, spawnWith(changed(path)), walkedOnce), path).toBe(
        'unchanged=false',
      );
    }
  });

  test('is not taken for a script the job does not run, one added included: a demo’s change failed on noise (#2454)', () => {
    const tree = [...TREE, file('scripts/demo.ts')];
    const base = tree.map((entry) =>
      entry.path === 'scripts/demo.ts' ? { ...entry, blob: '0'.repeat(40) } : entry,
    );
    const spawn = spawnFrom([...tree, file('scripts/connection-ends.ts')], base);
    expect(measuredBaseIsThis(environment, spawn)).toBe('unchanged=true');
    // Another family's measurement says nothing of the scripts it runs, so each of them is an input of it.
    expect(measuredBaseIsThis({ ...environment, PROOF_FAMILY: 'browser' }, spawn)).toBe(
      'unchanged=false',
    );
  });

  test.each(['scripts/tsconfig.json', 'scripts/seed.sql', 'scripts/baseline'])(
    'is taken for a file of the scripts that is not source, whoever reads it: %s',
    (path) => {
      expect(measuredBaseIsThis(environment, spawnFrom([...TREE, file(path)], TREE))).toBe(
        'unchanged=false',
      );
    },
  );

  test('is taken for a script the job runs, and when the scripts it runs cannot be worked out', () => {
    const tree = [...TREE, file('scripts/budget-latency.ts')];
    const base = tree.map((entry) =>
      entry.path === 'scripts/budget-latency.ts' ? { ...entry, blob: '0'.repeat(40) } : entry,
    );
    expect(measuredBaseIsThis(environment, spawnFrom(tree, base))).toBe('unchanged=false');
    expect(
      measuredBaseIsThis(environment, spawnFrom(tree, tree), () => {
        throw new Error('cannot be followed');
      }),
    ).toBe('unchanged=false');
  });

  test('reads the base from a kept measurement’s key, and is taken when there is none or GitHub does not answer', () => {
    expect(
      measuredBaseIsThis(
        {
          REPOSITORY: 'o/r',
          PROOF_FAMILY: 'browser',
          MATCHED_KEY: `budget-browser-chromium-dark-${BASE}`,
        },
        spawnWith(TREE),
      ),
    ).toBe('unchanged=true');
    expect(measuredBaseIsThis({ ...environment, BASE_COMMIT: '' }, spawnWith(TREE))).toBe(
      'unchanged=false',
    );
    expect(measuredBaseIsThis(environment, github({}))).toBe('unchanged=false');
    expect(measuredBaseIsThis({ ...environment, REUSE: 'off' }, spawnWith(TREE))).toBe(
      'unchanged=false',
    );
  });

  describe('of the cohort (D-505)', () => {
    const measuring = { ...environment, PROOF_FAMILY: 'cohort-measurements' };
    const WORKFLOW = '.github/workflows/ci.yml';
    const against = (path: string): string =>
      measuredBaseIsThis(
        measuring,
        spawnFrom(
          [...TREE.filter((entry) => entry.path !== path), file(path, '0'.repeat(40))],
          TREE,
        ),
      );

    test('is not taken for a file neither its commands nor its suite reads', () => {
      for (const path of [
        'apps/web/src/features/projects/list.tsx',
        'apps/api/src/features/chat/sends.integration.test.ts',
        'scripts/demo.ts',
        'docs/DATA.md',
        'packages/tokens/src/pairs.ts',
        '.github/workflows/release.yml',
      ])
        expect(against(path), path).toBe('unchanged=true');
    });

    test('is taken for what it measures and what measures it, a folder nobody has named included', () => {
      for (const path of [
        'apps/api/src/realtime/hub.ts',
        'apps/api/src/testing/rooms.ts',
        'apps/api/src/testing/workspace-delivery-measurements.ts',
        COHORT_SUITE,
        'packages/db/migrations/0400_x.sql',
        'packages/types/src/x.ts',
        'apps/web/src/testing/dom-preload.ts',
        'scripts/ci-images.ts',
        'scripts/anything.json',
        'docker-compose.yml',
        'bun.lock',
        'services/new/x.ts',
      ])
        expect(against(path), path).toBe('unchanged=false');
    });

    test('is not taken for another job of the workflow, and is for its own', () => {
      const [HERE, THERE] = ['c'.repeat(40), 'd'.repeat(40)];
      const workflowOf = (limit: number, others: number): string =>
        JSON.stringify({
          jobs: { 'cohort-measurements': { 'timeout-minutes': limit }, api: { steps: others } },
        });
      const at = (blob: string): TrackedFile[] =>
        TREE.map((entry) => (entry.path === WORKFLOW ? { ...entry, blob } : entry));
      const asked = (now: string): string =>
        measuredBaseIsThis(measuring, (command) => {
          const text = command.join(' ');
          if (text === `git cat-file blob ${HERE}`) return { exitCode: 0, stdout: now, stderr: '' };
          if (text.includes(`git/blobs/${THERE}`))
            return {
              exitCode: 0,
              stdout: Buffer.from(workflowOf(10, 1)).toString('base64'),
              stderr: '',
            };
          return spawnFrom(at(HERE), at(THERE))(command);
        });
      expect(asked(workflowOf(10, 2))).toBe('unchanged=true');
      expect(asked(workflowOf(9, 1))).toBe('unchanged=false');
    });
  });

  describe('of the browser', () => {
    const measuring = { ...environment, PROOF_FAMILY: 'browser-measurements' };
    const WORKFLOW = '.github/workflows/ci.yml';
    const [HERE, THERE] = ['c'.repeat(40), 'd'.repeat(40)];
    const workflowOf = (over: Record<string, unknown>): string =>
      JSON.stringify({
        env: { CI: '1' },
        jobs: { browser: { steps: [{ run: 'measure' }] }, api: { steps: [{ run: 'test' }] } },
        ...over,
      });
    /** This tree against a base whose workflow is another file: what git and GitHub say each one holds. */
    const workflowsOf = (here: string, there: string): Run => {
      const at = (blob: string): TrackedFile[] =>
        TREE.map((entry) => (entry.path === WORKFLOW ? { ...entry, blob } : entry));
      const trees = spawnFrom(at(HERE), at(THERE));
      return (command) => {
        const asked = command.join(' ');
        if (asked === `git cat-file blob ${HERE}`) return { exitCode: 0, stdout: here, stderr: '' };
        if (asked.includes(`git/blobs/${THERE}`))
          return { exitCode: 0, stdout: Buffer.from(there).toString('base64'), stderr: '' };
        return trees(command);
      };
    };

    test('is not taken for a file nothing it runs reads', () => {
      for (const path of [
        'apps/web/e2e/login.e2e.ts',
        'apps/web/e2e/__snapshots__/linux/chromium-dark/a.png',
        'apps/api/src/testing/scratch-migrations.ts',
        'scripts/coverage-floor.ts',
        'docs/UX.md',
        'docs/changelog/unreleased/fix-a.md',
        'CONTRIBUTING.md',
        '.github/workflows/release.yml',
      ])
        expect(
          measuredBaseIsThis(
            measuring,
            spawnFrom([...TREE, file(path, '0'.repeat(40))], TREE),
            walkedOnce,
          ),
          path,
        ).toBe('unchanged=true');
    });

    test('is taken for what it measures, what measures it and what judges it', () => {
      for (const path of [
        'apps/web/src/features/projects/list.tsx',
        'apps/api/src/features/projects/items.ts',
        'apps/web/e2e/projects-performance.e2e.ts',
        'apps/web/e2e/projects-measuring.ts',
        'apps/web/e2e/support.ts',
        'apps/web/e2e/world.json',
        'apps/web/playwright.config.ts',
        'apps/api/src/testing/projects-volume.ts',
        'apps/api/src/cli/budget-browser.ts',
        'packages/types/src/x.ts',
        'scripts/demo.ts',
        'docs/changelog/v0.19.0.md',
        'bun.lock',
      ])
        expect(
          measuredBaseIsThis(
            measuring,
            spawnFrom(
              [...TREE.filter((entry) => entry.path !== path), file(path, '0'.repeat(40))],
              TREE,
            ),
            walkedOnce,
          ),
          path,
        ).toBe('unchanged=false');
    });

    test('is not taken when the workflow changed in another job alone (#2478), and is when its own job or what every job is given did', () => {
      const before = workflowOf({});
      const steps = { steps: [{ run: 'measure' }] };
      const otherJob = workflowOf({ jobs: { browser: steps, api: { steps: [] } } });
      expect(measuredBaseIsThis(measuring, workflowsOf(otherJob, before), walkedOnce)).toBe(
        'unchanged=true',
      );
      for (const now of [
        workflowOf({ jobs: { browser: { ...steps, 'timeout-minutes': 5 }, api: {} } }),
        workflowOf({ env: { CI: '2' } }),
        workflowOf({ defaults: { run: { shell: 'sh' } } }),
        workflowOf({ jobs: { api: {} } }),
        'jobs: [',
      ])
        expect(measuredBaseIsThis(measuring, workflowsOf(now, before), walkedOnce), now).toBe(
          'unchanged=false',
        );
    });
  });

  test('is always taken on a scheduled run: the weekly run does everything', () => {
    expect(measuredBaseIsThis({ ...environment, EVENT: 'schedule' }, spawnWith(TREE))).toBe(
      'unchanged=false',
    );
  });
});

describe('the command', () => {
  const INDEX = TREE.map((entry) => `${entry.mode} ${entry.blob} 0\t${entry.path}\u0000`).join('');
  const BASE = 'b'.repeat(40);
  const withBase =
    (answers: Record<string, string>): Run =>
    (command) =>
      command[0] === 'git' ? { exitCode: 0, stdout: INDEX, stderr: '' } : github(answers)(command);
  const environment = {
    REPOSITORY: 'o/r',
    EVENT: 'merge_group',
    PROOF_FAMILY: 'module-suites',
    PROOF_LEG: LEG,
    PROOF_WORK_STEP: WORK_STEP,
    GITHUB_SERVER_URL: 'https://github.example',
  };

  test('looks, keeps the file a proof is saved with, and says no proof was found', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-proof-'));
    try {
      const said = cli([], environment, withBase({ 'actions/caches': '' }), root);
      expect(said).toContain('reused=false');
      expect(said).toContain('this leg runs, and keeps one if it succeeds');
      expect(readFileSync(join(root, '.proof/proof.txt'), 'utf8')).toContain('key=ci-proof-v1-');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });

  test('says which run stood for the leg, by its address', () => {
    expect(cli(['--reused'], { ...environment, PROOF_RUN: '77' })).toBe(
      'Not run again: https://github.example/o/r/actions/runs/77 passed this leg on exactly these inputs (D-399).',
    );
  });

  test('downloads the proving run’s artifact', () => {
    const asked: string[] = [];
    const spawn: Run = (command) => {
      asked.push(command.join(' '));
      return { exitCode: 0, stdout: '', stderr: '' };
    };
    expect(
      cli(['--artifact'], { ...environment, PROOF_RUN: '77', PROOF_ARTIFACT: 'area-web' }, spawn),
    ).toContain('downloaded area-web');
    expect(asked).toEqual(['gh run download 77 --repo o/r --name area-web --dir area-web']);
  });

  test('says whether a measurement is taken', () => {
    const measuring = { REPOSITORY: 'o/r', PROOF_FAMILY: 'api-measurements', BASE_COMMIT: BASE };
    expect(
      cli(
        ['--unchanged'],
        measuring,
        withBase({ [`git/trees/${BASE}`]: treeOf(changed('bun.lock')) }),
      ),
    ).toContain('measuring');
    expect(
      cli(['--unchanged'], measuring, withBase({ [`git/trees/${BASE}`]: treeOf(TREE) })),
    ).toContain('Not measured');
  });

  test('takes a tree entry that is not a file, or a failed git, as changed, and refuses an unknown family', () => {
    const measuring = { REPOSITORY: 'o/r', PROOF_FAMILY: 'browser', BASE_COMMIT: BASE };
    const odd = withBase({
      [`git/trees/${BASE}`]: JSON.stringify({ mode: 1, sha: 'x', path: 'y' }),
    });
    expect(cli(['--unchanged'], measuring, odd)).toContain('unchanged=false');
    const noGit: Run = () => ({ exitCode: 1, stdout: '', stderr: 'no repository' });
    expect(cli(['--unchanged'], measuring, noGit)).toContain('unchanged=false');
    expect(() => cli(['--unchanged'], { PROOF_FAMILY: 'everything' })).toThrow();
  });

  test('says which run stood for the leg when a proof is found', () => {
    const root = mkdtempSync(join(tmpdir(), 'ci-proof-'));
    try {
      const key = proofKey({
        week: isoWeek(new Date()),
        leg: LEG,
        fingerprint: fingerprint({ files: TREE, family: 'module-suites', leg: LEG, runner: '/' }),
      });
      const said = cli(
        [],
        environment,
        withBase({
          'actions/caches': cache(`${key}-77-1`, 'refs/heads/main'),
          'actions/runs/77/attempts/1/jobs': jobsOf('success'),
          // The key names this week by the real clock, so the run that kept it began in this week too.
          'actions/runs/77/attempts/1': runOf('push', 'o/r', undefined, new Date().toISOString()),
          [`git/trees/${COMMIT}`]: treeOf(TREE),
        }),
        root,
      );
      expect(said).toContain('reused: https://github.example/o/r/actions/runs/77 proved this leg');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});

/** The workflow, as the jobs that keep and reuse proofs need it to be. */
interface Step {
  id?: string;
  name?: string;
  uses?: string;
  if?: string;
  run?: string;
  env?: Record<string, string>;
  with?: Record<string, unknown>;
}
interface Job {
  name?: string;
  permissions?: Record<string, string>;
  strategy?: { matrix?: Record<string, unknown> };
  steps: Step[];
}
const workflow = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
  jobs: Record<string, Job>;
};

/** The jobs that look for a proof, each with the family it is fingerprinted as. */
const PROVEN: Readonly<Record<string, Family>> = {
  browser: 'browser',
  webkit: 'browser',
  'module-suites': 'module-suites',
  'schema-area': 'schema-web',
};

/** Steps of a proven job that run whether or not a proof stands for the work. */
const ALWAYS_RUN = /^(actions\/checkout|oven-sh\/setup-bun)@/;

describe('the module-suites matrix', () => {
  // The fingerprint leaves `docs/decisions/**` out of this family because no cell runs chat and projects together
  // (`module-new.integration.test.ts` needs both). A cell that did would read the decision record unseen.
  test('is exactly none, and chat and projects in two parts each: a new cell must be weighed against the fingerprint’s exclusions', () => {
    const cells = Bun.spawnSync(
      ['bun', '--no-env-file', 'run', 'apps/api/src/testing/module-cells-matrix.ts'],
      { stdout: 'pipe', stderr: 'pipe' },
    );
    expect(cells.exitCode, cells.stderr.toString()).toBe(0);
    expect(JSON.parse(cells.stdout.toString()) as unknown).toEqual([
      'none',
      'chat 1/2',
      'chat 2/2',
      'projects 1/2',
      'projects 2/2',
    ]);
  });
});

describe('the services a job starts', () => {
  const DIGEST = /@sha256:[0-9a-f]{64}$/;
  const compose = readFileSync('docker-compose.yml', 'utf8');
  const imageOf = (name: string): string =>
    new RegExp(`^\\s+image: (${name}:\\S+)$`, 'm').exec(compose)?.[1] ?? '';

  test('postgres and redis are pinned by digest: a tag moves, and a moved image is other inputs', () => {
    for (const name of ['postgres', 'redis']) expect(imageOf(name), name).toMatch(DIGEST);
  });

  test('the compose file is read by every job, so its digests are in every fingerprint', () => {
    expect(ALWAYS).toContain('docker-compose.yml');
  });
});

describe('the workflow', () => {
  test('runs everything once a week, from main, with reuse switched off', () => {
    const on = (workflow as unknown as { on: { schedule?: { cron: string }[] } }).on;
    expect(on.schedule?.map((entry) => entry.cron)).toEqual(['0 3 * * 1']);
  });

  test('the browser measurements ask by their own inputs, not by all the suite reads (D-496)', () => {
    const asks = (workflow.jobs['browser']?.steps ?? []).filter(
      (step) => step.run === 'bun run ci:proof -- --unchanged',
    );
    expect(asks.map((step) => step.env?.['PROOF_FAMILY'])).toEqual([
      'browser-measurements',
      'client-measurements',
    ]);
  });

  test('a scheduled run measures against the commit before main’s head', () => {
    const measuring = workflow.jobs['api-measurements']?.steps ?? [];
    const reference = measuring.find((step) => step.id === 'reference');
    expect(reference?.run).toBe('bun run ci:latency-reference');
    const checkout = measuring.find((step) => step.uses?.startsWith('actions/checkout@'));
    expect(String(checkout?.with?.['fetch-depth'])).toContain("github.event_name == 'schedule'");
    const mutating = workflow.jobs['mutations-changed']?.steps.find((step) =>
      step.run?.startsWith('bun run mutate'),
    );
    expect(mutating?.env?.['BASE']).toContain("|| 'HEAD^'");
  });

  for (const [name, family] of Object.entries(PROVEN)) {
    const job = workflow.jobs[name];
    describe(name, () => {
      test('may read the runs, caches and artifacts a proof is checked against', () => {
        // Each also reads this repository's registry, where the pinned browser image (D-411) and database images (D-430) are.
        expect(job?.permissions).toEqual({ contents: 'read', actions: 'read', packages: 'read' });
      });

      const steps = job?.steps ?? [];
      const proof = steps.findIndex((step) => step.id === 'proof');

      test(`looks for a proof of the ${family} family before it installs anything`, () => {
        expect(proof).toBeGreaterThan(-1);
        expect(steps[proof]?.env?.['PROOF_FAMILY']).toBe(family);
        expect(steps[proof]?.run).toBe('bun run ci:proof');
        const install = steps.findIndex((step) => step.run === 'bun install --frozen-lockfile');
        expect(proof).toBeLessThan(install);
      });

      test('names the step that does the work, which only a leg that did it can have succeeded', () => {
        const work = steps[proof]?.env?.['PROOF_WORK_STEP'];
        expect(work ?? '').not.toBe('');
        const step = steps.slice(proof + 1).find((candidate) => candidate.name === work);
        expect(step, `no step named "${String(work)}"`).toBeDefined();
        expect(step?.if ?? '').toContain("steps.proof.outputs.reused != 'true'");
      });

      test('names the leg as GitHub names the check, so the proof’s job can be found', () => {
        const matrix = Object.keys(job?.strategy?.matrix ?? {}).filter(
          (key) => key !== 'exclude' && key !== 'include',
        );
        expect(steps[proof]?.env?.['PROOF_LEG']).toBe(
          `${name} (${matrix.map((key) => `\${{ matrix.${key} }}`).join(', ')})`,
        );
      });

      test('does none of its work when a proof stands for it, and says so in a step of its own', () => {
        const after = steps.slice(proof + 1);
        const marker = after.find((step) => step.name === REUSED_STEP);
        expect(marker?.if).toContain("steps.proof.outputs.reused == 'true'");
        for (const step of after) {
          if (step === marker || ALWAYS_RUN.test(step.uses ?? '')) continue;
          if (step.uses?.startsWith('actions/cache/save@') === true) continue;
          if (step.uses?.startsWith('actions/upload-artifact@') === true) continue;
          if (step.name?.startsWith('stop the browser server') === true) continue;
          if (step.name === 'the proven area’s coverage, from the run that proved it') {
            expect(step.if).toBe("steps.proof.outputs.reused == 'true'");
            expect(step.run).toBe('bun run ci:proof -- --artifact');
            continue;
          }
          // A measurement leg never looks for a proof (`proof` runs on a suite leg only): it measures every time.
          if (step.if?.startsWith("matrix.part == 'measurements'") === true) continue;
          // What follows that leg's own checkout when it was ended: where that one was skipped, so are these.
          if (step.if === "steps.main-source.outcome == 'failure'") {
            const source = after.find((one) => one.id === 'main-source');
            expect(source?.if).toStartWith("matrix.part == 'measurements'");
            continue;
          }
          expect(step.if ?? '', step.name ?? step.uses ?? step.run).toContain(
            "steps.proof.outputs.reused != 'true'",
          );
        }
      });

      test('keeps a proof only of work it did, under the exact key, with this run in its name', () => {
        const saves = steps.filter((step) => step.uses?.startsWith('actions/cache/save@') === true);
        const save = saves.find((step) =>
          String(step.with?.['key']).includes('steps.proof.outputs.key'),
        );
        expect(save?.with?.['key']).toBe(
          '${{ steps.proof.outputs.key }}-${{ github.run_id }}-${{ github.run_attempt }}',
        );
        expect(save?.if).toContain('success()');
        // A leg that never looked (a measurement, an area that reads everything) has no key, and keeps nothing.
        expect(save?.if).toContain("steps.proof.outputs.key != ''");
        expect(save?.if).toContain("steps.proof.outputs.reused != 'true'");
        expect(save?.with?.['restore-keys']).toBeUndefined();
      });
    });
  }

  test('no step restores a proof by a prefix: a proof is looked up exactly, by the script', () => {
    for (const job of Object.values(workflow.jobs)) {
      for (const step of job.steps) {
        expect(JSON.stringify(step.with?.['key'] ?? '')).not.toMatch(/^"ci-proof/);
        expect(JSON.stringify(step.with?.['restore-keys'] ?? '')).not.toContain('ci-proof');
      }
    }
  });

  test('the area that reads the whole repository is not proven: `api` runs every time', () => {
    const proofStep = workflow.jobs['schema-area']?.steps.find((step) => step.id === 'proof');
    expect(proofStep?.if).toBe("matrix.area == 'web'");
  });
});
