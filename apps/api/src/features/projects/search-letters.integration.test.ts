/**
 * The page's folding of words (`searchFold`, `@purlay/types`) and the database's (`purlay_fold_bare`) are one rule written twice,
 * because one filters lists in the browser and the other is what indexes are built on. Here they are asked for the same letters:
 * a person who finds a name in a list by some letters finds the item of that name by them too.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { closeIntegrationDatabase, integrationDatabase } from '@purlay/db';
import { searchFold } from '@purlay/types';

afterAll(async () => {
  await closeIntegrationDatabase();
});

/** Blocks whose letters have long been settled: the two sides may know different versions of Unicode, and newer letters differ. */
const BLOCKS = [
  ['Latin', 0x20, 0x24f],
  ['Greek and Cyrillic', 0x370, 0x52f],
  ['Arabic', 0x620, 0x64a],
  ['Hindi', 0x904, 0x94d],
  ['Latin and Greek with several marks', 0x1e00, 0x1fff],
  ['Japanese', 0x3041, 0x30ff],
  ['Korean, some', 0xac00, 0xadff],
] as const;

describe('integration: the page and the database fold alike', () => {
  test.each(BLOCKS)(
    '%s: each letter, alone and in a word, folds to the same in both',
    async (_, from, to) => {
      const words = Array.from({ length: to - from + 1 }, (_each, index) => {
        const letter = String.fromCodePoint(from + index);
        return [letter, `a${letter}I`, `${letter}b`.normalize('NFD')];
      }).flat();
      const { folded } = await integrationDatabase()
        .selectNoFrom((eb) =>
          eb.fn<string>('purlay_fold_bare', [eb.val(words.join('\n'))]).as('folded'),
        )
        .executeTakeFirstOrThrow();
      expect(folded.split('\n')).toEqual(words.map(searchFold));
    },
  );
});
