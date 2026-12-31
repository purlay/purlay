/** What the WebKit job keeps of a page that died (#2162): the script with stand-ins for the runner's commands, and its place in the job. */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const SCRIPT = join(import.meta.dir, 'browser-processes.sh');
const bin = mkdtempSync(join(tmpdir(), 'purlay-browser-processes-'));
afterAll(() => {
  rmSync(bin, { recursive: true, force: true });
});

const calls = join(bin, 'calls');
const standIn = (name: string, body: string): void => {
  writeFileSync(join(bin, name), `#!/usr/bin/env bash\necho "${name} $*" >> "${calls}"\n${body}\n`);
  chmodSync(join(bin, name), 0o755);
};
const run = (...args: string[]): { exitCode: number; printed: string } => {
  const done = Bun.spawnSync(['bash', SCRIPT, ...args], {
    env: { ...process.env, PATH: `${bin}:${process.env['PATH'] ?? ''}` },
  });
  return { exitCode: done.exitCode ?? -1, printed: done.stdout.toString() };
};

describe('the browser’s processes', () => {
  test('a report has how a page died and the kernel’s word on memory, and not the rest of its log', () => {
    standIn(
      'sudo',
      `case "$1" in
        coredumpctl) [[ "$*" == *MESSAGE_ID=* ]] && echo 'Signal: 5 (TRAP)'; echo 'Signal: 6 (ABRT)' ;;
        dmesg) printf '%s\\n' 'eth0: link up' 'Out of memory: Killed process 812 (WPEWebProcess)' ;;
      esac`,
    );
    const { exitCode, printed } = run('report');
    expect(exitCode).toBe(0);
    const headings = /^processes .*:$/;
    expect(printed.split('\n').filter((line) => line !== '' && !headings.test(line))).toEqual([
      'Signal: 5 (TRAP)',
      'Signal: 6 (ABRT)',
      'Out of memory: Killed process 812 (WPEWebProcess)',
    ]);
  });

  test('a report says so when nothing died, and does not fail the step', () => {
    standIn('sudo', `if [ "$1" = coredumpctl ]; then exit 1; fi; echo 'eth0: link up'`);
    const { exitCode, printed } = run('report');
    expect(exitCode).toBe(0);
    expect(printed.match(/^none$/gm)).toHaveLength(2);
  });

  test('watching comes back at once and ends by itself', async () => {
    standIn('timeout', 'echo sampled');
    const kept = join(bin, 'coverage/processes.txt');
    expect(run('watch', kept).exitCode).toBe(0);
    while (!(await Bun.file(kept).exists()) || (await Bun.file(kept).text()) === '')
      await Bun.sleep(5);
    expect(readFileSync(calls, 'utf8')).toContain('timeout 2400 bash -c while sample;');
  });

  test('anything else is refused', () => {
    expect(run('wach').exitCode).toBe(2);
  });

  test('the WebKit job watches before its tests, and tells and keeps it only when it failed', () => {
    const { jobs } = Bun.YAML.parse(readFileSync('.github/workflows/ci.yml', 'utf8')) as {
      jobs: Record<
        string,
        {
          steps: {
            run?: string;
            if?: string;
            'timeout-minutes'?: number;
            with?: { path?: string };
          }[];
        }
      >;
    };
    const steps = jobs['webkit']?.steps ?? [];
    const at = (part: string): number =>
      steps.findIndex(({ run: command }) => command?.includes(part));
    const file = 'apps/web/coverage/webkit-processes.txt';
    const watch = at(`ci:browser-processes watch ${file}`);
    expect(watch).toBeGreaterThan(-1);
    expect(watch).toBeLessThan(at('test:e2e'));
    const report = steps[at('ci:browser-processes report')];
    expect(report?.if).toStartWith('failure()');
    // Without a limit of its own a report that hangs takes the job's, and the artifact is never kept.
    expect(report?.['timeout-minutes']).toBeLessThanOrEqual(5);
    const kept = steps.find((step) => step.with?.path?.includes(file));
    expect(kept?.if).toStartWith('failure()');
  });
});
