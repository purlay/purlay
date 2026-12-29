/**
 * What a failed read takes off the screen (D-515). A failure that says nothing about the person's right to what is held (the
 * network, a timeout, the server's own trouble or its asking to wait) leaves it there, and it is read again by itself; a
 * refusal that does (401, 403, 404, 410 and every other) takes it away.
 */
import type { Query } from '@tanstack/react-query';
import { isApiError } from './errors';

/** The status of an answer that never came, of one timed out on, and of one asked to wait. */
const UNSAID_STATUSES: ReadonlySet<number> = new Set([0, 408, 429]);
const SERVER_TROUBLE = 500;

// Not `isTransient`, which says what is worth asking again at once: a proxy's 502 and a timed out 504 say as little of
// the right as the codes it names. No answer of 429 or 5xx takes a right away: a module off and a suspension answer 4xx.
const saysNothingOfTheRight = (error: unknown): boolean =>
  isApiError(error) && (UNSAID_STATUSES.has(error.status) || error.status >= SERVER_TROUBLE);

interface ReadState {
  readonly isError: boolean;
  readonly error: unknown;
  readonly data: unknown;
}

/**
 * Whether a read's failure takes the content's place. The one form for a branch that draws an error instead of what a
 * read holds, in place of `isError` alone.
 */
export const failureInPlace = ({ isError, error, data }: ReadState): boolean =>
  isError && (data === undefined || !saysNothingOfTheRight(error));

/** The wait before held data is first read again, doubled with each failure after it, up to the longest. */
export const HELD_READ_WAIT_MS = 2_000;
export const HELD_READ_LONGEST_WAIT_MS = 60_000;

/** The failures in a row of a query holding data over one, told apart by the count of errors it has had. */
const runs = new WeakMap<object, { readonly errors: number; readonly inARow: number }>();

// A "load more" that failed is the person's to ask again: reading every page over would take its Retry away.
const heldOverFailure = ({ state }: Query): boolean =>
  state.status === 'error' &&
  state.data !== undefined &&
  state.fetchMeta?.fetchMore === undefined &&
  saysNothingOfTheRight(state.error);

const waitOf = (query: Query): number | false => {
  if (!heldOverFailure(query)) {
    runs.delete(query);
    return false;
  }
  const { errorUpdateCount: errors, error } = query.state;
  const run = runs.get(query);
  const inARow = run === undefined ? 1 : run.inARow + (run.errors === errors ? 0 : 1);
  runs.set(query, { errors, inARow });
  const asked = isApiError(error) ? (error.retryAfter ?? 0) * 1_000 : 0;
  return Math.max(
    asked,
    Math.min(HELD_READ_WAIT_MS * 2 ** (inARow - 1), HELD_READ_LONGEST_WAIT_MS),
  );
};

/**
 * Every read's: data held over such a failure is read again after a growing wait, on coming back to the window and on
 * reconnecting. Said once, where the client is made.
 */
export const readAgainWhileHeld = {
  refetchInterval: waitOf,
  refetchOnWindowFocus: heldOverFailure,
};
