/**
 * What the API's code does in a place that is not its own (D-538): rules that report the sites, for `size-ceilings.mjs` to count.
 *
 * **A role check** is a comparison with a workspace role by name: `===`, `!==`, a `case`, or a list of roles asked whether it
 * includes one. A constant of the file that holds the name is read. `'member'` is a kind of access as well, and a comparison
 * with an access kind is none.
 *
 * **A transaction** is opened by the helpers whose name starts `atomically`, by `snapshotOn`, `openTransaction` or a handle's own
 * `.transaction()`. **A publish** is `publishAfterCommit`, a helper whose name starts `publish`, or a bus's `.publish()`; what one
 * is given to run is part of it. **A query** is a statement of the builder, with what is nested in it, or a run `sql` template.
 *
 * **A route without a contract** is one that `endpoints-left-out.ts` names.
 *
 * Not seen: a rank compared by number, a role in a query's `where`, and what a helper of another file does. A helper of a door
 * that opens a transaction for many handlers is one site.
 */
import { constantOf, importedAs } from './lint-names.mjs';

const ROLES = new Set(['owner', 'admin', 'member']);
const EQUALITIES = new Set(['===', '!==', '==', '!=']);

/** An expression without what only says its type. */
const bare = (node) =>
  node.type === 'TSAsExpression' ||
  node.type === 'TSSatisfiesExpression' ||
  node.type === 'TSNonNullExpression'
    ? bare(node.expression)
    : node;

const literalOf = (context, node) => {
  const written = bare(node);
  if (written.type === 'Literal') return written.value;
  const given = constantOf(context, written);
  return given && bare(given).type === 'Literal' ? bare(given).value : undefined;
};

const isRole = (context, node) => ROLES.has(literalOf(context, node));

/** Whether what is compared says it is a kind of access: a full member or a guest, whatever the role. */
const isAccessKind = (context, node) =>
  /access_?kind\W*$/i.test(context.sourceCode.getText(bare(node)));

/** A list written out of roles alone, itself or by a constant's name; a `Set` made of one too. */
const isRoleList = (context, node) => {
  const written = bare(node);
  const list = bare(constantOf(context, written) ?? written);
  if (list.type === 'NewExpression')
    return list.arguments.length === 1 && isRoleList(context, list.arguments[0]);
  return (
    list.type === 'ArrayExpression' &&
    list.elements.length > 0 &&
    list.elements.every((each) => each !== null && isRole(context, each))
  );
};

export const roleChecks = {
  meta: { type: 'problem', schema: [] },
  create: (context) => {
    const compared = (node, one, other) => {
      if (isRole(context, one) && !isAccessKind(context, other)) context.report({ node });
    };
    return {
      BinaryExpression(node) {
        if (!EQUALITIES.has(node.operator)) return;
        if (isRole(context, node.left)) compared(node, node.left, node.right);
        else compared(node, node.right, node.left);
      },
      SwitchCase(node) {
        if (node.test !== null) compared(node, node.test, node.parent.discriminant);
      },
      CallExpression(node) {
        const { callee } = node;
        if (
          callee.type === 'MemberExpression' &&
          ['includes', 'has'].includes(callee.property.name) &&
          node.arguments.length === 1 &&
          isRoleList(context, callee.object) &&
          !isAccessKind(context, node.arguments[0])
        )
          context.report({ node });
      },
    };
  },
};

/** The name a call is made by: an import's own, whatever the file calls it, or a property's. */
const calledName = (context, { callee }) =>
  importedAs(context, callee)?.name ??
  (callee.type === 'MemberExpression' && !callee.computed ? callee.property.name : undefined);

const OPENS = /^(?:atomically\w*|snapshotOn|openTransaction|transaction)$/;

export const doorTransactions = {
  meta: { type: 'problem', schema: [] },
  create: (context) => ({
    CallExpression(node) {
      if (OPENS.test(calledName(context, node) ?? '')) context.report({ node });
    },
  }),
};

const isPublish = (context, node) => /^publish(?:[A-Z]\w*)?$/.test(calledName(context, node) ?? '');

/** Whether a call is within one of which `holds` is true: given to it, or in what it is given to run. */
const isWithin = (node, holds) => {
  for (let above = node.parent; above; above = above.parent)
    if (above.type === 'CallExpression' && holds(above)) return true;
  return false;
};

export const doorPublishes = {
  meta: { type: 'problem', schema: [] },
  create: (context) => {
    const holds = (above) =>
      isPublish(context, above) || calledName(context, above) === 'publication';
    return {
      CallExpression(node) {
        if (isPublish(context, node) && !isWithin(node, holds)) context.report({ node });
      },
    };
  },
};

const STATEMENTS = new Set([
  'selectFrom',
  'selectNoFrom',
  'insertInto',
  'replaceInto',
  'updateTable',
  'deleteFrom',
  'mergeInto',
]);

/** Whether a call is a link of a statement's chain: `db.selectFrom('users').select('id')` and each part of it. */
const isStatement = (node) => {
  for (let link = node; link.type === 'CallExpression'; link = link.callee.object) {
    if (link.callee.type !== 'MemberExpression') return false;
    if (STATEMENTS.has(link.callee.property.name)) return true;
  }
  return false;
};

const isRunTemplate = ({ callee }) =>
  callee.type === 'MemberExpression' &&
  callee.property.name === 'execute' &&
  callee.object.type === 'TaggedTemplateExpression' &&
  callee.object.tag.name === 'sql';

export const doorQueries = {
  meta: { type: 'problem', schema: [] },
  create: (context) => ({
    CallExpression(node) {
      const starts =
        node.callee.type === 'MemberExpression' && STATEMENTS.has(node.callee.property.name);
      if (isRunTemplate(node) || (starts && !isGivenTo(node))) context.report({ node });
    },
  }),
};

/** Whether a statement is nested in another: an argument of a link of its chain, at any depth. */
function isGivenTo(node) {
  for (let below = node, above = node.parent; above; below = above, above = above.parent)
    if (above.type === 'CallExpression' && above.callee !== below && isStatement(above))
      return true;
  return false;
}

export const leftOutRoutes = {
  meta: { type: 'problem', schema: [] },
  create: (context) => ({
    Property(node) {
      if (node.key.name !== 'routes' || node.value.type !== 'ArrayExpression') return;
      for (const route of node.value.elements) if (route !== null) context.report({ node: route });
    },
  }),
};
