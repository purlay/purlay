/**
 * Many items sent to the server (D-511): as many in a request as it takes, one request after another, and what became of each item
 * in the order they were given.
 *
 * - **An answer that was lost** is asked for by the same request once more: what the first one did is answered as done.
 * - **A request too large** (`413`) wrote nothing: it is sent again in halves, and the rest in parts of that size.
 * - **A server that names a time to come back** is given it, once for each request. There is no pace of our own: two runs share one
 *   budget, and each would count without the other (#2426).
 * - **Anything else refused whole** every item after it would meet too: the run stops there, and the rest is left.
 * - **A run ends with its person** (`here`): nothing of theirs is sent once they have left the page.
 */
import { WORK_ITEMS_PER_REQUEST_MAX, type AppErrorBody } from '@purlay/types';
import { ApiError, isApiError, isUnconfirmedMutation } from '../../data/errors';
import { apiErrorOf } from '../../data/http';
import { browserSchedule, type Schedule } from '../../lib/schedule';

/** An item of an answer: as asked, or refused with the reason its own request would have given. */
interface Result {
  readonly itemId: string;
  readonly outcome: 'changed' | 'unchanged' | 'refused';
}
interface RefusedItem extends Result {
  readonly outcome: 'refused';
  readonly error: AppErrorBody;
}
/** What an answer says of an item that is as asked. */
type AsAsked<Each extends Result> = Exclude<Each, { readonly outcome: 'refused' }>;

/** What became of one item. */
export type ManyEnd<Done> =
  /** `again`: answered by a request sent twice, whose first may have done it, so `unchanged` may be this run's own doing. */
  | { readonly kind: 'done'; readonly answer: Done; readonly again: boolean }
  | { readonly kind: 'refused'; readonly failure: ApiError }
  /** The run stopped: `asked` where its request went out and no answer came, so nobody here knows; `failure` is what stopped it. */
  | { readonly kind: 'left'; readonly failure: unknown; readonly asked: boolean };

/** The longest a server's time to come back is waited for: past it the person is told instead. */
const WAIT_MAX_SECONDS = 60;

interface Sending<Item, Each extends Result> {
  readonly send: (part: readonly Item[]) => Promise<{ readonly results: readonly Each[] }>;
  /** Whether the person who asked is still on the page. */
  readonly here: () => boolean;
  /** How long an item is in the request's body, where the body has a limit of its own. */
  readonly room?: { readonly bytesOf: (item: Item) => number; readonly max: number };
  /** Told how many are answered while more are to come, and before a wait. */
  readonly onProgress?: ((done: number) => void) | undefined;
  readonly schedule?: Schedule;
}

/** How long the server asks to be left alone, in ms; null for a failure no wait mends. */
const waitOf = (failure: unknown): number | null =>
  isApiError(failure) &&
  (failure.status === 429 || failure.status === 503) &&
  failure.retryAfter !== null &&
  failure.retryAfter <= WAIT_MAX_SECONDS
    ? failure.retryAfter * 1_000
    : null;

const unreadable = (): ApiError =>
  new ApiError(200, 'MALFORMED', 'The answer does not say what became of every item.');

/** The items from `at` that go together: at most `most`, and no more than the body has room for; always one. */
const partFrom = <Item>(
  items: readonly Item[],
  at: number,
  most: number,
  room: Sending<Item, Result>['room'],
): readonly Item[] => {
  const part = items.slice(at, at + most);
  if (room === undefined) return part;
  let bytes = 0;
  const fits = part.findIndex((item) => {
    bytes += room.bytesOf(item);
    return bytes > room.max;
  });
  return fits === -1 ? part : part.slice(0, Math.max(fits, 1));
};

type Answered<Each> =
  | { readonly results: readonly Each[]; readonly again: boolean }
  | { readonly failure: unknown; readonly asked: boolean };

/** One request, sent once more after a lost answer and once more after a wait the server asked for. */
const answerOf = async <Item, Each extends Result>(
  part: readonly Item[],
  { send, here, schedule = browserSchedule }: Sending<Item, Each>,
  waiting: () => void,
): Promise<Answered<Each>> => {
  let lost = false;
  let waited = false;
  while (here()) {
    try {
      const { results } = await send(part);
      // Read by its place: an answer of another length says nothing of any item.
      if (results.length !== part.length) throw unreadable();
      return { results, again: lost };
    } catch (failure) {
      const wait = waitOf(failure);
      const unknown = isUnconfirmedMutation(failure);
      if (wait !== null && !waited) {
        waited = true;
        waiting();
        await new Promise<void>((resolve) => {
          schedule(resolve, wait);
        });
      } else if (unknown && !lost) lost = true;
      else return { failure, asked: unknown || lost };
    }
  }
  return { failure: null, asked: lost };
};

const isRefused = (result: Result): result is RefusedItem => result.outcome === 'refused';
const isAsAsked = <Each extends Result>(result: Each): result is AsAsked<Each> =>
  !isRefused(result);

const endOf = <Each extends Result>(result: Each, again: boolean): ManyEnd<AsAsked<Each>> => {
  if (isAsAsked(result)) return { kind: 'done', answer: result, again };
  return {
    kind: 'refused',
    failure: isRefused(result) ? apiErrorOf(200, result.error) : unreadable(),
  };
};

export const sendMany = async <Item, Each extends Result>(
  items: readonly Item[],
  sent: Sending<Item, Each>,
): Promise<readonly ManyEnd<AsAsked<Each>>[]> => {
  const ends: ManyEnd<AsAsked<Each>>[] = [];
  const progress = (): void => sent.onProgress?.(ends.length);
  let most = WORK_ITEMS_PER_REQUEST_MAX;
  while (ends.length < items.length) {
    const part = partFrom(items, ends.length, most, sent.room);
    const answered = await answerOf(part, sent, progress);
    if ('results' in answered) {
      ends.push(...answered.results.map((result) => endOf(result, answered.again)));
      if (ends.length < items.length) progress();
      continue;
    }
    const { failure, asked } = answered;
    if (isApiError(failure) && failure.code === 'PAYLOAD_TOO_LARGE' && part.length > 1) {
      most = Math.ceil(part.length / 2);
      continue;
    }
    const upTo = ends.length + part.length;
    while (ends.length < items.length)
      ends.push({ kind: 'left', failure, asked: asked && ends.length < upTo });
  }
  return ends;
};

const encoder = new TextEncoder();

/** How long a value is in a JSON body, with the comma after it. */
export const jsonBytes = (value: unknown): number =>
  encoder.encode(JSON.stringify(value)).length + 1;
