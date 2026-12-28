/** All unreads asks for a channel as its card comes near what is in view, however many wait (#2619). */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { Channel } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import { allChannelsRead, channelStateChanged } from '../../../data/cache';
import { families } from '../../../data/keys';
import { settle } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { IDS, aChannel, aMessage, aSignedInApi, messageIdAt } from '../../../testing/fixtures';
import { installInView, type InView } from '../../../testing/in-view';
import { renderApp } from '../../../testing/render';

installDom();

let cards: InView | null = null;
afterEach(() => {
  cards?.restore();
  cards = null;
});

const idOf = (n: number): string => `0199155c-${(0xb000 + n).toString(16)}-7b7f-8c11-2a4d3f9e1b70`;
const nameOf = (n: number): string => `depo-${String(n).padStart(3, '0')}`;
const waiting = (n: number, unread = 2): Channel =>
  aChannel(idOf(n), nameOf(n), {
    state: { lastReadMessageId: messageIdAt(1), unreadCount: unread, unreadMentionCount: 0 },
  });

/** The screen with `count` channels waiting, of which the first `near` are near what is in view. */
const open = async (
  count: number,
  near: number,
): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly asked: readonly string[];
  readonly made: InView['made'];
  readonly card: (n: number) => HTMLElement;
  readonly bring: (n: number) => Promise<void>;
  readonly listed: (next: Channel[]) => Promise<void>;
}> => {
  const nearNames = new Set(Array.from({ length: near }, (_, index) => nameOf(index + 1)));
  const inView = installInView((element) =>
    nearNames.has(element.querySelector('h2')?.textContent ?? ''),
  );
  cards = inView;
  let channels = Array.from({ length: count }, (_, index) => waiting(index + 1));
  const asked: string[] = [];
  const view = await renderApp(<Outlet />, {
    path: '/w/acme/unreads',
    api: aSignedInApi({
      channels: () => Promise.resolve(channels),
      unreads: (channelId) => {
        asked.push(channelId);
        return Promise.resolve({
          roots: { data: [aMessage(2, { content: `Vardiya ${channelId}` })], nextCursor: null },
          threads: [],
          nextThreadCursor: null,
        });
      },
    }),
  });
  await settle();
  const card = (n: number): HTMLElement => view.getByRole('region', { name: nameOf(n) });
  return {
    view,
    asked,
    made: inView.made,
    card,
    bring: async (n: number): Promise<void> => {
      await inView.bring(card(n));
      await settle();
    },
    listed: async (next: Channel[]): Promise<void> => {
      channels = next;
      await act(async () => {
        await view.world.client.invalidateQueries({ queryKey: families.channels });
        await settle();
      });
    },
  };
};

describe('the channels asked for', () => {
  test('are those near what is in view, however many wait; every one has its name and count', async () => {
    const { view, asked, card, made } = await open(300, 3);
    expect(asked).toEqual([idOf(1), idOf(2), idOf(3)]);
    expect(view.getAllByRole('region', { name: /^depo-/ })).toHaveLength(300);
    expect(card(300).textContent).toContain('2 new');
    // Nothing is said to be loading that was not asked for.
    expect(within(card(300)).queryByText('Loading what is new')).toBeNull();
    // The margin counts only on the box that scrolls.
    expect(made[0]?.rootMargin).toBe('50% 0px');
  });

  test('are asked for once each, as they come near', async () => {
    const { asked, bring, card } = await open(40, 1);
    await bring(20);
    expect(asked).toEqual([idOf(1), idOf(20)]);
    expect(card(20).textContent).toContain(`Vardiya ${idOf(20)}`);
    await bring(20);
    expect(asked).toHaveLength(2);
  });

  test('are not those a new message comes to out of view: the count moves, and the messages wait for the person', async () => {
    const { view, asked, bring, card } = await open(10, 1);
    await act(async () => {
      channelStateChanged(view.world.client, idOf(8), {
        lastReadMessageId: messageIdAt(1),
        unreadCount: 5,
        unreadMentionCount: 0,
      });
      await settle();
    });
    expect(card(8).textContent).toContain('5 new');
    expect(asked).toEqual([idOf(1)]);
    await bring(8);
    expect(asked).toEqual([idOf(1), idOf(8)]);
  });

  test('are not one that begins to wait out of view, nor again those already asked for', async () => {
    const { asked, bring, card, listed } = await open(10, 2);
    await listed([...Array.from({ length: 11 }, (_, index) => waiting(index + 1))]);
    expect(card(11).textContent).toContain('2 new');
    expect(asked).toEqual([idOf(1), idOf(2)]);
    await bring(11);
    expect(asked).toEqual([idOf(1), idOf(2), idOf(11)]);
  });

  test('are none of those marked read together', async () => {
    const { view, asked } = await open(40, 2);
    await act(async () => {
      allChannelsRead(view.world.client, IDS.workspace);
      await settle();
    });
    expect(view.getByText('All caught up')).toBeDefined();
    expect(asked.filter((id) => id !== idOf(1) && id !== idOf(2))).toEqual([]);
  });
});
