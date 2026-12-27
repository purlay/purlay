import type { Rule } from 'eslint';

/** The one file that names the table to read it. */
export const SOURCE: string;
/** The files that may delete an item's row, each with why. */
export const DELETES_FOR_GOOD: Readonly<Record<string, string>>;
/** The rule, for files given by their path from the repository's root. */
export function liveItemsRule(pathOf: (filename: string) => string): Rule.RuleModule;
