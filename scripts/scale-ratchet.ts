/**
 * The scale's two lists only shrink (D-387).
 *
 * `scale.test.ts` and `tokens:check` hold each list to what the code has *now*; neither can see that a change raised
 * a count, or listed a new deviation, in the same breath as adding it. This compares the lists with the base branch's:
 * a use counted higher, a constant or an off-scale token not listed there, or a debt listed at another value, is
 * refused. Lowering, and removing, are what the lists are for.
 *
 *   bun run scale:ratchet origin/main      in CI: on a pull request, against the branch it would merge into
 */
import { growth, parseAllowList } from '../packages/tokens/src/scale-audit';
import { readDebt } from '../packages/tokens/src/scale';

const ALLOW_LIST = 'apps/web/scale-allowlist.json';
const DEBT = 'packages/tokens/scale-debt.json';

/** Each list's text on the base branch and here; `undefined` where the base has no such file yet. */
export interface Lists {
  readonly allowList: { readonly base: string | undefined; readonly head: string };
  readonly debt: { readonly base: string | undefined; readonly head: string };
}

/** Every way the lists grew against the base; none when they held or shrank. */
export const grown = (lists: Lists): readonly string[] => {
  const problems: string[] = [];
  if (lists.allowList.base !== undefined) {
    const base = parseAllowList(lists.allowList.base);
    const head = parseAllowList(lists.allowList.head);
    for (const line of growth(base.uses, head.uses)) problems.push(`${ALLOW_LIST}: ${line}`);
    for (const entry of head.constants) {
      if (!base.constants.includes(entry)) problems.push(`${ALLOW_LIST}: a new constant, ${entry}`);
    }
  }
  if (lists.debt.base !== undefined) {
    const base = readDebt(lists.debt.base);
    for (const [name, value] of Object.entries(readDebt(lists.debt.head))) {
      if (base[name] === undefined) problems.push(`${DEBT}: a new debt, ${name} (${value})`);
      else if (base[name] !== value)
        problems.push(`${DEBT}: ${name} moved from ${base[name]} to ${value}, still off the scale`);
    }
  }
  return problems;
};

/** A file's text at a commit, or `undefined` when the commit has no such file. */
const atCommit = (commit: string, path: string): string | undefined => {
  const shown = Bun.spawnSync(['git', 'show', `${commit}:${path}`], { stderr: 'pipe' });
  if (shown.exitCode === 0) return shown.stdout.toString();
  const reason = shown.stderr.toString();
  if (/does not exist|exists on disk, but not in/.test(reason)) return undefined;
  throw new Error(`git show ${commit}:${path} failed: ${reason}`);
};

const main = async (base: string | undefined): Promise<number> => {
  if (base === undefined || base === '') {
    process.stderr.write('usage: bun run scale:ratchet <base commit>\n');
    return 2;
  }
  const lists: Lists = {
    allowList: { base: atCommit(base, ALLOW_LIST), head: await Bun.file(ALLOW_LIST).text() },
    debt: { base: atCommit(base, DEBT), head: await Bun.file(DEBT).text() },
  };
  const problems = grown(lists);
  if (problems.length > 0) {
    process.stderr.write(
      `The scale's lists only shrink (D-387). Against ${base} they grew:\n${problems.map((line) => `  - ${line}`).join('\n')}\nUse a value on the scale instead; a list never takes a new entry or a higher count.\n`,
    );
    return 1;
  }
  const introduced = [lists.allowList, lists.debt].some((list) => list.base === undefined);
  process.stdout.write(
    introduced
      ? `scale: ${base} has no list yet; this change introduces them\n`
      : `scale: the lists held or shrank against ${base}\n`,
  );
  return 0;
};

if (import.meta.main) process.exit(await main(process.argv[2]));
