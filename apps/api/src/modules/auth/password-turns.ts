/**
 * How many passwords this process weighs or makes at once (D-179 §4). A password's hash is slow on purpose, so an
 * office that signs in together would keep a small server busy for everybody else. At most `PASSWORDS_AT_ONCE` are under
 * way; the rest wait here, before anything is counted for them and before their transaction is open, so waiting costs
 * the server nothing.
 *
 * - **Networks take turns.** The one that waits longest for a turn goes next, and gives it up after one password: a
 *   single person is weighed soon however many wait from an office. A network is the limits' own (`limitKeyFor`).
 * - **The line is bounded**: for one network, so it cannot take every place; in all, so nobody can make it endless; and
 *   in time. Past any of them it is a `429` with `Retry-After` and `MANY_SIGNING_IN` for its reason: no attempt was made.
 * - **Whoever hangs up is gone from it**, neither counted nor weighed, and a server that stops lets everybody waiting go.
 *
 * One request takes one turn. A second one taken while the first is held would wait for itself where every other holder
 * does the same, so a turn is taken in the outermost place that needs it and nowhere below.
 */
import { MANY_SIGNING_IN } from '@purlay/types';
import { hashPassword } from 'better-auth/crypto';
import type { Network } from '../../platform/client-key';
import { AppError } from '../../platform/errors';
import { systemTimers, type Timers } from '../../platform/timers';
import type { Throttled } from './password-attempts';

/** Passwords weighed or made at once in one process. */
export const PASSWORDS_AT_ONCE = 2;
/** Requests of one network that may wait. */
export const WAITING_PER_NETWORK = 100;
/** Requests that may wait in all. */
export const WAITING_IN_ALL = 400;
/** The longest wait: well inside the thirty seconds after which the server closes a silent connection. */
export const LONGEST_WAIT_MS = 15_000;

/** Whoever asks for a turn. */
export interface Asker {
  /** Their network, as the limits key it (`limitKeyFor`). */
  readonly network: Network;
  /** Aborts when they hang up. */
  readonly signal?: AbortSignal | undefined;
}

/** A turn taken. Given back once; again is nothing. */
export interface Turn {
  readonly release: () => void;
}

export interface PasswordTurns {
  readonly take: (asker: Asker) => Promise<Turn | Throttled>;
  /** The server stops: everybody waiting is let go, and nobody waits again. */
  readonly close: () => void;
}

const LATER: Throttled = { retryAfterSeconds: LONGEST_WAIT_MS / 1000 };

type Waiting = (outcome: Turn | Throttled) => void;

export const passwordTurns = ({
  atOnce = PASSWORDS_AT_ONCE,
  timers = systemTimers,
}: { readonly atOnce?: number; readonly timers?: Timers } = {}): PasswordTurns => {
  /** Those who wait, by network; the network whose turn is next stands first. */
  const line = new Map<string, Waiting[]>();
  let underWay = 0;
  let waiting = 0;
  let closed = false;

  const next = (): Waiting | undefined => {
    const [first] = line;
    if (first === undefined) return undefined;
    const [network, asking] = first;
    const chosen = asking.shift();
    // To the end of the line with those it has left: another network goes next.
    line.delete(network);
    if (asking.length > 0) line.set(network, asking);
    return chosen;
  };

  const turn = (): Turn => {
    let held = true;
    return {
      release: (): void => {
        if (!held) return;
        held = false;
        const after = next();
        // Handed on, never freed and taken again: a newcomer cannot slip in between.
        if (after === undefined) underWay -= 1;
        else after(turn());
      },
    };
  };

  const leave = (network: Network, who: Waiting): void => {
    const left = (line.get(network) ?? []).filter((each) => each !== who);
    if (left.length === 0) line.delete(network);
    else line.set(network, left);
  };

  const take: PasswordTurns['take'] = async ({ network, signal }) => {
    if (closed || signal?.aborted === true) return LATER;
    if (underWay < atOnce) {
      underWay += 1;
      return turn();
    }
    const ofNetwork = line.get(network) ?? [];
    if (waiting >= WAITING_IN_ALL || ofNetwork.length >= WAITING_PER_NETWORK) return LATER;
    const { promise, resolve } = Promise.withResolvers<Turn | Throttled>();
    const giveUp = (): void => {
      leave(network, resolve);
      resolve(LATER);
    };
    line.set(network, [...ofNetwork, resolve]);
    waiting += 1;
    const timer = timers.set(giveUp, LONGEST_WAIT_MS);
    signal?.addEventListener('abort', giveUp, { once: true });
    try {
      return await promise;
    } finally {
      waiting -= 1;
      timers.clear(timer);
      signal?.removeEventListener('abort', giveUp);
    }
  };

  const close = (): void => {
    closed = true;
    const all = [...line.values()].flat();
    line.clear();
    for (const each of all) each(LATER);
  };

  return { take, close };
};

/** What a request that got no turn is told. */
export const NO_TURN = 'Many people are signing in at once. Wait a little, then try again.';

/** A turn, or the refusal thrown. */
export const takenTurn = async (turns: PasswordTurns, asker: Asker): Promise<Turn> => {
  const turn = await turns.take(asker);
  if ('retryAfterSeconds' in turn) {
    throw new AppError(
      { code: 'RATE_LIMITED', message: NO_TURN, details: { reason: MANY_SIGNING_IN } },
      { retryAfterSeconds: turn.retryAfterSeconds },
    );
  }
  return turn;
};

/** A new password's hash, made in turn. */
export const hashedInTurn = async (
  turns: PasswordTurns,
  asker: Asker,
  password: string,
): Promise<string> => {
  const turn = await takenTurn(turns, asker);
  try {
    return await hashPassword(password);
  } finally {
    turn.release();
  }
};
