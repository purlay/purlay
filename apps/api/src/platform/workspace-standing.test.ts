/**
 * Every condition on whether a workspace stands is asked through `workspace-standing.ts` (D-568, D-569, #2518). A door that
 * writes `deleted_at is null` by hand lets a suspended workspace through, so the source is read here. A new door chooses: `openWorkspace` or `retainableWorkspace`, or `existingWorkspace` with its reason below.
 *
 * What is read: string and template literals, which is how Kysely and `sql` both name a column. A `row.deleted_at`
 * compared in TypeScript is seen only where the column is selected by name. Not seen either, and for a reader to find: a
 * bare column added to a builder that another function made, or to a table named in a list or quoted in `sql`; a name held
 * in a constant or put together from pieces; the alias of a subquery.
 */
import { describe, expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import ts from 'typescript';

const ROOT = join(import.meta.dir, '..');
const ONE_PLACE = 'platform/workspace-standing.ts';

interface Allowed {
  readonly count: number;
  readonly why: string;
}

/** Keyed by file and top-level declaration: where the column itself is still named, and why that is no door. */
const BY_HAND: Readonly<Record<string, Allowed>> = {
  'modules/administration/inventory.ts workspaceRows': {
    count: 3,
    why: 'the columns shown and the `deleted` filter of the console',
  },
  'modules/administration/inventory.ts listServerUsers': {
    count: 1,
    why: 'the accounts’ own suspension, in a statement that reads workspaces beside them',
  },
  'modules/administration/inventory.ts listServerAudit': {
    count: 1,
    why: 'a column: whether the target of a trail line is deleted',
  },
  'modules/administration/status.ts serverOverview': {
    count: 2,
    why: 'the counts of the console, deleted ones among them',
  },
  'modules/users/erasure.ts holdWorkspacesAndPerson': {
    count: 1,
    why: 'the column `leftWithNobody` reads: an owner is counted by the deletion alone',
  },
  'modules/administration/workspace-suspension.ts holdWorkspaceFor': {
    count: 1,
    why: 'reads whether it is suspended already',
  },
  'modules/workspaces/deletion.ts lockedRow': {
    count: 2,
    why: 'reads the date of the deletion, and a suspension for the refusal of its owner',
  },
  'modules/workspaces/closed-workspaces.ts closedWorkspacesOf': {
    count: 5,
    why: 'the closed ones themselves: the two columns, the condition on the deleted ones and the order',
  },
  'modules/workspaces/deletion-purge.ts claimDue': {
    count: 1,
    why: 'erases only what was asked to be deleted',
  },
};

const GUARD_FOLLOWS = 'a lock: the guard follows under it and gives the answer';

/** Keyed the same way: each use of `existingWorkspace`, and why a closed door is not what it wants. */
const EXISTING: Readonly<Record<string, Allowed>> = {
  'cli/entitlements-apply.ts (top level)': { count: 1, why: "the operator's grants" },
  'features/chat/reports/attachments.ts reportedFile': {
    count: 1,
    why: "the server's administrator still reads a reported file",
  },
  'features/chat/reports/letters.ts waitingFor': {
    count: 1,
    why: "the server's administrator is still told of a report",
  },
  'features/chat/reports/reports.ts reportsOf': {
    count: 1,
    why: "the server's administrator still decides on a report",
  },
  'ingress/http/routes/workspace-security-routes.ts workspaceSecurityRoutes': {
    count: 1,
    why: 'a slug to an id; the guard after it answers',
  },
  'modules/administration/changes.ts changeServerQuota': { count: 1, why: 'the console' },
  'modules/administration/inventory.ts soleOwnershipsOf': {
    count: 1,
    why: 'a rule about owners: a sole owner stays one',
  },
  'modules/administration/inventory.ts serverUserDetail': { count: 1, why: 'the console' },
  'modules/administration/inventory.ts workspaceRows': {
    count: 1,
    why: "the console's filter of the active ones",
  },
  'modules/administration/workspace-creation.ts madeBefore': {
    count: 1,
    why: 'the console: the same workspace is not made twice',
  },
  'modules/administration/workspace-handover.ts liveWorkspace': {
    count: 1,
    why: 'a rule about owners: it can still be handed over (D-567)',
  },
  'modules/administration/workspace-suspension.ts holdWorkspaceFor': {
    count: 1,
    why: 'the console: one that is suspended already is lifted',
  },
  'modules/attachments/quota.ts operateQuota': { count: 1, why: "the operator's command" },
  'modules/entitlements/apply.ts applyEntitlements': { count: 1, why: "the operator's grants" },
  'modules/export/requests.ts makeExport': {
    count: 1,
    why: 'the guard follows, and its refusal is what the export says it failed by',
  },
  'modules/github/app.ts placeOf': { count: 1, why: 'only where the browser returns to' },
  'modules/inbox/sink.ts notificationSink': {
    count: 1,
    why: 'notices of facts under way are written and wait unread; push asks for itself',
  },
  'modules/quotas/operate.ts workspaceBySlug': { count: 1, why: "the operator's command" },
  'modules/quotas/operate.ts operateQuota': {
    count: 1,
    why: "the operator's command, its locked second look",
  },
  'modules/setup/wizard.ts firstWorkspace': {
    count: 1,
    why: 'the wizard must not offer to make a second one',
  },
  'modules/workspaces/forbidden-words.ts changeForbiddenWords': { count: 1, why: GUARD_FOLLOWS },
  'modules/workspaces/identity/authority.ts lockIdentityMemberRows': {
    count: 1,
    why: `${GUARD_FOLLOWS}, for both callers of this sign-in lock`,
  },
  'modules/workspaces/identity/catalogue.ts openConnections': {
    count: 1,
    why: 'decides who can sign in, and so which owner counts as one that can',
  },
  'modules/workspaces/identity/catalogue.ts companyConnectionSnapshot': {
    count: 1,
    why: `${GUARD_FOLLOWS}, once the identity is proved`,
  },
  'modules/workspaces/identity/native-auth.ts companyIdentityPlugin': {
    count: 1,
    why: `${GUARD_FOLLOWS}; what was written before it goes back`,
  },
  'modules/workspaces/provisioning/authority.ts lockWorkspaceProvisioningActor': {
    count: 1,
    why: GUARD_FOLLOWS,
  },
  'modules/workspaces/provisioning/scope.ts lockWorkspaceProjectionScope': {
    count: 1,
    why: 'a rule about owners: a hand-over goes through it',
  },
  'modules/workspaces/retention.ts setRetention': { count: 1, why: GUARD_FOLLOWS },
  'modules/workspaces/security/authority.ts lockWorkspaceSecurityActor': {
    count: 1,
    why: GUARD_FOLLOWS,
  },
  'modules/workspaces/time-zone.ts setWorkspaceTimeZone': { count: 1, why: GUARD_FOLLOWS },
  'modules/workspaces/urgent-messages.ts setUrgentMessages': { count: 1, why: GUARD_FOLLOWS },
  'modules/workspaces/workspaces.ts renameWorkspace': { count: 1, why: GUARD_FOLLOWS },
  'platform/company-session.ts canonicalLiveCompanySessionProof': {
    count: 1,
    why: 'a sign-in: its liveness sweep would end the session as signed out',
  },
  'platform/outbox-ledger-command.ts runLedger': { count: 1, why: 'the operator reads a ledger' },
  'platform/tenancy.ts readWorkspaceMembership': {
    count: 1,
    why: 'the guard: refuses a suspended one itself, with the reason',
  },
  'platform/tenancy.ts requireStillAtWork': {
    count: 1,
    why: 'the guard after a wait: refuses a suspended one itself, with the reason',
  },
  'platform/workspace-access-facts.ts readWorkspaceAccessFacts': {
    count: 1,
    why: "facts about an assurance, not standing: a guard answers that, and a person's own export needs none",
  },
};

const source = (path: string, text: string): ts.SourceFile =>
  ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);

const everyNode = (node: ts.Node, visit: (child: ts.Node) => void): void => {
  visit(node);
  ts.forEachChild(node, (child) => {
    everyNode(child, visit);
  });
};

/** A literal's own text, each interpolation left as `${}`: what is inside one is read as a node of its own. */
const literalText = (node: ts.Node): string | undefined => {
  if (ts.isStringLiteralLike(node)) return node.text;
  if (!ts.isTemplateExpression(node)) return undefined;
  return [node.head.text, ...node.templateSpans.map((span) => span.literal.text)].join('${}');
};

const FROM_WORKSPACES = /\b(?:from|join|update)\s+workspaces\b/i;
const ALIAS_IN_SQL =
  /\bworkspaces\s+(?:as\s+)?(?!(?:where|on|join|left|inner|cross|set|order|group|and)\b)([a-z_]+)/gi;
const COLUMN =
  /(?<![\w$])(?:(\$\{\}|\w+)\.)?(?:deleted_at|suspended_at|suspension_lifted_at)(?!\w)/g;

/** Every name the table goes by in these files: a condition may be written where the alias was not. */
const namesOfTheTable = (files: readonly ts.SourceFile[]): ReadonlySet<string> => {
  const names = new Set(['workspaces']);
  for (const file of files)
    everyNode(file, (node) => {
      const text = literalText(node);
      if (text === undefined) return;
      const aliased = /^workspaces as (\w+)$/.exec(text)?.[1];
      if (aliased !== undefined) names.add(aliased);
      for (const match of text.matchAll(ALIAS_IN_SQL)) if (match[1]) names.add(match[1]);
    });
  return names;
};

const SOURCE_CALLS = /^(?:selectFrom|updateTable|deleteFrom|mergeInto|\w*Join\w*)$/;

/** The tables a builder chain reads, from its outermost call down, and the name it starts from. */
const chainOf = (call: ts.CallExpression): { tables: string[]; start: ts.Expression } => {
  const tables: string[] = [];
  let current: ts.Expression = call;
  for (;;) {
    if (ts.isCallExpression(current)) {
      const callee = current.expression;
      const [table] = current.arguments;
      if (
        ts.isPropertyAccessExpression(callee) &&
        SOURCE_CALLS.test(callee.name.text) &&
        table !== undefined &&
        ts.isStringLiteralLike(table)
      )
        tables.push(table.text.split(' ')[0] ?? '');
      current = callee;
    } else if (ts.isPropertyAccessExpression(current)) current = current.expression;
    else return { tables, start: current };
  }
};

/** The chain a variable was declared with, for a condition added to a builder kept in one. */
const declaredTables = (file: ts.SourceFile, name: string): string[] => {
  const tables: string[] = [];
  everyNode(file, (node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === name &&
      node.initializer !== undefined &&
      ts.isCallExpression(node.initializer)
    )
      tables.push(...chainOf(node.initializer).tables);
  });
  return tables;
};

/** Whether the nearest query around a column named without its table reads `workspaces`. */
const readsWorkspaces = (file: ts.SourceFile, literal: ts.Node): boolean => {
  for (let node = literal; !ts.isSourceFile(node); node = node.parent) {
    const text = literalText(node);
    if (text !== undefined && FROM_WORKSPACES.test(text)) return true;
    if (!ts.isCallExpression(node)) continue;
    const { tables, start } = chainOf(node);
    const read =
      tables.length === 0 && ts.isIdentifier(start) ? declaredTables(file, start.text) : tables;
    if (read.length > 0) return read.includes('workspaces');
  }
  return false;
};

/** The top-level declaration a node sits in: lines move, its name does not. */
const declarationOf = (node: ts.Node): string => {
  let top = node;
  while (!ts.isSourceFile(top.parent)) top = top.parent;
  if (ts.isFunctionDeclaration(top)) return top.name?.text ?? '(top level)';
  if (!ts.isVariableStatement(top)) return '(top level)';
  return top.declarationList.declarations[0]?.name.getText() ?? '(top level)';
};

interface Found {
  readonly byHand: Record<string, number>;
  readonly existing: Record<string, number>;
}

const read = (files: readonly ts.SourceFile[]): Found => {
  const names = namesOfTheTable(files);
  const found: Found = { byHand: {}, existing: {} };
  const count = (into: Record<string, number>, file: ts.SourceFile, node: ts.Node): void => {
    const key = `${file.fileName} ${declarationOf(node)}`;
    into[key] = (into[key] ?? 0) + 1;
  };
  for (const file of files)
    everyNode(file, (node) => {
      if (
        ts.isIdentifier(node) &&
        node.text === 'existingWorkspace' &&
        !ts.isImportSpecifier(node.parent)
      )
        count(found.existing, file, node);
      // Imported under another name it would pass the line above unseen.
      if (ts.isImportSpecifier(node) && node.propertyName?.getText() === 'existingWorkspace')
        count(found.existing, file, node);
      for (const match of (literalText(node) ?? '').matchAll(COLUMN)) {
        const table = match[1];
        const ofWorkspaces =
          table === undefined ? readsWorkspaces(file, node) : table === '${}' || names.has(table);
        if (ofWorkspaces) count(found.byHand, file, node);
      }
    });
  return found;
};

const theSource = (): ts.SourceFile[] =>
  readdirSync(ROOT, { recursive: true, encoding: 'utf8' })
    .filter((path) => path.endsWith('.ts') && !path.includes('.test.'))
    .map((path) => relative(ROOT, join(ROOT, path)))
    .filter((path) => !/(^|\/)testing\//.test(path) && path !== ONE_PLACE)
    .sort()
    .map((path) => source(path, readFileSync(join(ROOT, path), 'utf8')));

const counts = (allowed: Readonly<Record<string, Allowed>>): Record<string, number> =>
  Object.fromEntries(Object.entries(allowed).map(([key, { count }]) => [key, count]));

const found = read(theSource());

describe("a workspace's standing", () => {
  test('is asked in one place: no condition on its deletion is written by hand elsewhere', () => {
    expect(found.byHand).toEqual(counts(BY_HAND));
  });

  test('lets an existing workspace through only where a reason is written down', () => {
    expect(found.existing).toEqual(counts(EXISTING));
    const unexplained = Object.entries({ ...BY_HAND, ...EXISTING })
      .filter(([, { why }]) => why.trim() === '')
      .map(([key]) => key);
    expect(unexplained).toEqual([]);
  });
});

describe('the guard’s refusal of a workspace', () => {
  test('is never caught by one of its two codes alone', () => {
    const CAUGHT = /\.code\s*[!=]==\s*'(WORKSPACE_NOT_FOUND|WORKSPACE_SUSPENDED)'/g;
    const alone = theSource()
      .filter((file) => {
        const codes = new Set([...file.text.matchAll(CAUGHT)].map((match) => match[1]));
        return codes.size > 0 && !file.text.includes('refusesTheWorkspace(');
      })
      .map((file) => file.fileName);
    // `null` for whoever is no longer in it; of a suspended one the error goes on, and the export says so.
    expect(alone).toEqual(['modules/export/requests.ts']);
  });
});

describe('the reader of the source', () => {
  const seen = (code: string): number =>
    Object.values(read([source('planted.ts', code)]).byHand).reduce((sum, count) => sum + count, 0);

  test.each([
    ['the table by name', "db.selectFrom('x').where('workspaces.deleted_at', 'is', null);"],
    [
      'an alias',
      "db.selectFrom('workspaces as house').select('house.id').where('house.deleted_at', 'is', null);",
    ],
    ['no alias', "db.selectFrom('workspaces').select('id').where('deleted_at', 'is', null);"],
    ['an update', "db.updateTable('workspaces').set({}).where('deleted_at', 'is', null);"],
    [
      'a join with the bare column',
      "db.selectFrom('members').innerJoin('workspaces', 'a', 'b').where('deleted_at', 'is', null);",
    ],
    [
      'an expression builder',
      "db.selectFrom('workspaces').where((eb) => eb.or([eb('deleted_at', 'is', null)]));",
    ],
    [
      'a builder kept in a variable',
      "const due = db.selectFrom('workspaces'); due.where('deleted_at', 'is', null);",
    ],
    [
      'a template with an alias',
      'sql`join workspaces held on true where held.deleted_at is null`;',
    ],
    ['a template without one', 'sql`select 1 from workspaces where deleted_at is null`;'],
    ['the suspension', "db.selectFrom('workspaces').where('suspended_at', 'is', null);"],
    ['the lift', "db.selectFrom('workspaces').where('suspension_lifted_at', 'is', null);"],
    [
      'a template whose alias is a value',
      'sql`and ${sql.ref(`${workspace}.deleted_at`)} is null`;',
    ],
    [
      'a template inside a query of the table',
      "db.selectFrom('workspaces').select(sql`count(*) filter (where deleted_at is null)`);",
    ],
  ])('sees a condition written with %s', (_form, code) => {
    expect(seen(code)).toBe(1);
  });

  test.each([
    ['of another table', "db.selectFrom('users').where('users.deleted_at', 'is', null);"],
    ['of a suspended account', "db.selectFrom('users').where('suspended_at', 'is', null);"],
    [
      'of another table, without its name',
      "db.selectFrom('users').where('deleted_at', 'is', null);",
    ],
    [
      'of a subquery inside one of the table',
      "db.selectFrom('workspaces').where((eb) => eb.exists(eb.selectFrom('channels').where('deleted_at', 'is', null)));",
    ],
    ['in a comment', '// workspaces.deleted_at is null\nconst a = 1;'],
    ['that is written, not asked', "db.updateTable('workspaces').set({ deleted_at: now });"],
    ['of a column that only ends like it', "row('workspace_deleted_at');"],
  ])('leaves a column %s', (_form, code) => {
    expect(seen(code)).toBe(0);
  });

  test('counts a use of existingWorkspace, and one under another name', () => {
    const uses = (code: string): Record<string, number> =>
      read([source('planted.ts', code)]).existing;
    expect(uses("const door = () => q.where(existingWorkspace('w'));")).toEqual({
      'planted.ts door': 1,
    });
    expect(uses("import { existingWorkspace as any } from './workspace-standing';")).toEqual({
      'planted.ts (top level)': 1,
    });
  });
});
