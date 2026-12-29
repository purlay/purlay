/**
 * No file of the API's projects module imports itself by way of others: seven did, and each of them could then only be read,
 * tested or changed with the other six. Read with the parser the web's fence reads imports with (`web-imports.ts`). Types are
 * erased and a lazy `import()` loads later, so neither closes a circle.
 */
import { describe, expect, test } from 'bun:test';
import { join } from 'node:path';
import { staticClosure, webImports, type WebImport } from './web-imports';

const PROJECTS = join(import.meta.dirname, '..', 'apps', 'api', 'src', 'features', 'projects');

/** The files that import themselves through what they import, in the order of their names. */
const inCycles = (imports: readonly WebImport[]): string[] =>
  [...new Set(imports.map(({ from }) => from))]
    .filter((file) => {
      const direct = imports.filter(
        ({ from, lazy, typeOnly }) => from === file && !lazy && !typeOnly,
      );
      return staticClosure(
        imports,
        direct.map(({ to }) => to),
      ).has(file);
    })
    .sort();

const anImport = (from: string, to: string, over: Partial<WebImport> = {}): WebImport => ({
  from,
  to,
  lazy: false,
  typeOnly: false,
  ...over,
});

describe('import cycles of the API’s projects module', () => {
  test('are found through any number of files, and not through a type or a lazy import', () => {
    expect(
      inCycles([
        anImport('a.ts', 'b.ts'),
        anImport('b.ts', 'c.ts'),
        anImport('c.ts', 'a.ts'),
        anImport('entry.ts', 'a.ts'),
        anImport('d.ts', 'e.ts'),
        anImport('e.ts', 'd.ts', { typeOnly: true }),
        anImport('f.ts', 'g.ts'),
        anImport('g.ts', 'f.ts', { lazy: true }),
      ]),
    ).toEqual(['a.ts', 'b.ts', 'c.ts']);
  });

  test('are none', () => {
    const imports = webImports(PROJECTS);
    expect(imports.length).toBeGreaterThan(100);
    expect(inCycles(imports)).toEqual([]);
  });
});
