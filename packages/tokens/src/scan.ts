/**
 * What the application's source writes as a class, a style and a visual number, and where the scanner cannot tell
 * (D-399).
 *
 * A class is a string in a place that is *for* classes: a JSX `className` (or any attribute named `…ClassName` or
 * `…Classes`), an argument of `cn`/`clsx`/`cva`/`tv`, a constant named `…Classes`. A name in such a place is followed to
 * what it holds: a constant or a table in the file, a name destructured from one, an export of another file, a local
 * function's returns, a parameter's default and the arguments its calls pass, a component prop's value at every
 * `<Component prop=…>`. What cannot be followed (a value made at runtime, a string cut up by hand, a name from a
 * package) is a `notUnderstood` site: the scanner says it could not read it instead of passing it.
 *
 * The same for a `style`: an object's values are read (a literal is lint's), a branch is followed, a name is followed;
 * a number written into a visual value, or a style the scanner cannot follow, is not understood.
 *
 * A module's numeric constant is visual when its value reaches something drawn (a style, an SVG attribute, a motion's
 * duration, a length in a template) in its own file or in a file that imports it, or when its name says it is a length
 * (`…_PX`, `…GAP…`, `…HEIGHT…`, as lint reads it). Those are what the provenance gate judges; the rest are counted.
 */
import ts from 'typescript';

export interface Source {
  /** Relative to the application's source root: `features/x/y.tsx`. */
  readonly file: string;
  readonly text: string;
}

export interface ScannedClass {
  readonly file: string;
  readonly line: number;
  readonly candidate: string;
  /** The top-level declaration that writes it: the stable half of a finding's content key. */
  readonly symbol: string;
  /** A class list assembled with `${}`: nothing can judge what it spells. */
  readonly dynamic?: true;
}

export interface NotUnderstood {
  readonly file: string;
  readonly line: number;
  readonly symbol: string;
  readonly kind: 'class' | 'style';
  /** `class look in Screen`: what was not read, by content, so a move or a rename of the file keeps it. */
  readonly key: string;
}

export interface VisualConstant {
  readonly file: string;
  readonly line: number;
  readonly name: string;
  /** `NAME = 1_200`: the constant by content. */
  readonly key: string;
  /** What it reaches: an attribute, `duration`, `style`, `unit`, or `name` when only its name says it is visual. */
  readonly sink: string;
}

/** A number written into something drawn: `x={x + 8}`, `duration: 300`. */
export interface RawNumber {
  readonly file: string;
  readonly line: number;
  /** `raw-value x={x + 8} in Chart`. */
  readonly key: string;
}

export interface Scan {
  readonly classes: readonly ScannedClass[];
  readonly notUnderstood: readonly NotUnderstood[];
  readonly constants: readonly VisualConstant[];
  readonly rawNumbers: readonly RawNumber[];
  readonly scanned: {
    readonly classPositions: number;
    readonly styles: number;
    readonly constants: number;
  };
}

const CLASS_HELPERS = new Set(['cn', 'clsx', 'cva', 'tv']);
const CLASS_LIST_METHODS = new Set(['add', 'remove', 'toggle', 'replace']);
/** Names whose value is a class list: an attribute, a prop, a constant. */
const CLASS_NAME = /^(?:className|classes|[a-zA-Z]+ClassName|[a-zA-Z]+Classes)$/;
/** A constant named for a class list (`iconClasses`): read whole, a typo in it found like any other. */
const CLASS_LIST = /(?:Classes|ClassNames)$/;
const STYLE_NAME = /^(?:style|[a-zA-Z]+Style)$/;
/** Style properties whose number is a place in a grid or an order, not a length, a colour or a time. */
const PLACEMENT =
  /^(?:gridColumn|gridRow|gridColumnStart|gridColumnEnd|gridRowStart|gridRowEnd|order|flexGrow|flexShrink)$/;
/** Numbers that scale nothing: none, one, a half, a whole and a percentage's hundred. */
const NEUTRAL = new Set([0, 1, 2, 0.5, 100]);
/**
 * A constant whose name says it is a length: lint's own rule (`purlay/no-raw-visual-value`'s `LENGTH_NAME`), so the two
 * judge one set and one exception serves both. A time is judged by where it goes, not by `…_MS`: most are timers.
 */
const LENGTH_NAME = /(?:_PX$|GAP|HEIGHT)/;
/** JSX attributes that draw with a number. */
const DRAWN_ATTRIBUTES = new Set([
  'style',
  'width',
  'height',
  'size',
  'strokeWidth',
  'strokeDasharray',
  'strokeDashoffset',
  'r',
  'rx',
  'ry',
  'cx',
  'cy',
  'x',
  'y',
  'x1',
  'x2',
  'y1',
  'y2',
  'dx',
  'dy',
  'd',
  'points',
  'viewBox',
  'transform',
  'offset',
  'fontSize',
  'opacity',
  'fillOpacity',
  'strokeOpacity',
]);
/**
 * Attributes whose number counts or orders rather than draws: anything else with a number in it is a drawn value
 * (`markerWidth={13}`), so a new SVG attribute is judged without being listed.
 */
const COUNTING_ATTRIBUTE =
  /^(?:tabIndex|rows|cols|maxLength|minLength|min|max|step|colSpan|rowSpan|span|start|value|level|key|index|count|total|page|limit|aria-.*|data-.*)$/;
const MOTION_KEYS = new Set(['duration', 'delay', 'easing', 'ease']);
const COMPARISONS = new Set<ts.SyntaxKind>([
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.EqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsToken,
]);
/** A comparison, or a condition's test: it yields a yes or a no, which draws nothing. */
const decides = (parent: ts.Node, child: ts.Node): boolean =>
  (ts.isBinaryExpression(parent) && COMPARISONS.has(parent.operatorToken.kind)) ||
  (ts.isConditionalExpression(parent) && parent.condition === child) ||
  ((ts.isIfStatement(parent) || ts.isWhileStatement(parent)) && parent.expression === child);
const UNIT_AFTER = /^(?:px|ms|s|deg|em|rem|%)(?![\w-])/;

const oneLine = (text: string): string => text.replace(/\s+/g, ' ').trim();

interface FileInfo {
  readonly file: string;
  readonly tree: ts.SourceFile;
  /** Every declaration of a name in the file, any scope: variables, bindings, functions, parameters. */
  readonly declared: ReadonlyMap<string, readonly ts.Node[]>;
  /** `local name → (file, exported name)`, for imports this scanner can resolve; a package's are absent. */
  readonly imports: ReadonlyMap<
    string,
    { readonly file: string | undefined; readonly name: string }
  >;
  /** Exported top-level names → their declaration. */
  readonly exported: ReadonlyMap<string, ts.Node>;
}

const isFunctionLike = (node: ts.Node): node is ts.SignatureDeclaration & { body?: ts.Node } =>
  ts.isArrowFunction(node) ||
  ts.isFunctionExpression(node) ||
  ts.isFunctionDeclaration(node) ||
  ts.isMethodDeclaration(node);

const hasExport = (node: ts.Node): boolean =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node) ?? []).some((one) => one.kind === ts.SyntaxKind.ExportKeyword);

/** The file an import specifier names, when it is the application's own. */
const resolveSpecifier = (
  from: string,
  specifier: string,
  files: ReadonlySet<string>,
): string | undefined => {
  let base: string;
  if (specifier.startsWith('@/')) base = specifier.slice(2);
  else if (specifier.startsWith('.')) {
    const parts = from.split('/').slice(0, -1);
    for (const part of specifier.split('/')) {
      if (part === '.' || part === '') continue;
      if (part === '..') parts.pop();
      else parts.push(part);
    }
    base = parts.join('/');
  } else return undefined;
  for (const candidate of [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}/index.ts`,
    `${base}/index.tsx`,
  ])
    if (files.has(candidate)) return candidate;
  return undefined;
};

const readFile = (source: Source, files: ReadonlySet<string>): FileInfo => {
  const tree = ts.createSourceFile(
    source.file,
    source.text,
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TSX,
  );
  const declared = new Map<string, ts.Node[]>();
  const declare = (name: string, node: ts.Node): void => {
    declared.set(name, [...(declared.get(name) ?? []), node]);
  };
  const bind = (name: ts.BindingName, node: ts.Node): void => {
    if (ts.isIdentifier(name)) declare(name.text, node);
    else
      for (const element of name.elements)
        if (!ts.isOmittedExpression(element)) bind(element.name, element);
  };
  const imports = new Map<string, { file: string | undefined; name: string }>();
  const exported = new Map<string, ts.Node>();
  const visit = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node)) bind(node.name, node);
    else if (ts.isParameter(node)) bind(node.name, node);
    else if (ts.isFunctionDeclaration(node) && node.name !== undefined)
      declare(node.name.text, node);
    else if (
      ts.isImportDeclaration(node) &&
      ts.isStringLiteral(node.moduleSpecifier) &&
      node.importClause?.namedBindings !== undefined &&
      ts.isNamedImports(node.importClause.namedBindings)
    ) {
      const file = resolveSpecifier(source.file, node.moduleSpecifier.text, files);
      for (const element of node.importClause.namedBindings.elements)
        imports.set(element.name.text, {
          file,
          name: (element.propertyName ?? element.name).text,
        });
    }
    node.forEachChild(visit);
  };
  visit(tree);
  for (const statement of tree.statements) {
    if (!hasExport(statement)) continue;
    if (ts.isVariableStatement(statement))
      for (const declaration of statement.declarationList.declarations)
        if (ts.isIdentifier(declaration.name)) exported.set(declaration.name.text, declaration);
    if (ts.isFunctionDeclaration(statement) && statement.name !== undefined)
      exported.set(statement.name.text, statement);
  }
  return { file: source.file, tree, declared, imports, exported };
};

/** The top-level declaration a node is inside: `Row`, `default`, or `module`. */
const symbolOf = (node: ts.Node): string => {
  let top: ts.Node = node;
  while (!ts.isSourceFile(top) && !ts.isSourceFile(top.parent)) top = top.parent;
  if (ts.isVariableStatement(top)) {
    const [first] = top.declarationList.declarations;
    return first !== undefined && ts.isIdentifier(first.name) ? first.name.text : 'module';
  }
  if ((ts.isFunctionDeclaration(top) || ts.isClassDeclaration(top)) && top.name !== undefined)
    return top.name.text;
  if (ts.isExportAssignment(top)) return 'default';
  return 'module';
};

const lineOf = (info: FileInfo, node: ts.Node): number =>
  info.tree.getLineAndCharacterOfPosition(node.getStart(info.tree)).line + 1;

/** The scope a declaration is visible in: its function for a parameter, its block or file for anything else. */
const scopeOf = (declaration: ts.Node): ts.Node => {
  if (ts.isParameter(declaration) || isParameterBinding(declaration)) {
    let node: ts.Node = declaration;
    while (!isFunctionLike(node) && !ts.isSourceFile(node)) node = node.parent;
    return node;
  }
  if (ts.isFunctionDeclaration(declaration)) return declaration.parent;
  let node: ts.Node = declaration.parent;
  while (
    !ts.isBlock(node) &&
    !ts.isSourceFile(node) &&
    !isFunctionLike(node) &&
    !ts.isCaseClause(node)
  )
    node = node.parent;
  return node;
};

const isParameterBinding = (node: ts.Node): boolean => {
  let at: ts.Node = node;
  while (ts.isBindingElement(at)) at = at.parent.parent;
  return at !== node && ts.isParameter(at);
};

/** The declaration a name at a place refers to: the nearest enclosing one of that name. */
const declarationAt = (info: FileInfo, use: ts.Identifier): ts.Node | undefined => {
  let best: ts.Node | undefined;
  let span = Number.POSITIVE_INFINITY;
  for (const declaration of info.declared.get(use.text) ?? []) {
    const scope = scopeOf(declaration);
    if (use.pos < scope.pos || use.end > scope.end) continue;
    if (scope.end - scope.pos < span) {
      best = declaration;
      span = scope.end - scope.pos;
    }
  }
  return best;
};

/** The parameter a binding element is destructured from, or the parameter itself. */
const rootParameter = (node: ts.Node): ts.Node => {
  let at: ts.Node = node;
  while (ts.isBindingElement(at)) at = at.parent.parent;
  return at;
};

/** The variable a binding element is destructured from. */
const rootOf = (binding: ts.BindingElement): ts.Node => {
  let at: ts.Node = binding;
  while (ts.isBindingElement(at)) at = at.parent.parent;
  return at;
};

/** The name a function is called by: its declaration's, or the variable's it is assigned to. */
const functionName = (fn: ts.Node): string | undefined => {
  if (ts.isFunctionDeclaration(fn)) return fn.name?.text;
  if (ts.isVariableDeclaration(fn.parent) && ts.isIdentifier(fn.parent.name))
    return fn.parent.name.text;
  return undefined;
};

/** The expressions a function returns: its arrow body, or each `return` not inside a nested function. */
const returnsOf = (fn: ts.Node & { body?: ts.Node }): readonly ts.Node[] => {
  const { body } = fn;
  if (body === undefined) return [];
  if (!ts.isBlock(body)) return [body];
  const found: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    if (isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression !== undefined) found.push(node.expression);
    node.forEachChild(visit);
  };
  body.forEachChild(visit);
  return found;
};

/** A function a value names, in this file or the one it is imported from. */
type Target =
  | { readonly kind: 'node'; readonly info: FileInfo; readonly node: ts.Node }
  | { readonly kind: 'unknown' };

export const scanSources = (sources: readonly Source[]): Scan => {
  const names = new Set(sources.map((source) => source.file));
  const infos = new Map(sources.map((source) => [source.file, readFile(source, names)]));
  const classes: ScannedClass[] = [];
  const notUnderstood: NotUnderstood[] = [];
  const visited = new Set<ts.Node>();
  let classPositions = 0;
  let styles = 0;

  /** A name's declaration, through an import to the file that exports it. */
  const resolveName = (info: FileInfo, use: ts.Identifier): Target => {
    const local = declarationAt(info, use);
    if (local !== undefined) return { kind: 'node', info, node: local };
    const imported = info.imports.get(use.text);
    const target = imported?.file === undefined ? undefined : infos.get(imported.file);
    const node = imported === undefined ? undefined : target?.exported.get(imported.name);
    return target !== undefined && node !== undefined
      ? { kind: 'node', info: target, node }
      : { kind: 'unknown' };
  };

  /** Is a name a function's parameter (`props`), not data in reach? */
  const isParameterName = (info: FileInfo, use: ts.Identifier): boolean => {
    const target = resolveName(info, use);
    return (
      target.kind === 'node' && (ts.isParameter(target.node) || isParameterBinding(target.node))
    );
  };

  /** Component props read as classes, `Component prop`, whose callers' attributes are class positions too. */
  const classProps = new Map<
    string,
    { info: FileInfo; site: ts.Node; found: boolean; defaulted: boolean }
  >();

  const unread = (info: FileInfo, kind: 'class' | 'style', node: ts.Node, text?: string): void => {
    const symbol = symbolOf(node);
    notUnderstood.push({
      file: info.file,
      line: lineOf(info, node),
      symbol,
      kind,
      key: `${kind} ${oneLine(text ?? node.getText(info.tree))} in ${symbol}`,
    });
  };

  const emit = (info: FileInfo, literal: ts.StringLiteralLike): void => {
    const symbol = symbolOf(literal);
    const line = lineOf(info, literal);
    for (const candidate of literal.text.split(/\s+/))
      if (candidate !== '') classes.push({ file: info.file, line, candidate, symbol });
  };

  /** Calls of a named function in its file: the arguments its parameter at `index` is handed. */
  const argumentsFor = (info: FileInfo, name: string, index: number): readonly ts.Expression[] => {
    const found: ts.Expression[] = [];
    const visit = (node: ts.Node): void => {
      if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === name
      ) {
        const given = node.arguments[index];
        if (given !== undefined) found.push(given);
      }
      node.forEachChild(visit);
    };
    visit(info.tree);
    return found;
  };

  type Walker = (info: FileInfo, node: ts.Node) => void;

  const isHelperArgument = (node: ts.Node): boolean =>
    ts.isCallExpression(node.parent) &&
    ts.isIdentifier(node.parent.expression) &&
    CLASS_HELPERS.has(node.parent.expression.text);

  /** Calls of a function wherever it is in reach: in its file, and in each file that imports it. */
  const callersOf = (
    info: FileInfo,
    name: string,
    index: number,
  ): readonly { readonly info: FileInfo; readonly argument: ts.Expression }[] => [
    ...argumentsFor(info, name, index).map((argument) => ({ info, argument })),
    ...[...infos.values()].flatMap((other) =>
      [...other.imports]
        .filter(([, from]) => from.file === info.file && from.name === name)
        .flatMap(([local]) =>
          argumentsFor(other, local, index).map((argument) => ({ info: other, argument })),
        ),
    ),
  ];

  /**
   * A walker that reads only the part a destructuring names: `{ height } = useWords()` reads `height` from what the
   * call returns, not its JSX; `[words, tone] = …` reads the second element.
   */
  const selecting = (
    path: readonly (string | number)[],
    walk: Walker,
    kind: 'class' | 'style',
  ): Walker => {
    const [head, ...rest] = path;
    if (head === undefined) return walk;
    const inner = selecting(rest, walk, kind);
    const select: Walker = (info, node) => {
      if (
        ts.isParenthesizedExpression(node) ||
        ts.isAsExpression(node) ||
        ts.isSatisfiesExpression(node)
      ) {
        select(info, node.expression);
      } else if (ts.isConditionalExpression(node)) {
        select(info, node.whenTrue);
        select(info, node.whenFalse);
      } else if (typeof head === 'number' && ts.isArrayLiteralExpression(node)) {
        const element = node.elements[head];
        if (element !== undefined) inner(info, element);
      } else if (typeof head === 'string' && ts.isObjectLiteralExpression(node)) {
        for (const property of node.properties) {
          if (property.name?.getText(info.tree).replace(/^['"]|['"]$/g, '') !== head) continue;
          if (ts.isPropertyAssignment(property)) inner(info, property.initializer);
          else if (ts.isShorthandPropertyAssignment(property)) inner(info, property.name);
        }
      } else if (ts.isElementAccessExpression(node) && ts.isIdentifier(node.expression)) {
        // A row of a table (`SIZE[size]`): the part named, of every row.
        const eachRow: Walker = (rowInfo, table) => {
          if (ts.isObjectLiteralExpression(table) || ts.isArrayLiteralExpression(table)) {
            const rows = ts.isObjectLiteralExpression(table)
              ? table.properties.flatMap((property) =>
                  ts.isPropertyAssignment(property) ? [property.initializer] : [],
                )
              : table.elements;
            for (const row of rows) select(rowInfo, row);
          } else walk(rowInfo, table);
        };
        if (!follow(info, node.expression, eachRow, kind)) unread(info, kind, node);
      } else if (ts.isCallExpression(node)) {
        if (!followCall(info, node, select)) unread(info, kind, node);
      } else if (ts.isIdentifier(node)) {
        if (!follow(info, node, select, kind)) unread(info, kind, node);
      } else walk(info, node);
    };
    return select;
  };

  /** The way from a destructured name to the value it is taken from: `{ a: [, b] }` → `a`, `1`. */
  const pathOf = (binding: ts.BindingElement): readonly (string | number)[] => {
    const path: (string | number)[] = [];
    let at: ts.Node = binding;
    while (ts.isBindingElement(at)) {
      const pattern: ts.BindingPattern = at.parent;
      if (ts.isArrayBindingPattern(pattern)) path.unshift(pattern.elements.indexOf(at));
      else path.unshift((at.propertyName ?? at.name).getText());
      at = pattern.parent;
    }
    return path;
  };

  /** The function a parameter belongs to, and whether it is the element a `.map` callback is handed. */
  const elementSource = (parameter: ts.Node): ts.Expression | undefined => {
    let fn: ts.Node = parameter;
    while (!isFunctionLike(fn) && !ts.isSourceFile(fn)) fn = fn.parent;
    const call = fn.parent;
    if (
      !ts.isCallExpression(call) ||
      call.arguments[0] !== fn ||
      !ts.isPropertyAccessExpression(call.expression) ||
      !['map', 'flatMap', 'forEach', 'filter'].includes(call.expression.name.text) ||
      rootParameter(parameter) !== (fn as ts.SignatureDeclaration).parameters[0]
    )
      return undefined;
    return call.expression.expression;
  };

  /**
   * A name, followed to what it holds, walked with `walk`. Returns false when the scanner cannot follow it, so the
   * caller names the site.
   */
  const follow = (
    info: FileInfo,
    use: ts.Identifier,
    walk: Walker,
    kind: 'class' | 'style',
  ): boolean => {
    if (['undefined', 'null', 'true', 'false'].includes(use.text)) return true;
    const target = resolveName(info, use);
    if (target.kind === 'unknown') return false;
    const { node } = target;
    if (ts.isVariableDeclaration(node)) {
      // A `let` or a `var` may be assigned anything after its initializer: not understood.
      const constant =
        ts.isVariableDeclarationList(node.parent) && (node.parent.flags & ts.NodeFlags.Const) !== 0;
      if (node.initializer === undefined || !constant) return false;
      walk(target.info, node.initializer);
      return true;
    }
    if (ts.isFunctionDeclaration(node)) return false;
    if (ts.isBindingElement(node) && !isParameterBinding(node)) {
      if (node.initializer !== undefined) walk(target.info, node.initializer);
      const root = rootOf(node);
      if (
        !ts.isVariableDeclaration(root) ||
        !ts.isVariableDeclarationList(root.parent) ||
        (root.parent.flags & ts.NodeFlags.Const) === 0
      )
        return false;
      if (root.initializer !== undefined)
        selecting(pathOf(node), walk, kind)(target.info, root.initializer);
      return true;
    }
    // A parameter. The element a `.map` callback is handed is the array's: `ROWS.map((row) => …)`.
    const array = elementSource(node);
    if (array !== undefined)
      return ts.isIdentifier(array) && follow(target.info, array, walk, kind);
    // A destructured prop named for classes (or a style) is its caller's: every `<Component className=…>` and
    // `…Style=` is read where it is written. A positional parameter is followed to its calls, whatever its name.
    const named = (kind === 'class' ? CLASS_NAME : STYLE_NAME).test(use.text);
    if (!ts.isParameter(node) && named && kind === 'style') return true;
    const initializer = (node as ts.ParameterDeclaration | ts.BindingElement).initializer;
    if (initializer !== undefined) walk(target.info, initializer);
    let fn: ts.Node = node;
    while (!isFunctionLike(fn) && !ts.isSourceFile(fn)) fn = fn.parent;
    const name = functionName(fn);
    // A wrapped component (`forwardRef(({ className }) => …)`) has no name to find its callers by; a prop named for
    // classes is still its caller's, whose attribute is read where it is written.
    if (name === undefined) return initializer !== undefined || (named && !ts.isParameter(node));
    if (ts.isParameter(node) && ts.isIdentifier(node.name)) {
      const index = (fn as ts.SignatureDeclaration).parameters.indexOf(node);
      const given = callersOf(target.info, name, index);
      for (const call of given) walk(call.info, call.argument);
      return given.length > 0 || initializer !== undefined;
    }
    if (kind === 'style') return initializer !== undefined;
    // A destructured prop: every `<Component prop=…>` and every `component({ prop: … })` is a class position, read once
    // the callers are. One named for classes may go unpassed; any other is not read when nothing passes it.
    const key = `${name} ${use.text}`;
    if (!classProps.has(key))
      classProps.set(key, {
        info: target.info,
        site: use,
        found: false,
        defaulted: initializer !== undefined || named,
      });
    return true;
  };

  /** A function a call names, walked through its returns; false when it cannot be found. */
  const followCall = (info: FileInfo, call: ts.CallExpression, walk: Walker): boolean => {
    if (!ts.isIdentifier(call.expression)) return false;
    const target = resolveName(info, call.expression);
    if (target.kind === 'unknown') return false;
    const fn =
      ts.isVariableDeclaration(target.node) && target.node.initializer !== undefined
        ? target.node.initializer
        : target.node;
    if (!isFunctionLike(fn)) return false;
    for (const returned of returnsOf(fn)) walk(target.info, returned);
    return true;
  };

  const classLeaf: Walker = (info, node) => {
    if (visited.has(node)) return;
    visited.add(node);
    if (ts.isStringLiteralLike(node)) {
      emit(info, node);
      return;
    }
    if (ts.isTemplateExpression(node)) {
      classes.push({
        file: info.file,
        line: lineOf(info, node),
        candidate: node.getText(info.tree),
        symbol: symbolOf(node),
        dynamic: true,
      });
      return;
    }
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    ) {
      classLeaf(info, node.expression);
      return;
    }
    if (ts.isConditionalExpression(node)) {
      classLeaf(info, node.whenTrue);
      classLeaf(info, node.whenFalse);
      return;
    }
    if (ts.isBinaryExpression(node)) {
      const operator = node.operatorToken.kind;
      if (operator === ts.SyntaxKind.AmpersandAmpersandToken) classLeaf(info, node.right);
      else if (
        operator === ts.SyntaxKind.BarBarToken ||
        operator === ts.SyntaxKind.QuestionQuestionToken ||
        operator === ts.SyntaxKind.PlusToken
      ) {
        classLeaf(info, node.left);
        classLeaf(info, node.right);
      }
      // A comparison is a condition, never a class.
      return;
    }
    if (ts.isArrayLiteralExpression(node)) {
      for (const element of node.elements) classLeaf(info, element);
      return;
    }
    if (ts.isSpreadElement(node)) {
      classLeaf(info, node.expression);
      return;
    }
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isPropertyAssignment(property)) {
          // `cn({ 'opacity-0': hidden })`: a helper's object is keyed by classes; a table's keys are names.
          if (ts.isStringLiteralLike(property.name) && isHelperArgument(node))
            emit(info, property.name);
          classLeaf(info, property.initializer);
        } else if (ts.isShorthandPropertyAssignment(property)) classLeaf(info, property.name);
        else if (ts.isSpreadAssignment(property)) classLeaf(info, property.expression);
        else unread(info, 'class', property);
      }
      return;
    }
    if (isFunctionLike(node)) {
      for (const returned of returnsOf(node)) classLeaf(info, returned);
      return;
    }
    if (ts.isIdentifier(node)) {
      if (!follow(info, node, classLeaf, 'class')) unread(info, 'class', node);
      return;
    }
    if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) {
      // `props.className`: a prop named for classes is its caller's, read where the caller writes it.
      if (
        ts.isPropertyAccessExpression(node) &&
        CLASS_NAME.test(node.name.text) &&
        ts.isIdentifier(node.expression) &&
        isParameterName(info, node.expression)
      )
        return;
      let base: ts.Expression = node;
      while (
        ts.isPropertyAccessExpression(base) ||
        ts.isElementAccessExpression(base) ||
        ts.isNonNullExpression(base) ||
        ts.isCallExpression(base)
      )
        base = base.expression;
      // A table looked up (`TIER[tier]`, `COL.check`): every class list it holds is judged.
      if (!ts.isIdentifier(base)) classLeaf(info, base);
      else if (!follow(info, base, classLeaf, 'class')) unread(info, 'class', node);
      return;
    }
    if (ts.isCallExpression(node)) {
      if (ts.isIdentifier(node.expression) && CLASS_HELPERS.has(node.expression.text)) {
        for (const argument of node.arguments) classLeaf(info, argument);
        return;
      }
      if (!followCall(info, node, classLeaf)) unread(info, 'class', node);
      return;
    }
    // A number, a boolean or null is never a class; a table's sizes sit beside its classes.
    if (
      node.kind === ts.SyntaxKind.NullKeyword ||
      node.kind === ts.SyntaxKind.TrueKeyword ||
      node.kind === ts.SyntaxKind.FalseKeyword ||
      ts.isNumericLiteral(node) ||
      ts.isPrefixUnaryExpression(node)
    )
      return;
    unread(info, 'class', node);
  };

  const styleLeaf: Walker = (info, node) => {
    if (visited.has(node)) return;
    visited.add(node);
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isSatisfiesExpression(node)
    ) {
      styleLeaf(info, node.expression);
      return;
    }
    if (ts.isConditionalExpression(node)) {
      styleLeaf(info, node.whenTrue);
      styleLeaf(info, node.whenFalse);
      return;
    }
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken ||
        node.operatorToken.kind === ts.SyntaxKind.BarBarToken)
    ) {
      styleLeaf(info, node.left);
      styleLeaf(info, node.right);
      return;
    }
    if (ts.isObjectLiteralExpression(node)) {
      for (const property of node.properties) {
        if (ts.isSpreadAssignment(property)) {
          const spread = property.expression;
          if (!(ts.isIdentifier(spread) && follow(info, spread, styleLeaf, 'style')))
            unread(info, 'style', property);
        } else if (ts.isPropertyAssignment(property)) {
          const name = property.name.getText(info.tree).replace(/^['"]|['"]$/g, '');
          const value = property.initializer;
          if (ts.isStringLiteralLike(value) || ts.isNumericLiteral(value)) continue;
          if (!PLACEMENT.test(name) && scalesBy(value))
            unread(info, 'style', property, `${name}: ${value.getText(info.tree)}`);
        } else if (!ts.isShorthandPropertyAssignment(property)) unread(info, 'style', property);
      }
      return;
    }
    if (ts.isIdentifier(node)) {
      if (!follow(info, node, styleLeaf, 'style')) unread(info, 'style', node);
      return;
    }
    if (ts.isPropertyAccessExpression(node) && ts.isIdentifier(node.expression)) {
      // A table of styles looked up (`LEGEND.closed`): every style it holds is read.
      if (!follow(info, node.expression, styleLeaf, 'style')) unread(info, 'style', node);
      return;
    }
    if (ts.isCallExpression(node)) {
      if (!followCall(info, node, styleLeaf)) unread(info, 'style', node);
      return;
    }
    unread(info, 'style', node);
  };

  const isClassAttribute = (node: ts.JsxAttribute): boolean =>
    ts.isIdentifier(node.name) && CLASS_NAME.test(node.name.text);

  const seed = (info: FileInfo): void => {
    const visit = (node: ts.Node): void => {
      if (ts.isJsxAttribute(node) && node.initializer !== undefined) {
        const value = ts.isJsxExpression(node.initializer)
          ? node.initializer.expression
          : node.initializer;
        if (isClassAttribute(node) && value !== undefined) {
          classPositions += 1;
          classLeaf(info, value);
          return;
        }
        if (ts.isIdentifier(node.name) && STYLE_NAME.test(node.name.text) && value !== undefined) {
          styles += 1;
          styleLeaf(info, value);
          return;
        }
      } else if (ts.isJsxSpreadAttribute(node) && ts.isObjectLiteralExpression(node.expression)) {
        // `{...{ className: 'x' }}`: an object spread as attributes is read as the attributes it holds.
        for (const property of node.expression.properties) {
          if (!ts.isPropertyAssignment(property)) continue;
          const name = property.name.getText(info.tree);
          if (CLASS_NAME.test(name)) {
            classPositions += 1;
            classLeaf(info, property.initializer);
          } else if (STYLE_NAME.test(name)) {
            styles += 1;
            styleLeaf(info, property.initializer);
          }
        }
      } else if (
        ts.isCallExpression(node) &&
        ts.isIdentifier(node.expression) &&
        CLASS_HELPERS.has(node.expression.text)
      ) {
        classPositions += 1;
        classLeaf(info, node);
        return;
      } else if (
        ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        CLASS_LIST_METHODS.has(node.expression.name.text) &&
        /(?:^|\.)classList$/.test(node.expression.expression.getText(info.tree))
      ) {
        // `el.classList.add(...DRAGGING)`: classes set by hand are classes too. A toggle's second argument is its switch.
        classPositions += 1;
        const given =
          node.expression.name.text === 'toggle' ? node.arguments.slice(0, 1) : node.arguments;
        for (const argument of given) classLeaf(info, argument);
        return;
      } else if (
        ts.isVariableDeclaration(node) &&
        ts.isIdentifier(node.name) &&
        CLASS_LIST.test(node.name.text) &&
        node.initializer !== undefined
      ) {
        classPositions += 1;
        classLeaf(info, node.initializer);
      }
      node.forEachChild(visit);
    };
    visit(info.tree);
  };
  for (const info of infos.values()) seed(info);

  // A component's props read as classes: every `<Component prop=…>` in the application is a class position. Reading a
  // caller can find more such props, so this runs until nothing new is found.
  for (let read = new Set<string>(); read.size < classProps.size;) {
    for (const [key, prop] of classProps) {
      if (read.has(key)) continue;
      read.add(key);
      const [component = '', name = ''] = key.split(' ');
      for (const info of infos.values()) {
        const visit = (node: ts.Node): void => {
          if (
            (ts.isJsxSelfClosingElement(node) || ts.isJsxOpeningElement(node)) &&
            ts.isIdentifier(node.tagName) &&
            node.tagName.text === component
          ) {
            for (const attribute of node.attributes.properties) {
              if (
                !ts.isJsxAttribute(attribute) ||
                !ts.isIdentifier(attribute.name) ||
                attribute.name.text !== name ||
                attribute.initializer === undefined
              )
                continue;
              prop.found = true;
              const value = ts.isJsxExpression(attribute.initializer)
                ? attribute.initializer.expression
                : attribute.initializer;
              if (value !== undefined) classLeaf(info, value);
            }
          }
          if (
            ts.isCallExpression(node) &&
            ts.isIdentifier(node.expression) &&
            node.expression.text === component
          ) {
            const [first] = node.arguments;
            if (first !== undefined && ts.isObjectLiteralExpression(first)) {
              for (const property of first.properties) {
                if (property.name?.getText(info.tree) !== name) continue;
                prop.found = true;
                if (ts.isPropertyAssignment(property)) classLeaf(info, property.initializer);
                else if (ts.isShorthandPropertyAssignment(property)) classLeaf(info, property.name);
              }
            }
          }
          node.forEachChild(visit);
        };
        visit(info.tree);
      }
    }
  }
  for (const prop of classProps.values())
    if (!prop.found && !prop.defaulted) unread(prop.info, 'class', prop.site);

  return {
    classes,
    notUnderstood,
    constants: visualConstants(infos),
    rawNumbers: [...infos.values()].flatMap(rawNumbersIn),
    scanned: { classPositions, styles, constants: countConstants(infos) },
  };
};

// ---- numbers written where something is drawn ---------------------------------------------

/** Does an expression write a number that scales something (not inside a nested function)? */
const scalesBy = (value: ts.Node): boolean => {
  let found = false;
  const visit = (node: ts.Node): void => {
    if (isFunctionLike(node)) return;
    if (ts.isNumericLiteral(node) && !NEUTRAL.has(Number(node.text))) found = true;
    node.forEachChild(visit);
  };
  visit(value);
  return found;
};

/**
 * A number written straight into an SVG attribute or a motion's timing. A style's are the style walk's, and a constant's
 * the constants'; lint refuses the bare literal (`width={16}`), this the arithmetic around it (`x={x + 8}`).
 */
const rawNumbersIn = (info: FileInfo): readonly RawNumber[] => {
  const found: RawNumber[] = [];
  const add = (node: ts.Node, written: string): void => {
    found.push({
      file: info.file,
      line: lineOf(info, node),
      key: `raw-value ${oneLine(written)} in ${symbolOf(node)}`,
    });
  };
  const visit = (node: ts.Node): void => {
    if (
      ts.isJsxAttribute(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text !== 'style' &&
      !COUNTING_ATTRIBUTE.test(node.name.text) &&
      !CLASS_NAME.test(node.name.text) &&
      node.initializer !== undefined &&
      ts.isJsxExpression(node.initializer) &&
      node.initializer.expression !== undefined &&
      scalesBy(node.initializer.expression)
    )
      add(node, `${node.name.text}={${node.initializer.expression.getText(info.tree)}}`);
    if (
      ts.isPropertyAssignment(node) &&
      MOTION_KEYS.has(node.name.getText(info.tree)) &&
      scalesBy(node.initializer)
    )
      add(node, `${node.name.getText(info.tree)}: ${node.initializer.getText(info.tree)}`);
    // A style written as text: `el.style.cssText = '…'`, `el.setAttribute('style', '…')`.
    const styleText =
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      node.left.getText(info.tree).endsWith('.style.cssText')
        ? node.right
        : ts.isCallExpression(node) &&
            ts.isPropertyAccessExpression(node.expression) &&
            node.expression.name.text === 'setAttribute' &&
            node.arguments[0] !== undefined &&
            ts.isStringLiteralLike(node.arguments[0]) &&
            node.arguments[0].text === 'style'
          ? node.arguments[1]
          : undefined;
    if (styleText !== undefined && /\d/.test(styleText.getText(info.tree)))
      add(node, node.getText(info.tree));
    node.forEachChild(visit);
  };
  visit(info.tree);
  return found;
};

// ---- numeric constants ------------------------------------------------------------------

interface NumericConstant {
  readonly info: FileInfo;
  readonly declaration: ts.VariableDeclaration | ts.ParameterDeclaration | ts.BindingElement;
  readonly name: string;
  /** A table's numbers, when the constant is a table. */
  readonly table?: readonly number[];
  /** A value computed with a number in it, rather than the number itself. */
  readonly computed?: true;
}

const isNumber = (value: ts.Node): boolean =>
  ts.isNumericLiteral(value) ||
  (ts.isPrefixUnaryExpression(value) &&
    value.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(value.operand));

/** The numbers a table holds that scale something: not 0, 1, 2, ½ or 100. */
const tableNumbers = (value: ts.Node): readonly number[] => {
  const found: number[] = [];
  const visit = (node: ts.Node): void => {
    if (isFunctionLike(node)) return;
    if (ts.isNumericLiteral(node) && !NEUTRAL.has(Number(node.text))) found.push(Number(node.text));
    node.forEachChild(visit);
  };
  visit(value);
  return [...new Set(found)].toSorted((a, b) => a - b);
};

/**
 * Every `const` holding a number, at any depth (a module's, a function's), and every module table (an object or an
 * array literal) holding numbers: what can carry a number to something drawn.
 */
const numericConstants = (info: FileInfo): readonly NumericConstant[] => {
  const found: NumericConstant[] = [];
  const visit = (node: ts.Node): void => {
    // A `const`, a `let`, and a parameter's or a destructured name's default (`{ w = 13 }`).
    if (
      (ts.isVariableDeclaration(node) || ts.isParameter(node) || ts.isBindingElement(node)) &&
      ts.isIdentifier(node.name) &&
      node.initializer !== undefined
    ) {
      let value: ts.Expression = node.initializer;
      while (
        ts.isAsExpression(value) ||
        ts.isSatisfiesExpression(value) ||
        ts.isParenthesizedExpression(value)
      )
        value = value.expression;
      if (isNumber(value)) {
        // Nothing, one, a half: a start or a step, not a drawn value.
        // A length by its name is judged whatever it holds, as lint does.
        const lengthByName = LENGTH_NAME.test(node.name.text) && !node.name.text.endsWith('_MS');
        if (
          lengthByName ||
          !NEUTRAL.has(Math.abs(Number(value.getText(info.tree).replace(/_/g, ''))))
        )
          found.push({ info, declaration: node, name: node.name.text });
      } else if (ts.isObjectLiteralExpression(value) || ts.isArrayLiteralExpression(value)) {
        const numbers = tableNumbers(value);
        if (numbers.length > 0)
          found.push({ info, declaration: node, name: node.name.text, table: numbers });
      } else if (scalesBy(value))
        // A value computed with a number of its own (`const r = c - 1.25`): the number is written here. Judged where
        // the name itself is drawn; followed further, every date's arithmetic would reach a chart's x.
        found.push({ info, declaration: node, name: node.name.text, computed: true });
    }
    node.forEachChild(visit);
  };
  visit(info.tree);
  return found;
};

const countConstants = (infos: ReadonlyMap<string, FileInfo>): number =>
  [...infos.values()].reduce((sum, info) => sum + numericConstants(info).length, 0);

/** Is an identifier a read of a name, not a name being declared or a property's, an attribute's or a key's name? */
const isReference = (node: ts.Identifier): boolean => {
  const { parent } = node;
  if (ts.isVariableDeclaration(parent) || ts.isParameter(parent) || ts.isBindingElement(parent))
    return parent.name !== node && !(ts.isBindingElement(parent) && parent.propertyName === node);
  if (
    ts.isJsxAttribute(parent) ||
    ts.isPropertyAssignment(parent) ||
    ts.isPropertyDeclaration(parent)
  )
    return parent.name !== node;
  if (ts.isPropertyAccessExpression(parent)) return parent.name !== node;
  return (
    !ts.isImportSpecifier(parent) &&
    !ts.isExportSpecifier(parent) &&
    !ts.isFunctionDeclaration(parent)
  );
};

/** What a use of a name reaches, walking out to its statement: the first drawn thing, or nothing. */
const sinkOf = (info: FileInfo, use: ts.Node): string | undefined => {
  let at: ts.Node = use;
  while (!ts.isSourceFile(at) && !ts.isSourceFile(at.parent)) {
    const parent: ts.Node = at.parent;
    if (decides(parent, at)) return undefined;
    if (
      ts.isJsxAttribute(parent) &&
      ts.isIdentifier(parent.name) &&
      DRAWN_ATTRIBUTES.has(parent.name.text)
    )
      return parent.name.text;
    if (
      ts.isPropertyAssignment(parent) &&
      parent.initializer === at &&
      MOTION_KEYS.has(parent.name.getText(info.tree))
    )
      return parent.name.getText(info.tree);
    if (ts.isTemplateSpan(parent) && UNIT_AFTER.test(parent.literal.text)) return 'unit';
    if (
      ts.isCallExpression(parent) &&
      ts.isPropertyAccessExpression(parent.expression) &&
      ['animate', 'setProperty'].includes(parent.expression.name.text)
    )
      return parent.expression.name.text;
    if (
      ts.isBinaryExpression(parent) &&
      parent.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      /\.style\.|\.style$/.test(parent.left.getText(info.tree))
    )
      return 'style';
    if (ts.isStatement(parent) || isFunctionLike(parent)) {
      if (
        ts.isStatement(parent) &&
        !ts.isReturnStatement(parent) &&
        !ts.isExpressionStatement(parent)
      )
        return undefined;
    }
    at = parent;
  }
  return undefined;
};

/**
 * Each numeric constant whose value reaches something drawn, through the names computed from it in its file and in
 * the files that import it, or whose name says it is a length or a time.
 */
const visualConstants = (infos: ReadonlyMap<string, FileInfo>): readonly VisualConstant[] => {
  const constants = [...infos.values()].flatMap(numericConstants);
  /** Each constant's drawn places: the symbol that draws it, and what it reaches there. */
  const sinks = new Map<NumericConstant, Map<string, string>>();
  for (const info of infos.values()) {
    // Which constants each name in this file carries: a constant itself, an import of one, a name computed from one.
    const carries = new Map<string, Set<NumericConstant>>();
    for (const constant of constants) {
      if (constant.info === info) carries.set(constant.name, new Set([constant]));
    }
    for (const [local, imported] of info.imports) {
      const from = constants.filter(
        (constant) => constant.info.file === imported.file && constant.name === imported.name,
      );
      if (from.length > 0) carries.set(local, new Set(from));
    }
    if (carries.size === 0) continue;
    for (let changed = true; changed;) {
      changed = false;
      const visit = (node: ts.Node): void => {
        if (ts.isVariableDeclaration(node) && node.initializer !== undefined) {
          const into = ts.isIdentifier(node.name) ? [node.name.text] : [];
          if (ts.isObjectBindingPattern(node.name) || ts.isArrayBindingPattern(node.name)) {
            for (const element of node.name.elements)
              if (!ts.isOmittedExpression(element) && ts.isIdentifier(element.name))
                into.push(element.name.text);
          }
          const reached = new Set<NumericConstant>();
          const read = (inner: ts.Node): void => {
            if (ts.isIdentifier(inner))
              for (const one of carries.get(inner.text) ?? [])
                if (one.computed !== true) reached.add(one);
            inner.forEachChild((child) => {
              if (!decides(inner, child)) read(child);
            });
          };
          read(node.initializer);
          for (const name of into) {
            const held = carries.get(name) ?? new Set<NumericConstant>();
            const size = held.size;
            for (const one of reached) held.add(one);
            if (held.size > size) {
              carries.set(name, held);
              changed = true;
            }
          }
        }
        node.forEachChild(visit);
      };
      visit(info.tree);
    }
    const visit = (node: ts.Node): void => {
      if (ts.isIdentifier(node) && carries.has(node.text) && isReference(node)) {
        const sink = sinkOf(info, node);
        if (sink !== undefined)
          for (const one of carries.get(node.text) ?? []) {
            const drawn = sinks.get(one) ?? new Map<string, string>();
            if (!drawn.has(symbolOf(node))) drawn.set(symbolOf(node), sink);
            sinks.set(one, drawn);
          }
      }
      node.forEachChild(visit);
    };
    visit(info.tree);
  }
  return constants.flatMap((constant) => {
    const named = LENGTH_NAME.test(constant.name) && !constant.name.endsWith('_MS');
    const value = constant.declaration.initializer?.getText(constant.info.tree) ?? '';
    const held =
      constant.table === undefined
        ? `${constant.name} = ${oneLine(value)}`
        : `${constant.name} holds ${constant.table.map(String).join(' ')}`;
    // A site is the constant and the symbol that draws it, so the same name and value drawn elsewhere is a new site. One
    // only its name calls a length is placed by its file's name.
    const drawn = [...(sinks.get(constant) ?? new Map<string, string>())];
    const places: readonly (readonly [string, string])[] =
      drawn.length > 0
        ? drawn
        : named
          ? [[constant.info.file.split('/').at(-1) ?? '', 'name']]
          : [];
    return places.map(([where, sink]) => ({
      file: constant.info.file,
      line: lineOf(constant.info, constant.declaration),
      name: constant.name,
      key: `${held} in ${where}`,
      sink,
    }));
  });
};
