/**
 * The work items a statement reads are named by a choice, never by the table (D-508). A deleted item stays in `work_items` for
 * thirty days, in the trash; a reader that names the table reads it there and shows what was deleted. So a `from`, a join and a
 * `using` take `liveItems()`, the items in use, or `everyItem()`, those in the trash too, both of
 * `apps/api/src/features/projects/live-items.ts`; the rule refuses the table's name there. The end of an item's row is refused
 * outside the files that delete for good, since a delete puts an item in the trash.
 *
 * An update names the table, and says which items it means: one with no `where` in its own chain is refused, since it would write
 * the trash too. That the condition leaves the trash out is not judged: most name an item that was just read or locked.
 *
 * It reads the source, so it sees Kysely's builder and not SQL in a template; the features write none (D-250). A name held in a
 * `const` of the same file is followed to its text; one that is imported, made of parts or handed in as an argument is not. Tests and the
 * fixtures they share are left out: they look at the row wherever it is.
 */

/** The one file that names the table to read it. */
export const SOURCE = 'apps/api/src/features/projects/live-items.ts';

/** The files that may delete an item's row, each with why: a list to keep short. */
export const DELETES_FOR_GOOD = {
  'apps/api/src/features/projects/trash-purge.ts':
    'the end of the trash: a lead deletes for good, or thirty days have passed',
  'apps/api/src/features/projects/module.ts':
    'the purge of a deleted workspace, whose every item goes',
};

const READS = new Set([
  'selectFrom',
  'from',
  'using',
  'innerJoin',
  'leftJoin',
  'rightJoin',
  'fullJoin',
  'crossJoin',
  'innerJoinLateral',
  'leftJoinLateral',
  'crossJoinLateral',
]);

const READ_MESSAGE =
  'Items are read from liveItems(), which leaves the trash out, or from everyItem() where a statement must reach the trash too; the table’s name chooses neither. (D-508, features/projects/live-items.ts)';
const DELETE_MESSAGE =
  'A deleted item goes to the trash: only the files that delete for good, listed in scripts/live-items.mjs with why, end its row. (D-508)';

const UPDATE_MESSAGE =
  'An update of the items says which ones in its own chain (where): with no condition it writes those in the trash too. (D-508)';

const textOf = (node) => {
  if (node?.type === 'Literal' && typeof node.value === 'string') return node.value;
  if (node?.type === 'TemplateLiteral' && node.expressions.length === 0)
    return node.quasis[0].value.cooked;
  return undefined;
};

/** The text of a node, or of the constant of this file it names. */
const textThrough = (sourceCode, node) => {
  if (node?.type === 'TSAsExpression' || node?.type === 'TSSatisfiesExpression')
    return textThrough(sourceCode, node.expression);
  if (node?.type !== 'Identifier') return textOf(node);
  for (let scope = sourceCode.getScope(node); scope !== null; scope = scope.upper) {
    const variable = scope.set.get(node.name);
    if (variable === undefined) continue;
    const [definition] = variable.defs;
    const isConstant = definition?.type === 'Variable' && definition.parent.kind === 'const';
    // A constant names what was written before it, so this ends.
    return isConstant && definition.node.id.type === 'Identifier'
      ? textThrough(sourceCode, definition.node.init)
      : undefined;
  }
  return undefined;
};

/** The methods called on a call's answer, in the one expression. */
const calledOn = (node) => {
  const names = [];
  let call = node;
  while (
    call.parent.type === 'MemberExpression' &&
    call.parent.object === call &&
    call.parent.parent.type === 'CallExpression'
  ) {
    names.push(call.parent.property.name);
    call = call.parent.parent;
  }
  return names;
};

/** The rule, for files given by their path from the repository's root. */
export const liveItemsRule = (pathOf) => ({
  meta: { type: 'problem', schema: [] },
  create(context) {
    const path = pathOf(context.filename);
    const namesTheTable = (node) =>
      /^work_items(\s+as\s+\S+)?$/i.test(textThrough(context.sourceCode, node)?.trim() ?? '');
    return {
      CallExpression(node) {
        const method =
          node.callee.type === 'MemberExpression' && node.callee.property.type === 'Identifier'
            ? node.callee.property.name
            : undefined;
        const [first] = node.arguments;
        if (method === undefined || first === undefined) return;
        const named = first.type === 'ArrayExpression' ? first.elements : [first];
        const table = named.find((each) => each !== null && namesTheTable(each));
        if (table === undefined) return;
        if (READS.has(method) && path !== SOURCE)
          context.report({ node: table, message: READ_MESSAGE });
        if (method === 'deleteFrom' && !(path in DELETES_FOR_GOOD))
          context.report({ node: table, message: DELETE_MESSAGE });
        if (method === 'updateTable' && !calledOn(node).includes('where'))
          context.report({ node: table, message: UPDATE_MESSAGE });
      },
    };
  },
});
