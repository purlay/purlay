/**
 * How often a feed's rows are drawn (#1): a page of fifty rows, and what each event that is not
 * about a row costs. A row's body is drawn by `renderContent`, so its calls are the count of rows
 * drawn. Starting an edit on one message, a channel-list update that changes nothing a row shows,
 * and a message arriving must each draw only the rows they concern.
 */
import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { act, fireEvent, within } from '@testing-library/react';
import type { Channel, Message } from '@purlay/types';
import { loadDeferred } from '../../../app/deferred-door';
import { keys } from '../../../data/keys';
import { installDom } from '../../../testing/dom';
import { mountChannel, page, settle, type ChannelView } from '../../../testing/channel-harness';
import { BOB, IDS, ME, aChannel, aMessage, someChannels } from '../../../testing/fixtures';
import { pressOnBar } from '../../../testing/row-bar';
import { person } from '../../../testing/user';
import * as Content from '../../content/render-content';
import * as Forward from '../messages/forward-dialog';

installDom();

const ROWS = 50;

/** Fifty messages, alternating authors so none is grouped into another; the odd ones are mine. */
const aPage = (): Message[] =>
  Array.from({ length: ROWS }, (_, index) =>
    aMessage(index + 1, { sender: index % 2 === 0 ? ME : BOB }),
  );

const draw = spyOn(Content, 'renderContent');
const forwardDialog = spyOn(Forward, 'ForwardDialog');

beforeAll(() => {
  draw.mockClear();
  forwardDialog.mockClear();
});
afterAll(() => {
  draw.mockRestore();
  forwardDialog.mockRestore();
});

/**
 * What every new message does to the channel list: the channel's `lastMessageAt` moves. The query's
 * observers are told on a later turn, so it waits for them.
 */
const moveLastMessageAt = async (view: ChannelView, minute = 30): Promise<void> => {
  const lastMessageAt = `2026-09-09T12:${String(minute)}:00.000Z`;
  act(() => {
    view.world.client.setQueryData<Channel[]>(keys.channels(IDS.workspace), (channels = []) =>
      channels.map((channel) =>
        channel.id === IDS.api
          ? aChannel(IDS.api, channel.name, { ...channel, lastMessageAt })
          : channel,
      ),
    );
  });
  await settle();
};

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
    const drawn = await drawnDuring(() => moveLastMessageAt(view));
    expect(drawn).toEqual([]);
    view.unmountAll();
  });

  test('the dialogs of More are drawn from the first time one is opened, not before', async () => {
    const view = await mounted();
    // The deferred chunk is in, as it is two seconds after the first paint: Forward and Remind are
    // reachable from every row, and none of them is drawn until asked for.
    await act(async () => {
      await loadDeferred();
    });
    forwardDialog.mockClear();
    await moveLastMessageAt(view);
    expect(forwardDialog).not.toHaveBeenCalled();

    const row = view.container.querySelector<HTMLElement>(`[data-message-id="${aMessage(2).id}"]`);
    if (row === null) throw new Error('no row for message 2');
    await pressOnBar(within(row).getByRole('button', { name: 'More' }), person());
    await person().click(view.getByRole('menuitem', { name: 'Forward…' }));
    expect(view.getByRole('dialog', { name: 'Forward message' })).toBeDefined();

    // From then on that row keeps its dialog, and no other row has one.
    forwardDialog.mockClear();
    await moveLastMessageAt(view, 31);
    const rowsDrawn = new Set(forwardDialog.mock.calls.map(([props]) => props.message.id));
    expect([...rowsDrawn]).toEqual([aMessage(2).id]);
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
