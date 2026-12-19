/**
 * The feed moves (`UX.md` §9, "The chat feed moves too", D-366): a message that arrives or is sent while the reader follows the
 * bottom rises into place, a reaction and an edit settle, and a day's separator and an unread line that come with an arrival
 * fade in. It never delays reading or sending: every row is in the page the moment its data is, and the movement only plays
 * over it, on `transform` and `opacity`, by a class added once the row is drawn and taken off when it has played.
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
const CHAT_FEED_MOTION = true as boolean;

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

/** Each is the class `animate-feed-<movement>` of `index.css`. */
export type FeedMovement = 'rise' | 'fade' | 'settle';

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
  /** Milliseconds since the last message from somebody else arrived (`arrivedFromOthers`). */
  readonly sinceLastArrival: number;
}

const NOTHING: ReadonlyMap<string, FeedMovement> = new Map();

/** The messages of this change appended below what was drawn. */
const appendedTo = (previous: DrawnFeed, items: readonly FeedItem[]): FeedItem[] =>
  items.filter(
    (item) =>
      item.kind === 'message' &&
      !previous.keys.has(item.key) &&
      (previous.last === null || item.key > previous.last),
  );

/**
 * Whether a message from somebody else arrived in this change: one new below the oldest message drawn, whether appended or
 * delivered late and drawn above the newest — a burst's messages can land out of order, and each is part of the burst. A
 * page of history read in above is not an arrival.
 */
const arrivedFromOthers = (
  previous: DrawnFeed,
  items: readonly FeedItem[],
  meId: string,
): boolean => {
  const oldest = items.find((item) => item.kind === 'message' && previous.keys.has(item.key));
  return items.some(
    (item) =>
      item.kind === 'message' &&
      !previous.keys.has(item.key) &&
      (oldest === undefined || item.key > oldest.key) &&
      !isMine(item.message, meId),
  );
};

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
  const appended = appendedTo(previous, items);
  const first = appended[0];
  if (first === undefined) return NOTHING;
  const own = appended.every((item) => item.kind === 'message' && isMine(item.message, meId));
  if (!own && (!following || !live || appended.length > 1 || sinceLastArrival < ARRIVAL_GAP_MS))
    return NOTHING;
  const movements = new Map<string, FeedMovement>();
  // A separator or an unread line that came with the arrival sits just above it: it fades in.
  for (let at = items.indexOf(first) - 1; at >= 0; at -= 1) {
    const item = items[at];
    if (item === undefined || item.kind === 'message' || previous.keys.has(item.key)) break;
    movements.set(item.key, 'fade');
  }
  for (const item of appended) movements.set(item.key, 'rise');
  return movements;
};

/** Plays a movement on an element once: its class is added now and taken off when its own animation ends. */
const play = (element: Element | null | undefined, movement: FeedMovement): void => {
  if (element === null || element === undefined) return;
  const name = `animate-feed-${movement}`;
  const ended = (event: Event): void => {
    if (event.target !== element) return;
    element.classList.remove(name);
    element.removeEventListener('animationend', ended);
  };
  element.classList.add(name);
  element.addEventListener('animationend', ended);
};

/** Whether a change a row shows may move now: the feed's answer inside it, never anywhere else. */
const FeedLive = createContext<() => boolean>(() => false);
export const FeedLiveProvider = FeedLive.Provider;

/** Settles `target` (or its `part`) when `signature` changes after the first draw, while the feed is live. */
export const useFeedSettle = (
  target: React.RefObject<HTMLElement | null>,
  signature: string,
  part?: string,
): void => {
  const live = useContext(FeedLive);
  const shown = useRef(signature);
  useLayoutEffect(() => {
    if (shown.current === signature) return;
    shown.current = signature;
    if (!live()) return;
    const root = target.current;
    play(part === undefined ? root : root?.querySelector(part), 'settle');
  }, [signature, live, target, part]);
};

/**
 * The feed's movements: decided once for each new list of rows (a list drawn again, as the reader's place settles, is not a new
 * decision) and played on the rows of `content` once they are drawn. Answers whether the feed is live, for the rows' settles.
 */
export const useFeedMotion = ({
  content,
  channelId,
  items,
  ready,
  following,
  meId,
  windowed,
  ports,
}: {
  readonly content: React.RefObject<HTMLElement | null>;
  readonly channelId: string;
  readonly items: readonly FeedItem[];
  readonly ready: boolean;
  readonly following: boolean;
  readonly meId: string;
  readonly windowed: boolean;
  readonly ports: Pick<FeedPorts, 'clock'>;
}): (() => boolean) => {
  const enabled = CHAT_FEED_MOTION && !useReducedMotion();
  const status = useConnectionStatus();
  // When the connection last opened; a feed that mounts on one already open owes no catch-up.
  const opened = useRef({ status, at: Number.NEGATIVE_INFINITY });
  if (opened.current.status !== status)
    opened.current = {
      status,
      at: status === 'open' ? ports.clock.now().getTime() : Number.NEGATIVE_INFINITY,
    };
  const drawn = useRef<{ channelId: string; feed: DrawnFeed } | null>(null);
  const lastArrival = useRef(Number.NEGATIVE_INFINITY);
  // The rows the last decision was made for, and what it was.
  const decided = useRef<{
    items: readonly FeedItem[] | null;
    movements: ReadonlyMap<string, FeedMovement>;
  }>({ items: null, movements: NOTHING });
  const played = useRef<ReadonlyMap<string, FeedMovement>>(NOTHING);

  const now = (): number => ports.clock.now().getTime();
  const isLive = (): boolean =>
    enabled && !windowed && status === 'open' && now() - opened.current.at >= CATCH_UP_MS;
  const previous = drawn.current?.channelId === channelId ? drawn.current.feed : null;
  if (decided.current.items !== items)
    decided.current = {
      items,
      movements:
        enabled && ready
          ? feedMovements({
              previous,
              items,
              meId,
              following,
              live: isLive(),
              sinceLastArrival: now() - lastArrival.current,
            })
          : NOTHING,
    };
  const current = decided.current.movements;

  // Once drawn: the movements play, and the next change is measured against what is on screen now.
  useLayoutEffect(() => {
    if (!ready) {
      drawn.current = null;
      return;
    }
    if (previous !== null && arrivedFromOthers(previous, items, meId))
      lastArrival.current = ports.clock.now().getTime();
    // Played once per decision: the feed drawn again with the same rows plays nothing again.
    if (current.size > 0 && played.current !== current) {
      played.current = current;
      for (const row of Array.from(content.current?.children ?? [])) {
        if (!(row instanceof HTMLElement)) continue;
        const movement = current.get(row.dataset['messageId'] ?? row.dataset['feedKey'] ?? '');
        if (movement !== undefined) play(row, movement);
      }
    }
    let last: string | null = null;
    for (const item of items) if (item.kind === 'message') last = item.key;
    drawn.current = { channelId, feed: { last, keys: new Set(items.map((item) => item.key)) } };
  }, [items, ready, channelId, current, previous, meId, ports, content]);

  // One function for every row, so a row's context does not change when the feed draws again.
  const live = useRef(isLive);
  live.current = isLive;
  return useCallback(() => live.current(), []);
};
