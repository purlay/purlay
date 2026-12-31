/**
 * The Turkish wording rule for the product's name (`GLOSSARY.md`): it takes front-vowel endings.
 *
 * Here and not beside the catalogues' other wording rules (`apps/web/src/i18n/i18n.test.ts`): it reads the server's
 * letters too, and a client test never reads the API, so CI would not run it for a change to a letter.
 */
import { describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const ROOT = join(import.meta.dir, '..');
const WORDED = ['apps/web/src/i18n/catalogue', 'apps/api/src', 'packages'];
/** The first vowel after the apostrophe is a back one: Purlay’ı, Purlay’da, Purlay’nın. */
const BACK_ENDING = /Purlay[’'][bcçdfgğhjklmnprsştvyz]*[aıouâû]/u;

const sources = WORDED.flatMap((root) =>
  Array.from(
    new Bun.Glob('**/*.ts').scanSync({ cwd: join(ROOT, root) }),
    (file) => `${root}/${file}`,
  ),
).filter((path) => !path.includes('node_modules/') && !path.endsWith('.test.ts'));

describe('the product’s name in Turkish', () => {
  test('the catalogues and the letters are among the files read', () => {
    expect(sources).toContain('apps/web/src/i18n/catalogue/tr.ts');
    expect(sources).toContain('apps/api/src/modules/auth/sign-in-letters.ts');
  });

  test('takes no back-vowel ending', () => {
    const wrong = sources.flatMap((path) =>
      readFileSync(join(ROOT, path), 'utf8')
        .split('\n')
        .flatMap((line, index) => (BACK_ENDING.test(line) ? [`${path}:${String(index + 1)}`] : [])),
    );
    expect(wrong).toEqual([]);
  });
});
