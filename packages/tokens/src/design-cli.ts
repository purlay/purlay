/**
 * The design gate and its report (D-401).
 *
 * - `bun run design:check`: the hard gate. Prints `scanned N, not understood M` and every hard finding no named
 *   exception covers, and fails on one. The same judgement `packages/tokens/src/application.test.ts` makes in the test run.
 * - `bun run design:report [--base [<ref>]] [--summary <file>]`: the measured report, per screen: an off-scale token's
 *   use, a token of another family, a negative, a nudge, role misuse, the edge grammar, proportion, and the contrast
 *   floors and ceilings that are taste. It never fails on a finding; it fails only when it cannot run. With `--base`,
 *   the base's sources are read too (judged with this tree's tokens) and what is new since the base is listed first;
 *   a `--base` that names none, as CI's, is the commit this tree was built on.
 *   `--summary` appends the same in Markdown to a file: CI's run summary.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pairReport } from './audit';
import { decisionReader, parseExceptions } from './exceptions';
import { auditApplication, judgeApplication, type ReportFinding } from './provenance';
import { baseCommit } from './ratchet-cli';
import { readModel } from './scale-audit';

/** The repository judged: this one, or another copy (`--root <dir>`, as the tests run it). */
const rootFlag = process.argv.indexOf('--root');
const repository =
  rootFlag === -1
    ? new URL('../../../', import.meta.url).pathname
    : (process.argv[rootFlag + 1] ?? '');
const source = (root: string): string => join(root, 'apps/web/src');

const check = async (): Promise<number> => {
  const audit = await auditApplication(source(repository));
  const verdict = judgeApplication(
    audit,
    parseExceptions(readFileSync(join(repository, 'packages/tokens/exceptions.json'), 'utf8')),
    decisionReader(join(repository, 'docs/decisions')),
  );
  process.stdout.write(`design gate: ${verdict.summary}\n`);
  if (verdict.problems.length === 0) {
    process.stdout.write('design gate: every hard finding is a named exception (D-401)\n');
    return 0;
  }
  process.stderr.write(
    `design gate: ${String(verdict.problems.length)} refused (D-401):\n${verdict.problems.map((line) => `  - ${line}`).join('\n')}\n`,
  );
  return 1;
};

/** The base's sources, checked out beside this tree for as long as `read` takes, then removed. */
const atBase = async <T>(base: string, read: (root: string) => Promise<T>): Promise<T> => {
  const root = mkdtempSync(join(tmpdir(), 'design-base-'));
  const added = spawnSync('git', ['worktree', 'add', '--detach', '--quiet', root, base], {
    encoding: 'utf8',
  });
  if (added.status !== 0) throw new Error(`git worktree add ${base} failed: ${added.stderr}`);
  try {
    return await read(root);
  } finally {
    spawnSync('git', ['worktree', 'remove', '--force', root]);
    rmSync(root, { recursive: true, force: true });
  }
};

const screenOf = (file: string): string => {
  const parts = file.split('/');
  return parts[0] === 'features' && parts.length > 2
    ? `${parts[0]}/${parts[1] ?? ''}`
    : (parts[0] ?? file);
};

/** `Map.groupBy`, which this target's library has not got yet. */
const groupBy = <T>(items: readonly T[], key: (item: T) => string): Map<string, T[]> => {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(key(item), [...(groups.get(key(item)) ?? []), item]);
  return groups;
};

const counted = (findings: readonly { readonly rule: string }[]): string =>
  [...groupBy(findings, (one) => one.rule)]
    .map(([rule, list]) => `${rule} ${String(list.length)}`)
    .join(', ');

const report = async (args: readonly string[]): Promise<number> => {
  const option = (name: string): string | undefined => {
    const at = args.indexOf(name);
    const value = at === -1 ? undefined : args[at + 1];
    return value?.startsWith('--') === true ? undefined : value;
  };
  const base = args.includes('--base') ? baseCommit(option('--base')) : undefined;
  const summaryFile = option('--summary');
  const head = await auditApplication(source(repository));
  const contrast = pairReport(readModel()).map((site): ReportFinding => ({
    rule: 'contrast',
    file: 'packages/tokens/src/pairs.ts',
    line: 1,
    site,
  }));
  const findings: readonly ReportFinding[] = [...head.report, ...contrast];
  const { classPositions, styles, constants, stylesheets } = head.scanned;
  const lines: string[] = [
    '# Design report (D-401): measured, never failing',
    '',
    `Scanned ${String(classPositions + styles + constants + stylesheets)}, not understood ${String(head.notUnderstood)}; hard findings ${String(head.hard.length)}, each a named exception or \`design:check\` fails.`,
    '',
    `Findings: ${String(findings.length)} (${counted(findings)}).`,
  ];
  if (base !== undefined) {
    const before = await atBase(base, (root) => auditApplication(source(root)));
    // By count per site: a second identical negative in the same symbol is new, though its site is not.
    const known = new Map<string, number>();
    for (const one of before.report) known.set(one.site, (known.get(one.site) ?? 0) + 1);
    const added = head.report.filter((one) => {
      const left = known.get(one.site) ?? 0;
      known.set(one.site, left - 1);
      return left <= 0;
    });
    const gone = [...known.values()].reduce((sum, left) => sum + Math.max(0, left), 0);
    lines.push(
      '',
      `## New since ${base}: ${String(added.length)} (gone: ${String(gone)})`,
      '',
      ...added.map((one) => `- ${one.site} (${one.file}:${String(one.line)})`),
    );
  }
  for (const [screen, list] of [...groupBy(findings, (one) => screenOf(one.file))].toSorted(
    ([a], [b]) => (a < b ? -1 : 1),
  )) {
    lines.push('', `## ${screen}: ${counted(list)}`, '');
    for (const one of list) lines.push(`- ${one.site} (${one.file}:${String(one.line)})`);
  }
  const text = `${lines.join('\n')}\n`;
  process.stdout.write(text);
  if (summaryFile !== undefined) {
    // The run summary keeps the counts and what is new; the whole list is in the step's log.
    const cut = lines.findIndex(
      (line, at) => at > 4 && line.startsWith('## ') && !line.startsWith('## New since'),
    );
    appendFileSync(summaryFile, `${(cut === -1 ? lines : lines.slice(0, cut)).join('\n')}\n`);
  }
  return 0;
};

const main = async (args: readonly string[]): Promise<number> => {
  const [command, ...rest] = args;
  if (command === 'check') return await check();
  if (command === 'report') return await report(rest);
  process.stderr.write(
    'usage: bun run design:check | bun run design:report [--base [<ref>]] [--summary <file>]\n',
  );
  return 2;
};

if (import.meta.main) process.exit(await main(process.argv.slice(2)));
