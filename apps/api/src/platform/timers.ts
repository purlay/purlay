/**
 * A timer, injected so a thirty-day expiry can be tested without thirty days.
 *
 * `clear` is a method so a timer whose handle is more specific than `unknown`
 * (the runtime's) is accepted where any is: the handle only ever goes back to the
 * `Timers` that made it.
 */
export interface Timers<Handle = unknown> {
  set(callback: () => void, ms: number): Handle;
  clear(handle: Handle): void;
}

const runtimeTimers: Timers<ReturnType<typeof setTimeout>> = {
  set: (callback, ms) => setTimeout(callback, ms),
  clear: (handle) => {
    clearTimeout(handle);
  },
};

export const systemTimers: Timers = runtimeTimers;
