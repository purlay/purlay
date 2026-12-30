/** What the API may not do out of its place, what reads like it and may, and that each count only goes down (D-538). */
import { describe, expect, test } from 'bun:test';
import { ESLint, Linter } from 'eslint';
import { join, resolve } from 'node:path';
import tseslint from 'typescript-eslint';
import {
  apiCount,
  type ApiKind,
  LIST,
  type Measure,
  PLACES,
  readList,
  type SizeList,
  type Sizes,
} from './size-ceilings.mjs';
import { lowered, raised, sizesIn } from './size-ratchet';

// The configuration takes a second to load, more on a busy machine: before the tests, so that it counts against none of them.
const eslint = new ESLint();
await eslint.calculateConfigForFile('eslint.config.mjs');

const ROOT = resolve('/repository');
const DOOR = 'apps/api/src/ingress/http/a.ts';
const { limits } = readList();

/** What the rule of a kind says of a file's source, when the list gives the file `ceilings`. */
const said = (
  of: ApiKind,
  source: string,
  ceilings: Sizes = {},
  path = DOOR,
): readonly Linter.LintMessage[] => {
  const list: SizeList = { limits, exemptFromLines: {}, ceilings: { [path]: ceilings } };
  return new Linter({ cwd: ROOT }).verify(
    source,
    [
      {
        ...PLACES[of],
        languageOptions: { parser: tseslint.parser },
        plugins: { purlay: { rules: { count: apiCount(of, list, ROOT) } } },
        rules: { 'purlay/count': 'error' },
      },
    ],
    { filename: join(ROOT, path) },
  );
};
/** The lines of a source a kind's rule reports in a file the list does not name. */
const lines = (of: ApiKind, ...source: readonly string[]): readonly number[] =>
  said(of, source.join('\n')).map((message) => message.line);

describe('a role compared by its name', () => {
  test.each([
    ['a comparison', "if (context.role !== 'owner') refuse();"],
    ['one the other way round', "if ('admin' === caller) go();"],
    ['one that does not mind the type', "if (role == 'member') go();"],
    ['one with its type said', "if (role === ('owner' as UserRole)) go();"],
    ['a constant that holds the name', "const TOP = 'owner'; if (role === TOP) go();"],
    ['a case', "switch (role) { case 'owner': go(); }"],
    ['a list of roles', "if (['owner', 'admin'].includes(role)) go();"],
    [
      'a list by its name',
      "const MAY = ['owner', 'admin'] as const; if (MAY.includes(role)) go();",
    ],
    ['a set of roles', "const MAY = new Set(['owner']); if (MAY.has(role)) go();"],
  ])('is refused: %s', (_what, source) => {
    expect(lines('roles', source)).toEqual([1]);
  });

  test.each([
    ['a kind of access, which has the same word', "if (row.access_kind === 'member') go();"],
    ['one by another name of it', "if ((a ?? b.last_accessKind) !== 'member') go();"],
    [
      'a case of a kind of access',
      "switch (row.accessKind) { case 'member': go(); default: stop(); }",
    ],
    ['a list asked about a kind of access', "if (['member'].includes(row.accessKind)) go();"],
    ['another word', "if (state === 'open') go();"],
    [
      'a role that is written, not compared',
      "const row = { role: 'owner', minimumRole: 'admin' };",
    ],
    ['a list that is not of roles', "if (['owner', other].includes(name)) go();"],
    ['an empty list, and a set made of nothing', '[].includes(role); new Set().has(role);'],
    [
      'a permission asked by its name',
      "if (!permissions.holds(context.role, 'audit.read')) refuse();",
    ],
  ])('is let through: %s', (_what, source) => {
    expect(lines('roles', source)).toEqual([]);
  });

  test('is counted once for each comparison', () => {
    expect(lines('roles', "a.role === 'owner' ||", "  a.role === 'admin';")).toEqual([1, 2]);
  });
});

const IMPORTS =
  "import { atomicallyIn, snapshotOn as reading } from 'x'; import * as db from '@purlay/db'; import { publishAfterCommit, publishPins, publication } from 'y';";

describe('what a door does itself', () => {
  test.each([
    ['a transaction', 'await atomicallyIn(database, clock, id, me, async (tx) => await save(tx));'],
    ['a snapshot under another name', 'await reading(database)(async (tx) => await read(tx));'],
    ['one by the package', 'await db.openTransaction(database, body);'],
    ['one of the handle’s own', 'await database.transaction().execute(body);'],
    ['one by what it was handed', 'await dependencies.atomically(body);'],
    [
      'a publish, with what it runs counted in it',
      'await publishAfterCommit(log, [[publication("PINS", () => publishPins(bus, clock))]]);',
    ],
    ['a publish without a commit', 'await publishPins(bus, clock);'],
    ['a frame put on the bus', 'await bus.publish(topic, frame);'],
    ['a query', "await database.selectFrom('users').select('id').execute();"],
    [
      'a query with another in it, once',
      "await database.selectFrom('a').where((eb) => eb.exists(eb.selectFrom('b').select('id'))).execute();",
    ],
    ['a write', "await tx.updateTable('users').set({ a: 1 }).execute();"],
    ['a statement in a template', 'await sql`select 1`.execute(database);'],
  ])('is refused: %s', (_what, source) => {
    expect(lines('doors', IMPORTS, source)).toEqual([2]);
  });

  test.each([
    ['a service called with the database', 'await makePin(database, bus, input);'],
    ['a transaction handed on', 'serve({ atomically, database });'],
    ['a function of its own that has the name', 'const publishAll = () => 1; publishAll();'],
    [
      'a publication made and handed on',
      'const told = publication("PINS", () => publishPins(bus));',
    ],
    ['a name worked out', 'table["selectFrom" + other]();'],
    ['a fragment of a statement', 'const now = sql`now()`;'],
    ['another thing that is executed', 'await task().execute();'],
  ])('is let through: %s', (_what, source) => {
    expect(lines('doors', IMPORTS, source)).toEqual([]);
  });
});

describe('a route left out of the contract', () => {
  const LEFT = 'apps/api/src/testing/endpoints-left-out.ts';
  const list = (...routes: readonly string[]): string =>
    `export const LEFT_OUT = [{ why: 'one', routes: [\n${routes.map((route) => `'${route}',\n`).join('')}] }];`;

  test('is refused past the number there is, and told where its contract goes', () => {
    expect(said('contracts', list('GET /a', 'GET /b'), { uncontracted: [2] }, LEFT)).toEqual([]);
    const [more] = said(
      'contracts',
      list('GET /a', 'GET /b', 'GET /c'),
      { uncontracted: [2] },
      LEFT,
    );
    expect(more?.message).toContain('it may have 2 such places and has 3, on lines 2, 3, 4.');
    expect(more?.message).toContain('`ENDPOINTS` (`packages/types/src/endpoints.ts`)');
  });

  test('is counted however it is written, and does not list hundreds of lines', () => {
    const many = Array.from({ length: 21 }, (_, at) => `GET /${String(at)}`);
    const [message] = said('contracts', list(...many), { uncontracted: [20] }, LEFT);
    expect(message?.message).toContain('has 21. Give the new route its entry');
    const spread = "const g = { routes: ['GET /a', ...others, , name], why: ['x'] };";
    expect(said('contracts', spread, {}, LEFT)).toHaveLength(3);
  });
});

/** One site of each measure, and the kind that finds it. */
const SITES: readonly (readonly [Measure, ApiKind, string, string])[] = [
  ['roles', 'roles', "check(context.role === 'owner');\n", '`holds()`'],
  ['transactions', 'doors', 'database.transaction();\n', 'let it open the transaction'],
  ['publishes', 'doors', 'bus.publish(topic, frame);\n', 'publish after its own commit'],
  ['queries', 'doors', "database.selectFrom('users');\n", 'the module that owns the table'],
];

describe.each(SITES)('the count of %s', (measure, of, site, instead) => {
  const list = (count: number): SizeList => ({
    limits,
    exemptFromLines: {},
    ceilings: count === 0 ? {} : { [DOOR]: { [measure]: [count] } },
  });

  test('takes none in a file the list does not name: each is told its line and what to do instead', () => {
    const found = said(of, `\n${site}${site}`);
    expect(found.map(({ line }) => line)).toEqual([2, 3]);
    for (const { message } of found) {
      expect(message).toContain(instead);
      expect(message).toContain(`${LIST} takes no new entry`);
      expect(message).toEndWith('(D-538)');
    }
  });

  test('takes as many as the list gives a file, and refuses one more', () => {
    expect(said(of, site.repeat(2), { [measure]: [2] })).toEqual([]);
    const [found] = said(of, site.repeat(3), { [measure]: [2] });
    expect(found?.message).toContain('it may have 2 such places and has 3, on lines 1, 2, 3.');
  });

  test('is lowered when one is gone, leaves with the last, and is never raised', () => {
    const after = (count: number): SizeList =>
      lowered(list(3), () => sizesIn(site.repeat(count), DOOR, limits));
    expect(after(2)).toEqual(list(2));
    expect(after(0)).toEqual(list(0));
    expect(raised(list(2), list(3), () => true)).toEqual([`${DOOR}: its ${measure} may not grow`]);
    expect(raised(list(0), list(1), () => true)).toHaveLength(1);
  });
});

describe('the repository’s own wiring', () => {
  const rulesOn = async (path: string): Promise<readonly string[]> => {
    const { rules } = (await eslint.calculateConfigForFile(path)) as {
      rules: Record<string, unknown>;
    };
    return Object.keys(rules).filter((name) => name.startsWith('purlay/api-'));
  };

  test.each([
    ['apps/api/src/modules/workspaces/a.ts', ['purlay/api-roles']],
    ['apps/api/src/ingress/http/a.ts', ['purlay/api-roles', 'purlay/api-doors']],
    ['apps/api/src/realtime/a.ts', ['purlay/api-roles', 'purlay/api-doors']],
    ['apps/api/src/features/chat/http/a.ts', ['purlay/api-roles', 'purlay/api-doors']],
    ['apps/api/src/features/chat/messages/a.ts', ['purlay/api-roles']],
    ['apps/api/src/testing/endpoints-left-out.ts', ['purlay/api-contracts']],
    ['apps/api/src/platform/module-kit/permissions.ts', []],
    ['apps/api/src/ingress/http/a.test.ts', []],
    ['apps/web/src/a.ts', []],
  ])('%s is held to its rules and no other', async (path, rules) => {
    expect([...(await rulesOn(path))].sort()).toEqual([...rules].sort());
  });
});
