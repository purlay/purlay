/** Which `expect`s hand an element to a matcher that would print the whole page, told by the type of what they were given. */
import { describe, expect, test } from 'bun:test';
import { Linter } from 'eslint';
import { join, resolve } from 'node:path';
import ts from 'typescript';
import tseslint from 'typescript-eslint';
import { elementByValue } from './element-by-value.mjs';

const ROOT = resolve(import.meta.dir, '..');
const FILE = join(ROOT, 'given.ts');

const GIVEN = `
declare const expect: (given: unknown) => any;
declare const button: HTMLButtonElement;
declare const maybe: Element | null;
declare const list: HTMLElement[];
declare const pair: [string, Node];
declare const words: string[];
declare const deep: { a: { b: { c: Element } } };
`;

const options: ts.CompilerOptions = {
  lib: ['lib.es2022.d.ts', 'lib.dom.d.ts'],
  noEmit: true,
  strict: true,
  target: ts.ScriptTarget.ES2022,
  types: [],
};

const host = ts.createCompilerHost(options);
const onDisk: ts.CompilerHost['getSourceFile'] = host.getSourceFile.bind(host);
let before: ts.Program | undefined;

/** A program of one source that is on no disk; the library is read once and carried from one to the next. */
const programOf = (source: string): ts.Program => {
  host.getSourceFile = (name, ...rest): ts.SourceFile | undefined =>
    name === FILE
      ? ts.createSourceFile(name, source, ts.ScriptTarget.ES2022, true)
      : (before?.getSourceFile(name) ?? onDisk(name, ...rest));
  before = ts.createProgram([FILE], options, host);
  return before;
};

/** The matchers the rule refuses in a source, with types to go by or without. */
const refused = (line: string, typed = true): readonly string[] => {
  const source = GIVEN + line;
  const messages = new Linter({ cwd: ROOT }).verify(
    source,
    [
      {
        files: ['**/*.ts'],
        languageOptions: {
          parser: tseslint.parser,
          parserOptions: typed ? { programs: [programOf(source)] } : {},
        },
        plugins: { purlay: { rules: { 'element-by-value': elementByValue } } },
        rules: { 'purlay/element-by-value': 'error' },
      },
    ],
    { filename: FILE },
  );
  return messages.map(({ message }) => /when (\w+) fails/.exec(message)?.[1] ?? message);
};

// The library's types are read before the tests, so that they count against none of them.
programOf(GIVEN).getTypeChecker();

describe('an element compared by value', () => {
  test.each([
    ['itself', 'expect(button).toEqual(button);', 'toEqual'],
    ['one that may be missing', 'expect(maybe).toEqual(null);', 'toEqual'],
    ['after a not', 'expect(maybe).not.toEqual(null);', 'toEqual'],
    ['in a list', 'expect(list).toEqual([]);', 'toEqual'],
    ['in a tuple', "expect(pair).toStrictEqual(['a', button]);", 'toStrictEqual'],
    ['in an object', 'expect({ found: maybe }).toMatchObject({ found: null });', 'toMatchObject'],
    ['in a list in an object', 'expect({ rows: list }).toEqual({ rows: [] });', 'toEqual'],
  ])('is refused: %s', (_, line, matcher) => {
    expect(refused(line)).toEqual([matcher]);
  });

  test.each([
    ['words', "expect(words).toEqual(['a']);"],
    ['a number', 'expect(list.length).toEqual(0);'],
    ['an element’s words', "expect(list.map((each) => each.textContent)).toEqual(['a']);"],
    ['a matcher that names it in a few words', 'expect(maybe).toBeNull();'],
    ['a length', 'expect(list).toHaveLength(0);'],
    ['more than two levels down', 'expect(deep).toEqual({});'],
    ['what is no expect', 'const own = { toEqual: (_: Element) => 1 }; own.toEqual(button);'],
    ['an expect given nothing', '(expect as any)().toEqual(1);'],
  ])('is not seen in %s', (_, line) => {
    expect(refused(line)).toEqual([]);
  });

  test('is not looked for in a file without types', () => {
    expect(refused('expect(button).toEqual(button);', false)).toEqual([]);
  });
});
