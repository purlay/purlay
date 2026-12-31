/**
 * How the changes of who is online are told (D-136): gathered for a short window and told together, one change a
 * person, the latest. After a restart hundreds arrive in the same moment, and telling each by itself costs the square
 * of the people in frames and statements. A telling that fails is tried again while it is still what is true.
 */
import type { PresenceChange } from '@purlay/types';
import type { Logger } from '../platform/logging';
import { after } from './hub';
import type { Timers } from '../platform/timers';

/** How long changes are gathered before they are told together. */
export const PRESENCE_WINDOW_MS = 500;

/** How many times a change that could not be told is tried again, and the first wait. */
const PRESENCE_RETRIES = 3;
const PRESENCE_RETRY_MS = 1_000;

export interface PresenceTellingOptions {
  readonly timers: Timers;
  readonly log: Logger;
  /** Tells the people who share a workspace with each of these, one change a person. */
  readonly announce: (changes: readonly PresenceChange[]) => Promise<void>;
  /** How long changes are gathered; zero tells each as it happens. */
  readonly windowMs: number;
  /** Given every telling under way, for whoever waits until all are done. */
  readonly track: (telling: Promise<void>) => void;
}

export interface PresenceTelling {
  readonly tell: (change: PresenceChange) => void;
  /** Tells the window now open without waiting for it to end. */
  readonly flush: () => void;
  /**
   * The node is going: the window is told now, not dropped, since a departure in it is already out of the shared
   * record and no other node would tell it. Retries end, and a change that comes later arms no timer: it waits for
   * `flush`.
   */
  readonly stop: () => void;
  /** Whether a change is waiting to be told. */
  readonly waiting: () => boolean;
  /** How many retries are waiting. */
  readonly retrying: () => number;
}

/** A change waiting to be told, and how often telling it has failed. */
interface Gathered {
  readonly change: PresenceChange;
  readonly attempt: number;
}

export const presenceTelling = ({
  timers,
  log,
  announce,
  windowMs,
  track,
}: PresenceTellingOptions): PresenceTelling => {
  let stopped = false;
  /** The change last made for each person, until it is told: a retry only tells what is still true. */
  const latest = new Map<string, number>();
  /** Retries waiting: cancelled when the node stops. */
  const retries = new Set<() => void>();
  /** The changes gathered for the window now open. */
  const gathered = new Map<string, Gathered>();
  let cancelWindow: (() => void) | undefined;

  const forgetTold = ({ userId, version }: PresenceChange): void => {
    if (latest.get(userId) === version) latest.delete(userId);
  };
  const flush = (): void => {
    cancelWindow?.();
    cancelWindow = undefined;
    const batch = [...gathered.values()];
    gathered.clear();
    if (batch.length === 0) return;
    track(
      announce(batch.map((item) => item.change))
        .then(() => {
          for (const { change } of batch) forgetTold(change);
        })
        .catch((error: unknown) => {
          retryLater(batch, error);
        }),
    );
  };
  const gather = (change: PresenceChange, attempt: number): void => {
    // A shared record can answer out of turn: the newer change stands.
    if ((gathered.get(change.userId)?.change.version ?? -1) > change.version) return;
    latest.set(change.userId, change.version);
    gathered.set(change.userId, { change, attempt });
    if (windowMs === 0) flush();
    else if (!stopped) cancelWindow ??= after(timers, windowMs, flush);
  };
  /**
   * Not dropped: a co-member would be wrong about these people until their next change, which may be hours. Tried
   * again, a few times each, while it is still what is true (D-136 §7).
   */
  const retryLater = (batch: readonly Gathered[], error: unknown): void => {
    const again = stopped ? [] : batch.filter((item) => item.attempt < PRESENCE_RETRIES);
    const givenUp = batch.filter((item) => !again.includes(item));
    for (const [message, items] of [
      ['presence could not be told; trying again', again],
      ['presence could not be told', givenUp],
    ] as const) {
      const first = items[0];
      if (first === undefined) continue;
      log.error(message, {
        userId: first.change.userId,
        people: items.length,
        attempt: first.attempt,
        err: error,
      });
    }
    for (const { change } of givenUp) forgetTold(change);
    if (again.length === 0) return;
    const wait = PRESENCE_RETRY_MS * 2 ** Math.min(...again.map((item) => item.attempt));
    const cancel = after(timers, wait, () => {
      retries.delete(cancel);
      for (const { change, attempt } of again) {
        if (latest.get(change.userId) === change.version) gather(change, attempt + 1);
      }
    });
    retries.add(cancel);
  };

  return {
    tell: (change): void => {
      gather(change, 0);
    },
    flush,
    stop: (): void => {
      stopped = true;
      for (const cancel of retries) cancel();
      retries.clear();
      flush();
    },
    waiting: (): boolean => gathered.size > 0,
    retrying: (): number => retries.size,
  };
};
