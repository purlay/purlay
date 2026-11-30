/**
 * The feed moves (`UX.md` §9, "The chat feed moves too", D-366): a message that arrives or is sent while the reader follows the
 * bottom rises into place, a reaction and an edit settle, and a day's separator and an unread line that come with an arrival
 * fade in. It never delays reading or sending: every row is in the page the moment its data is, and the movement only plays
 * over it, on `transform` and `opacity`.
 *
 * **What moves is decided by where the rows came from, not by which ids are new.** A row that appears because the channel
 * opened, a page of history was read, a reconnect caught up or several messages landed together came in bulk, and is drawn
 * still; so is anything that lands while the reader is scrolled up, or in a window around a linked message. Only an append at
 * the bottom of a feed already on screen, one message at a time, while the reader follows it and the connection has settled,
 * rises — and the person's own send always does, since they made it.
 *
 * `CHAT_FEED_MOTION` turns all of it off at once; reduced motion draws no movement class at all (`ui/reduced-motion.ts`).
 */
import { createContext, useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { isMine } from '../../../lib/author';
import { useConnectionStatus } from '../../../realtime/realtime-provider';
import { useReducedMotion } from '../../../ui/reduced-motion';
import type { FeedItem } from './feed-model';
import type { FeedPorts } from './feed-ports';

/**
 * The one switch: `false` draws the feed exactly as it was before it moved. Typed as a `boolean`, not its literal, so the code
 * that reads it is the same whichever way it is set.
 */
export const CHAT_FEED_MOTION = true as boolean;

/**
 * How long after a connection opens what arrives is still its catch-up: the replay of what was missed comes as frames like any
 * other, right after the socket opens, and is drawn still.
 */
export const CATCH_UP_MS = 2_000;

/**
 * A message this soon after the one before is part of a burst, drawn still: at a conversation's pace messages are seconds
 * apart, and thirty in a second would be a column of rows each fading in.
 */
export const ARRIVAL_GAP_MS = 400;

export type FeedMovement = 'rise' | 'fade';

/** The classes of `index.css` that play each movement; the settle of a reaction or an edit is `SETTLE_CLASS`. */
const CLASSES: Readonly<Record<FeedMovement, string>> = {
  rise: 'animate-feed-rise',
  fade: 'animate-feed-fade',
};
export const SETTLE_CLASS = 'animate-feed-settle';
/** The keyframes of a rise and a fade, by name: the end of each is when a row has arrived. */
export const FEED_RISE = 'feed-rise';
export const FEED_FADE = 'feed-fade';

export const feedMovementClass = (movement: FeedMovement | undefined): string =>
  movement === undefined ? '' : CLASSES[movement];

/** What the feed had drawn before this change: its newest message and the keys of every row. */
export interface DrawnFeed {
  readonly last: string | null;
  readonly keys: ReadonlySet<string>;
}

export interface MovementQuery {
  /** `null` while nothing was drawn yet: the channel is opening. */
  readonly previous: DrawnFeed | null;
  readonly items: readonly FeedItem[];
  readonly meId: string;
  /** The reader was at the bottom before this change. */
  readonly following: boolean;
  /** The connection is open and past its catch-up, and the feed reaches the present (not a window around a link). */
  readonly live: boolean;
  /** Milliseconds since the last message from somebody else was appended. */
  readonly sinceLastArrival: number;
}

const NOTHING: ReadonlyMap<string, FeedMovement> = new Map();

/** The rows that move in this change, by key; none for anything that came in bulk or while the reader was elsewhere. */
export const feedMovements = ({
  previous,
  items,
  meId,
  following,
  live,
  sinceLastArrival,
}: MovementQuery): ReadonlyMap<string, FeedMovement> => {
  if (previous === null) return NOTHING;
  const appended = items.filter(
    (item): item is Extract<FeedItem, { kind: 'message' }> =>
      item.kind === 'message' &&
      !previous.keys.has(item.key) &&
      (previous.last === null || item.key > previous.last),
  );
  if (appended.length === 0) return NOTHING;
  const own = appended.every((item) => isMine(item.message, meId));
  if (!own) {
    if (!following || !live) return NOTHING;
    if (appended.length > 1 || sinceLastArrival < ARRIVAL_GAP_MS) return NOTHING;
  }
  const movements = new Map<string, FeedMovement>();
  const firstAppended = items.indexOf(appended[0] as FeedItem);
  // A separator or an unread line that came with the arrival sits just above it: it fades in.
  for (let at = firstAppended - 1; at >= 0; at -= 1) {
    const item = items[at];
    if (item === undefined || item.kind === 'message' || previous.keys.has(item.key)) break;
    movements.set(item.key, 'fade');
  }
  for (const item of appended) movements.set(item.key, 'rise');
  return movements;
};

/** What a row of the feed reads: whether a change it shows may settle now. Outside the feed nothing moves. */
interface FeedMotionContextValue {
  readonly live: () => boolean;
}
const STILL: FeedMotionContextValue = { live: () => false };
export const FeedMotionContext = createContext<FeedMotionContextValue>(STILL);

/**
 * Plays the settle on `target` when `signature` changes after the first draw, if the feed is live: the class is added for one
 * play and taken off when it ends, so nothing is left on the element and React's own class list is not touched.
 */
export const useFeedSettle = (
  target: React.RefObject<HTMLElement | null>,
  signature: string,
  part?: string,
): void => {
  const { live } = useContext(FeedMotionContext);
  const shown = useRef(signature);
  useLayoutEffect(() => {
    if (shown.current === signature) return;
    shown.current = signature;
    if (!live()) return;
    const root = target.current;
    const element = part === undefined ? root : root?.querySelector<HTMLElement>(part);
    if (element === null || element === undefined) return;
    element.classList.remove(SETTLE_CLASS);
    element.classList.add(SETTLE_CLASS);
    element.addEventListener(
      'animationend',
      () => {
        element.classList.remove(SETTLE_CLASS);
      },
      { once: true },
    );
  }, [signature, live, target, part]);
};

export interface FeedMotion {
  /** The movement a row plays as it is drawn now, if any. */
  readonly movementOf: (key: string) => FeedMovement | undefined;
  /** A row's movement has played: it is an ordinary row from now on. */
  readonly played: (key: string) => void;
  readonly context: FeedMotionContextValue;
}

/**
 * The feed's movements: decided once for each new list of rows, as it is drawn, and remembered until each has played. A list
 * drawn again (the reader's place settling, a focus moving) is not a new decision.
 */
export const useFeedMotion = ({
  channelId,
  items,
  ready,
  following,
  meId,
  windowed,
  ports,
}: {
  readonly channelId: string;
  readonly items: readonly FeedItem[];
  readonly ready: boolean;
  readonly following: boolean;
  readonly meId: string;
  readonly windowed: boolean;
  readonly ports: Pick<FeedPorts, 'clock'>;
}): FeedMotion => {
  const reduced = useReducedMotion();
  const enabled = CHAT_FEED_MOTION && !reduced;
  const status = useConnectionStatus();
  // When the connection last opened; a feed that mounts on one already open owes no catch-up.
  const opened = useRef<{ status: string; at: number }>({
    status,
    at: Number.NEGATIVE_INFINITY,
  });
  if (opened.current.status !== status) {
    opened.current = {
      status,
      at: status === 'open' ? ports.clock.now().getTime() : Number.NEGATIVE_INFINITY,
    };
  }
  const drawn = useRef<{ channelId: string; feed: DrawnFeed } | null>(null);
  const lastArrival = useRef(Number.NEGATIVE_INFINITY);
  const decided = useRef(new WeakMap<readonly FeedItem[], ReadonlyMap<string, FeedMovement>>());
  const playing = useRef(new Map<string, FeedMovement>());

  const live = useCallback(
    (): boolean =>
      enabled &&
      !windowed &&
      status === 'open' &&
      ports.clock.now().getTime() - opened.current.at >= CATCH_UP_MS,
    [enabled, windowed, status, ports],
  );

  let movements = decided.current.get(items);
  if (movements === undefined) {
    const now = ports.clock.now().getTime();
    const previous =
      drawn.current !== null && drawn.current.channelId === channelId ? drawn.current.feed : null;
    movements =
      enabled && ready
        ? feedMovements({
            previous,
            items,
            meId,
            following,
            live: live(),
            sinceLastArrival: now - lastArrival.current,
          })
        : NOTHING;
    decided.current.set(items, movements);
  }
  const current = movements;

  // What was drawn, once it is: the next change is measured against it.
  useLayoutEffect(() => {
    if (drawn.current?.channelId !== channelId) playing.current.clear();
    if (!ready) {
      drawn.current = null;
      return;
    }
    const previous = drawn.current?.channelId === channelId ? drawn.current.feed : null;
    let last: string | null = null;
    for (const item of items) if (item.kind === 'message') last = item.key;
    if (
      previous !== null &&
      last !== null &&
      last !== previous.last &&
      (previous.last === null || last > previous.last) &&
      items.some(
        (item) =>
          item.kind === 'message' && !previous.keys.has(item.key) && !isMine(item.message, meId),
      )
    ) {
      lastArrival.current = ports.clock.now().getTime();
    }
    for (const [key, movement] of current) playing.current.set(key, movement);
    drawn.current = { channelId, feed: { last, keys: new Set(items.map((item) => item.key)) } };
  }, [items, ready, channelId, current, meId, ports]);

  const movementOf = useCallback(
    (key: string): FeedMovement | undefined => current.get(key) ?? playing.current.get(key),
    [current],
  );
  const played = useCallback((key: string): void => {
    playing.current.delete(key);
  }, []);
  const context = useRef<FeedMotionContextValue>({ live });
  context.current = { live };
  const stable = useRef<FeedMotionContextValue>({ live: () => context.current.live() });
  return { movementOf, played, context: stable.current };
};
