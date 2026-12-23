/** Makes a chunk land late on purpose, so that the order a busy machine makes once in a while is the one a test runs in. */
import { mock } from 'bun:test';

/** Far more turns than any `settle` waits: a chunk that arrives this late would be missed by a fixed number of them. */
const LATE_TURNS = 50;

/**
 * `path` is the module's whole path (`require.resolve`). Its exports are held apart from it, and it is then taken out of the
 * registry: the mock hands them over late.
 */
export const landLate = async (path: string): Promise<void> => {
  const real = { ...((await import(path)) as object) };
  Reflect.deleteProperty(require.cache, path);
  await mock.module(path, async () => {
    for (let turn = 0; turn < LATE_TURNS; turn += 1)
      await new Promise((resolve) => setTimeout(resolve, 0));
    return real;
  });
};
