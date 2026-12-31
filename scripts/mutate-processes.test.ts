/**
 * Nothing the mutation runner starts outlives the run (#1859): a test starts processes of its own (an API node), and one left
 * behind keeps its CPU and its database session. Each grandchild here ignores SIGINT, SIGTERM and SIGHUP and holds a socket
 * to the test, so that its end is an event the kernel tells: nothing is looked for by name, and nothing is polled. It ends
 * itself when the test's process is gone and the socket with it, so a red run, cut at its first failure, leaves nothing.
 */
import { afterAll, describe, expect, test } from 'bun:test';
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runMutations, type Mutation } from './mutate';

const roots: string[] = [];
/** A red run fails here, well before the runner's own limit for a mutation. */
const LIMIT_MS = 15_000;

afterAll(() => {
  for (const root of roots) rmSync(root, { recursive: true, force: true });
});

const mutation: Mutation = {
  id: 'guard-removed',
  why: 'the probe behaves as the mutant of its test would',
  file: 'guard.ts',
  find: 'export const guarded = true;',
  replace: 'export const guarded = false;',
  tests: ['guard.ts'],
};

/** Says where the test is to be told of it, then stays: its socket closes only when it is ended. */
const grandchild = (port: number): string => `
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(signal, () => {});
await Bun.connect({ hostname: '127.0.0.1', port: ${String(port)}, socket: { data() {}, close: () => process.exit() } }).then((socket) => {
  socket.write('here');
  console.log('ready');
});
setInterval(() => {}, 60_000);
`;

/** A repository whose mutated run starts a grandchild and then does `then`; unmutated, it passes at once. */
const aRepository = (port: number, then: string): string => {
  const root = mkdtempSync(join(tmpdir(), 'purlay-mutate-fixture-'));
  roots.push(root);
  writeFileSync(join(root, 'guard.ts'), `${mutation.find}\n`);
  writeFileSync(join(root, 'grandchild.ts'), grandchild(port));
  writeFileSync(
    join(root, 'probe.ts'),
    `import { guarded } from './guard';
if (!guarded) {
  const started = Bun.spawn([process.execPath, '--no-env-file', 'grandchild.ts'], { stdio: ['ignore', 'pipe', 'ignore'] });
  await started.stdout.getReader().read();
  ${then}
}
`,
  );
  return root;
};

const COMMAND = [process.execPath, '--no-env-file', 'probe.ts'];
const STAYS = 'await started.exited;';

interface Watch {
  readonly port: number;
  readonly started: Promise<unknown>;
  readonly ended: Promise<unknown>;
  readonly stop: () => void;
}

/** Where a grandchild reports itself: `started` when it has, `ended` when its socket closes. */
const aWatch = (): Watch => {
  const started = Promise.withResolvers<string>();
  const ended = Promise.withResolvers<string>();
  const server = Bun.listen({
    hostname: '127.0.0.1',
    port: 0,
    socket: {
      data: () => {
        started.resolve('started');
      },
      close: () => {
        ended.resolve('ended');
      },
    },
  });
  return {
    port: server.port,
    started: started.promise,
    ended: ended.promise,
    stop: (): void => {
      server.stop(true);
    },
  };
};

/** The runner in a process of its own, with a temporary directory of its own to leave things in. */
const aRunner = (root: string): { runner: Bun.Subprocess; temporary: string } => {
  const temporary = mkdtempSync(join(tmpdir(), 'purlay-mutate-fixture-'));
  roots.push(temporary);
  const driver = join(root, 'driver.ts');
  writeFileSync(
    driver,
    `import { runMutations } from ${JSON.stringify(join(import.meta.dir, 'mutate.ts'))};
await runMutations(${JSON.stringify({ root, mutations: [mutation], command: COMMAND })});
`,
  );
  const runner = Bun.spawn([process.execPath, '--no-env-file', driver], {
    env: { ...Bun.env, TMPDIR: temporary },
    stdio: ['ignore', 'ignore', 'ignore'],
  });
  return { runner, temporary };
};

describe('the processes a mutation run starts', () => {
  test(
    'end with a run stopped at its time limit, the grandchildren too',
    async () => {
      const watch = aWatch();
      const verdicts = await runMutations({
        root: aRepository(watch.port, STAYS),
        mutations: [mutation],
        command: COMMAND,
        timeoutMs: 3_000,
      });
      expect(verdicts.map((verdict) => verdict.outcome)).toEqual(['timed-out']);
      await watch.started;
      await watch.ended;
      watch.stop();
    },
    LIMIT_MS,
  );

  test(
    'end with a run that finished and left one behind',
    async () => {
      const watch = aWatch();
      const verdicts = await runMutations({
        root: aRepository(watch.port, 'process.exit(1);'),
        mutations: [mutation],
        command: COMMAND,
      });
      expect(verdicts.map((verdict) => verdict.outcome)).toEqual(['caught']);
      await watch.started;
      await watch.ended;
      watch.stop();
    },
    LIMIT_MS,
  );

  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    test(
      `end when the runner is told to stop by ${signal}, and its copy goes with it`,
      async () => {
        const watch = aWatch();
        const { runner, temporary } = aRunner(aRepository(watch.port, STAYS));
        await watch.started;
        runner.kill(signal);
        await runner.exited;
        expect(runner.signalCode).toBe(signal);
        await watch.ended;
        expect(readdirSync(temporary)).toEqual([]);
        watch.stop();
      },
      LIMIT_MS,
    );
  }

  // The same in this process, where coverage sees it: a listener of the test's own keeps the signal sent on from ending it.
  test(
    'are ended, and the copy removed, before the signal is sent on',
    async () => {
      const watch = aWatch();
      const sentOn = Promise.withResolvers<string>();
      let heard = 0;
      const hold = (): void => {
        // Once as it is raised here, once as the runner sends it on.
        heard += 1;
        if (heard === 2) sentOn.resolve('sent on');
      };
      process.on('SIGHUP', hold);
      // The run itself goes on here, where it would have died, and finds its copy gone.
      const run = runMutations({
        root: aRepository(watch.port, STAYS),
        mutations: [mutation],
        command: COMMAND,
      }).then(
        () => 'judged',
        () => 'its copy was gone',
      );
      await watch.started;
      process.emit('SIGHUP', 'SIGHUP');
      expect(await sentOn.promise).toBe('sent on');
      await watch.ended;
      expect(await run).toBe('its copy was gone');
      process.off('SIGHUP', hold);
      watch.stop();
    },
    LIMIT_MS,
  );

  test('a copy that could not be made whole is not left behind', async () => {
    const root = aRepository(0, STAYS);
    mkdirSync(join(root, 'locked'));
    chmodSync(join(root, 'locked'), 0o000);
    const { runner, temporary } = aRunner(root);
    expect(await runner.exited).not.toBe(0);
    chmodSync(join(root, 'locked'), 0o700);
    expect(readdirSync(temporary)).toEqual([]);
  });
});
