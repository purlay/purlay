/**
 * The plans PostgreSQL runs a read with, so a test at volume can hold a statement to its index. A planner that changes its mind
 * answers the same rows from another plan, which no test of the answer sees: the statement is only slower, by as much as the
 * table has grown.
 */
import { expect } from 'bun:test';
import { sql, type Executor } from '@purlay/db';

interface PlanNode {
  readonly 'Node Type': string;
  /** Pages found in memory and read into it, by the node and all under it, over all its loops. */
  readonly 'Shared Hit Blocks': number;
  readonly 'Shared Read Blocks': number;
  /** `CTE` and its name, on the topmost node of one that is materialized. */
  readonly 'Subplan Name'?: string;
  readonly 'Relation Name'?: string;
  readonly 'Index Name'?: string;
  readonly 'Index Cond'?: string;
  /** Of one loop, averaged over all of them. */
  readonly 'Rows Removed by Filter'?: number;
  /** Of a join, the pairs it made and threw away, averaged the same way. */
  readonly 'Rows Removed by Join Filter'?: number;
  /** What the planner expected of one loop, before it ran. */
  readonly 'Plan Rows': number;
  readonly 'Actual Rows': number;
  /** None for a node the plan holds and the statement never came to. */
  readonly 'Actual Loops': number;
  readonly Plans?: readonly PlanNode[];
}

const nodesOf = (node: PlanNode): PlanNode[] => [node, ...(node.Plans ?? []).flatMap(nodesOf)];

/** Every statement `read` sends, compiled as it was sent. */
const statementsOf = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
): Promise<readonly ReturnType<ReturnType<Executor['getExecutor']>['compileQuery']>[]> => {
  const executor = db.getExecutor();
  // A nested expression is transformed as a statement is, so only one whose result came back was sent (`statement-counter.ts`).
  const transformed = new WeakMap<object, Parameters<typeof executor.compileQuery>[0]>();
  const statements: ReturnType<typeof executor.compileQuery>[] = [];
  await read(
    db.withPlugin({
      transformQuery: ({ node, queryId }) => {
        transformed.set(queryId, node);
        return node;
      },
      transformResult: ({ result, queryId }) => {
        const node = transformed.get(queryId);
        if (node === undefined) throw new Error('a result came back for a statement never sent');
        statements.push(executor.compileQuery(node, queryId));
        return Promise.resolve(result);
      },
    }),
  );
  return statements;
};

/** Every node that ran of every statement `read` asks, or of those `held` keeps by their text, each explained as it was sent, with the same parameters. */
const nodesRunBy = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
  held: (text: string) => boolean = () => true,
): Promise<PlanNode[]> => {
  const nodes: PlanNode[] = [];
  for (const statement of (await statementsOf(db, read)).filter(({ sql }) => held(sql))) {
    const { rows } = await db.executeQuery<{ 'QUERY PLAN': readonly { Plan: PlanNode }[] }>({
      ...statement,
      sql: `explain (analyze, format json) ${statement.sql}`,
    });
    for (const { Plan } of rows[0]?.['QUERY PLAN'] ?? []) nodes.push(...nodesOf(Plan));
  }
  return nodes.filter((node) => node['Actual Loops'] > 0);
};

/** The step `name` of what `read` asks, a `with` that is materialized. */
const stepNamed = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
  name: string,
): Promise<PlanNode> => {
  const steps = (await nodesRunBy(db, read)).filter(
    (node) => node['Subplan Name'] === `CTE ${name}`,
  );
  const [step] = steps;
  if (step === undefined || steps.length > 1) throw new Error(`not one step ${name} in the plan`);
  return step;
};

/** Whether the step `name` stops at a bound of its own or gives every row. */
export const stepIsBounded = async (...asked: Parameters<typeof stepNamed>): Promise<boolean> =>
  (await stepNamed(...asked))['Node Type'] === 'Limit';

/** How many rows the planner expects of the step `name`: what it chooses between walking an index and reading a table by. */
export const rowsExpectedOfStep = async (...asked: Parameters<typeof stepNamed>): Promise<number> =>
  (await stepNamed(...asked))['Plan Rows'];

/**
 * The most rows any one node of what `read` asks came to, those it kept and those it threw away, over all its loops; of the
 * statements `held` keeps, where the read asks others that are not the test's.
 */
export const mostRowsReadByANode = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
  held?: (text: string) => boolean,
): Promise<number> =>
  Math.max(
    ...(await nodesRunBy(db, read, held)).map(
      (node) =>
        (node['Actual Rows'] +
          (node['Rows Removed by Filter'] ?? 0) +
          (node['Rows Removed by Join Filter'] ?? 0)) *
        node['Actual Loops'],
    ),
  );

/**
 * The most pages any one statement `read` asks went through. An index walked whole for one of its later columns gives a single row,
 * so no count of rows tells it from a lookup by the key: only the pages do.
 */
export const mostPagesReadByAStatement = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
): Promise<number> =>
  Math.max(
    ...(await nodesRunBy(db, read)).map(
      (node) => node['Shared Hit Blocks'] + node['Shared Read Blocks'],
    ),
  );

/** Has a statement of `transaction` that runs past `ms` refused, so a test of a plan that went wrong does not wait for its end. */
export const givesUpAfter = async (transaction: Executor, ms: number): Promise<void> => {
  await sql`select set_config('statement_timeout', ${String(ms)}, true)`.execute(transaction);
};

/** The tables what `read` asks reads, by name: those of the nodes that ran. */
export const tablesReadBy = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
): Promise<ReadonlySet<string>> =>
  new Set((await nodesRunBy(db, read)).flatMap((node) => node['Relation Name'] ?? []));

/** What each scan of a table reads it by, an index's name or none, in the statements `held` keeps of what `read` asks. */
export interface ScansOf {
  /** Planned for the parameters it was sent with. */
  readonly custom: ReadonlySet<string | undefined>;
  /** Planned for any, as PostgreSQL keeps the plan of a prepared statement. */
  readonly generic: ReadonlySet<string | undefined>;
}

export const scansOf = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
  table: string,
  held: (text: string) => boolean,
): Promise<ScansOf> => {
  const by = (nodes: readonly PlanNode[]): ReadonlySet<string | undefined> =>
    new Set(
      nodes.filter((node) => node['Relation Name'] === table).map((node) => node['Index Name']),
    );
  const generic: PlanNode[] = [];
  for (const statement of (await statementsOf(db, read)).filter(({ sql }) => held(sql))) {
    const { rows } = await sql
      .raw<{
        'QUERY PLAN': readonly { Plan: PlanNode }[];
      }>(`explain (generic_plan, format json) ${statement.sql}`)
      .execute(db);
    for (const { Plan } of rows[0]?.['QUERY PLAN'] ?? []) generic.push(...nodesOf(Plan));
  }
  return { custom: by(await nodesRunBy(db, read, held)), generic: by(generic) };
};

/** How often what `read` asks came to `table`: once for a scan of it, and once for each row it was looked up for. */
export const timesRead = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
  table: string,
): Promise<number> =>
  (await nodesRunBy(db, read))
    .filter((node) => node['Relation Name'] === table)
    .reduce((times, node) => times + node['Actual Loops'], 0);

/** An index read for a condition: one of several columns can also be read for the others alone, which is another plan. */
export interface IndexRead {
  readonly index: string;
  /** What its condition holds, as the plan prints it: `~~` for a `LIKE`. */
  readonly condition: string;
}

export interface PlanExpectation {
  readonly indexRead: IndexRead;
  /** Whether the read comes to that index, or is answered without it. */
  readonly used: boolean;
  /** The most rows any one node may read and throw away: what a walk of the table goes past. */
  readonly maxRowsRemoved: number;
}

/** Holds the statements `read` asks to their plans. `read` must only read: each of its statements runs twice. */
export const expectPlan = async (
  db: Executor,
  read: (watched: Executor) => Promise<unknown>,
  { indexRead, used, maxRowsRemoved }: PlanExpectation,
): Promise<void> => {
  const nodes = await nodesRunBy(db, read);
  const removed = nodes.map((node) => (node['Rows Removed by Filter'] ?? 0) * node['Actual Loops']);
  expect({
    used: nodes.some(
      (node) =>
        node['Index Name'] === indexRead.index &&
        node['Index Cond']?.includes(indexRead.condition) === true,
    ),
    removedWithinBound: Math.max(...removed) <= maxRowsRemoved,
    mostRemoved: Math.max(...removed),
  }).toMatchObject({ used, removedWithinBound: true });
};
