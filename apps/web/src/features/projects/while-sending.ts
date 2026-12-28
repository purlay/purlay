/**
 * The page guarded while changes of many items are on their way: the browser asks before it is closed or reloaded. A run belongs to
 * the module, not to the view that began it, so the count is the module's.
 */
let sending = 0;
const askBeforeLeaving = (event: BeforeUnloadEvent): void => {
  event.preventDefault();
};

/** Runs `run` with the page guarded until it ends. */
export const whileSending = async <T>(run: () => Promise<T>): Promise<T> => {
  sending += 1;
  if (sending === 1) window.addEventListener('beforeunload', askBeforeLeaving);
  try {
    return await run();
  } finally {
    sending -= 1;
    if (sending === 0) window.removeEventListener('beforeunload', askBeforeLeaving);
  }
};
