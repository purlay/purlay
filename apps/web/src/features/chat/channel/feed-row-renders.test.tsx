/**
 * How often a feed's rows are drawn (#1): a page of fifty rows, and what each event that is not
 * about a row costs. A row's body is drawn by `renderContent`, so its calls are the count of rows
 * drawn. Starting an edit on one message, a channel-list update that changes nothing a row shows,
 * and a message arriving must each draw only the rows they concern.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { Channel, Message } from '@purlay/types';
import { keys } from '../../../data/keys';
import { installDom } from '../../../testing/dom';
import { mountChannel, page, type ChannelView } from '../../../testing/channel-harness';
import { BOB, IDS, ME, aChannel, aMessage, someChannels } from '../../../testing/fixtures';
import * as Content from '../../content/render-content';

installDom();

const ROWS = 50;

/** Fifty messages, alternating authors so none is grouped into another; the odd ones are mine. */
const aPage = (): Message[] =>
  Array.from({ length: ROWS }, (_, index) =>
    aMessage(index + 1, { sender: index % 2 === 0 ? ME : BOB }),
  );

const draw = spyOn(Content, 'renderContent');

beforeAll(() => {
  draw.mockClear();
});
afterAll(() => {
  draw.mockRestore();
});

/** The contents drawn while `act` runs: one entry per row drawn. */
const drawnDuring = async (act_: () => void | Promise<void>): Promise<string[]> => {
  const before = draw.mock.calls.length;
  await act_();
  return draw.mock.calls.slice(before).map(([content]) => content);
};

const mounted = async (): Promise<ChannelView> => {
  const view = await mountChannel({ messages: page(aPage()), channels: someChannels() });
  act(() => {
    view.world.sockets.open();
  });
  return view;
};

describe('a page of fifty rows', () => {
  test('starting and stopping an edit draws the edited row and no other', async () => {
    const view = await mounted();
    const composer = view.getByRole('textbox', { name: /Message/ });
    act(() => {
      composer.focus();
    });
    // ↑ in the empty composer edits the newest message of one's own: message 49 (odd index, mine).
    const starting = await drawnDuring(() => {
      fireEvent.keyDown(composer, { key: 'ArrowUp' });
    });
    const editor = view.getByRole('textbox', { name: 'Edit your message' });
    const stopping = await drawnDuring(() => {
      fireEvent.keyDown(editor, { key: 'Escape' });
    });
    // Starting: the row that was the tab stop, and not the edited row, whose words the editor replaces.
    // Stopping: the edited row, whose words return. Before this, each drew all fifty.
    expect(starting).toEqual(['message 50']);
    expect(stopping).toEqual(['message 49']);
    view.unmountAll();
  });

  test('a channel-list update that changes nothing a row shows draws no row', async () => {
    const view = await mounted();
    const drawn = await drawnDuring(() => {
      act(() => {
        // What every new message does to the list: the channel's `lastMessageAt` moves.
        view.world.client.setQueryData<Channel[]>(keys.channels(IDS.workspace), (channels = []) =>
          channels.map((channel) =>
            channel.id === IDS.api
              ? aChannel(IDS.api, channel.name, {
                  ...channel,
                  lastMessageAt: '2026-09-09T12:30:00.000Z',
                })
              : channel,
          ),
        );
      });
    });
    expect(drawn).toEqual([]);
    view.unmountAll();
  });

  test('a message arriving draws the new row and the old tab stop, and no other', async () => {
    const view = await mounted();
    const drawn = await drawnDuring(async () => {
      await act(async () => {
        view.world.sockets.deliver({
          event: 'MESSAGE_CREATED',
          data: aMessage(ROWS + 1, { sender: BOB }),
          ts: 1,
        });
        await Promise.resolve();
      });
    });
    expect(drawn).toEqual(['message 50', 'message 51']);
    view.unmountAll();
  });
});
