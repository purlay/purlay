/**
 * The servers the browser budget's trials are taken against (D-505): main's and the change's, each started once as its own
 * `playwright.config.ts` starts it, with a build and a seeded world of its own, and kept up while the tests alternate between
 * them. A build and a seed for every trial took longer than most of the tests, and put a minute between two trials compared.
 */
import { rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Side } from './budget-in-turn';

/** The configuration a trial runs with, beside the checkout's own: that one without its server, which is up already. */
export const SERVED_CONFIG = 'served.config.ts';
const SERVED = `import config from './playwright.config';

export default { ...config, webServer: [] };
`;

/** Apart by more than a server takes: its own port, the next one for the API, and those the tests start servers on. */
const PORTS: Readonly<Record<Side, string>> = { change: '4173', main: '4373' };
const LOOK_EVERY_MS = 250;
/** How long a server may take to stop when it is asked to. */
const STOP_WITHIN_MS = 10_000;

export interface MeasuringRun {
  readonly project: string;
  readonly shard: number | undefined;
}

/** What `playwright.config.ts` reads to choose the measuring tests of one leg, and one side's server. */
export const measuringEnvironment = (
  side: Side,
  run: MeasuringRun,
): Readonly<Record<string, string | undefined>> => ({
  PURLAY_E2E_PROJECT: run.project,
  PURLAY_E2E_PERFORMANCE: 'only',
  PURLAY_E2E_MEASURING_SHARD: run.shard === undefined ? undefined : String(run.shard),
  PURLAY_E2E_PORT: PORTS[side],
});

/** One server, as Playwright's `webServer` describes it. */
interface ServerDefinition {
  readonly command: string;
  readonly cwd: string;
  readonly url: string;
  readonly env: Readonly<Record<string, string>>;
  readonly timeout: number;
}

const isDefinition = (value: unknown): value is ServerDefinition => {
  if (typeof value !== 'object' || value === null) return false;
  const { command, cwd, url, env, timeout } = value as Readonly<Record<string, unknown>>;
  return (
    [command, cwd, url].every((text) => typeof text === 'string') &&
    typeof env === 'object' &&
    typeof timeout === 'number'
  );
};

/** The server the checkout's own configuration starts for this leg; it is asked in a process, as the environment decides. */
const definitionIn = async (
  folder: string,
  environment: Readonly<Record<string, string | undefined>>,
): Promise<ServerDefinition> => {
  const asked = Bun.spawn(
    [
      'bun',
      '--no-env-file',
      '-e',
      "import config from './playwright.config'; console.log(JSON.stringify(config.webServer ?? []));",
    ],
    { cwd: folder, env: { ...process.env, ...environment }, stdout: 'pipe', stderr: 'inherit' },
  );
  const [text, code] = await Promise.all([new Response(asked.stdout).text(), asked.exited]);
  if (code !== 0) throw new Error(`${folder}/playwright.config.ts could not be read`);
  const servers: unknown = JSON.parse(text);
  const [server, ...more] = Array.isArray(servers) ? (servers as unknown[]) : [servers];
  if (!isDefinition(server) || more.length > 0)
    throw new Error(`${folder}/playwright.config.ts does not start one server for this leg`);
  return server;
};

const answers = async (url: string): Promise<boolean> => {
  try {
    return (await fetch(url, { signal: AbortSignal.timeout(LOOK_EVERY_MS * 4) })).ok;
  } catch {
    return false;
  }
};

export interface Servers {
  readonly stop: () => Promise<void>;
}

const start = async (
  side: Side,
  source: string,
  run: MeasuringRun,
  stopping: AbortSignal | undefined,
  stopWithin: number,
): Promise<Servers> => {
  const folder = join(source, 'apps/web');
  const environment = measuringEnvironment(side, run);
  const { command, cwd, url, env, timeout } = await definitionIn(folder, environment);
  if (await answers(url)) throw new Error(`something else already answers at ${url}`);
  // For this user alone: a checkout may lie under the shared temporary folder, as a test's does.
  await writeFile(join(folder, SERVED_CONFIG), SERVED, { mode: 0o600 });
  // `exec`: the server is the process started and not a child of its shell, so it is the one that is told to stop.
  const server = Bun.spawn(['sh', '-c', `exec ${command}`], {
    cwd: join(folder, cwd),
    env: { ...process.env, ...environment, ...env },
    stdout: 'inherit',
    stderr: 'inherit',
  });
  const stop = async (): Promise<void> => {
    server.kill('SIGTERM');
    const late = setTimeout(() => {
      server.kill('SIGKILL');
    }, stopWithin);
    await server.exited;
    clearTimeout(late);
    await rm(join(folder, SERVED_CONFIG), { force: true });
  };
  const until = performance.now() + timeout;
  let why: string | undefined;
  while (why === undefined && !(await answers(url))) {
    if (stopping?.aborted === true) why = 'the run was stopped';
    else if (server.exitCode !== null) why = `it exited with ${String(server.exitCode)}`;
    else if (performance.now() > until) why = `it did not answer in ${String(timeout / 1000)} s`;
    else await Bun.sleep(LOOK_EVERY_MS);
  }
  if (why === undefined) return { stop };
  await stop();
  throw new Error(`the server of ${side} did not start: ${why}`);
};

/** Starts main's server and the change's side by side, and answers once both do; if one does not start, neither is left. */
export const startServers = async (
  sources: Readonly<Record<Side, string>>,
  run: MeasuringRun,
  stopping?: AbortSignal,
  stopWithin = STOP_WITHIN_MS,
): Promise<Servers> => {
  const started = await Promise.allSettled([
    start('main', sources.main, run, stopping, stopWithin),
    start('change', sources.change, run, stopping, stopWithin),
  ]);
  const up = started.flatMap((one) => (one.status === 'fulfilled' ? [one.value] : []));
  const stop = async (): Promise<void> => {
    await Promise.all(up.map((server) => server.stop()));
  };
  const failed = started.find((one) => one.status === 'rejected');
  if (failed === undefined) return { stop };
  await stop();
  throw failed.reason;
};
