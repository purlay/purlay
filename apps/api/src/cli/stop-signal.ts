/**
 * Aborted when the process is told to stop, for a command that has something to clear away first. The signals are heard for as
 * long as the process lives: a cancelled job and a closed terminal tell it more than once, and the second must not end the
 * cleaning.
 */
export const stopSignal = (): AbortSignal => {
  const stopping = new AbortController();
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const)
    process.on(signal, () => {
      stopping.abort(new Error(`stopped by ${signal}`));
    });
  return stopping.signal;
};
