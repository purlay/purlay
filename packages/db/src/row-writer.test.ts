import { describe, expect, test } from 'bun:test';
import {
  expressionBuilder,
  Kysely,
  DummyDriver,
  PostgresAdapter,
  PostgresIntrospector,
  PostgresQueryCompiler,
} from 'kysely';
import { rowWriter } from './row-writer';
import type { DB } from './schema';

/** A builder that compiles and never connects. */
const compiler = new Kysely<DB>({
  dialect: {
    createAdapter: (): PostgresAdapter => new PostgresAdapter(),
    createDriver: (): DummyDriver => new DummyDriver(),
    createIntrospector: (db): PostgresIntrospector => new PostgresIntrospector(db),
    createQueryCompiler: (): PostgresQueryCompiler => new PostgresQueryCompiler(),
  },
});

describe('rowWriter', () => {
  test('names the writer of a table the query holds, by its name or its alias', () => {
    const items = compiler
      .selectFrom('work_items')
      .select((builder) => rowWriter(builder, 'work_items').as('writer'))
      .compile();
    expect(items.sql).toBe('select "work_items".xmin::text as "writer" from "work_items"');
    const fields = compiler
      .selectFrom('project_fields as field')
      .select((builder) => rowWriter(builder, 'field').as('writer'))
      .compile();
    expect(fields.sql).toBe(
      'select "field".xmin::text as "writer" from "project_fields" as "field"',
    );
  });

  test('refuses, as a type, a table the query does not hold, or a table its alias hides', () => {
    const builder = expressionBuilder<DB, 'work_items'>();
    // @ts-expect-error -- another table than the query's: a module reaches only its own query's tables (D-250).
    rowWriter(builder, 'project_labels');
    const aliased = expressionBuilder<DB & { field: DB['project_fields'] }, 'field'>();
    // @ts-expect-error -- the table behind an alias is not in the query by its own name.
    rowWriter(aliased, 'project_fields');
    expect(rowWriter(aliased, 'field')).toBeDefined();
  });
});
