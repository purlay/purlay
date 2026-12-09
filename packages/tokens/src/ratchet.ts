/**
 * The scale's two lists only shrink (D-387).
 *
 * `scale.test.ts` and `tokens:check` hold each list to what the code has *now*; neither can see that a change raised
 * a count, or listed a new deviation, in the same breath as adding it. This compares the lists with the base branch's:
 * a use counted higher, a constant or an off-scale token not listed there, or a debt listed at another value, is
 * refused. Lowering, and removing, are what the lists are for.
 *
 *   bun run scale:ratchet origin/main      against the branch a change merges into (CI: on a pull request)
 *
 * The root `package.json` names the two lists' paths; the base comes last. A remote branch that is not fetched yet
 * (CI's shallow checkout) is fetched, one commit deep.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { growth, parseAllowList } from './scale-audit';
import { readDebt } from './scale';

/** Each list's path, and its text on the base branch and here; `undefined` where the base has no such file yet. */
export interface Lists {
  readonly allowList: {
    readonly path: string;
    readonly base: string | undefined;
    readonly head: string;
  };
  readonly debt: {
    readonly path: string;
    readonly base: string | undefined;
    readonly head: string;
  };
}

/** Every way the lists grew against the base; none when they held or shrank. */
export const grown = (lists: Lists): readonly string[] => {
  const problems: string[] = [];
  const { allowList, debt } = lists;
  if (allowList.base !== undefined) {
    const base = parseAllowList(allowList.base);
    const head = parseAllowList(allowList.head);
    for (const line of growth(base.uses, head.uses)) problems.push(`${allowList.path}: ${line}`);
    for (const entry of head.constants) {
      if (!base.constants.includes(entry))
        problems.push(`${allowList.path}: a new constant, ${entry}`);
    }
  }
  if (debt.base !== undefined) {
    const base = readDebt(debt.base);
    for (const [name, value] of Object.entries(readDebt(debt.head))) {
      const before = base[name];
      if (before === undefined) problems.push(`${debt.path}: a new debt, ${name} (${value})`);
      else if (before !== value)
        problems.push(
          `${debt.path}: ${name} moved from ${before} to ${value}, still off the scale`,
        );
    }
  }
  return problems;
};

const git = (
  ...args: readonly string[]
): { readonly ok: boolean; readonly out: string; readonly error: string } => {
  const done = spawnSync('git', args, { encoding: 'utf8' });
  return { ok: done.status === 0, out: done.stdout, error: done.stderr };
};

/** The base commit, fetched first when it is a remote branch this checkout has not got. */
const ensure = (base: string): void => {
  if (git('rev-parse', '--verify', '--quiet', `${base}^{commit}`).ok) return;
  const branch = /^origin\/(.+)$/.exec(base)?.[1];
  if (branch === undefined) throw new Error(`${base} is not a commit here`);
  const fetched = git(
    'fetch',
    '--no-tags',
    '--depth=1',
    'origin',
    `+refs/heads/${branch}:refs/remotes/${base}`,
  );
  if (!fetched.ok) throw new Error(`fetching ${base} failed: ${fetched.error}`);
};

/** A file's text at a commit, or `undefined` when the commit has no such file. */
const atCommit = (commit: string, path: string): string | undefined => {
  const shown = git('show', `${commit}:${path}`);
  if (shown.ok) return shown.out;
  if (/does not exist|exists on disk, but not in/.test(shown.error)) return undefined;
  throw new Error(`git show ${commit}:${path} failed: ${shown.error}`);
};

const main = (args: readonly string[]): number => {
  const [allowPath, debtPath, base] = args;
  if (allowPath === undefined || debtPath === undefined || base === undefined || base === '') {
    process.stderr.write('usage: bun run scale:ratchet <base commit>\n');
    return 2;
  }
  ensure(base);
  const lists: Lists = {
    allowList: {
      path: allowPath,
      base: atCommit(base, allowPath),
      head: readFileSync(allowPath, 'utf8'),
    },
    debt: { path: debtPath, base: atCommit(base, debtPath), head: readFileSync(debtPath, 'utf8') },
  };
  const problems = grown(lists);
  if (problems.length > 0) {
    process.stderr.write(
      `The scale's lists only shrink (D-387). Against ${base} they grew:\n${problems.map((line) => `  - ${line}`).join('\n')}\nUse a value on the scale instead; a list never takes a new entry or a higher count.\n`,
    );
    return 1;
  }
  const introduced = lists.allowList.base === undefined || lists.debt.base === undefined;
  process.stdout.write(
    introduced
      ? `scale: ${base} has no list yet; this change introduces them\n`
      : `scale: the lists held or shrank against ${base}\n`,
  );
  return 0;
};

if (import.meta.main) process.exit(main(process.argv.slice(2)));
