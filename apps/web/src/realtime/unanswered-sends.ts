/** What a send without an answer has going on: the time it has left, and the one request that asks for it again. */
import type { Schedule } from '../lib/schedule';

export interface SendDeadlines {
  /** Calls `passed` after `ms`, unless the send is cancelled or given another time before. */
  readonly set: (id: string, ms: number, passed: () => void) => void;
  readonly cancel: (id: string) => void;
  readonly cancelAll: () => void;
}

export const createSendDeadlines = (schedule: Schedule): SendDeadlines => {
  const running = new Map<string, () => void>();
  const cancel = (id: string): void => {
    running.get(id)?.();
    running.delete(id);
  };
  return {
    set: (id, ms, passed): void => {
      cancel(id);
      running.set(
        id,
        schedule(() => {
          running.delete(id);
          passed();
        }, ms),
      );
    },
    cancel,
    cancelAll: (): void => {
      for (const id of [...running.keys()]) cancel(id);
    },
  };
};

export interface SecondRequests {
  /** Asks once for a send: while its request is out, asking again does nothing. */
  readonly ask: (
    id: string,
    request: (signal: AbortSignal) => Promise<void>,
    ended: () => void,
  ) => Promise<void>;
  readonly isOut: (id: string) => boolean;
  /** Ends the request, for a send the person took back. */
  readonly giveUp: (id: string) => void;
  /** Nobody waits for any of them now; what they answer is not heard. */
  readonly forgetAll: () => void;
}

export const createSecondRequests = (): SecondRequests => {
  const out = new Map<string, AbortController>();
  return {
    ask: async (id, request, ended): Promise<void> => {
      if (out.has(id)) return;
      const controller = new AbortController();
      out.set(id, controller);
      await request(controller.signal);
      if (out.get(id) !== controller) return;
      out.delete(id);
      ended();
    },
    isOut: (id) => out.has(id),
    giveUp: (id): void => {
      out.get(id)?.abort();
    },
    forgetAll: (): void => {
      out.clear();
    },
  };
};
