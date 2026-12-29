/**
 * One whole pass of a worker as the build starts it, for a module's integration test. A pass cannot be had by starting the
 * loop and stopping it at once: a stopping process starts on no further workspace (`perWorkspaceWorker`), so the stop has to
 * come after the pass has ended, which is when the loop asks for its next one.
 */
import {
  startWorkers,
  type RunningWorker,
  type WorkersDependencies,
} from '../modules/workers/module-workers';

/** Runs the first iteration of `worker` to its end and answers what it counted as failed. */
export const runOnePass = async (
  worker: RunningWorker,
  dependencies: Omit<WorkersDependencies, 'failures' | 'later'>,
): Promise<readonly unknown[]> => {
  const failures: unknown[] = [];
  const ended = Promise.withResolvers<undefined>();
  const workers = startWorkers([worker], {
    ...dependencies,
    failures: {
      inc: (labels): void => {
        failures.push(labels);
      },
    },
    // The next iteration is never started; asking for it says the first is over.
    later: () => {
      ended.resolve(undefined);
      return (): void => undefined;
    },
  });
  await ended.promise;
  await workers.stop();
  return failures;
};
