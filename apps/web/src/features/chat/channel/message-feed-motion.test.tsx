/**
 * The feed moves (`UX.md` §9, "The chat feed moves too", D-366): a message that arrives or is sent while the reader follows the
 * bottom rises into place, a reaction and an edit settle, and whatever comes in bulk — the channel opening, a page of history, a
 * reconnect's catch-up, a reader scrolled up — is drawn still. Under reduced motion no row carries a movement class. What this
 * cannot show — the frames — is measured in a real browser (`e2e/chat-feed-motion.e2e.ts`).
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { Message } from '@purlay/types';
import { installDom } from '../../../testing/dom';
import { mountChannel, page, settle, type ChannelView } from '../../../testing/channel-harness';
import { BOB, IDS, ME, aMessage, messageIdAt } from '../../../testing/fixtures';
import { ARRIVAL_GAP_MS, CATCH_UP_MS } from './feed-motion';

installDom();

const RISE = 'animate-feed-rise';
const SETTLE = 'animate-feed-settle';

const rowOf = (view: ChannelView, id: string): HTMLElement => {
  const row = view.container.querySelector<HTMLElement>(`[data-message-id="${id}"]`);
  if (row === null) throw new Error(`no row ${id}`);
  return row;
};

const deliver = async (
  view: ChannelView,
  frame: Parameters<ChannelView['world']['sockets']['deliver']>[0],
): Promise<void> => {
  await act(async () => {
    view.world.sockets.deliver(frame);
    await Promise.resolve();
  });
  await settle();
};

const arrive = async (view: ChannelView, message: Message): Promise<void> => {
  await deliver(view, { event: 'MESSAGE_CREATED', data: message, ts: 1 });
};

/** The socket opens, and the catch-up that follows a connection is over. */
const connectedAndSettled = (view: ChannelView): void => {
  act(() => {
    view.world.sockets.open();
  });
  view.feed.clock.now = new Date(view.feed.clock.now.getTime() + CATCH_UP_MS);
};

const scrollTo = (view: ChannelView, top: number): void => {
  view.metrics.top = top;
  fireEvent.scroll(view.scroller());
};

const reduceMotion = (on: boolean): void => {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: on,
      addEventListener: (): void => undefined,
      removeEventListener: (): void => undefined,
    }),
  });
};

afterEach(() => {
  reduceMotion(false);
});

const first = [aMessage(1), aMessage(2, { sender: BOB })];

describe('what moves in the feed', () => {
  test('a message arriving while the reader follows the bottom rises into place', async () => {
    const view = await mountChannel({ messages: page(first) });
    connectedAndSettled(view);
    await arrive(view, aMessage(3, { sender: BOB }));
    expect(rowOf(view, messageIdAt(3)).className).toContain(RISE);
    // The rows that were there do not move.
    expect(rowOf(view, messageIdAt(2)).className).not.toContain(RISE);
    view.unmountAll();
  });

  test('the rows of a channel just opened are drawn still', async () => {
    const view = await mountChannel({ messages: page(first) });
    connectedAndSettled(view);
    for (const row of view.container.querySelectorAll('[data-message-row]'))
      expect(row.className).not.toContain(RISE);
    view.unmountAll();
  });

  test('a reader scrolled up is not shown an arrival moving', async () => {
    const view = await mountChannel({ messages: page(first) });
    connectedAndSettled(view);
    scrollTo(view, 100);
    await arrive(view, aMessage(3, { sender: BOB }));
    expect(rowOf(view, messageIdAt(3)).className).not.toContain(RISE);
    view.unmountAll();
  });

  test("what arrives in a connection's first moments — a reconnect's catch-up — is drawn still", async () => {
    const view = await mountChannel({ messages: page(first) });
    act(() => {
      view.world.sockets.open();
    });
    await arrive(view, aMessage(3, { sender: BOB }));
    expect(rowOf(view, messageIdAt(3)).className).not.toContain(RISE);
    view.feed.clock.now = new Date(view.feed.clock.now.getTime() + CATCH_UP_MS);
    await arrive(view, aMessage(4, { sender: BOB }));
    expect(rowOf(view, messageIdAt(4)).className).toContain(RISE);
    view.unmountAll();
  });

  test('a burst — a message on the heels of another — is drawn still', async () => {
    const view = await mountChannel({ messages: page(first) });
    connectedAndSettled(view);
    await arrive(view, aMessage(3, { sender: BOB }));
    await arrive(view, aMessage(4, { sender: BOB }));
    expect(rowOf(view, messageIdAt(3)).className).toContain(RISE);
    expect(rowOf(view, messageIdAt(4)).className).not.toContain(RISE);
    view.unmountAll();
  });

  test('an arrival drawn a gap after the last one rises, however long its delivery was held up', async () => {
    const view = await mountChannel({ messages: page(first) });
    connectedAndSettled(view);
    await arrive(view, aMessage(3, { sender: BOB }));
    await arrive(view, aMessage(4, { sender: BOB }));
    // The gap is read on the page's clock, from the last arrival drawn: a pause in delivery is a pause in the conversation.
    view.feed.clock.now = new Date(view.feed.clock.now.getTime() + ARRIVAL_GAP_MS);
    await arrive(view, aMessage(5, { sender: BOB }));
    expect(rowOf(view, messageIdAt(4)).className).not.toContain(RISE);
    expect(rowOf(view, messageIdAt(5)).className).toContain(RISE);
    view.unmountAll();
  });

  test('a message that lands late, above the newest, is an arrival: the next one on its heels is drawn still', async () => {
    const view = await mountChannel({ messages: page(first) });
    connectedAndSettled(view);
    const wait = (milliseconds: number): void => {
      view.feed.clock.now = new Date(view.feed.clock.now.getTime() + milliseconds);
    };
    await arrive(view, aMessage(3, { sender: BOB }));
    wait(ARRIVAL_GAP_MS);
    await arrive(view, aMessage(5, { sender: BOB }));
    // Delivered out of order in a burst: drawn above the newest, still.
    wait(ARRIVAL_GAP_MS / 2);
    await arrive(view, aMessage(4, { sender: BOB }));
    wait(ARRIVAL_GAP_MS / 2);
    await arrive(view, aMessage(6, { sender: BOB }));
    expect(rowOf(view, messageIdAt(4)).className).not.toContain(RISE);
    expect(rowOf(view, messageIdAt(6)).className).not.toContain(RISE);
    view.unmountAll();
  });

  test('a page of older messages read in above is drawn still', async () => {
    const newer = [aMessage(5), aMessage(6, { sender: BOB })];
    const older = [aMessage(3), aMessage(4, { sender: BOB })];
    const view = await mountChannel({
      api: {
        messages: (_c, query) =>
          Promise.resolve(query?.before === undefined ? page(newer, messageIdAt(5)) : page(older)),
      },
    });
    connectedAndSettled(view);
    scrollTo(view, 0);
    act(() => {
      view.feed.sentinelVisible();
    });
    await settle();
    expect(view.container.querySelectorAll('[data-message-row]')).toHaveLength(4);
    expect(rowOf(view, messageIdAt(3)).className).not.toContain(RISE);
    expect(rowOf(view, messageIdAt(4)).className).not.toContain(RISE);
    view.unmountAll();
  });

  test('a sent message is in the feed at once, rising, and keeps its place and element when the server answers', async () => {
    const view = await mountChannel({ messages: page(first) });
    connectedAndSettled(view);
    let id = '';
    act(() => {
      id = view.engine().send({ channelId: IDS.api, content: 'on my way' });
    });
    const sent = rowOf(view, id);
    expect(sent.className).toContain(RISE);
    await arrive(view, { ...aMessage(3, { sender: ME, content: 'on my way' }), id });
    expect(rowOf(view, id)).toBe(sent);
    const order = Array.from(view.container.querySelectorAll('[data-message-row]')).map((row) =>
      row.getAttribute('data-message-id'),
    );
    expect(order.at(-1)).toBe(id);
    view.unmountAll();
  });

  test('a reaction whose count changes settles, and an edit settles the words', async () => {
    const reacted = aMessage(2, {
      sender: BOB,
      reactions: [{ emoji: '👍', userIds: [BOB.id] }],
    });
    // What the server holds, so a read again during the test agrees with the frames it sent.
    let held: Message = reacted;
    const view = await mountChannel({
      messages: () => Promise.resolve(page([aMessage(1), held])),
    });
    connectedAndSettled(view);
    // The reads a connection's opening asks for are answered before anything changes.
    await settle();
    const chip = (): HTMLElement => view.getByRole('button', { name: /👍/ });
    expect(chip().className).not.toContain(SETTLE);
    held = { ...held, reactions: [{ emoji: '👍', userIds: [BOB.id, ME.id] }] };
    await deliver(view, {
      event: 'REACTIONS_UPDATED',
      data: {
        messageId: reacted.id,
        channelId: IDS.api,
        reactions: [{ emoji: '👍', userIds: [BOB.id, ME.id] }],
      },
      version: 2,
      ts: 1,
    });
    expect(chip().className).toContain(SETTLE);

    const editedAt = new Date().toISOString();
    held = { ...held, content: 'changed words', editedAt };
    await deliver(view, {
      event: 'MESSAGE_REVISED',
      data: {
        messageId: reacted.id,
        channelId: IDS.api,
        parentId: null,
        content: 'changed words',
        editedAt,
        deletedAt: null,
        mentions: [],
      },
      version: 2,
      ts: 1,
    });
    expect(view.getByText('changed words')).toBeDefined();
    const body = rowOf(view, reacted.id).querySelector('[data-body]');
    expect(body?.className).toContain(SETTLE);
    view.unmountAll();
  });

  test('under reduced motion nothing in the feed carries a movement class', async () => {
    reduceMotion(true);
    const reacted = aMessage(2, { sender: BOB, reactions: [{ emoji: '👍', userIds: [BOB.id] }] });
    const view = await mountChannel({ messages: page([aMessage(1), reacted]) });
    connectedAndSettled(view);
    await arrive(view, aMessage(3, { sender: BOB }));
    act(() => {
      view.engine().send({ channelId: IDS.api, content: 'mine' });
    });
    await deliver(view, {
      event: 'REACTIONS_UPDATED',
      data: {
        messageId: reacted.id,
        channelId: IDS.api,
        reactions: [{ emoji: '👍', userIds: [BOB.id, ME.id] }],
      },
      version: 2,
      ts: 1,
    });
    expect(view.container.innerHTML).not.toContain('animate-feed-');
    view.unmountAll();
  });
});
