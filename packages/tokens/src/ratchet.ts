/**
 * The scale's two lists only shrink (D-387).
 *
 * `scale.test.ts` and `tokens:check` hold each list to what the code has *now*; neither can see that a change raised
 * a count, or listed a new deviation, in the same breath as adding it. This compares the lists with the base branch's:
 * a use counted higher, a constant or an off-scale token not listed there, or a debt listed at another value, is
 * refused. Lowering, and removing, are what the lists are for.
 *
 * `ratchet-cli.ts` reads the lists from the base and from the tree: `bun run scale:ratchet origin/main`.
 */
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
