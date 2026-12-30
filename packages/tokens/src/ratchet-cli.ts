/**
 * `bun run scale:ratchet [<base>]`: the debt list, held to the base (`ratchet.ts`, D-387, D-401).
 *
 * The root `package.json` names the list's path; the base comes last. With none, which is how CI runs it, it is the commit
 * this tree was built on. Run as a process, as `tokens:check` is, and tested so (`ratchet.test.ts`).
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { grown, type Lists } from './ratchet';

const git = (
  ...args: readonly string[]
): { readonly ok: boolean; readonly out: string; readonly error: string } => {
  const done = spawnSync('git', args, { encoding: 'utf8' });
  return { ok: done.status === 0, out: done.stdout, error: done.stderr };
};

const isHere = (commit: string): boolean =>
  git('rev-parse', '--verify', '--quiet', `${commit}^{commit}`).ok;

/**
 * HEAD's first parent, fetched when CI's checkout, one commit deep, has not got it. A pull request's checkout is the merge
 * GitHub made of it, so this is the main it was merged into; a queue entry's is main or the entry ahead. The branch itself
 * may have moved since, or be gone, and what moved it would be laid at this change's door.
 */
const builtOn = (): string => {
  const parent = /^parent ([0-9a-f]{40})$/m.exec(git('cat-file', '-p', 'HEAD').out)?.[1];
  if (parent === undefined) throw new Error('HEAD has no parent to judge it against');
  if (isHere(parent)) return parent;
  const fetched = git('fetch', '--no-tags', '--depth=1', 'origin', parent);
  if (!fetched.ok) throw new Error(`fetching ${parent} failed: ${fetched.error}`);
  return parent;
};

/** The commit to judge against: the one this tree was built on, or where it left the branch that is named. */
export const baseCommit = (named?: string): string => {
  if (named === undefined) return builtOn();
  if (!isHere(named)) throw new Error(`${named} is not a commit here`);
  const left = git('merge-base', 'HEAD', named);
  return left.ok ? left.out.trim() : named;
};

/** A file's text at a commit, or `undefined` when the commit has no such file. */
const atCommit = (commit: string, path: string): string | undefined => {
  const shown = git('show', `${commit}:${path}`);
  if (shown.ok) return shown.out;
  if (/does not exist|exists on disk, but not in/.test(shown.error)) return undefined;
  throw new Error(`git show ${commit}:${path} failed: ${shown.error}`);
};

const main = (args: readonly string[]): number => {
  const [debtPath, named] = args;
  if (debtPath === undefined || named === '') {
    process.stderr.write('usage: bun run scale:ratchet [<base commit>]\n');
    return 2;
  }
  const commit = baseCommit(named);
  const base = named ?? `${commit.slice(0, 9)}, which this was built on,`;
  const lists: Lists = {
    debt: {
      path: debtPath,
      base: atCommit(commit, debtPath),
      head: readFileSync(debtPath, 'utf8'),
    },
  };
  const problems = grown(lists);
  if (problems.length > 0) {
    process.stderr.write(
      `The debt list only shrinks, or moves toward the scale (D-387, D-401). Against ${base} it grew:\n${problems.map((line) => `  - ${line}`).join('\n')}\nUse a value on the scale, or one nearer it; the list never takes a new entry.\n`,
    );
    return 1;
  }
  process.stdout.write(
    lists.debt.base === undefined
      ? `scale: ${base} has no debt list yet; this change introduces it\n`
      : `scale: the debt list held, shrank or moved toward the scale against ${base}\n`,
  );
  return 0;
};

if (import.meta.main) process.exit(main(process.argv.slice(2)));
