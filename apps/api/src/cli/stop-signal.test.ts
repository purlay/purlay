/** A command told to stop has its time to clear away, however often it is told (D-505). */
import { expect, test } from 'bun:test';
import { join } from 'node:path';
import { stopSignal } from './stop-signal';

const COMMAND = `import { stopSignal } from ${JSON.stringify(join(import.meta.dir, 'stop-signal.ts'))};
const stopping = stopSignal();
const waiting = setTimeout(() => process.exit(9), 15_000);
stopping.addEventListener('abort', () => {
  console.log('clearing');
  setTimeout(() => {
    console.log('cleared, ' + stopping.reason.message);
    clearTimeout(waiting);
    process.exit(3);
  }, 300);
});
console.log('ready');`;

test.each([
  ['SIGINT', 'SIGINT'],
  ['SIGTERM', 'SIGTERM'],
  ['SIGHUP', 'SIGTERM'],
] as const)(
  '%s and then %s: the first is told, and the cleaning is done',
  async (first, second) => {
    const command = Bun.spawn(['bun', '--no-env-file', '-e', COMMAND], { stdout: 'pipe' });
    const signals = [first, second];
    const said: string[] = [];
    for await (const chunk of command.stdout.pipeThrough(new TextDecoderStream()))
      for (const line of chunk.trim().split('\n')) {
        said.push(line);
        const next = line.startsWith('cleared') ? undefined : signals.shift();
        if (next !== undefined) command.kill(next);
      }
    expect(said).toEqual(['ready', 'clearing', `cleared, stopped by ${first}`]);
    expect(await command.exited).toBe(3);
  },
);

// In this process, with the signals only announced: what the real ones above do in one of their own is not counted as covered.
test.each(['SIGINT', 'SIGTERM', 'SIGHUP'] as const)('%s aborts, and says which it was', (name) => {
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP'] as const;
  const before = new Map(signals.map((signal) => [signal, process.listeners(signal)]));
  const stopping = stopSignal();
  try {
    expect(stopping.aborted).toBe(false);
    process.emit(name, name);
    expect(String(stopping.reason)).toContain(`stopped by ${name}`);
  } finally {
    for (const [signal, listeners] of before)
      for (const added of process.listeners(signal).filter((one) => !listeners.includes(one)))
        process.off(signal, added);
  }
});
