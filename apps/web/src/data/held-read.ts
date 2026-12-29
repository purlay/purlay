/**
 * What a failed read takes off the screen (D-515). A refusal of the right to what is held, or of a thing that is gone (401,
 * 403, 404, 410), takes it out of the cache where the client hears of the failure, so nothing later can draw it. A failure
 * that says nothing about the right (the network, a timeout, the server's own trouble or its asking to wait, a step the
 * person has yet to take) leaves it there, and it is read again by itself.
 */
import { useQueryClient, type Query, type QueryClient, type QueryKey } from '@tanstack/react-query';
import type { Clock } from '../lib/clock';
import { isApiError, type ApiErrorCode } from './errors';

/** The status of an answer that never came, of one timed out on, and of one asked to wait. */
const UNSAID_STATUSES: ReadonlySet<number> = new Set([0, 408, 429]);
const SERVER_TROUBLE = 500;
/** The session ended, the right is not theirs, the thing is not there or no longer. */
const REFUSED_STATUSES: ReadonlySet<number> = new Set([401, 403, 404, 410]);
/** A `403` that asks something of the person and takes nothing from them: a password said again, a second factor. */
const STEPS_TO_TAKE: ReadonlySet<ApiErrorCode> = new Set([
  'REAUTHENTICATION_REQUIRED',
  'TWO_FACTOR_REQUIRED',
]);

// Not `isTransient`, which says what is worth asking again at once: a proxy's 502 and a timed out 504 say as little of
// the right as the codes it names. No answer of 429 or 5xx takes a right away: a module off and a suspension answer 4xx.
const saysNothingOfTheRight = (error: unknown): boolean =>
  isApiError(error) &&
  (UNSAID_STATUSES.has(error.status) ||
    error.status >= SERVER_TROUBLE ||
    STEPS_TO_TAKE.has(error.code));

const takesContent = (error: unknown): boolean =>
  isApiError(error) && REFUSED_STATUSES.has(error.status) && !STEPS_TO_TAKE.has(error.code);

/**
 * Takes what a read holds out of the cache where its answer refuses it, told once of every failed read. A further page not
 * found is a cursor gone, not the list.
 */
export const dropRefused = (query: Query<unknown, unknown, unknown>, error: unknown): void => {
  if (!isApiError(error) || !takesContent(error) || query.state.data === undefined) return;
  if (query.state.fetchMeta?.fetchMore !== undefined && error.status === 404) return;
  query.setState({ data: undefined, dataUpdatedAt: 0 });
};

/**
 * Puts back what a change painted over once it is refused, only where something is still held: a read refused meanwhile has
 * taken it out of the cache, and it must not be drawn again.
 */
export const putBack = (client: QueryClient, queryKey: QueryKey, before: unknown): void => {
  client.setQueryData(queryKey, (held: unknown) => (held === undefined ? undefined : before));
};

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

/** The failures in a row of a query holding data over one, told apart by the count of errors it has had, and its wait. */
const runs = new WeakMap<
  object,
  { readonly errors: number; readonly inARow: number; readonly wait: number }
>();

/** How long the server asked to be left alone, in milliseconds; none is zero. */
const askedToWait = (error: unknown): number =>
  isApiError(error) ? (error.retryAfter ?? 0) * 1_000 : 0;

const stillWaiting = ({ state }: Query, clock: Clock): boolean =>
  clock.now().getTime() < state.errorUpdatedAt + askedToWait(state.error);

// A "load more" that failed is the person's to ask again: reading every page over would take its Retry away.
const heldOverFailure = ({ state }: Query): boolean =>
  state.status === 'error' &&
  state.data !== undefined &&
  state.fetchMeta?.fetchMore === undefined &&
  saysNothingOfTheRight(state.error);

const waitOf =
  (random: () => number) =>
  (query: Query): number | false => {
    if (!heldOverFailure(query)) {
      runs.delete(query);
      return false;
    }
    const { errorUpdateCount: errors, error } = query.state;
    const run = runs.get(query);
    // Said once for each error: a wait drawn again on every look would set the timer anew each time.
    if (run?.errors === errors) return run.wait;
    const inARow = (run?.inARow ?? 0) + 1;
    const grown = Math.min(HELD_READ_WAIT_MS * 2 ** (inARow - 1), HELD_READ_LONGEST_WAIT_MS);
    // And up to half as long again, so that those refused together do not all ask together.
    const wait = Math.max(askedToWait(error), grown) + Math.floor((random() * grown) / 2);
    runs.set(query, { errors, inARow, wait });
    return wait;
  };

/**
 * Every read's: data held over such a failure is read again after a growing wait, on coming back to the window and on
 * reconnecting, never sooner than the server asked. A request that was asked to wait is not retried at once either. Said
 * once, where the client is made.
 */
export const readAgainWhileHeld = (
  random: () => number,
  clock: Clock,
): {
  readonly refetchInterval: (query: Query) => number | false;
  readonly refetchOnWindowFocus: (query: Query) => boolean;
  readonly refetchOnReconnect: (query: Query) => boolean;
} => ({
  refetchInterval: waitOf(random),
  refetchOnWindowFocus: (query) => heldOverFailure(query) && !stillWaiting(query, clock),
  refetchOnReconnect: (query) => !stillWaiting(query, clock),
});

/** Whether a failure may be asked again at once: not where the server asked for a wait. */
export const mayRetryAtOnce = (error: unknown): boolean => askedToWait(error) === 0;

/**
 * Whether what a read holds is old enough to be said so: a second read in a row has failed over it. It reads the failure's
 * time, so its caller is drawn again at each.
 */
export const useStaleRead = (
  queryKey: QueryKey,
  read: { readonly isError: boolean; readonly data: unknown; readonly errorUpdatedAt: number },
): boolean => {
  const client = useQueryClient();
  if (!read.isError || read.data === undefined || read.errorUpdatedAt === 0) return false;
  const query = client.getQueryCache().find({ queryKey, exact: true });
  return query !== undefined && (runs.get(query)?.inARow ?? 0) >= 2;
};
