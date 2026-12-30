/** The core modules of the API import only what is below them (`core-module-order.ts`), but for a list that only shrinks. */
import { describe, expect, test } from 'bun:test';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { CORE_MODULE_ORDER, orderProblems, REVERSE_IMPORTS } from './core-module-order';
import { webImports, type WebImport } from './web-imports';

const MODULES = join(import.meta.dirname, '..', 'apps', 'api', 'src', 'modules');

const anImport = (from: string, to: string, over: Partial<WebImport> = {}): WebImport => ({
  from,
  to,
  lazy: false,
  typeOnly: false,
  ...over,
});

describe('the order of the core modules', () => {
  const order = ['low', 'high'];

  test('lets a module import its own files and those below it, and a test any', () => {
    const imports = [
      anImport('low/a.ts', 'low/b.ts'),
      anImport('high/a.ts', 'low/a.ts'),
      anImport('low/a.test.ts', 'high/a.ts'),
      anImport('low/a.testing.ts', 'high/a.ts'),
    ];
    expect(orderProblems(imports, order, [])).toEqual([]);
  });

  test('refuses an import from below, of a type and a lazy one too, unless it is listed', () => {
    const imports = [
      anImport('low/a.ts', 'high/a.ts', { typeOnly: true }),
      anImport('low/b.ts', 'high/a.ts', { lazy: true }),
      anImport('low/c.ts', 'high/a.ts'),
    ];
    expect(orderProblems(imports, order, ['low/c.ts -> high/a.ts'])).toEqual([
      'low/a.ts -> high/a.ts: low is below high and may not import it',
      'low/b.ts -> high/a.ts: low is below high and may not import it',
    ]);
  });

  test('refuses a listed import that is gone, and a module without a place', () => {
    expect(
      orderProblems([anImport('new/a.ts', 'low/a.ts')], order, ['low/a.ts -> high/a.ts']),
    ).toEqual([
      'new has no place in CORE_MODULE_ORDER',
      'low/a.ts -> high/a.ts is no longer an import; take it off REVERSE_IMPORTS',
    ]);
  });

  test('is kept by the modules there are, but for the listed imports', () => {
    const folders = readdirSync(MODULES, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(folders.sort()).toEqual([...CORE_MODULE_ORDER].sort());
    const imports = webImports(MODULES);
    expect(imports.length).toBeGreaterThan(300);
    expect(orderProblems(imports, CORE_MODULE_ORDER, REVERSE_IMPORTS)).toEqual([]);
  });
});
