/**
 * The escape-hatch rules, run in this process, branch by branch (#136).
 *
 * `verify:enforcement` proves each rule refuses a real file — in a linter it
 * starts, which coverage cannot see into. This runs the same rules here, through
 * the same configuration, on every branch they have, refusing and accepting.
 *
 * The text is linted as `eslint.config.mjs`: that path takes the repository's
 * configuration without the type-aware parser, which needs a file a TypeScript
 * project knows. These rules read comments only, so nothing about them changes.
 */
import { describe, expect, test } from 'bun:test';
import { ESLint } from 'eslint';
import { readFileSync } from 'node:fs';
import tseslint from 'typescript-eslint';
import { silencers } from './lint-silencers';

const eslint = new ESLint();
// The configuration and its plugins are loaded here, not inside the first test's limit: seconds on a slow runner (#2119).
await eslint.calculateConfigForFile('eslint.config.mjs');

/** The rules that fired, and whether a disable went unused. */
const verdict = async (code: string): Promise<string[]> => {
  const [result] = await eslint.lintText(code, { filePath: 'eslint.config.mjs' });
  return (result?.messages ?? []).map(
    (message) =>
      message.ruleId ??
      (message.message.startsWith('Unused eslint-disable directive') ? 'unused' : 'other'),
  );
};

describe('a disable must account for itself', () => {
  test('one that names its rule, explains itself and links an issue is accepted', async () => {
    expect(
      await verdict(
        "// eslint-disable-next-line no-console -- printing is this line's job (#136)\nconsole.log(1);\n",
      ),
    ).toEqual([]);
  });

  test('one with no issue link is refused', async () => {
    expect(
      await verdict(
        '// eslint-disable-next-line no-console -- printing is fine\nconsole.log(1);\n',
      ),
    ).toContain('purlay/accountable-disable');
  });

  test('one with no explanation at all is refused', async () => {
    expect(await verdict('// eslint-disable-next-line no-console\nconsole.log(1);\n')).toContain(
      'purlay/accountable-disable',
    );
  });

  test('one that names no rule is refused', async () => {
    expect(await verdict('// eslint-disable-next-line\nconsole.log(1);\n')).toContain(
      'purlay/accountable-disable',
    );
  });

  test('one for a whole file or block is refused, explained or not', async () => {
    expect(
      await verdict('/* eslint-disable no-console -- all of it (#136) */\nconsole.log(1);\n'),
    ).toContain('purlay/accountable-disable');
  });

  test('one for the size ceiling is refused, explained and linked or not (D-475)', async () => {
    const [result] = await eslint.lintText(
      '// eslint-disable-next-line purlay/size-ceiling -- it is long for a reason (#136)\nexport const a = 1;\n',
      { filePath: 'eslint.config.mjs' },
    );
    expect(result?.messages.map((message) => message.message).join()).toContain(
      'A size ceiling has no exception',
    );
  });

  test('one for a test that waits on the clock is refused too (D-498)', async () => {
    const [result] = await eslint.lintText(
      '// eslint-disable-next-line purlay/clock-wait -- the event cannot be seen (#136)\nexport const a = 1;\n',
      { filePath: 'eslint.config.mjs' },
    );
    expect(result?.messages.map((message) => message.message).join()).toContain(
      'A test that waits on the clock has no exception',
    );
  });

  test.each(['api-roles', 'api-doors', 'api-contracts'])(
    'one for a count of the API’s places is refused too: %s (D-538)',
    async (rule) => {
      const [result] = await eslint.lintText(
        `// eslint-disable-next-line purlay/${rule} -- it has to be here (#136)\nexport const a = 1;\n`,
        { filePath: 'eslint.config.mjs' },
      );
      expect(result?.messages.map((message) => message.message).join()).toContain(
        'What the API does out of its place has no exception',
      );
    },
  );

  test('one that suppresses nothing fails', async () => {
    expect(
      await verdict(
        '// eslint-disable-next-line no-console -- nothing here prints (#136)\nexport const a = 1;\n',
      ),
    ).toContain('unused');
  });
});

describe('debt has an owner', () => {
  test('a TODO with an issue is accepted', async () => {
    expect(await verdict('// TODO(#136) make this faster\nexport const a = 1;\n')).toEqual([]);
  });

  for (const marker of ['TODO', 'FIXME', 'XXX', 'HACK']) {
    test(`a ${marker} without one is refused`, async () => {
      expect(await verdict(`// ${marker} make this faster\nexport const a = 1;\n`)).toContain(
        'purlay/owned-debt',
      );
    });
  }
});

describe('an expected type error in source has an owner', () => {
  test('one that links an issue is accepted', async () => {
    expect(
      await verdict(
        '// @ts-expect-error the library types this wrong (#136)\nexport const a = 1;\n',
      ),
    ).toEqual([]);
  });

  test('one that does not is refused', async () => {
    expect(
      await verdict('// @ts-expect-error the library types this wrong\nexport const a = 1;\n'),
    ).toContain('purlay/owned-expected-error');
  });
});

/**
 * Test-only code stays out of what ships (#245). Linted as a real production
 * file so the path-scoped configuration and the TypeScript parser both apply;
 * the text replaces what is on disk. The rule reads the import as it is written,
 * so the rules that need types are off: they load the API's whole project, seven
 * seconds on a CI runner and thirty-five on a slow one (#2119).
 */
describe('production code does not import test-only code', () => {
  const syntaxOnly = new ESLint({ overrideConfig: [tseslint.configs.disableTypeChecked] });
  const refused = async (code: string, filePath: string): Promise<boolean> => {
    const [result] = await syntaxOnly.lintText(code, { filePath });
    return (result?.messages ?? []).some((m) => m.ruleId === 'purlay/no-test-code-import');
  };
  const PRODUCTION = 'apps/api/src/ingress/http/validate.ts';

  test('a static import, a re-export and a dynamic import are each refused', async () => {
    expect(await refused("import { a } from '../../testing/doubles';\nvoid a;\n", PRODUCTION)).toBe(
      true,
    );
    expect(await refused("export { a } from './x.testing';\n", PRODUCTION)).toBe(true);
    expect(await refused("export * from '../../testing/users';\n", PRODUCTION)).toBe(true);
    expect(await refused("await import('../../testing/users');\n", PRODUCTION)).toBe(true);
  });

  test('a test, a testing file with its extension and a testing.tsx are test-only too', async () => {
    for (const path of [
      './x.test',
      './x.test.tsx',
      './testing.tsx',
      './x.testing.tsx',
      './testing',
    ])
      expect({ path, refused: await refused(`import '${path}';\n`, PRODUCTION) }).toEqual({
        path,
        refused: true,
      });
  });

  test('a path that merely holds the word, an export with no source and a computed import are not', async () => {
    expect(await refused("import { a } from './attesting';\nvoid a;\n", PRODUCTION)).toBe(false);
    expect(await refused("import './latest';\nimport './x.tests';\n", PRODUCTION)).toBe(false);
    expect(await refused('export const a = 1;\n', PRODUCTION)).toBe(false);
    expect(await refused('await import(String(1));\n', PRODUCTION)).toBe(false);
  });

  test('a test and the testing directory itself may', async () => {
    const code = "import { a } from '../../testing/doubles';\nvoid a;\n";
    expect(await refused(code, 'apps/api/src/ingress/http/app.test.ts')).toBe(false);
    expect(await refused(code, 'apps/api/src/testing/doubles.ts')).toBe(false);
  });

  // The size ceilings do not hold test-only code, so a screen may not be put there. (D-475)
  test('the client’s code neither, but for its own tests and test-only files', async () => {
    const held = async (path: string): Promise<boolean> => {
      const config = (await eslint.calculateConfigForFile(path)) as {
        rules: Record<string, unknown>;
      };
      return config.rules['purlay/no-test-code-import'] !== undefined;
    };
    expect(await held('apps/web/src/main.tsx')).toBe(true);
    expect(await held('apps/web/src/features/projects/item-panel.tsx')).toBe(true);
    expect(await held('apps/web/src/features/projects/item-panel.test.tsx')).toBe(false);
    expect(await held('apps/web/src/features/setup/testing.tsx')).toBe(false);
    expect(await held('apps/web/src/testing/render.tsx')).toBe(false);
  });
});

/**
 * A disable that names no rule, one that names the judge of disables, and a comment that configures a rule silence the very
 * rules that would refuse them, so the source is read as text instead of linted. (D-475)
 */
describe('no comment turns the rules off from inside', () => {
  // Written in pieces, so that this file has none of its own.
  const block = (body: string): string => `/*${body}*/`;
  const line = (body: string): string => `//${body}`;

  for (const [what, comment] of [
    ['a disable of every rule for the file', block(' eslint-disable ')],
    ['one with nothing between its words and its end', block('eslint-disable')],
    ['one that gives a reason and no rule', block(' eslint-disable -- all of it (#136) ')],
    ['one for its line', `const a = 1; ${line(' eslint-disable-line')}`],
    ['one for its line, with a reason', line('eslint-disable-line -- quiet (#136)')],
    ['one for the next line', line(' eslint-disable-next-line')],
    ['a block for the next line', block(' eslint-disable-next-line\n ')],
    ['one for the judge of disables', line(' eslint-disable-line a, purlay/accountable-disable')],
    ['its names on lines of their own', block(' eslint-disable\n  a,\n  purlay/size-ceiling\n')],
    ['one for a test that waits', block(' eslint-disable purlay/clock-wait ')],
    ['one for a door', block(' eslint-disable purlay/api-doors ')],
    ['a rule configured', block(' eslint purlay/size-ceiling: "off" ')],
    ['a rule configured on the next line', block('\n  eslint a: 0 ')],
    [
      'one after a quoted directive',
      `'${line(' eslint-disable-line a')}'; ${block(' eslint-disable ')}`,
    ],
  ] as const) {
    test(`${what} is seen`, () => {
      expect(silencers(`const b = 2;\n${comment}\n`)).toEqual([2]);
    });
  }

  test('a disable that names other rules is left to the linter, and prose is not a directive', () => {
    for (const comment of [
      line(' eslint-disable-next-line no-console -- its job (#136)'),
      block(' eslint-disable\n  no-console,\n  no-alert\n'),
      line(' eslint-disabled long ago'),
      block('* eslint-disable is explained here '),
    ])
      expect(silencers(`${comment}\n`)).toEqual([]);
  });

  test('no file here has one', () => {
    const files = ['*.{js,mjs,cjs}', '{apps,packages,scripts}/**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}']
      .flatMap((pattern) => [...new Bun.Glob(pattern).scanSync('.')])
      .filter(
        (path) =>
          !/(?:^|\/)(?:node_modules|dist)\//.test(path) &&
          path !== 'scripts/escape-hatches.test.ts',
      );
    expect(files).toContain('eslint.config.mjs');
    expect(files.length).toBeGreaterThan(1000);
    expect(
      files.flatMap((path) =>
        silencers(readFileSync(path, 'utf8')).map((at) => `${path}:${String(at)}`),
      ),
    ).toEqual([]);
  });
});
