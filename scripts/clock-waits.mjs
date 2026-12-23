/**
 * What in a test waits on the clock, or fails by it (D-498): two rules that report the sites, for `size-ceilings.mjs` to count.
 *
 * **A wait** is `page.waitForTimeout`, and a sleep not provably shorter than 50 ms: `Bun.sleep`, the promise of
 * `node:timers/promises`, or a timer that resolves a promise. Numbers, the file's own constants and arithmetic on them are
 * read. Any other length counts, or a variable would be the way round the rule. A helper that sleeps for its parameter is
 * counted where the file calls it, by what it is given there; one that leaves the file is counted itself.
 *
 * **A time bound** is an `expect` on the difference of two readings of the machine's clock: a slow machine fails it.
 *
 * Not seen: what another file does (a wait imported from it, a duration it measured), a duration a function of this file hands
 * back, and a comparison no matcher makes. A deadline that rejects is no wait: nothing is spent on it when the test passes.
 */

/** A shorter pause gives a turn to something else, as a loop that asks again does; it is not what a test waits by. */
const SHORTEST_WAIT_MS = 50;

const variableOf = (context, name) => {
  for (let scope = context.sourceCode.getScope(name); scope !== null; scope = scope.upper) {
    const found = scope.set.get(name.name);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** The one place a name is defined; undefined for anything else, and for what the language or the machine gives. */
const definitionOf = (context, node) => {
  const definitions = node?.type === 'Identifier' ? variableOf(context, node)?.defs : undefined;
  return definitions?.length === 1 ? definitions[0] : undefined;
};

/** What a `const` of this file was given, by its name. */
const constantOf = (context, node) => {
  const definition = definitionOf(context, node);
  return definition?.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    definition.node.id.type === 'Identifier'
    ? definition.node.init
    : undefined;
};

const ARITHMETIC = {
  '+': (a, b) => a + b,
  '-': (a, b) => a - b,
  '*': (a, b) => a * b,
  '/': (a, b) => a / b,
};

/** The number an expression is, when the file alone says it. A constant made of itself says none. */
const numberOf = (context, node, seen = new Set()) => {
  if (node?.type === 'Literal') return typeof node.value === 'number' ? node.value : undefined;
  if (node?.type === 'BinaryExpression') {
    const [left, right] = [node.left, node.right].map((each) => numberOf(context, each, seen));
    return left === undefined || right === undefined
      ? undefined
      : ARITHMETIC[node.operator]?.(left, right);
  }
  const given = constantOf(context, node);
  // What is on the way down only: one constant may be used twice.
  return given && !seen.has(given)
    ? numberOf(context, given, new Set([...seen, given]))
    : undefined;
};

const isShort = (context, length) =>
  length?.type === 'ConditionalExpression'
    ? isShort(context, length.consequent) && isShort(context, length.alternate)
    : (numberOf(context, length) ?? SHORTEST_WAIT_MS) < SHORTEST_WAIT_MS;

const isMember = (node, object, ...properties) =>
  node.type === 'MemberExpression' &&
  !node.computed &&
  node.object.type === 'Identifier' &&
  node.object.name === object &&
  properties.includes(node.property.name);

const isWithResolvers = (node) =>
  node?.type === 'CallExpression' && isMember(node.callee, 'Promise', 'withResolvers');

/** Whether a name is what resolves a promise: an executor's first parameter, or the `resolve` of `Promise.withResolvers()`. */
const resolves = (context, node) => {
  if (node.type === 'MemberExpression')
    return node.property.name === 'resolve' && isWithResolvers(constantOf(context, node.object));
  const definition = definitionOf(context, node);
  if (definition?.type === 'Parameter')
    return (
      definition.node.params[0] === definition.name &&
      definition.node.parent.type === 'NewExpression' &&
      definition.node.parent.callee.name === 'Promise'
    );
  return (
    definition?.type === 'Variable' &&
    isWithResolvers(definition.node.init) &&
    definition.name.parent.type === 'Property' &&
    definition.name.parent.key.name === 'resolve'
  );
};

/** The calls a timer's callback makes at once, without those of a function inside it. */
const callsOf = ({ body }) =>
  (body.type === 'BlockStatement'
    ? body.body.flatMap((each) => (each.type === 'ExpressionStatement' ? [each.expression] : []))
    : [body]
  )
    .map((each) => (each.type === 'UnaryExpression' ? each.argument : each))
    .filter((each) => each.type === 'CallExpression');

const isTimer = (context, callee) =>
  (callee.type === 'Identifier' &&
    callee.name === 'setTimeout' &&
    definitionOf(context, callee) === undefined) ||
  isMember(callee, 'globalThis', 'setTimeout') ||
  isMember(callee, 'window', 'setTimeout');

/** Whether a call is of one of `names` as a module of `from` gives it, whatever the file calls it. */
const isImported = (context, callee, from, ...names) => {
  const isPart = callee.type === 'MemberExpression';
  const definition = definitionOf(context, isPart ? callee.object : callee);
  return (
    definition?.type === 'ImportBinding' &&
    from.test(definition.parent.source.value) &&
    names.includes(isPart ? callee.property.name : definition.node.imported?.name)
  );
};

/** What a timer waits when it is told nothing. */
const AT_ONCE = { type: 'Literal', value: 0 };

/** The length a call sleeps for, as it is written; undefined when the call is no sleep. */
const sleepOf = (context, { callee, arguments: given }) => {
  if (
    isMember(callee, 'Bun', 'sleep', 'sleepSync') ||
    isImported(context, callee, /^bun$/, 'sleep', 'sleepSync') ||
    isImported(context, callee, /^(node:)?timers\/promises$/, 'setTimeout')
  )
    return given[0] ?? AT_ONCE;
  const [callback, length = AT_ONCE] = given;
  if (callback === undefined || !isTimer(context, callee)) return undefined;
  if (!['ArrowFunctionExpression', 'FunctionExpression'].includes(callback.type))
    return resolves(context, callback) ? length : undefined;
  const calls = callsOf(callback).map((call) => call.callee);
  // One that rejects as well is a deadline, which lets go of what it held.
  const isDeadline = calls.some((each) => (each.property ?? each).name === 'reject');
  return !isDeadline && calls.some((each) => resolves(context, each)) ? length : undefined;
};

/**
 * When a sleep's length is the parameter of a function of this file, the calls of that function, each with the length it gives.
 * Undefined when there is no such function, or when it is exported or handed on: then not every call is in sight.
 */
const callsWaiting = (context, length) => {
  const parameter = definitionOf(context, length);
  if (parameter?.type !== 'Parameter') return undefined;
  const helper = parameter.node;
  const at = helper.params.findIndex(
    (each) => (each.type === 'AssignmentPattern' ? each.left : each) === parameter.name,
  );
  const declared = helper.type === 'FunctionDeclaration' ? helper : helper.parent;
  if (at < 0 || (declared !== helper && declared.type !== 'VariableDeclarator')) return undefined;
  const statement = declared === helper ? helper : declared.parent;
  if (statement.parent.type.startsWith('Export')) return undefined;
  const uses = context.sourceCode
    .getDeclaredVariables(declared)[0]
    .references.filter((reference) => !reference.init)
    .map(({ identifier }) => identifier);
  if (!uses.every((name) => name.parent.type === 'CallExpression' && name.parent.callee === name))
    return undefined;
  const otherwise = helper.params[at].type === 'AssignmentPattern' ? helper.params[at].right : null;
  return uses.map(({ parent }) => ({ node: parent, length: parent.arguments[at] ?? otherwise }));
};

export const clockWaits = {
  meta: { type: 'problem', schema: [] },
  create: (context) => ({
    CallExpression(node) {
      if (
        node.callee.type === 'MemberExpression' &&
        node.callee.property.name === 'waitForTimeout'
      ) {
        context.report({ node });
        return;
      }
      const length = sleepOf(context, node);
      if (length === undefined || isShort(context, length)) return;
      for (const wait of callsWaiting(context, length) ?? [{ node, length }])
        if (!isShort(context, wait.length)) context.report({ node: wait.node });
    },
  }),
};

const CLOCKS = [
  ['performance', 'now'],
  ['Date', 'now'],
  ['Bun', 'nanoseconds'],
];
const COMPARISONS = new Set([
  'toBeLessThan',
  'toBeLessThanOrEqual',
  'toBeGreaterThan',
  'toBeGreaterThanOrEqual',
]);

/** What only says a value's type: the value is the one inside. */
const TYPE_ONLY = new Set(['TSAsExpression', 'TSSatisfiesExpression', 'TSNonNullExpression']);

/** Everything a name of this file was ever given: a start is often written to a `let`. */
const givenTo = (context, node) =>
  node.type === 'Identifier'
    ? (variableOf(context, node)?.references ?? []).flatMap(({ writeExpr }) => writeExpr ?? [])
    : [];

/** Whether an expression reads the clock, itself, in the page it asks, or by a name that holds a reading. */
const readsClock = (context, node, seen = new Set()) => {
  if (seen.has(node)) return false;
  seen.add(node);
  const reads = (each) => readsClock(context, each, seen);
  if (TYPE_ONLY.has(node.type)) return reads(node.expression);
  if (node.type === 'AwaitExpression') return reads(node.argument);
  if (node.type === 'ArrowFunctionExpression') return reads(node.body);
  if (node.type === 'CallExpression')
    return (
      CLOCKS.some((clock) => isMember(node.callee, ...clock)) ||
      node.callee.name === 'wallClock' ||
      (node.callee.type === 'MemberExpression' &&
        (reads(node.callee.object) ||
          (node.callee.property.name === 'evaluate' && node.arguments.some(reads))))
    );
  if (node.type === 'BinaryExpression') return reads(node.left) || reads(node.right);
  return givenTo(context, node).some(reads);
};

/** Whether an expression is a time that passed: one reading less another, by name, rounded or converted too. */
const isElapsed = (context, node, seen = new Set()) => {
  if (seen.has(node)) return false;
  seen.add(node);
  const passed = (each) => isElapsed(context, each, seen);
  if (TYPE_ONLY.has(node.type)) return passed(node.expression);
  if (node.type === 'CallExpression') return node.arguments.some(passed);
  if (node.type === 'BinaryExpression')
    return (
      (node.operator === '-' &&
        readsClock(context, node.left) &&
        readsClock(context, node.right)) ||
      passed(node.left) ||
      passed(node.right)
    );
  return givenTo(context, node).some(passed);
};

export const timeBounds = {
  meta: { type: 'problem', schema: [] },
  create: (context) => ({
    CallExpression(node) {
      const { callee } = node;
      if (callee.type !== 'MemberExpression' || !COMPARISONS.has(callee.property.name)) return;
      let asked = callee.object;
      while (asked.type === 'MemberExpression') asked = asked.object;
      if (
        asked.type === 'CallExpression' &&
        (asked.callee.name === 'expect' || isMember(asked.callee, 'expect', 'soft')) &&
        asked.arguments.length > 0 &&
        isElapsed(context, asked.arguments[0])
      )
        context.report({ node });
    },
  }),
};
