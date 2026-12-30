/** What a name in a file stands for, read from its scopes: what the lint rules that count sites (`size-ceilings.mjs`) share. */

export const variableOf = (context, name) => {
  for (let scope = context.sourceCode.getScope(name); scope !== null; scope = scope.upper) {
    const found = scope.set.get(name.name);
    if (found !== undefined) return found;
  }
  return undefined;
};

/** The one place a name is defined; undefined for anything else, and for what the language or the machine gives. */
export const definitionOf = (context, node) => {
  const definitions = node?.type === 'Identifier' ? variableOf(context, node)?.defs : undefined;
  return definitions?.length === 1 ? definitions[0] : undefined;
};

/** What a `const` of this file was given, by its name. */
export const constantOf = (context, node) => {
  const definition = definitionOf(context, node);
  return definition?.type === 'Variable' &&
    definition.parent.kind === 'const' &&
    definition.node.id.type === 'Identifier'
    ? definition.node.init
    : undefined;
};

/** What a callee is where it was imported, as `{ name, from }`, whatever the file calls it; undefined for anything else. */
export const importedAs = (context, callee) => {
  const isPart = callee.type === 'MemberExpression';
  const definition = definitionOf(context, isPart ? callee.object : callee);
  if (definition?.type !== 'ImportBinding') return undefined;
  const name = isPart ? callee.property.name : definition.node.imported?.name;
  return { name, from: definition.parent.source.value };
};
