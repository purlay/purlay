/**
 * The person's last changes in Projects, in the order they were made, for Cmd/Ctrl+Z to take back one by one (D-530). Kept by
 * this page alone, for the workspace on screen: a reload, a sign-out and another workspace forget them, and so does time.
 *
 * A change takes its place as it is sent, not as it is answered: a press while its answer is on its way is about that change,
 * and waits for it. Refused, the press is over, and no older change is taken back in its stead. Each press takes the newest
 * place no press has taken, and they are taken back one after another.
 *
 * What is offered in a toast and what the key takes back are one: used by either, it is gone from both.
 */
import { forgetWithPerson } from '../../../lib/page-person';
import { systemClock } from '../../../system-clock';

/** How many changes are kept, and how long one may still be taken back by the key. */
export const LAST_CHANGES_MAX = 20;
export const LAST_CHANGES_MS = 10 * 60_000;
/**
 * How long a press waits for an answer before the next press may be done. A write is given up long before
 * (`WRITE_DEADLINE_MS`); a read is not bounded, and offline it waits for the connection.
 */
export const LONGEST_WAIT_MS = 60_000;

/** How taking a change back ended: `undone`, to be said for it; `said`, what became of it was said in words of its own. */
export type UndoEnd = 'undone' | 'said';
/** Takes one change back, asking first whether what it left is still there. */
export type TakeBack = () => Promise<UndoEnd>;

/**
 * What a change offers: `by`, which tells it from another; `run`, what a press does; `gone`, the toast that offers it away;
 * `failed`, for a `run` that broke off, called once the change may be offered again.
 */
interface Offer {
  readonly by: TakeBack;
  readonly run: () => Promise<void>;
  readonly gone: () => void;
  readonly failed: (failure: unknown) => void;
}

/** What had no answer in time: the change a press waited for, which is as it was, or the Undo itself, of which nobody knows. */
export type Unanswered = 'change' | 'undo';

interface Place {
  offer: Offer | null;
  /** How many answers it still waits for: a change sent again keeps the place of the first. */
  waits: number;
  /** When it was offered, by the page's clock. */
  at: number;
  forgotten: boolean;
  /** Which change it was, counted: its place among the others. */
  readonly nth: number;
  readonly ended: Promise<undefined>;
  readonly end: () => void;
}

let made = 0;
const aPlace = (): Place => {
  const { promise: ended, resolve } = Promise.withResolvers<undefined>();
  const end = (): void => {
    resolve(undefined);
  };
  return { offer: null, waits: 0, at: 0, forgotten: false, nth: ++made, ended, end };
};

/** The places no press has taken, the newest last; and those a press has taken whose change is still on its way. */
let places: readonly Place[] = [];
const taken = new Set<Place>();
/** The change whose end is being told at this moment: what is offered or sent meanwhile is its own. */
let telling: Place | null = null;
/** Where what an Undo sends is told: it is no change of the person's to be taken back in turn. */
const UNDOING = aPlace();
/** The last press still being done. */
let running: Promise<void> | null = null;
let onScreen: string | null = null;
const used = new WeakSet<TakeBack>();

const forgetAll = (): void => {
  for (const place of [...places, ...taken]) place.forgotten = true;
  places = [];
  running = null;
};
forgetWithPerson(forgetAll);

const now = (): number => systemClock.now().getTime();

const keep = (): Place => {
  const place = aPlace();
  places = [...places, place].slice(-LAST_CHANGES_MAX);
  return place;
};
const drop = (place: Place): void => {
  places = places.filter((each) => each !== place);
};

const during = <Result>(place: Place, run: () => Result): Result => {
  const before = telling;
  telling = place;
  try {
    return run();
  } finally {
    telling = before;
  }
};

/** A change that has been sent, until its end is told. */
export interface ChangeUnderWay {
  /** Runs `run` as part of the change: what it sends keeps the change's place, not one of its own. */
  readonly part: <Result>(run: () => Result) => Result;
  /** Tells its end: an Undo offered in `tell` is the change's. Without one, there is nothing to take back. */
  readonly end: (tell?: () => void) => void;
}

const beginChange = (): ChangeUnderWay => {
  const place = telling ?? keep();
  place.waits += 1;
  let over = false;
  return {
    part: (run) => during(place, run),
    end: (tell): void => {
      if (over) return;
      over = true;
      try {
        if (tell !== undefined) during(place, tell);
      } finally {
        place.waits -= 1;
        if (place !== UNDOING && place.waits === 0) {
          if (place.offer === null) drop(place);
          place.end();
        }
      }
    },
  };
};

/**
 * Sends a change: it takes its place among the last as `run` begins, and is over when `run` is, whether or not its end was
 * told. One never over would hold every later press up.
 */
export const duringChange = async <Result>(
  run: (change: ChangeUnderWay) => Promise<Result>,
): Promise<Result> => {
  const change = beginChange();
  try {
    return await run(change);
  } finally {
    change.end();
  }
};

/** `answer` as a change on its way, its end told by `tell`; one that fails unexpectedly is over, and fails on. */
export const asChange = <Answer>(
  answer: Promise<Answer>,
  tell: (answer: Answer) => void,
): Promise<void> =>
  duringChange(async (change) => {
    const answered = await answer;
    change.end(() => {
      tell(answered);
    });
  });

/** What an Undo sends after its first wait: no change of the person's, as what it sends at once is none. */
export const asUndo = <Result>(send: () => Result): Result => during(UNDOING, send);

/** One press at a time, in their order; the first of them at once. */
const inTurn = (press: () => Promise<void> | undefined): void => {
  const turn = running === null ? (press() ?? Promise.resolve()) : running.then(press, press);
  const over = turn.finally(() => {
    if (running === over) running = null;
  });
  running = over;
};

/** Whether `work`, which never fails, was over in time; it goes on all the same. */
const inTime = (work: Promise<unknown>): Promise<boolean> =>
  new Promise((resolve) => {
    const timer = setTimeout(() => {
      resolve(false);
    }, LONGEST_WAIT_MS);
    void work.then(() => {
      clearTimeout(timer);
      resolve(true);
    });
  });

const use = ({ by, run, gone, failed }: Offer): Promise<void> | undefined => {
  if (used.has(by)) return undefined;
  used.add(by);
  const end = asUndo(run).catch((failure: unknown) => {
    used.delete(by);
    failed(failure);
  });
  // After it began: a delete held for its Undo is sent as its toast goes.
  gone();
  return end;
};

/**
 * Keeps a change's way back, for the key; answers with what its toast's button does. Said again with the same way back, it is
 * the same change. In a workspace that is no longer on screen it is the toast's alone.
 */
export const offerUndo = (workspaceId: string | null, offer: Offer): (() => void) => {
  const same = places.find((place) => place.offer?.by === offer.by);
  if (same !== undefined) same.offer = offer;
  else if (telling !== UNDOING && !used.has(offer.by)) {
    const place = telling?.offer === null ? telling : null;
    if (place !== null) Object.assign(place, { offer, at: now() });
    else if (onScreen === null || onScreen === workspaceId)
      Object.assign(keep(), { offer, at: now() });
  }
  return (): void => {
    places = places.filter((place) => place.offer?.by !== offer.by);
    void use(offer);
  };
};

/** Whether a change may still be taken back by the key. */
export const isKept = (by: TakeBack): boolean => places.some((place) => place.offer?.by === by);

/** Takes a change out of the last without taking it back: its way back is over. */
export const withdrawUndo = (by: TakeBack): void => {
  places = places.filter((place) => place.offer?.by !== by);
};

/** Another workspace on screen: the changes made in the one before are none of its. */
export const lastChangesOf = (workspaceId: string): void => {
  if (onScreen !== null && onScreen !== workspaceId) forgetAll();
  onScreen = workspaceId;
};

/** Uses an offer for the key; `unanswered` is told where it has no answer in time. */
const useInTime = async (offer: Offer, unanswered: (what: Unanswered) => void): Promise<void> => {
  const end = use(offer);
  if (end !== undefined && !(await inTime(end))) unanswered('undo');
};

/**
 * Takes back the newest change not taken back yet; false where there is none, and the press is somebody else's. A press that has
 * no answer in time is over, so that the next can be done: `unanswered` says it, and a change still on its way keeps its place.
 */
export const takeBackLast = (unanswered: (what: Unanswered) => void = () => undefined): boolean => {
  const since = now() - LAST_CHANGES_MS;
  places = places.filter((place) => place.waits > 0 || place.at >= since);
  const place = places.at(-1);
  // Pressed once more than there were changes, while the last is being taken back.
  if (place === undefined) return running !== null;
  drop(place);
  taken.add(place);
  inTurn(() => {
    if (place.waits === 0) {
      taken.delete(place);
      return place.offer === null || place.forgotten
        ? undefined
        : useInTime(place.offer, unanswered);
    }
    return inTime(place.ended).then(async (isOver) => {
      taken.delete(place);
      if (place.forgotten) return;
      if (isOver) {
        if (place.offer !== null) await useInTime(place.offer, unanswered);
        return;
      }
      places = [...places, place].toSorted((one, other) => one.nth - other.nth);
      unanswered('change');
    });
  });
  return true;
};
