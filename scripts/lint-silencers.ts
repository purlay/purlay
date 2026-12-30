/**
 * The comments that would turn the linter's own judges off (D-48, D-475, D-498, D-538). `purlay/accountable-disable` refuses a disable
 * that names no rule, but such a disable, on its line or for the whole file, silences it too; so does one that names it,
 * and a comment that configures a rule (`eslint <rule>: off`). ESLint cannot report what they hide, so the source is read
 * as text. A disable that names other rules leaves the judge awake, and is its business.
 *
 * What follows the directive is looked at and not consumed, so a directive quoted in a string cannot hide a real one.
 */
const DIRECTIVE =
  /\/\*\s*(eslint(?:-disable(?:-next-line|-line)?)?)(?=\s|\*\/)(?=([\s\S]*?)\*\/)|\/\/[^\S\n]*(eslint-disable(?:-next-line|-line)?)(?=\s|$)(?=([^\n]*))/gm;
const JUDGES =
  /purlay\/(?:accountable-disable|size-ceiling|clock-wait|api-(?:roles|doors|contracts))/;
/** Where ESLint ends the rules and begins the reason. */
const REASON = /\s-{2,}\s/;

/** The lines of a source text that begin such a comment, numbered from 1. */
export const silencers = (source: string): number[] =>
  [...source.matchAll(DIRECTIVE)].flatMap((found) => {
    const [, block, blockBody, line, lineBody] = found;
    const [rules = ''] = (blockBody ?? lineBody ?? '').split(REASON);
    const accounts = (block ?? line) !== 'eslint' && rules.trim() !== '' && !JUDGES.test(rules);
    return accounts ? [] : [source.slice(0, found.index).split('\n').length];
  });
