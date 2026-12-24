/** The servers the browser budget's trials are taken against, started as a checkout's own configuration says (D-505). */
import { afterEach, describe, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { measuringEnvironment, SERVED_CONFIG, startServers } from './budget-browser-servers';

const made: string[] = [];
afterEach(() => {
  for (const folder of made.splice(0)) rmSync(folder, { recursive: true, force: true });
});

/** A port nothing listens at. */
const freePort = async (): Promise<number> => {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;
  await server.stop(true);
  if (port === undefined) throw new Error('no port');
  return port;
};

interface Checkout {
  readonly source: string;
  readonly url: string;
}

/** A server nobody stops ends by itself: one a failing test left would hold the test's output open. */
const OWN_END = 'ended-by-itself';
const ENDS = `setTimeout(() => { require('node:fs').writeFileSync('${OWN_END}', ''); process.exit(9); }, 15_000);`;
const SILENT = 'setInterval(() => {}, 1_000);';

/** A checkout whose configuration starts `script`, a server of its own port that writes what it was started with. */
const checkout = async (script?: string, timeout = 20_000): Promise<Checkout> => {
  const source = mkdtempSync(join(tmpdir(), 'purlay-budget-servers-'));
  made.push(source);
  mkdirSync(join(source, 'apps/web'), { recursive: true });
  const port = await freePort();
  const url = `http://localhost:${String(port)}/health`;
  writeFileSync(
    join(source, 'server.ts'),
    `${ENDS}\n${
      script ??
      `await Bun.write('started.json', JSON.stringify([process.env.PURLAY_E2E_PORT, process.env.VITE_GALLERY]));
Bun.serve({ port: ${String(port)}, fetch: () => new Response('up') });
process.on('SIGTERM', async () => { await Bun.write('stopped', ''); process.exit(0); });`
    }`,
  );
  writeFileSync(
    join(source, 'apps/web/playwright.config.ts'),
    `export default { testDir: './e2e', webServer: [{ command: 'bun --no-env-file server.ts', cwd: '../..', env: { VITE_GALLERY: '1' }, url: '${url}', timeout: ${String(timeout)} }] };`,
  );
  return { source, url };
};

/** Why the servers did not start. */
const refusal = (starting: ReturnType<typeof startServers>): Promise<string> =>
  starting.then(
    () => 'they started',
    (error: unknown) => String(error),
  );

const RUN = { project: 'chromium-dark', shard: 1 };
const isUp = (url: string): Promise<boolean> =>
  fetch(url).then(
    ({ ok }) => ok,
    () => false,
  );

describe('the servers', () => {
  test('are main’s and the change’s, each as its own configuration starts it, up together until they are stopped', async () => {
    const [main, change] = [await checkout(), await checkout()];
    const servers = await startServers({ main: main.source, change: change.source }, RUN);
    try {
      for (const [side, { source, url }] of [
        ['main', main],
        ['change', change],
      ] as const) {
        expect(await isUp(url), side).toBe(true);
        expect(JSON.parse(readFileSync(join(source, 'started.json'), 'utf8'))).toEqual([
          measuringEnvironment(side, RUN)['PURLAY_E2E_PORT'],
          '1',
        ]);
        // What a trial runs with is the checkout's own, less the server that is up.
        const { default: config } = (await import(join(source, 'apps/web', SERVED_CONFIG))) as {
          default: unknown;
        };
        expect(config).toEqual({ testDir: './e2e', webServer: [] });
      }
    } finally {
      await servers.stop();
    }
    for (const { source, url } of [main, change]) {
      expect(await isUp(url)).toBe(false);
      expect(existsSync(join(source, 'stopped'))).toBe(true);
      expect(existsSync(join(source, 'apps/web', SERVED_CONFIG))).toBe(false);
    }
  });

  test('are none when one does not start: the other is stopped, and why is said', async () => {
    const main = await checkout();
    for (const [script, why] of [
      ['process.exit(7);', 'it exited with 7'],
      [SILENT, 'it did not answer in 1 s'],
    ] as const) {
      const change = await checkout(script, 1_000);
      expect(
        await refusal(startServers({ main: main.source, change: change.source }, RUN)),
      ).toContain(`the server of change did not start: ${why}`);
      expect(await isUp(main.url)).toBe(false);
      expect(existsSync(join(change.source, 'apps/web', SERVED_CONFIG))).toBe(false);
    }
  });

  test('are ended when they do not stop by themselves', async () => {
    const deaf = await checkout("process.on('SIGTERM', () => {});" + SILENT, 1_000);
    const main = await checkout();
    const starting = startServers({ main: main.source, change: deaf.source }, RUN, undefined, 200);
    expect(await refusal(starting)).toContain('it did not answer in 1 s');
    // Ended by the signal it cannot ignore, and not waited for until its own end.
    expect(existsSync(join(deaf.source, OWN_END))).toBe(false);
  });

  test('are not waited for once the run is stopped', async () => {
    const [main, change] = [await checkout(SILENT), await checkout(SILENT)];
    const stopping = new AbortController();
    const starting = startServers(
      { main: main.source, change: change.source },
      RUN,
      stopping.signal,
    );
    stopping.abort();
    expect(await refusal(starting)).toContain('the run was stopped');
  });

  test('are never one that was up before: its numbers would be another build’s', async () => {
    const [main, change] = [await checkout(), await checkout()];
    const { port } = new URL(change.url);
    const other = Bun.serve({ port: Number(port), fetch: () => new Response('another') });
    try {
      const starting = startServers({ main: main.source, change: change.source }, RUN);
      expect(await refusal(starting)).toContain('something else already answers');
    } finally {
      await other.stop(true);
    }
  });

  test('are refused from a configuration that starts none, or more than one, or does not load', async () => {
    const main = await checkout();
    for (const text of [
      'export default {};',
      "export default { webServer: [{ command: 'a' }, { command: 'b' }] };",
      "throw new Error('no');",
    ]) {
      const change = await checkout();
      writeFileSync(join(change.source, 'apps/web/playwright.config.ts'), text);
      const starting = startServers({ main: main.source, change: change.source }, RUN);
      expect(await refusal(starting)).toContain('playwright.config.ts');
    }
  });
});

describe('the environment of a side', () => {
  test('is one leg’s measuring tests, and a port of its own, whole hundreds apart', () => {
    const [main, change] = [measuringEnvironment('main', RUN), measuringEnvironment('change', RUN)];
    expect(main).toMatchObject({
      PURLAY_E2E_PROJECT: 'chromium-dark',
      PURLAY_E2E_PERFORMANCE: 'only',
      PURLAY_E2E_MEASURING_SHARD: '1',
    });
    const apart = Number(main['PURLAY_E2E_PORT']) - Number(change['PURLAY_E2E_PORT']);
    // The tests start servers up to sixty ports past their own, and the API is on the next one.
    expect(Math.abs(apart)).toBeGreaterThanOrEqual(100);
  });
});
