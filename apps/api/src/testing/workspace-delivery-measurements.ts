/**
 * The exact native workspace cohort, alone in a fresh process for every case and eligible module cell. In CI it is compared with
 * main's, taken in turn on the same runner (D-505); without main's checkout it is held to the 200 ms line alone (D-227).
 */
import { randomUUID } from 'node:crypto';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve, isAbsolute } from 'node:path';
import { createConnection } from 'node:net';
import { inTurn, judgeTrials, type Side } from '../cli/budget-in-turn';
import { BUDGETS, middleOf } from '../cli/budget-latency-verdict';
import { bundledModules } from '../composition';
import { moduleCells, type ModuleCell } from './module-cells';
import { needsReader } from './module-needs';
import { withCohortDatabases, type CohortDatabases } from './workspace-delivery-databases';

const REPOSITORY = resolve(import.meta.dir, '../../../..');
const SUITE = 'apps/api/src/ingress/ws/workspace-delivery-batch.integration.test.ts';
const OUTPUT = resolve(REPOSITORY, '.budget/workspace-cohort');
const LINE = BUDGETS.fanOutMs;
/** One case takes about nine seconds in CI. One that has not ended by now has stopped, and its process is ended. */
const CASE_LIMIT_MS = 60_000;

/**
 * What a case measured on 2026-12-24: the middle of 160 CI jobs. It is reported against and refuses nothing: every change is
 * compared with the main it lands on, so many small steps are seen only from a point that does not move (#2502).
 */
const LEVEL_ON = '2026-12-24';
const LEVELS = { independent: 112, company: 146 } as const;

/** Direct tests remain strict. Only the two general suite runners explicitly delegate the clock to this command. */
export const cohortMode = (
  environment: Readonly<Record<string, string | undefined>>,
): 'strict' | 'functional' | 'measure' => {
  const mode = environment['PURLAY_WORKSPACE_COHORT'];
  if (mode === undefined) return 'strict';
  if (mode === 'functional' || mode === 'measure') return mode;
  throw new Error('PURLAY_WORKSPACE_COHORT must be functional or measure, or unset for strict');
};

/** A measured fixture writes only the explicit absolute JSON receipt owned by its invoking runner. */
export const cohortReceiptPath = (
  environment: Readonly<Record<string, string | undefined>>,
  ordinaryPath: string,
): string => {
  if (cohortMode(environment) !== 'measure') return ordinaryPath;
  const runId = environment['PURLAY_WORKSPACE_COHORT_RUN'] ?? '';
  const path = environment['PURLAY_WORKSPACE_COHORT_RECEIPT'] ?? '';
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/.test(runId) ||
    !isAbsolute(path) ||
    !path.endsWith('.json')
  )
    throw new Error(
      'The measurement requires a fresh UUID and an absolute owned JSON receipt path',
    );
  return path;
};

/** The suite's own declared and imported needs select its cells, including the all-modules cell. */
export const measurementCells = (): readonly ModuleCell[] => {
  const ids = bundledModules.map(({ manifest }) => manifest.id);
  const needs = needsReader(ids)(resolve(REPOSITORY, SUITE));
  if (needs.some((id) => !ids.includes(id))) throw new Error('The cohort needs an unknown module');
  const cells = moduleCells(bundledModules).filter((cell) =>
    needs.every((id) => cell.ids.includes(id)),
  );
  if (cells.length === 0) throw new Error('No module cell can run the workspace cohort');
  return cells;
};

interface Identity {
  readonly runId: string;
  readonly company: boolean;
  readonly modules: string;
}

/** A successful process alone is insufficient: a missing, partial or earlier receipt is a failure. */
export const receiptP95 = (value: unknown, identity: Identity): number => {
  const record = (candidate: unknown): Record<string, unknown> => {
    if (typeof candidate !== 'object' || candidate === null || Array.isArray(candidate))
      throw new Error('The cohort receipt is not complete');
    return candidate as Record<string, unknown>;
  };
  const receipt = record(value);
  const measurement = record(receipt['measurement']);
  const fanout = record(receipt['fanout']);
  const sources = receipt['nativeSources'];
  const reads = receipt['factualSelects'];
  const p95 = fanout['receiptP95Ms'];
  if (
    measurement['mode'] !== 'measure' ||
    measurement['runId'] !== identity.runId ||
    measurement['company'] !== identity.company ||
    measurement['modules'] !== identity.modules
  )
    throw new Error('The cohort receipt is stale or belongs to another case');
  if (
    !Array.isArray(sources) ||
    sources.length !== 2 ||
    sources[0] !== 12 ||
    sources[1] !== 120 ||
    !Array.isArray(reads) ||
    reads.length !== 2 ||
    !Number.isInteger(reads[0]) ||
    reads[0] <= 0 ||
    reads[0] > 8 ||
    reads[1] !== reads[0] * 2 ||
    fanout['sources'] !== 120 ||
    fanout['sent'] !== 120 ||
    fanout['receipts'] !== 120 ||
    receipt['productFanoutBudgetMs'] !== LINE ||
    receipt['complete'] !== true
  )
    throw new Error('The cohort receipt is missing deliveries or bounded native reads');
  if (typeof p95 !== 'number' || !Number.isFinite(p95) || p95 <= 0)
    throw new Error(`The cohort p95 must be finite and positive; received ${String(p95)}`);
  return p95;
};

/** One process to run: the case, the checkout whose code it measures, and where it writes its receipt. */
interface Case {
  readonly cell: ModuleCell;
  readonly identity: Identity;
  readonly receipt: string;
  readonly source: string;
}

type RunCase = (
  one: Case,
  environment: Readonly<Record<string, string | undefined>>,
  stop: AbortSignal | undefined,
) => Promise<number>;

const caseOn =
  (databases: CohortDatabases): RunCase =>
  async ({ cell, identity, receipt, source }, environment, stop) => {
    const inherited = { ...environment };
    delete inherited['MODULES'];
    return await databases.fresh(async (connectionString) => {
      stop?.throwIfAborted();
      return await Bun.spawn(
        [
          'bun',
          '--no-env-file',
          'test',
          '--isolate',
          '--test-name-pattern',
          `company=${String(identity.company)}`,
          `./${SUITE}`,
        ],
        {
          cwd: source,
          env: {
            ...inherited,
            DATABASE_URL: connectionString,
            ...(cell.setting === undefined ? {} : { MODULES: cell.setting }),
            PURLAY_WORKSPACE_COHORT: 'measure',
            PURLAY_WORKSPACE_COHORT_RUN: identity.runId,
            PURLAY_WORKSPACE_COHORT_RECEIPT: receipt,
          },
          stdout: 'inherit',
          stderr: 'inherit',
          timeout: CASE_LIMIT_MS,
          killSignal: 'SIGKILL',
          ...(stop === undefined ? {} : { signal: stop }),
        },
      ).exited;
    });
  };

/**
 * Whether main's checkout measures this cell as the change does: the same fixture, byte for byte, and every module the cell
 * names. Another fixture is another measurement, and main refuses to start with a module it does not have.
 */
const comparable = async (cell: ModuleCell, main: string): Promise<boolean> => {
  const theirs = resolve(main, SUITE);
  if (!existsSync(theirs)) return false;
  if ((await readFile(theirs, 'utf8')) !== (await readFile(resolve(REPOSITORY, SUITE), 'utf8')))
    return false;
  return (
    cell.setting === undefined ||
    cell.ids.every((id) => existsSync(resolve(main, 'apps/api/src/features', id)))
  );
};

interface Attempt {
  readonly side: Side;
  readonly runId: string;
  readonly receipt: string;
  p95?: number;
  error?: string;
}

interface Result {
  readonly modules: string;
  readonly company: boolean;
  /** What the case was held to: main measured in turn on this machine, or the line alone. */
  readonly against: 'main' | 'line';
  readonly attempts: readonly Attempt[];
  readonly verdict: string;
  readonly refused: boolean;
}

export interface Options {
  /** Main's checkout with its own dependencies; without it a case is held to the line alone. */
  readonly main?: string | undefined;
  readonly folder?: string;
  readonly run: RunCase;
  /** Ends the process that is running and starts no other: what it left in the database is still dropped. */
  readonly stop?: AbortSignal;
}

/** The line alone (D-227): a first look past it is measured once more, and refused when that is past it as well. */
const againstLine = async (
  name: string,
  take: (side: Side) => Promise<number>,
): Promise<Pick<Result, 'verdict' | 'refused'>> => {
  const looks = [await take('change')];
  if (looks.every((p95) => p95 >= LINE)) looks.push(await take('change'));
  const refused = looks.every((p95) => p95 >= LINE);
  const measured = looks.map((p95) => p95.toFixed(2)).join(', ');
  return {
    verdict: `${name}: ${measured} ms against the line of ${String(LINE)} ms${refused ? ' — REGRESSED' : ''}`,
    refused,
  };
};

const againstMain = async (
  name: string,
  take: (side: Side) => Promise<number>,
): Promise<Pick<Result, 'verdict' | 'refused'>> => {
  const trials = await inTurn([name], async (side) => ({ [name]: await take(side) }), LINE);
  const { regressed, lines } = judgeTrials(trials, LINE);
  return { verdict: lines.join('\n'), refused: regressed };
};

/** What the run measured, for the job's summary: each verdict, and how far the change is from the level that does not move. */
export const summaryOf = (results: readonly Result[]): string => {
  const rows = results.map(({ modules, company, attempts, refused, against }) => {
    const kind = company ? 'company' : 'independent';
    const middle = (side: Side): number | undefined => {
      const taken = attempts.flatMap((one) =>
        one.side === side && one.p95 !== undefined ? [one.p95] : [],
      );
      return taken.length === 0 ? undefined : middleOf(taken);
    };
    const [change, main] = [middle('change'), middle('main')];
    const shown = (value: number | undefined): string => value?.toFixed(1) ?? '—';
    const drift = change === undefined ? '—' : `${(change / LEVELS[kind]).toFixed(2)}×`;
    return `| ${modules}, ${kind} | ${shown(change)} | ${shown(main)} | ${refused ? `**refused** against ${against}` : `holds against ${against}`} | ${drift} |`;
  });
  return [
    '### Workspace cohort, p95 in ms',
    '',
    `| Case | This change | Main, same runner | Verdict | Of its level on ${LEVEL_ON} |`,
    '|---|---|---|---|---|',
    ...rows,
    '',
    `The last column refuses nothing (D-505). It carries this runner's own speed, up to 1.4 times either way: one run says little, the same number run after run says main has drifted.`,
    '',
  ].join('\n');
};

/** Measures every case in turn. Answers the exit code: any refused case, failed process or invalid receipt refuses the run. */
export const measure = async (
  environment: Readonly<Record<string, string | undefined>>,
  { main, folder = resolve(OUTPUT, randomUUID()), run, stop }: Options,
): Promise<number> => {
  await mkdir(resolve(folder, '..'), { recursive: true });
  await mkdir(folder);
  const results: Result[] = [];
  for (const cell of measurementCells()) {
    const modules = cell.setting ?? 'all';
    const against = main !== undefined && (await comparable(cell, main)) ? 'main' : 'line';
    for (const company of [false, true]) {
      const name = `${modules}, ${company ? 'company' : 'independent'}`;
      const attempts: Attempt[] = [];
      const take = async (side: Side): Promise<number> => {
        const identity = { runId: randomUUID(), company, modules };
        const round = attempts.filter((one) => one.side === side).length + 1;
        const receipt = resolve(
          folder,
          `${modules.replaceAll(',', '-')}-${company ? 'company' : 'independent'}-${side}-${String(round)}.json`,
        );
        const attempt: Attempt = { side, runId: identity.runId, receipt };
        attempts.push(attempt);
        try {
          stop?.throwIfAborted();
          const source = side === 'main' && main !== undefined ? main : REPOSITORY;
          const code = await run({ cell, identity, receipt, source }, environment, stop);
          if (code !== 0) throw new Error(`The cohort process exited ${String(code)}`);
          attempt.p95 = receiptP95(
            JSON.parse(await readFile(receipt, 'utf8')) as unknown,
            identity,
          );
          return attempt.p95;
        } catch (error) {
          attempt.error = error instanceof Error ? error.message : String(error);
          throw error;
        }
      };
      let judged: Pick<Result, 'verdict' | 'refused'>;
      try {
        judged = await (against === 'main' ? againstMain : againstLine)(name, take);
      } catch (error) {
        // A process that failed or a receipt that is not one is no measurement: it is never taken again.
        const failed = attempts.at(-1);
        judged = {
          verdict: `${name}: ${failed?.side ?? 'nothing'} was not measured: ${error instanceof Error ? error.message : String(error)}`,
          refused: true,
        };
      }
      results.push({ modules, company, against, attempts, ...judged });
      (judged.refused ? process.stderr : process.stdout).write(
        `workspace cohort — ${judged.verdict}\n`,
      );
    }
  }
  await writeFile(resolve(folder, 'summary.json'), `${JSON.stringify(results, null, 2)}\n`);
  const page = environment['GITHUB_STEP_SUMMARY'];
  if (page !== undefined && page !== '') await appendFile(page, `${summaryOf(results)}\n`);
  return results.some(({ refused }) => refused) ? 1 : 0;
};

/** `measure` in processes and databases of its own, on the server `DATABASE_URL` names. */
const measureInProcesses = async (
  environment: Readonly<Record<string, string | undefined>>,
  options: Omit<Options, 'run'>,
): Promise<number> =>
  await withCohortDatabases(environment['DATABASE_URL'] ?? '', (databases) =>
    measure(environment, { ...options, run: caseOn(databases) }),
  );

const reachable = async (url: string): Promise<boolean> => {
  const { hostname, port } = new URL(url);
  return await new Promise<boolean>((done) => {
    const socket = createConnection({ host: hostname, port: Number(port || 5432) });
    const finish = (answer: boolean): void => {
      socket.destroy();
      done(answer);
    };
    socket.setTimeout(1_000, () => {
      finish(false);
    });
    socket.once('connect', () => {
      finish(true);
    });
    socket.once('error', () => {
      finish(false);
    });
  });
};

/** `--main-source <checkout>`, or nothing: anything else is refused, so a misspelt option never measures less. */
const mainSourceOf = (args: readonly string[]): string | undefined => {
  if (args.length === 0) return undefined;
  const [option, folder] = args;
  if (args.length !== 2 || option !== '--main-source' || folder === undefined || folder === '')
    throw new Error('budget:workspace-cohort takes --main-source <checkout> or nothing');
  const source = resolve(folder);
  if (!existsSync(resolve(source, 'package.json')))
    throw new Error(`budget:workspace-cohort: ${folder} is no checkout of main`);
  return source;
};

/** As with the other budget commands, absence is explicit locally and a refusal in CI. */
export const main = async (
  environment: Readonly<Record<string, string | undefined>>,
  args: readonly string[] = [],
  run: typeof measureInProcesses = measureInProcesses,
  stop?: AbortSignal,
): Promise<{ readonly line: string | null; readonly code: number }> => {
  cohortMode(environment);
  const source = mainSourceOf(args);
  const url = environment['DATABASE_URL'] ?? '';
  if (url === '' || !(await reachable(url))) {
    const reason =
      url === '' ? 'DATABASE_URL is not set' : `nothing answers at ${new URL(url).host}`;
    return environment['CI'] === 'true'
      ? {
          line: `budget:workspace-cohort — ${reason}, and CI provides the database. Refusing to skip a budget.`,
          code: 1,
        }
      : {
          line: `budget:workspace-cohort — ${reason}: the workspace cohort was NOT measured.`,
          code: 0,
        };
  }
  const options = { main: source, ...(stop === undefined ? {} : { stop }) };
  return { line: null, code: await run(environment, options) };
};

if (import.meta.main) {
  const stopping = new AbortController();
  // Heard for as long as the process lives: a cancelled job is told twice, and the second must not end the cleaning.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => {
      stopping.abort(new Error(`stopped by ${signal}`));
    });
  try {
    const result = await main(process.env, Bun.argv.slice(2), measureInProcesses, stopping.signal);
    if (result.line !== null)
      (result.code === 0 ? process.stdout : process.stderr).write(`${result.line}\n`);
    process.exit(result.code);
  } catch (error) {
    process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
    process.exit(1);
  }
}
