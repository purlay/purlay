/** The demo server told to stop leaves nothing it started running, however far it got (D-505). */
import { expect, spyOn, test } from 'bun:test';
import { join } from 'node:path';
import { endingItsChildren } from './demo-children';

// The child shares its parent's output, which therefore ends only once both are gone; left alone it says so and ends.
const CHILD = `setTimeout(() => { console.log('left running'); process.exit(9); }, 15_000); console.log('child up');`;
const PARENT = `import { endingItsChildren } from ${JSON.stringify(join(import.meta.dir, 'demo-children.ts'))};
endingItsChildren().hold(Bun.spawn(['bun', '--no-env-file', '-e', ${JSON.stringify(CHILD)}], { stdout: 'inherit' }));
setInterval(() => {}, 1_000);`;

test.each(['SIGINT', 'SIGTERM'] as const)(
  '%s ends the process and what it started',
  async (signal) => {
    const parent = Bun.spawn(['bun', '--no-env-file', '-e', PARENT], { stdout: 'pipe' });
    let said = '';
    for await (const chunk of parent.stdout.pipeThrough(new TextDecoderStream())) {
      const first = !said.includes('child up');
      said += chunk;
      if (first && said.includes('child up')) parent.kill(signal);
    }
    expect(said.trim()).toBe('child up');
    expect(await parent.exited).toBe(0);
  },
  30_000,
);

// In this process, with the signals only announced: what the real ones above do in one of their own is not counted as covered.
test.each(['SIGINT', 'SIGTERM'] as const)(
  '%s: what is held is ended, then what else there is to close, then the process',
  async (signal) => {
    const signals = ['SIGINT', 'SIGTERM'] as const;
    const before = new Map(signals.map((name) => [name, process.listeners(name)]));
    const done: string[] = [];
    const exited = Promise.withResolvers<undefined>();
    const held = endingItsChildren((code) => {
      done.push(`exit ${String(code)}`);
      exited.resolve(undefined);
    });
    try {
      held.hold({ kill: () => done.push('child') });
      held.closingWith(() => {
        done.push('closed');
        return Promise.resolve();
      });
      process.emit(signal, signal);
      await exited.promise;
      expect(done).toEqual(['child', 'closed', 'exit 0']);
    } finally {
      for (const [name, listeners] of before)
        for (const added of process.listeners(name).filter((one) => !listeners.includes(one)))
          process.off(name, added);
    }
  },
);

test('with nothing to close and no other way out given, it ends the processes and exits', async () => {
  const signals = ['SIGINT', 'SIGTERM'] as const;
  const before = new Map(signals.map((name) => [name, process.listeners(name)]));
  const exit = spyOn(process, 'exit').mockImplementation(() => undefined as never);
  const done: string[] = [];
  try {
    const held = endingItsChildren();
    held.hold({ kill: () => done.push('child') });
    await held.end();
    expect(done).toEqual(['child']);
    expect(exit.mock.calls).toEqual([[0]]);
  } finally {
    exit.mockRestore();
    for (const [name, listeners] of before)
      for (const added of process.listeners(name).filter((one) => !listeners.includes(one)))
        process.off(name, added);
  }
});
