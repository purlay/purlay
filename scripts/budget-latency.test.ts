import { describe, expect, spyOn, test } from 'bun:test';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { COMMAND, main, report, spawnCommand } from './budget-latency';

describe('the latency budget’s door', () => {
  test('no database: a banner locally, a refusal in CI, and nothing run', async () => {
    let ran = false;
    const run = async (): Promise<number> => {
      ran = true;
      return await Promise.resolve(0);
    };
    expect(await main({}, [], run)).toEqual({
      line: 'budget:latency — DATABASE_URL is not set: the latency budgets were NOT measured.',
      code: 0,
    });
    expect((await main({ CI: 'true' }, [], run)).code).toBe(1);
    expect(ran).toBe(false);
  });

  test('a database that answers: the measurement runs with the arguments, and its code is the answer', async () => {
    const server = createServer();
    await new Promise<void>((resolve) => {
      server.listen(0, '127.0.0.1', resolve);
    });
    const address = server.address();
    if (address === null || typeof address === 'string') throw new Error('no port');
    const given: { readonly command: string; readonly args: readonly string[] }[] = [];
    const result = await main(
      { DATABASE_URL: `postgres://x:y@127.0.0.1:${String(address.port)}/z` },
      ['--record', 'kept.json'],
      async (command, args) => {
        given.push({ command, args });
        return await Promise.resolve(1);
      },
    );
    server.close();
    expect(given).toEqual([{ command: COMMAND, args: ['--record', 'kept.json'] }]);
    expect(result).toEqual({ line: null, code: 1 });
  });

  test('the command it spawns is the API’s own, and a process of its own gets the arguments and answers its exit code', async () => {
    expect(await Bun.file(COMMAND).exists()).toBe(true);
    // The measurement itself is held by the API's tests and the api-measurements job; what is held here is the door's wiring.
    const stub = join(tmpdir(), `latency-door-${crypto.randomUUID()}.ts`);
    const kept = join(tmpdir(), `latency-door-${crypto.randomUUID()}.json`);
    await Bun.write(
      stub,
      `const [, , , file, code] = process.argv;
       await Bun.write(file, JSON.stringify({ argv: process.argv.slice(2)}));
       process.exit(Number(code));`,
    );
    try {
      expect(await spawnCommand(stub, ['--record', kept, '3'])).toBe(3);
      expect(await Bun.file(kept).json()).toEqual({ argv: ['--record', kept, '3'] });
      expect(await spawnCommand(stub, ['--record', kept, '0'])).toBe(0);
    } finally {
      await Promise.all([Bun.file(stub).delete(), Bun.file(kept).delete()]);
    }
  });

  test('what it says goes out, or to the error stream when it fails; a run that says nothing prints nothing', () => {
    const said: string[] = [];
    const print = {
      out: (line: string): void => {
        said.push(`out: ${line}`);
      },
      error: (line: string): void => {
        said.push(`error: ${line}`);
      },
    };
    expect(report({ line: 'measured nothing', code: 0 }, print)).toBe(0);
    expect(report({ line: 'refused', code: 1 }, print)).toBe(1);
    expect(report({ line: null, code: 1 }, print)).toBe(1);
    expect(said).toEqual(['out: measured nothing', 'error: refused']);
  });
});

test('the default printer sends successful reports to stdout and refusals to stderr', () => {
  const out = spyOn(console, 'log').mockImplementation(() => undefined);
  const error = spyOn(console, 'error').mockImplementation(() => undefined);
  try {
    expect(report({ line: 'measured', code: 0 })).toBe(0);
    expect(report({ line: 'refused', code: 1 })).toBe(1);
    expect(out.mock.calls).toEqual([['measured']]);
    expect(error.mock.calls).toEqual([['refused']]);
  } finally {
    out.mockRestore();
    error.mockRestore();
  }
});
