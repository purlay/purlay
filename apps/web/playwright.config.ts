/**
 * The browser tests: the built client, a real API, a real database, real Chromium.
 *
 * What the component tests cannot say — layout, focus, a keyboard path, a theme that
 * flashes, a number that is a time — is asserted here, against the production shape (D-61):
 * `scripts/demo.ts` builds the client (the gallery included, `VITE_GALLERY=1`), recreates
 * a scratch database named `purlay_e2e`, seeds the demo workspace through the real API,
 * and serves it all on one origin. A test signs in by carrying the genuine session cookie
 * the seed issued (`e2e/fixtures.ts`).
 *
 * **Every screen is photographed in every theme and at two widths** — the four projects of
 * `browser-projects.ts` — because a screen that only works in one theme is the failure D-53 names, and a
 * narrow window is a thing `UX.md` §2 promises not to break. A test that does not look at the screen runs
 * in two of the four, which hold both widths and both themes between them (D-495).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import { defineConfig, devices, type PlaywrightTestConfig } from '@playwright/test';
import { BROWSER_PROJECTS as projects, LOOK_ONLY } from './browser-projects';
import { TLS_CERT, TLS_DIR, TLS_KEY } from './browser-tls';
import measuringFilesOf from './e2e/measuring-files.json' with { type: 'json' };
import { SUITE } from './screenshot-tolerance';

type Project = NonNullable<PlaywrightTestConfig['projects']>[number];

const ci = process.env['CI'] !== undefined;

/**
 * One project alone: `PURLAY_E2E_PROJECT=chromium-dark bun run test:e2e`. The pipeline runs the four
 * as four jobs, so each has a machine to itself — the suite fits its time, and a latency measured
 * there is the page's, not three other browsers' and servers' sharing two cores. Only that project's
 * server starts. The name of an engine (`webkit`) runs that engine's project alone, below. A name that is
 * neither refuses to run, rather than running all four.
 */
const only = process.env['PURLAY_E2E_PROJECT'] ?? '';
const ENGINES = { webkit: 'Desktop Safari', firefox: 'Desktop Firefox' } as const;
const isEngine = (name: string): name is keyof typeof ENGINES => name in ENGINES;
if (only !== '' && !isEngine(only) && !projects.some((definition) => definition.name === only)) {
  throw new Error(
    `PURLAY_E2E_PROJECT names ${only}; it takes ${[...projects.map((definition) => definition.name), ...Object.keys(ENGINES)].join(', ')}`,
  );
}
const chosen = projects.filter((definition) => only === '' || definition.name === only);

/**
 * The measuring files run on up to three runners a project, the measurements being one pass of 10 to 11.6 minutes and a
 * regression measured again a second (#1713): `PURLAY_E2E_MEASURING_SHARD=2` is the projects' 5 000-item world's List,
 * saved views and Board, `3` its Timeline, Calendar, full Board column, New item split and List with Labels shown (the one
 * file of the world took 7.7 of the job's 9 minutes, the longest leg, so it is two), `1` the rest. By file, not by `--shard`,
 * which counts tests: a test added must not move a measurement to another runner unseen.
 * `apps/api/src/cli/budget-browser.ts` judges the same three sets (`--shard`). The files are named in a file of their own
 * because lint reads them too: they alone may wait on the clock and bound a time (D-498).
 */
const MEASURING_SHARDS = measuringFilesOf.shards;

/**
 * The files that write a measurement `budget:browser` judges, run apart from the rest (D-227):
 * `PURLAY_E2E_PERFORMANCE=skip` runs every other file, `only` runs these alone — the pipeline runs them
 * after the suite, on one worker, so no other test competes for the machine while they measure. Unset,
 * everything runs, as it always has. A value that is neither refuses to run.
 */
const MEASURING = Object.values(MEASURING_SHARDS).flat();
const PERFORMANCE_MODES = ['', 'skip', 'only'];
const performanceMode = process.env['PURLAY_E2E_PERFORMANCE'] ?? '';
if (!PERFORMANCE_MODES.includes(performanceMode)) {
  throw new Error(
    `PURLAY_E2E_PERFORMANCE is ${performanceMode}; it takes skip or only, or nothing`,
  );
}

const measuringShard = process.env['PURLAY_E2E_MEASURING_SHARD'] ?? '';
const isMeasuringShard = (name: string): name is keyof typeof MEASURING_SHARDS =>
  name in MEASURING_SHARDS;
if (measuringShard !== '' && (performanceMode !== 'only' || !isMeasuringShard(measuringShard))) {
  throw new Error(
    `PURLAY_E2E_MEASURING_SHARD is ${measuringShard}; it takes ${Object.keys(MEASURING_SHARDS).join(' or ')}, with PURLAY_E2E_PERFORMANCE=only, or nothing`,
  );
}
const measuringFiles = isMeasuringShard(measuringShard)
  ? MEASURING_SHARDS[measuringShard]
  : MEASURING;

/**
 * A server that runs fewer modules than the build carries, apart from the rest (D-250, design §8):
 * `PURLAY_E2E_MODULES=none bun run test:modules-none` serves the same seeded world with `MODULES=none` and runs
 * `modules-none.e2e.ts` alone; `PURLAY_E2E_MODULES=projects bun run test:modules-projects` serves it with
 * `MODULES=projects` and runs `modules-projects.e2e.ts` alone. Every other run leaves both files out, so the suite's servers
 * and time are what they were. Any other value refuses to run.
 */
const MODULE_SETS = {
  none: '**/modules-none.e2e.ts',
  projects: '**/modules-projects.e2e.ts',
} as const;
const e2eModules = process.env['PURLAY_E2E_MODULES'] ?? '';
const isModuleSet = (name: string): name is keyof typeof MODULE_SETS => name in MODULE_SETS;
if (e2eModules !== '' && !isModuleSet(e2eModules)) {
  throw new Error(
    `PURLAY_E2E_MODULES is ${e2eModules}; it takes ${Object.keys(MODULE_SETS).join(' or ')}, or nothing`,
  );
}
const moduleSet = isModuleSet(e2eModules) ? e2eModules : null;
// The first port of the run; each project takes the next. Overridable so two checkouts (or a
// person's own `bun run demo`) each have their harness.
// A set of modules has its own ports by default: a server of the full suite left running (`reuseExistingServer`) must never
// answer for it, nor one of the other set.
const BASE_PORT = Number(
  process.env['PURLAY_E2E_PORT'] ??
    (moduleSet === 'none' ? 4673 : moduleSet === 'projects' ? 4773 : 4173),
);

// A harness uses its port for the web origin and the next one for the API: a hundred apart keeps clear of whatever else is listening nearby.
const portOf = (index: number): number => BASE_PORT + index * 100;

/**
 * The measuring files run whole in each project, since each keeps budgets of its own, and so do the two specs of a server
 * with fewer modules.
 */
const divided = moduleSet === null && performanceMode !== 'only';

const project = (definition: (typeof projects)[number], index: number): Project => ({
  name: definition.name,
  ...(divided && definition.takes === 'look' ? { grep: LOOK_ONLY } : {}),
  use: {
    ...devices['Desktop Chrome'],
    colorScheme: definition.colorScheme,
    viewport: definition.viewport,
    baseURL: `http://localhost:${String(portOf(index))}`,
  },
});

/**
 * Engines beyond Chromium: `PURLAY_E2E_ENGINES=webkit,firefox bun run test:e2e` adds them to a run, and
 * `PURLAY_E2E_PROJECT=webkit` runs one alone, which is how CI runs WebKit (a job of its own beside the
 * Chromium four; Firefox is opt in only). Light, wide, and with no screenshots — a baseline is one
 * engine's. What an engine cannot do as the suite asks is skipped in the test, by engine and with why
 * (`docs/spikes/cross-browser.md`). A name that is not one of these refuses to run, rather than
 * running Chromium alone and looking like it ran the rest.
 */
const engines = [
  ...(process.env['PURLAY_E2E_ENGINES'] ?? '').split(',').map((name) => name.trim()),
  ...(isEngine(only) ? [only] : []),
]
  .filter((name, at, names) => name !== '' && names.indexOf(name) === at)
  .map((name) => {
    if (!isEngine(name)) {
      throw new Error(
        `PURLAY_E2E_ENGINES names ${name}; it takes ${Object.keys(ENGINES).join(', ')}`,
      );
    }
    return name;
  });
/**
 * **One world per project: its own server, its own port, its own database, its own people.**
 * The four projects used to share one: the write budget is per person (`RATE_LIMITED`, 10 a second
 * from each), so one project's history writers starved another project's page of the budget it sends
 * with, and one project's reading changed the unread counts another asserted on. Isolating by room
 * and persona inside one world cannot remove the first (the people are the same four) and only
 * hides the second; separate worlds remove both by construction, and cost one more process and one
 * more scratch database each — seconds, once, against flakes forever. Within a project the specs
 * still make a room of their own (`support.ts`), because they run in parallel.
 */
const servers = [...chosen.map((definition) => definition.name), ...engines];

/**
 * WebKit is served over https, with a certificate made for the run. The session cookie is `Secure` and
 * `__Host-`, and WebKit on Linux does not send one to `http://localhost` (macOS WebKit, Chromium and
 * Firefox do): signed in by that cookie, every page came up signed out. The tests trust the certificate
 * through `ignoreHTTPSErrors` for this origin only.
 */
const overTls = (name: string): boolean => name === 'webkit';
const schemeOf = (name: string): string => (overTls(name) ? 'https' : 'http');
/**
 * WebKit alone is served without `Cross-Origin-Opener-Policy`: with it the engine sometimes cancels a page's first load and
 * says nothing, and the test waits for its time limit (#1368). D-513 says what is lost and when it comes back.
 */
const withoutOpenerPolicy = (name: string): boolean => name === 'webkit';
/**
 * The certificate WebKit's origin is served with (`browser-tls.ts`), made once for the machine and trusted by
 * name: the test process's own requests (`support.ts` makes rooms through the real API) reach that origin too, and
 * Node is told to trust this one certificate (`NODE_EXTRA_CA_CERTS`, read by the workers as they start),
 * never to skip validation. The main process makes it before any worker exists; a worker finds it there.
 */
// Made into the temporary directory, which the machine clears; long enough that it never expires under a run.
const TLS_VALID_DAYS = 3650;
if (servers.some(overTls)) {
  if (!existsSync(TLS_CERT) || !existsSync(TLS_KEY)) {
    mkdirSync(TLS_DIR, { recursive: true });
    execFileSync(
      'openssl',
      ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', String(TLS_VALID_DAYS)]
        .concat(['-keyout', TLS_KEY, '-out', TLS_CERT, '-subj', '/CN=localhost'])
        .concat(['-addext', 'subjectAltName=DNS:localhost,IP:127.0.0.1']),
      { stdio: 'ignore' },
    );
  }
  process.env['NODE_EXTRA_CA_CERTS'] = TLS_CERT;
}

const engineProject = (engine: keyof typeof ENGINES, index: number): Project => ({
  name: engine,
  ignoreSnapshots: true,
  use: {
    ...devices[ENGINES[engine]],
    colorScheme: 'light',
    viewport: { width: 1440, height: 900 },
    baseURL: `${schemeOf(engine)}://localhost:${String(portOf(index))}`,
    ignoreHTTPSErrors: overTls(engine),
  },
});

export default defineConfig({
  testDir: './e2e',
  // On a Mac, WebKit runs only while the display is on (#2585).
  globalSetup: './scripts/webkit-display.ts',
  // Not `.spec.ts`: `bun test` discovers that name and would try to run Playwright's tests.
  testMatch:
    moduleSet !== null
      ? MODULE_SETS[moduleSet]
      : performanceMode === 'only'
        ? [...measuringFiles]
        : '**/*.e2e.ts',
  testIgnore: [
    ...(moduleSet === null ? Object.values(MODULE_SETS) : []),
    ...(performanceMode === 'skip' ? MEASURING : []),
  ],
  // One folder per project, so a light screenshot is never compared with a dark one.
  // The platform is in the path: `system-ui` is a different face on every operating system, so a
  // baseline photographed on one is not a baseline for another. Each platform keeps its own, and
  // the first run on a new one writes them (`bun run test:e2e:update`).
  snapshotPathTemplate:
    '{testDir}/__snapshots__/{platform}/{projectName}/{testFileName}-snapshots/{arg}{ext}',
  fullyParallel: true,
  forbidOnly: ci,
  // Never: a test that passes the second time is a flaky test the first failure would have shown (`CONTRIBUTING.md` §5).
  retries: 0,
  // The first of them says how far the run got (`scripts/e2e-run.ts`, #2504), before another can keep it from being said.
  reporter: [
    ['./scripts/e2e-ended.ts'],
    ...(ci ? ([['github'], ['html', { open: 'never' }]] as const) : ([['list']] as const)),
  ],
  timeout: 30_000,
  use: {
    // A failure keeps its trace, since there is no second run to take one on. Not in the run that measures
    // (`PURLAY_E2E_PERFORMANCE=only`): recording costs the page time, and the cold load it is judged on
    // came out twice as long with it (about 100 ms against 60 ms, measured), a regression that was the trace.
    trace: performanceMode === 'only' ? 'off' : 'retain-on-failure',
    // The only motion in the product is a 120 ms collapse (`UX.md` §9); a screenshot
    // must never catch it half done.
    reducedMotion: 'reduce',
    // What a test reads must not depend on the machine it ran on.
    locale: 'en-US',
    timezoneId: 'UTC',
  },
  expect: {
    // A flow crosses a socket, a server transaction and a cache; on a busy machine five seconds is
    // a guess, ten is a verdict. (Latency *claims* are measured in the page, not by this timeout.)
    timeout: 10_000,
    toHaveScreenshot: SUITE,
  },
  projects: [
    ...chosen.map(project),
    ...engines.map((engine, index) => engineProject(engine, chosen.length + index)),
  ],
  // Servers start one after the other: the first builds the client, the rest serve that build.
  webServer: servers.map((name, index) => ({
    command: `bun --no-env-file --env-file=.env.test run scripts/demo.ts ${index === 0 ? '' : '--no-build '}${moduleSet === null ? '' : `--modules ${moduleSet} `}${overTls(name) ? `--tls-cert ${TLS_CERT} --tls-key ${TLS_KEY} ` : ''}${withoutOpenerPolicy(name) ? '--no-opener-policy ' : ''}--db purlay_e2e_${String(portOf(index))} --port ${String(portOf(index))} --manifest apps/web/e2e/.world-${name}.json`,
    cwd: '../..',
    // Each scratch world runs only this revision's readers; exercise the complete guest journey.
    env: { VITE_GALLERY: '1', GUEST_ACCESS_READY: 'true' },
    url: `${schemeOf(name)}://localhost:${String(portOf(index))}/health`,
    ignoreHTTPSErrors: overTls(name),
    // Building, migrating and seeding two hundred messages through the real API.
    timeout: 240_000,
    reuseExistingServer: !ci,
    stdout: 'pipe' as const,
  })),
});
