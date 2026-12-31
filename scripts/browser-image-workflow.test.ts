/** The copy of the pinned browser image to this repository's registry (D-411), run with a controlled Docker. */
import { afterEach, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

interface Step {
  name?: string;
  run?: string;
}
const text = readFileSync('.github/workflows/browser-image.yml', 'utf8');
const workflow = Bun.YAML.parse(text) as {
  on: { push: { paths: string[] } };
  jobs: { mirror: { permissions: Record<string, string>; steps: Step[] } };
};
const copy = workflow.jobs.mirror.steps.find(
  (step) => step.name === 'copy the pinned image by digest',
)!;
const pin = /CI_BROWSER_IMAGE: (\S+)/.exec(
  readFileSync('.github/actions/browsers/action.yml', 'utf8'),
)![1]!;
const digest = pin.split('@')[1]!;
const directories: string[] = [];
afterEach(() => {
  for (const directory of directories.splice(0))
    rmSync(directory, { recursive: true, force: true });
});

/** Runs the copy with a `docker` that has `THERE` already (or not) and says `COPIED` for what it copied. */
const execute = (
  environment: Record<string, string> = {},
  action = readFileSync('.github/actions/browsers/action.yml', 'utf8'),
): { exitCode: number; output: string; calls: string } => {
  const directory = mkdtempSync(join(tmpdir(), 'purlay-browser-image-'));
  directories.push(directory);
  mkdirSync(join(directory, '.github/actions/browsers'), { recursive: true });
  mkdirSync(join(directory, 'bin'));
  writeFileSync(join(directory, '.github/actions/browsers/action.yml'), action);
  const calls = join(directory, 'calls');
  writeFileSync(calls, '');
  writeFileSync(
    join(directory, 'bin/docker'),
    `#!/bin/sh
printf '%s\\n' "$@" >> "$CALLS"
case "$3" in
  inspect) case "$*" in *--format*) printf '%s\\n' "$COPIED" ;; *) [ "\${THERE:-0}" = 1 ] ;; esac ;;
  create) [ "\${CREATE_FAILS:-0}" = 0 ] || { echo x >> "$CALLS.failed"; [ "$(wc -l < "$CALLS.failed")" -gt "$CREATE_FAILS" ]; } ;;
  *) exit 2 ;;
esac
`,
    { mode: 0o755 },
  );
  const done = Bun.spawnSync(
    ['/bin/bash', '-euo', 'pipefail', '-c', copy.run!.replaceAll(',,', '')],
    {
      cwd: directory,
      env: {
        PATH: `${join(directory, 'bin')}:${dirname(process.execPath)}:/usr/bin:/bin`,
        GITHUB_REPOSITORY: 'purlay/purlay',
        CALLS: calls,
        COPIED: digest,
        ...environment,
      },
    },
  );
  return {
    exitCode: done.exitCode ?? -1,
    output: done.stdout.toString() + done.stderr.toString(),
    calls: readFileSync(calls, 'utf8'),
  };
};

describe('the browser image copy', () => {
  test('runs for a change of the pin and may be run by hand, and may write only packages', () => {
    expect(workflow.on.push.paths).toContain('.github/actions/browsers/action.yml');
    expect(text).toContain('workflow_dispatch:');
    expect(workflow.jobs.mirror.permissions).toEqual({ contents: 'read', packages: 'write' });
  });

  test('copies the digest the action pins to this repository’s registry, under the version’s tag', () => {
    const done = execute();
    expect(done.exitCode, done.output).toBe(0);
    expect(done.calls).toContain(
      `create\n--tag\nghcr.io/purlay/purlay-browser:${pin.split('playwright:')[1]!.split('@')[0]!}\n${pin}\n`,
    );
  });

  test('copies nothing that is there already', () => {
    const done = execute({ THERE: '1' });
    expect(done.exitCode, done.output).toBe(0);
    expect(done.calls).not.toContain('create');
  });

  test('tries a copy that fails again, and fails after the third', () => {
    expect(execute({ CREATE_FAILS: '2' }).exitCode).toBe(0);
    const never = execute({ CREATE_FAILS: '3' });
    expect(never.exitCode).not.toBe(0);
    expect(never.output).toContain('could not be copied');
  });

  test('refuses a copy whose digest is not the pinned one', () => {
    const done = execute({ COPIED: `sha256:${'0'.repeat(64)}` });
    expect(done.exitCode).not.toBe(0);
    expect(done.output).toContain('not the pinned');
  });

  test('refuses a pin it cannot read', () => {
    const done = execute({}, 'CI_BROWSER_IMAGE: mcr.microsoft.com/playwright:v1\n');
    expect(done.exitCode).not.toBe(0);
    expect(done.output).toContain('could not be read');
    expect(done.calls).toBe('');
  });
});
