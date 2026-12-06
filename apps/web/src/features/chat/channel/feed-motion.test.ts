/**
 * Which rows of the feed move, as a rule of data (`UX.md` §9, "The chat feed moves too"): what arrived at the bottom while the
 * reader followed it, live and one at a time, rises; what came in bulk — the channel opening, a page of history, a reconnect's
 * catch-up, a burst — or while the reader was elsewhere is drawn still.
 */
import { describe, expect, test } from 'bun:test';
import { ME, BOB, aMessage, messageIdAt } from '../../../testing/fixtures';
import { buildFeed, type FeedItem } from './feed-model';
import { ARRIVAL_GAP_MS, feedMovements, type DrawnFeed } from './feed-motion';

const feed = (indexes: readonly number[], options: { mine?: readonly number[] } = {}): FeedItem[] =>
  buildFeed({
    messages: indexes.map((index) =>
      aMessage(index, { sender: options.mine?.includes(index) === true ? ME : BOB }),
    ),
    pending: [],
    me: ME,
    markerAfter: undefined,
    dayLabel: () => 'Today',
  });

const drawn = (items: readonly FeedItem[]): DrawnFeed => ({
  last: [...items].reverse().find((item) => item.kind === 'message')?.key ?? null,
  keys: new Set(items.map((item) => item.key)),
});

const base = {
  meId: ME.id,
  following: true,
  live: true,
  sinceLastArrival: Number.POSITIVE_INFINITY,
};

describe('what moves in the feed', () => {
  test('one message arriving live while the reader follows the bottom rises', () => {
    const movements = feedMovements({
      ...base,
      previous: drawn(feed([1, 2])),
      items: feed([1, 2, 3]),
    });
    expect([...movements]).toEqual([[messageIdAt(3), 'rise']]);
  });

  test('nothing moves when the channel has just opened', () => {
    expect(feedMovements({ ...base, previous: null, items: feed([1, 2, 3]) }).size).toBe(0);
  });

  test('a page of history read in above moves nothing', () => {
    expect(
      feedMovements({ ...base, previous: drawn(feed([3, 4])), items: feed([1, 2, 3, 4]) }).size,
    ).toBe(0);
  });

  test('a reader scrolled up is not shown anything moving', () => {
    const movements = feedMovements({
      ...base,
      following: false,
      previous: drawn(feed([1, 2])),
      items: feed([1, 2, 3]),
    });
    expect(movements.size).toBe(0);
  });

  test("a reconnect's catch-up, while the connection is not yet settled, is drawn still", () => {
    const movements = feedMovements({
      ...base,
      live: false,
      previous: drawn(feed([1, 2])),
      items: feed([1, 2, 3]),
    });
    expect(movements.size).toBe(0);
  });

  test('several messages landing at once are a burst, drawn still', () => {
    expect(
      feedMovements({ ...base, previous: drawn(feed([1, 2])), items: feed([1, 2, 3, 4]) }).size,
    ).toBe(0);
  });

  test('a message on the heels of the last arrival is part of a burst, drawn still', () => {
    const movements = feedMovements({
      ...base,
      sinceLastArrival: ARRIVAL_GAP_MS - 1,
      previous: drawn(feed([1, 2])),
      items: feed([1, 2, 3]),
    });
    expect(movements.size).toBe(0);
    expect(
      feedMovements({
        ...base,
        sinceLastArrival: ARRIVAL_GAP_MS,
        previous: drawn(feed([1, 2])),
        items: feed([1, 2, 3]),
      }).size,
    ).toBe(1);
  });

  test("the person's own send rises wherever they were, and however the connection is", () => {
    const movements = feedMovements({
      ...base,
      following: false,
      live: false,
      sinceLastArrival: 0,
      previous: drawn(feed([1, 2])),
      items: feed([1, 2, 3], { mine: [3] }),
    });
    expect([...movements]).toEqual([[messageIdAt(3), 'rise']]);
  });

  test("a new day's separator before a message that rises fades in; one already drawn does not", () => {
    const before = buildFeed({
      messages: [aMessage(1, { sender: BOB })],
      pending: [],
      me: ME,
      markerAfter: undefined,
      dayLabel: () => 'Yesterday',
    });
    const after = buildFeed({
      messages: [aMessage(1, { sender: BOB }), aMessage(2, { sender: BOB })],
      pending: [],
      me: ME,
      markerAfter: undefined,
      dayLabel: (iso) => (iso === aMessage(1).createdAt ? 'Yesterday' : 'Today'),
    });
    const movements = feedMovements({ ...base, previous: drawn(before), items: after });
    expect(movements.get('day:Today')).toBe('fade');
    expect(movements.get(messageIdAt(2))).toBe('rise');
    expect(movements.has('day:Yesterday')).toBe(false);
  });

  test('an unread line that appears with a rising message fades in', () => {
    const previous = drawn(feed([1], { mine: [1] }));
    const items = buildFeed({
      messages: [aMessage(1, { sender: ME }), aMessage(2, { sender: BOB })],
      pending: [],
      me: ME,
      markerAfter: messageIdAt(1),
      dayLabel: () => 'Today',
    });
    expect(feedMovements({ ...base, previous, items }).get('marker')).toBe('fade');
  });
});
