/**
 * Who carries a send that has no answer yet (D-82).
 *
 * **One rule: a send has one carrier, and the newest takes it over from the one before.** A carrier is what the answer is
 * waited from: the socket, until the send's three seconds are out; a request over HTTP, on its way or waiting its turn; a
 * wait, for a send that must not go yet. To give a send to another carrier, or to settle it, is to let go of the one it has.
 * So nothing asks what else is out.
 */
import { MESSAGE_ID_SKEW, MESSAGE_SEND_LIFE_MS, messageIdTime } from '@purlay/types';
import { UNREACHED, type FailureCode } from '../data/failure';
import type { Schedule } from '../lib/schedule';

export interface Carriers {
  /** The send waits; `run` is called unless another carrier takes it, or it is settled, within `ms`. */
  readonly wait: (id: string, ms: number, run: () => void) => void;
  /** A request carries the send, and is aborted when it is let go of. */
  readonly request: (id: string) => AbortSignal;
  readonly release: (id: string) => void;
  readonly releaseAll: () => void;
}

export const createCarriers = (schedule: Schedule): Carriers => {
  const carrying = new Map<string, () => void>();
  const release = (id: string): void => {
    const letGo = carrying.get(id);
    carrying.delete(id);
    letGo?.();
  };
  return {
    wait: (id, ms, run): void => {
      release(id);
      carrying.set(id, schedule(run, ms));
    },
    request: (id): AbortSignal => {
      release(id);
      const request = new AbortController();
      carrying.set(id, () => {
        request.abort();
      });
      return request.signal;
    },
    release,
    releaseAll: (): void => {
      for (const id of [...carrying.keys()]) release(id);
    },
  };
};

/**
 * One after the other, in the order they came: the sends asked for again over HTTP. A server that stands still is asked by each
 * client for one of them at a time, as the socket asks it. One let go of before its turn is passed over.
 */
export const createTurns = (): ((run: () => Promise<void>, signal: AbortSignal) => void) => {
  let last = Promise.resolve();
  return (run, signal): void => {
    const turn = async (): Promise<void> => {
      if (!signal.aborted) await run();
    };
    last = last.then(turn, turn);
  };
};

/** No answer yet: still on its way, or shown as failed for want of one. What the server refused has its answer. */
export const isUnanswered = (send: {
  readonly delivery: string;
  readonly reason: FailureCode | null;
}): boolean =>
  send.delivery === 'sending' ||
  (send.delivery === 'failed' &&
    send.reason !== null &&
    (send.reason === 'TIMEOUT' || UNREACHED.has(send.reason)));

/**
 * How long until no copy sent under this id can still be stored. The server looks at an id's age as it begins on a copy, not
 * as it stores it: one it began on in time may be stored after the id is refused as too old, and a new id would then
 * make a second message.
 */
export const untilNoCopyIsStored = (id: string, now: Date): number =>
  messageIdTime(id) + MESSAGE_ID_SKEW.behindMs + MESSAGE_SEND_LIFE_MS - now.getTime();
