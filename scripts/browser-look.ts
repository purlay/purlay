/**
 * Which browser tests look at the screen, read from their source (D-495). Such a test runs in every theme and width, and
 * its tag says so (`apps/web/browser-projects.ts`); this is what the tag is held to.
 *
 * A test looks when its body, a hook or option of the blocks around it, or a helper any of them names, takes a screenshot
 * against a baseline, asks axe, reads a computed style or sets a colour scheme. Helpers are followed by name through the
 * files of the suite. Any computed style counts, a colour or not: telling them apart by the property would miss one read
 * through a variable. A picture kept only for a person (`page.screenshot`) asserts nothing and does not count.
 */
import ts from 'typescript';

/** What makes a test one that looks, by the name its source calls it by. */
const LOOKS: Readonly<Record<string, string>> = {
  toHaveScreenshot: 'a screenshot',
  expectNoAxe: 'axe',
  AxeBuilder: 'axe',
  getComputedStyle: 'a computed style',
  toHaveCSS: 'a computed style',
};
const SCHEME = 'colorScheme';

export interface BrowserTest {
  readonly file: string;
  /** Counted from 1, as Playwright counts it. */
  readonly line: number;
  /** The title as it is written: a template of a loop is one test here. */
  readonly title: string;
  /** Why the test looks at the screen; empty for one that does not. */
  readonly looks: readonly string[];
  /** The one project a skip leaves it in, by a comparison with that project's name. */
  readonly onlyIn: readonly string[];
}

interface Module {
  readonly source: ts.SourceFile;
  /** The functions of the file by name, at any depth. */
  readonly functions: ReadonlyMap<string, readonly ts.Node[]>;
  /** What the file takes from another of the suite: the name here, the file and the name there. */
  readonly imports: ReadonlyMap<string, { readonly file: string; readonly name: string }>;
}

const every = (node: ts.Node, visit: (node: ts.Node) => void): void => {
  visit(node);
  ts.forEachChild(node, (child) => {
    every(child, visit);
  });
};

const isFunction = (node: ts.Node | undefined): boolean =>
  node !== undefined && (ts.isArrowFunction(node) || ts.isFunctionExpression(node));

const moduleOf = (file: string, text: string): Module => {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const functions = new Map<string, ts.Node[]>();
  const imports = new Map<string, { file: string; name: string }>();
  const add = (name: string, node: ts.Node): void => {
    functions.set(name, [...(functions.get(name) ?? []), node]);
  };
  every(source, (node) => {
    if (ts.isFunctionDeclaration(node) && node.name !== undefined) add(node.name.text, node);
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined &&
      isFunction(node.initializer)
    ) {
      add(node.name.text, node.initializer);
    }
    if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
    const from = /^\.\/(.+)$/.exec(node.moduleSpecifier.text)?.[1];
    const named = node.importClause?.namedBindings;
    if (from === undefined || named === undefined || !ts.isNamedImports(named)) return;
    for (const element of named.elements) {
      imports.set(element.name.text, {
        file: `${from}.ts`,
        name: (element.propertyName ?? element.name).text,
      });
    }
  });
  return { source, functions, imports };
};

/** The name a call is made by, when it is one of Playwright's `test`: `test`, `test.skip`, `test.beforeEach`. */
const calledTest = (node: ts.Node): string | undefined => {
  if (!ts.isCallExpression(node)) return undefined;
  const name = node.expression.getText();
  return /^test(\.\w+)*$/.test(name) ? name : undefined;
};

const AROUND = new Set(['test.beforeAll', 'test.beforeEach', 'test.afterEach', 'test.use']);
const ONLY_IN = /project\.name\s*!==\s*'([^']+)'/;

const onlyInOf = (node: ts.Node): string[] => {
  const found: string[] = [];
  every(node, (inner) => {
    if (calledTest(inner) !== 'test.skip' || !ts.isCallExpression(inner)) return;
    const project = ONLY_IN.exec(inner.arguments[0]?.getText() ?? '')?.[1];
    if (project !== undefined) found.push(project);
  });
  return found;
};

/** Every test of the suite, from the text of each of its files by name; the tests are those of the `.e2e.ts` files. */
export const browserTests = (files: ReadonlyMap<string, string>): BrowserTest[] => {
  const modules = new Map([...files].map(([file, text]) => [file, moduleOf(file, text)]));

  /** Adds to `looks` why `node` looks, following each helper it names once. */
  const follow = (file: string, node: ts.Node, looks: Set<string>, seen: Set<ts.Node>): void => {
    const module = modules.get(file);
    if (module === undefined || seen.has(node)) return;
    seen.add(node);
    every(node, (inner) => {
      if (ts.isPropertyAssignment(inner) && inner.name.getText() === SCHEME) {
        looks.add('a colour scheme');
      }
      if (!ts.isIdentifier(inner)) return;
      const look = Object.hasOwn(LOOKS, inner.text) ? LOOKS[inner.text] : undefined;
      if (look !== undefined) looks.add(look);
      if (inner.text === 'test') return;
      const imported = module.imports.get(inner.text);
      const home = imported?.file ?? file;
      const helpers = modules.get(home)?.functions.get(imported?.name ?? inner.text) ?? [];
      for (const helper of helpers) follow(home, helper, looks, seen);
    });
  };

  return [...modules]
    .filter(([file]) => file.endsWith('.e2e.ts'))
    .flatMap(([file, { source }]) => {
      const tests: BrowserTest[] = [];
      const walk = (node: ts.Node, around: readonly ts.Node[]): void => {
        const within =
          ts.isBlock(node) || ts.isSourceFile(node)
            ? [
                ...around,
                ...node.statements.filter(
                  (statement) =>
                    ts.isExpressionStatement(statement) &&
                    [...AROUND, 'test.skip'].includes(calledTest(statement.expression) ?? ''),
                ),
              ]
            : around;
        const body = ts.isCallExpression(node) ? node.arguments.at(-1) : undefined;
        if (
          !ts.isCallExpression(node) ||
          calledTest(node) !== 'test' ||
          !isFunction(body) ||
          body === undefined
        ) {
          ts.forEachChild(node, (child) => {
            walk(child, within);
          });
          return;
        }
        const [title] = node.arguments;
        if (title === undefined) return;
        const looks = new Set<string>();
        const seen = new Set<ts.Node>();
        for (const part of [...within, body]) follow(file, part, looks, seen);
        tests.push({
          file,
          line: source.getLineAndCharacterOfPosition(node.getStart()).line + 1,
          title: title.getText().slice(1, -1),
          looks: [...looks].sort(),
          onlyIn: [...within, body].flatMap(onlyInOf),
        });
      };
      walk(source, []);
      return tests;
    });
};

/**
 * What is wrong with how the tests are tagged, a line each: one that looks and does not say so, one that says so and does
 * not look, and one that a skip leaves in a project which does not take it, so that it would run nowhere.
 */
export const wronglyTagged = (
  tests: readonly BrowserTest[],
  look: { readonly tag: string; readonly in: RegExp },
  takesEverything: readonly string[],
): string[] =>
  tests.flatMap(({ file, line, title, looks, onlyIn }) => {
    const at = `${file}:${String(line)} “${title}”`;
    const tagged = look.in.test(title);
    if (!tagged && looks.length > 0) {
      return [`${at} looks at the screen (${looks.join(', ')}): end its title with ${look.tag}`];
    }
    if (tagged && looks.length === 0) {
      return [`${at} has ${look.tag} and nothing in it looks at the screen: take the tag off`];
    }
    return tagged
      ? []
      : onlyIn
          .filter((project) => !takesEverything.includes(project))
          .map(
            (project) =>
              `${at} runs in ${project} alone, which takes only ${look.tag}, so it runs nowhere: name ${takesEverything.join(' or ')}`,
          );
  });
