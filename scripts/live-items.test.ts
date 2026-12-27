/** What a query may not name (D-508), and that the lists the rule goes by are of files that are there. */
import { describe, expect, test } from 'bun:test';
import { ESLint, Linter } from 'eslint';
import { existsSync, readFileSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import tseslint from 'typescript-eslint';
import { DELETES_FOR_GOOD, liveItemsRule, SOURCE } from './live-items.mjs';

// The configuration takes a second to load, more on a busy machine: before the tests, so that it counts against none of them.
const eslint = new ESLint();
await eslint.calculateConfigForFile('eslint.config.mjs');

const ROOT = resolve('/repository');
const REPOSITORY = join(import.meta.dir, '..');

/** What the rule says of a source of the API, by the message. */
const said = (source: string, file = 'apps/api/src/features/projects/new.ts'): readonly string[] =>
  new Linter({ cwd: ROOT })
    .verify(
      source,
      [
        {
          files: ['**/*.ts'],
          languageOptions: { parser: tseslint.parser },
          plugins: {
            purlay: {
              rules: { 'live-items': liveItemsRule((filename) => relative(ROOT, filename)) },
            },
          },
          rules: { 'purlay/live-items': 'error' },
        },
      ],
      { filename: join(ROOT, file) },
    )
    .map((message) => message.message);

describe('the table of the work items', () => {
  test.each([
    ['a read', "db.selectFrom('work_items').select('id');"],
    ['one under an alias', "db.selectFrom('work_items as item').select('id');"],
    ['one in a template', 'db.selectFrom(`work_items`).select("id");'],
    ['one among others', "db.selectFrom(['projects', 'work_items as item']).select('id');"],
    ['a join', "db.selectFrom('links').innerJoin('work_items', 'work_items.id', 'links.id');"],
    ['an outer one', "db.selectFrom('a').leftJoin('work_items as b', 'b.id', 'a.id');"],
    [
      'a lateral one',
      "db.selectFrom('a').leftJoinLateral('work_items as b', (on) => on.onTrue());",
    ],
    ['a subquery', "query.where((e) => e.exists(e.selectFrom('work_items').select('id')));"],
    ['an update’s source', "db.updateTable('a').from('work_items').set({});"],
    ['a delete’s', "db.deleteFrom('a').using('work_items');"],
    ['a constant', "const TABLE = 'work_items' as const; db.selectFrom(TABLE);"],
    ['a constant of a constant', "const A = 'work_items as i'; const B = A; f(() => q.from(B));"],
  ])('is not named by %s', (_, source) => {
    const [message, ...more] = said(source);
    expect(message).toContain('liveItems()');
    expect(more).toEqual([]);
  });

  test.each([
    ['the items in use', "db.selectFrom(liveItems()).innerJoin(everyItem('up'), 'up.id', 'a');"],
    ['another table', "db.selectFrom('work_item_links').innerJoin('projects', 'a', 'b');"],
    [
      'an insert and an update',
      "db.insertInto('work_items'); db.updateTable('work_items').set({}).where('id', '=', id);",
    ],
    ['a constant that is another’s', "const TABLE = 'projects'; db.selectFrom(TABLE);"],
    ['a name that is handed in', 'const read = (table) => db.selectFrom(table);'],
    ['a column of it', "query.where('work_items.id', '=', id);"],
  ])('is left alone: %s', (_, source) => {
    expect(said(source)).toEqual([]);
  });

  test('is updated by a statement that says which items', () => {
    const [message, ...more] = said("db.updateTable('work_items').set({ rank: 'a' }).execute();");
    expect(message).toContain('says which ones');
    expect(more).toEqual([]);
  });

  test('is named by its one source, which still does not delete', () => {
    expect(said("tables.selectFrom('work_items').selectAll();", SOURCE)).toEqual([]);
    expect(said("db.deleteFrom('work_items');", SOURCE)).toHaveLength(1);
  });

  test('is deleted from by the files that delete for good alone', () => {
    expect(said("db.deleteFrom('work_items');")[0]).toContain('goes to the trash');
    for (const file of Object.keys(DELETES_FOR_GOOD))
      expect(said("db.deleteFrom('work_items');", file)).toEqual([]);
  });
});

test('the rule holds what the API ships, and not its tests', async () => {
  const ruleFor = async (path: string): Promise<unknown> => {
    const config = (await eslint.calculateConfigForFile(path)) as {
      readonly rules: Readonly<Record<string, unknown>>;
    };
    return config.rules['purlay/live-items'];
  };
  expect(await ruleFor('apps/api/src/features/projects/list.ts')).toEqual([2]);
  expect(await ruleFor('apps/api/src/features/projects/list.test.ts')).toBeUndefined();
});

test('every file that deletes for good is there, and does', () => {
  for (const file of Object.keys(DELETES_FOR_GOOD)) {
    expect(existsSync(join(REPOSITORY, file)), file).toBe(true);
    expect(readFileSync(join(REPOSITORY, file), 'utf8'), file).toContain(
      ".deleteFrom('work_items')",
    );
  }
  expect(readFileSync(join(REPOSITORY, SOURCE), 'utf8')).toContain('export function liveItems');
});
