/** Execute CI's browser lifecycle with controlled Docker/network failures, without starting Docker. */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

interface Step {
  id?: string;
  name?: string;
  run?: string;
  uses?: string;
  if?: string;
  env?: Record<string, string>;
  with?: Record<string, string>;
  'continue-on-error'?: boolean;
}
const action = Bun.YAML.parse(readFileSync('.github/actions/browsers/action.yml', 'utf8')) as {
  runs: { steps: Step[] };
};
const start = action.runs.steps.find((step) => step.id === 'start')!;
const cleanup = action.runs.steps.find((step) => step.id === 'cleanup')!;
const dependency = (
  JSON.parse(readFileSync('apps/web/package.json', 'utf8')) as {
    devDependencies: Record<string, string>;
  }
).devDependencies['@playwright/test']!;
const cid = 'a'.repeat(64);
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

interface Result {
  exitCode: number;
  output: string;
  printed: string;
  calls: string;
  published: string;
}
const execute = (
  step: Step,
  overrides: Record<string, string> = {},
  version = dependency,
): Result => {
  const directory = mkdtempSync(join(tmpdir(), 'purlay-browser-ci-'));
  directories.push(directory);
  mkdirSync(join(directory, 'apps/web'), { recursive: true });
  mkdirSync(join(directory, 'bin'));
  writeFileSync(
    join(directory, 'apps/web/package.json'),
    JSON.stringify({ devDependencies: { '@playwright/test': version } }),
  );
  const calls = join(directory, 'calls');
  const output = join(directory, 'environment');
  writeFileSync(calls, '');
  writeFileSync(output, '');
  writeFileSync(
    join(directory, 'bin/docker'),
    `#!/bin/sh
printf '%s\\n' "$@" >> "$CALLS"
case "$1" in
  login) cat > /dev/null; [ "\${LOGIN_FAIL:-0}" = 0 ] || exit 1 ;;
  pull) n=$(cat "$CALLS.pulls" 2>/dev/null || echo 0); n=$((n + 1)); echo "$n" > "$CALLS.pulls"; [ "$n" -gt "\${PULL_FAILS:-0}" ] || exit 1 ;;
  run) [ "\${RUN_FAIL:-0}" = 0 ] || exit 1; printf '%s\\n' "$RESULT_CID" ;;
  inspect) printf '%s\\n' "\${RUNNING:-true}" ;;
  logs) [ "\${LOGS_FAIL:-0}" = 0 ] || exit 1; printf '%s\\n' "\${LOGS:-}" ;;
  rm) exit 0 ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o755 },
  );
  writeFileSync(join(directory, 'bin/curl'), '#!/bin/sh\nexit "${CURL_FAIL:-0}"\n', {
    mode: 0o755,
  });
  const done = Bun.spawnSync(['/bin/bash', '-euo', 'pipefail', '-c', step.run!], {
    cwd: directory,
    env: {
      ...step.env,
      PATH: `${join(directory, 'bin')}:${dirname(process.execPath)}:/usr/bin:/bin`,
      GITHUB_WORKSPACE: directory,
      GITHUB_ENV: output,
      CALLS: calls,
      RESULT_CID: cid,
      CI_BROWSER_CONTAINER_ID: cid,
      GITHUB_REPOSITORY: 'Purlay/Purlay',
      ...overrides,
    },
  });
  return {
    exitCode: done.exitCode ?? -1,
    output: done.stderr.toString(),
    printed: done.stdout.toString(),
    calls: readFileSync(calls, 'utf8'),
    published: readFileSync(output, 'utf8'),
  };
};

describe('the pinned CI browser server', () => {
  test('pins the matching official image by immutable digest', () => {
    expect(start.env?.['CI_BROWSER_IMAGE']).toMatch(
      new RegExp(
        `^mcr\\.microsoft\\.com/playwright:v${dependency.replaceAll('.', '\\.')}-resolute@sha256:[a-f0-9]{64}$`,
      ),
    );
  });

  test('refuses an incompatible client before contacting Docker', () => {
    const done = execute(start, {}, '0.0.0');
    expect(done.exitCode).not.toBe(0);
    expect(done.output).toContain('does not match');
    expect(done.calls).toBe('');
    expect(done.published).toBe('');
  });

  test.each([{ RUN_FAIL: '1' }, { RESULT_CID: 'invalid' }])(
    'does not publish a server or cleanup id when Docker start fails: %j',
    (failure) => {
      const done = execute(start, failure);
      expect(done.exitCode, JSON.stringify(done)).not.toBe(0);
      expect(done.published).toBe('');
    },
  );

  test.each([{ CURL_FAIL: '7' }, { RUNNING: 'false' }])(
    'retains only its own cleanup id when readiness fails: %j',
    (failure) => {
      const done = execute(start, failure);
      expect(done.exitCode).not.toBe(0);
      expect(done.published).toBe(`CI_BROWSER_CONTAINER_ID=${cid}\n`);
    },
  );

  const pins = (calls: string): string[] =>
    calls.split('\n').filter((line) => line.includes('@sha256:'));
  const digest = start.env!['CI_BROWSER_IMAGE']!.split('@')[1]!;
  const mirror = `ghcr.io/purlay/purlay-browser@${digest}`;
  const maker = start.env!['CI_BROWSER_IMAGE']!;

  test('pulls the image from this repository’s registry, signed in, and starts that very digest (D-411)', () => {
    const done = execute(start);
    expect(done.exitCode, JSON.stringify(done)).toBe(0);
    expect(done.calls).toContain('login\nghcr.io\n');
    expect(pins(done.calls)).toEqual([mirror, mirror]);
  });

  test('pulls from the maker’s registry when the mirror does not finish twice, and starts that', () => {
    const done = execute(start, { PULL_FAILS: '2' });
    expect(done.exitCode, JSON.stringify(done)).toBe(0);
    expect(done.calls.match(/^pull$/gm)).toHaveLength(3);
    expect(pins(done.calls)).toEqual([mirror, mirror, maker, maker]);
  });

  test('pulls from the maker’s registry alone when the mirror cannot be signed in to, or the run has no repository', () => {
    for (const overrides of [
      { LOGIN_FAIL: '1' },
      { GITHUB_REPOSITORY: '' },
      { REGISTRY_TOKEN: '' },
    ]) {
      const done = execute(start, overrides);
      expect(done.exitCode, JSON.stringify(done)).toBe(0);
      expect(pins(done.calls)).toEqual([maker, maker]);
    }
  });

  test('fails before it starts anything when neither registry gives the image, after two tries at each', () => {
    const never = execute(start, { PULL_FAILS: '4' });
    expect(never.exitCode).not.toBe(0);
    expect(never.output).toContain('could not be pulled');
    expect(never.calls.match(/^pull$/gm)).toHaveLength(4);
    expect(never.calls).not.toContain('run\n');
    expect(never.published).toBe('');
  });

  test('publishes a ready server using direct host networking and a read-only checkout', () => {
    const done = execute(start);
    expect(done.exitCode).toBe(0);
    expect(done.published).toBe(
      `CI_BROWSER_CONTAINER_ID=${cid}\nPW_TEST_CONNECT_WS_ENDPOINT=ws://127.0.0.1:3000/\n`,
    );
    expect(done.calls).toContain('--network=host\n');
    expect(done.calls).toContain('--init\n--ipc=host\n');
    expect(done.calls).toContain('target=/work,readonly');
    expect(done.calls).toContain('run-server\n--host\n127.0.0.1\n');
    expect(done.calls).not.toContain('--env');
    expect(done.published).not.toContain('PW_TEST_CONNECT_EXPOSE_NETWORK');
  });

  test('cleanup runs after a failure, prints how the server ended and removes only the recorded container', () => {
    expect(start.if).toBe("inputs.cleanup != 'true'");
    expect(cleanup.if).toContain('always()');
    // What cannot be printed does not keep the container.
    const done = execute(cleanup, { LOGS_FAIL: '1' });
    expect(done.exitCode).toBe(0);
    expect(done.calls).toContain(`logs\n--tail\n40\n${cid}\n`);
    expect(done.calls).toEndWith(`\n${cid}\nrm\n--force\n${cid}\n`);
  });

  test('cleanup prints every load WebKit cancelled, however long ago, apart from the last lines (#1368)', () => {
    const done = execute(cleanup, {
      LOGS: '2026-12-28T13:17:23.003Z webkit {"method":"Playwright.provisionalLoadFailed"}\nListening on ws://127.0.0.1:3000/',
    });
    expect(done.exitCode).toBe(0);
    const [, printed = ''] = done.printed.split('loads WebKit cancelled or failed by itself:\n');
    expect(printed).toStartWith('2026-12-28T13:17:23.003Z webkit {');
    expect(done.calls).toContain(`logs\n--timestamps\n${cid}\n`);
  });

  test('has WebKit’s cancelled loads listened for in its own job alone: a measuring browser is left as it is', () => {
    const listener = '--import\n./scripts/webkit-cancelled-loads.mjs\n';
    expect(execute(start).calls).not.toContain('--import');
    expect(execute(start, { WEBKIT_LOADS: 'false' }).calls).not.toContain('--import');
    expect(execute(start, { WEBKIT_LOADS: 'true' }).calls).toContain(`node\n${listener}apps/web/`);
    const { jobs } = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
      jobs: Record<string, { steps?: Step[] }>;
    };
    const listening = Object.entries(jobs).filter(([, { steps = [] }]) =>
      steps.some((step) => step.with?.['webkit-loads'] === 'true'),
    );
    expect(listening.map(([name]) => name)).toEqual(['webkit']);
  });

  test('the listener prints that one message and leaves every message as it was', () => {
    const cancelled =
      '{"method":"Playwright.provisionalLoadFailed","params":{"error":"Load request cancelled"}}';
    const done = Bun.spawnSync([
      'bun',
      '--no-env-file',
      '--preload',
      './scripts/webkit-cancelled-loads.mjs',
      '-e',
      `console.log(JSON.stringify([${JSON.stringify(cancelled)}, '{"method":"Page.navigate"}'].map((m) => JSON.parse(m).method)));
       console.log(JSON.stringify(JSON.parse('{"a":1}', (key, value) => key === 'a' ? value + 1 : value)));`,
    ]);
    expect(done.stdout.toString()).toBe(
      '["Playwright.provisionalLoadFailed","Page.navigate"]\n{"a":2}\n',
    );
    expect(done.stderr.toString()).toBe(`webkit ${cancelled}\n`);
  });

  test.each([
    ['browser', 'the browser tests'],
    ['webkit', 'the browser tests on WebKit'],
  ])('%s wires startup and unconditional cleanup', (name, tests) => {
    const workflow = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
      jobs: Record<string, { steps: Step[] }>;
    };
    const steps = workflow.jobs[name]!.steps;
    const lifecycle = steps.filter((step) => step.uses === './.github/actions/browsers');
    expect(lifecycle).toHaveLength(2);
    // Skipped only when a run GitHub vouches for already passed this leg on exactly these inputs (D-399).
    expect(lifecycle[0]?.if).toBe("steps.proof.outputs.reused != 'true'");
    expect(lifecycle[0]?.['continue-on-error']).not.toBe(true);
    expect(lifecycle[1]?.if).toBe("always() && env.CI_BROWSER_CONTAINER_ID != ''");
    expect(lifecycle[1]?.with?.['cleanup']).toBe('true');
    const run = steps.findIndex((step) => step.name === tests);
    expect(run).toBeGreaterThan(-1);
    expect(steps.findIndex((step) => step === lifecycle[1])).toBeGreaterThan(run);
  });
});
