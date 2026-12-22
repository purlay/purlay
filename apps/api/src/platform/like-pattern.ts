/** `%`, `_` and `\` are what a person typed, not a pattern: escaped for `ILIKE`'s default escape. */
export const literalPattern = (words: string): string =>
  `%${words.replace(/[\\%_]/g, (character) => `\\${character}`)}%`;

/**
 * Three letters or digits in a row that are ASCII once folded (`purlay_fold`: the case dropped, I ı İ i one letter). The
 * `C` locale, which the compose file pins, takes every other letter for a gap between words, so `привет` and `会議室` give the
 * index nothing there, as `!!!` does in any locale.
 */
const THREE_IN_A_ROW = /[a-z0-9ıİ]{3}/i;

/**
 * Whether the trigram index has something to look for in the pattern of `words`, whatever the server's locale. Never true where it has not
 * (`like-pattern.integration.test.ts` asks PostgreSQL); false also where it has only a letter at a word's edge, as in `gör` under
 * `C`, which a large part of all messages hold.
 */
export const givesTheIndexTrigrams = (words: string): boolean => THREE_IN_A_ROW.test(words);
