/**
 * The document check against the decision numbers the base branch has (D-423).
 *
 * Pull requests open at the same time each hold a decision number, so a gap is no error; a number the base branch has
 * that is gone, or one far past its highest, is. Planted on the small tree of `testing/docs-tree.ts`: a copy of the
 * repository and a run over it cost seconds, and one case makes two and runs three, which took over a minute on a slow
 * runner (#2119).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DECISION, decisionFile, edit, SCRIPT } from './check-docs-copy';
import { aTree, removeTrees } from './testing/docs-tree';

afterEach(removeTrees);

describe('numbers held by pull requests open at the same time (D-423)', () => {
  const MODEL = 255;
  /** Every decision number of a tree, read from the files' names. */
  const numbersOf = (root: string): number[] =>
    readdirSync(join(root, 'docs/decisions'), { recursive: true, encoding: 'utf8' }).flatMap(
      (path) => {
        const number = /D-(\d+)-/.exec(path)?.[1];
        return number === undefined ? [] : [Number(number)];
      },
    );
  /** A tree with one decision more, numbered `past` beyond the highest: the numbers between are other pull requests'. */
  const aTreeNumberedPast = (past: number): { root: string; numbers: number[] } => {
    const root = aTree();
    const numbers = numbersOf(root);
    const added = Math.max(...numbers) + past;
    // A recent decision that amends nothing and has a cost of reversing, so the tree's only oddity is its number.
    const model = decisionFile(root, MODEL);
    writeFileSync(
      join(root, model.replace(`${DECISION}${String(MODEL)}-`, `${DECISION}${String(added)}-`)),
      readFileSync(join(root, model), 'utf8').replace(
        `# ${DECISION}${String(MODEL)}.`,
        `# ${DECISION}${String(added)}.`,
      ),
    );
    // Cited where it acts.
    edit(root, 'README.md', (text) => `${text}\nSee ${DECISION}${String(added)}.\n`);
    return { root, numbers };
  };

  const runWith = (
    root: string,
    environment: Record<string, string>,
  ): { status: number; output: string } => {
    const result = Bun.spawnSync(['python3', SCRIPT], {
      cwd: root,
      env: { ...process.env, ...environment },
    });
    return { status: result.exitCode ?? -1, output: result.stdout.toString() };
  };

  test('passes a gap: the number between is one another pull request holds, or one that never landed', () => {
    const { root, numbers } = aTreeNumberedPast(2);
    expect(runWith(root, { DECISIONS_BASE_NUMBERS: '' }).status).toBe(0);
    expect(runWith(root, { DECISIONS_BASE_NUMBERS: numbers.join(',') }).status).toBe(0);
  });

  test('fails when a decision the base branch has is gone: renumbered or deleted', () => {
    const root = aTree();
    const numbers = numbersOf(root);
    const lost = Math.max(...numbers) + 1;
    const { status, output } = runWith(root, {
      DECISIONS_BASE_NUMBERS: [...numbers, lost].join(','),
    });
    expect(status).toBe(1);
    expect(output).toContain('a decision the base branch has is gone');
    expect(output).toContain(`${DECISION}${String(lost)}`);
  });

  test('fails a decision numbered far past the base branch’s highest: a typo, not a number in flight', () => {
    const { root, numbers } = aTreeNumberedPast(21);
    const { status, output } = runWith(root, { DECISIONS_BASE_NUMBERS: numbers.join(',') });
    expect(status).toBe(1);
    expect(output).toContain('a decision is numbered far past the base branch');
    expect(runWith(root, { DECISIONS_BASE_NUMBERS: '' }).status).toBe(0);
    expect(
      runWith(aTreeNumberedPast(20).root, { DECISIONS_BASE_NUMBERS: numbers.join(',') }).status,
    ).toBe(0);
  });
});
