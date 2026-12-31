/**
 * `bun run design:check` and `design:report`, run for real against a small application they may judge (D-401): the
 * gate closes on a raw value no exception names and opens on one that is named; the report never fails on a finding
 * and fails when it cannot run.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const cli = new URL('./design-cli.ts', import.meta.url).pathname;
const made: string[] = [];
afterAll(() => {
  for (const root of made) rmSync(root, { recursive: true, force: true });
});

const STYLESHEET = [
  "@import 'tailwindcss/preflight.css';",
  "@import '@purlay/tokens/tokens.css';",
  "@import '@purlay/tokens/theme.css';",
  "@import 'tailwindcss/utilities.css';",
].join('\n');

/** A repository with one component writing `-z-10`, and the exceptions given. */
const repository = (exceptions: readonly object[], record = ''): string => {
  const root = mkdtempSync(join(tmpdir(), 'design-cli-'));
  made.push(root);
  mkdirSync(join(root, 'apps/web/src'), { recursive: true });
  mkdirSync(join(root, 'packages/tokens'), { recursive: true });
  mkdirSync(join(root, 'docs/decisions/web-ui'), { recursive: true });
  writeFileSync(join(root, 'apps/web/src/index.css'), STYLESHEET);
  writeFileSync(
    join(root, 'apps/web/src/a.tsx'),
    'export const A = () => <div className="flex rounded-primary -z-10" />;\n',
  );
  writeFileSync(join(root, 'packages/tokens/exceptions.json'), JSON.stringify({ exceptions }));
  writeFileSync(join(root, 'docs/decisions/web-ui/D-7-layers.md'), `# D-7. Layers\n\n${record}\n`);
  return root;
};

const run = (...args: readonly string[]): { status: number; out: string } => {
  const done = Bun.spawnSync(['bun', '--no-env-file', cli, ...args], {
    stdout: 'pipe',
    stderr: 'pipe',
  });
  return { status: done.exitCode ?? -1, out: done.stdout.toString() + done.stderr.toString() };
};

const LAYER = {
  id: 'layer-below',
  gate: 'raw-value',
  sites: ['raw-value z-index -10 -z-10 in A'],
  value: '-10',
  reason: 'a fill under its content',
  decision: 'D-7',
};

describe('design:check', () => {
  test('fails on a raw value no exception names, saying what it scanned and where the value is', () => {
    const { status, out } = run('check', '--root', repository([]));
    expect(status).toBe(1);
    expect(out).toContain('not understood 0');
    expect(out).toContain('a.tsx:1  raw-value  raw-value z-index -10 -z-10 in A');
  });

  test('passes when a named exception covers it and its record names it', () => {
    const { status, out } = run('check', '--root', repository([LAYER], '`layer-below`'));
    expect(out).toContain('every hard finding is a named exception');
    expect(status).toBe(0);
  });
});

describe('design:report', () => {
  test('prints its findings and passes: taste is measured, not refused', () => {
    const { status, out } = run('report', '--root', repository([]));
    expect(status).toBe(0);
    expect(out).toContain('# Design report (D-401): measured, never failing');
    expect(out).toContain('hard findings 1');
    // An off-scale token's use (`rounded-primary`, 9px) is reported, and the run still passes.
    expect(out).toContain('off-scale radius 9px rounded-primary in A');
  });

  test('lists first what is new since the commit it was built on, where a base is asked for and none is named', () => {
    const root = repository([]);
    const git = (...args: readonly string[]): void => {
      const done = Bun.spawnSync(
        ['git', '-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args],
        { cwd: root, stderr: 'pipe' },
      );
      if (done.exitCode !== 0) throw new Error(done.stderr.toString());
    };
    git('init', '-q');
    git('add', '-A');
    git('commit', '-q', '-m', 'base');
    writeFileSync(
      join(root, 'apps/web/src/b.tsx'),
      'export const B = () => <div className="rounded-primary" />;\n',
    );
    git('add', '-A');
    git('commit', '-q', '-m', 'the change');
    const summary = join(root, 'summary.md');
    const done = Bun.spawnSync(
      ['bun', '--no-env-file', cli, 'report', '--root', root, '--base', '--summary', summary],
      { cwd: root, stdout: 'pipe', stderr: 'pipe' },
    );
    expect(done.stderr.toString()).toBe('');
    const said = readFileSync(summary, 'utf8');
    expect(said).toMatch(/^## New since [0-9a-f]{40}: 1 \(gone: 0\)$/m);
    expect(said).toContain('off-scale radius 9px rounded-primary in B');
    expect(said).not.toContain('rounded-primary in A');
  });

  test('fails when it cannot run: a base that is no commit', () => {
    expect(run('report', '--root', repository([]), '--base', 'no-such-commit').status).not.toBe(0);
  });
});
