/**
 * An element is not compared by value: `toEqual` and its like print the one that differs to the end, and an element holds the
 * whole page and its window. A single failed line of that kind took more than 8 GB, and with it the machine of the weekly
 * mutation run, at the same two entries three weeks in a row: what came after them was never tried.
 *
 * It goes by the type of what `expect` was given, alone or up to two levels inside a list or an object: most such lines name no
 * element (`expect(rowsOf(view)).toEqual([])`). `toHaveLength` and `toBeNull` name an element in a few words
 * (`apps/web/src/testing/element-words.ts`), and `expectElements` compares a list of them one by one.
 */
import ts from 'typescript';

const BY_VALUE = new Set(['toEqual', 'toStrictEqual', 'toMatchObject']);

const LEVELS = 2;

/** What `expect` was given in `expect(given).toEqual(…)`, a `not` between them or none. */
const givenTo = (matcher) => {
  let on = matcher.object;
  while (on.type === 'MemberExpression') on = on.object;
  return on.type === 'CallExpression' && on.callee.name === 'expect' ? on.arguments[0] : undefined;
};

const holdsNode = (checker, type, levels) => {
  if (type.isUnion()) return type.types.some((each) => holdsNode(checker, each, levels));
  if ((type.flags & ts.TypeFlags.Object) === 0) return false;
  // Every node of the DOM has it, and nothing else does.
  if (checker.getPropertyOfType(type, 'compareDocumentPosition') !== undefined) return true;
  if (levels === 0) return false;
  if (checker.isArrayType(type) || checker.isTupleType(type))
    return checker.getTypeArguments(type).some((each) => holdsNode(checker, each, levels - 1));
  return type
    .getProperties()
    .some(
      (property) =>
        property.valueDeclaration !== undefined &&
        ts.isObjectLiteralElementLike(property.valueDeclaration) &&
        holdsNode(checker, checker.getTypeOfSymbol(property), levels - 1),
    );
};

export const elementByValue = {
  meta: {
    type: 'problem',
    schema: [],
    messages: {
      byValue:
        'An element is not compared by value: when {{matcher}} fails it prints the whole page and runs out of memory. Use toBeNull, toHaveLength or expectElements (apps/web/src/testing/expect-elements.ts).',
    },
  },
  create(context) {
    const services = context.sourceCode.parserServices;
    if (services?.program == null) return {};
    const checker = services.program.getTypeChecker();
    return {
      'CallExpression > MemberExpression.callee'(node) {
        if (!BY_VALUE.has(node.property.name)) return;
        const given = givenTo(node);
        if (given === undefined) return;
        if (holdsNode(checker, services.getTypeAtLocation(given), LEVELS))
          context.report({
            node: node.property,
            messageId: 'byValue',
            data: { matcher: node.property.name },
          });
      },
    };
  },
};
