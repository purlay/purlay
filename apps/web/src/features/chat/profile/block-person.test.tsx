/**
 * Blocking somebody, as a person meets it (D-478): from the menu of their message after a question that says what it
 * does, the place their messages are drawn in afterwards, and the way back — there, on their profile and in Settings.
 */
import { describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type { BlockedPerson, Message } from '@purlay/types';
import { Outlet } from '../../../app/outlet';
import { ApiError } from '../../../data/errors';
import { expectNoAxeViolations } from '../../../testing/axe';
import { mountChannel, page, type ChannelView } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import {
  ALICE,
  BOB,
  IDS,
  ME,
  WHEN,
  aChannel,
  aMessage,
  aSignedInApi,
  someChannels,
} from '../../../testing/fixtures';
import { renderApp } from '../../../testing/render';
import { pressOnBar } from '../../../testing/row-bar';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';

installDom();

const theirs = aMessage(2, { sender: BOB, content: 'unwelcome words' });
/** As the server answers it: `deletedAt` too, for clients that do not know `blockedSender`. */
const placeholder: Message = {
  ...theirs,
  blockedSender: true,
  content: '',
  deletedAt: theirs.createdAt,
};
const blockedBob: BlockedPerson = { user: BOB, blockedAt: WHEN };

const rowOf = (view: ChannelView, message: Message): HTMLElement => {
  const row = view.container.querySelector<HTMLElement>(`[data-message-id="${message.id}"]`);
  if (row === null) throw new Error('no such row');
  return row;
};
const openMenu = async (view: ChannelView, message: Message): Promise<void> => {
  await pressOnBar(within(rowOf(view, message)).getByRole('button', { name: 'More' }), person());
};

describe('blocking from a message', () => {
  test('asks first, says they are not told, and then draws their messages without their words', async () => {
    const asked: string[] = [];
    const view = await mountChannel({
      messages: () => Promise.resolve(page([asked.length === 0 ? theirs : placeholder])),
      api: {
        blockPerson: (userId) => {
          asked.push(userId);
          return Promise.resolve(blockedBob);
        },
      },
    });
    await openMenu(view, theirs);
    await person().click(await view.findByRole('menuitem', { name: `Block ${BOB.displayName}` }));
    const dialog = await view.findByRole('dialog', { name: `Block ${BOB.displayName}?` });
    expect(dialog.textContent).toContain('They are not told.');
    expect(asked).toEqual([]);
    await person().click(within(dialog).getByRole('button', { name: 'Block' }));
    await waitFor(() => {
      expect(rowOf(view, theirs).textContent).toContain('A message from somebody you blocked.');
    });
    expect(asked).toEqual([BOB.id]);
    expect(view.container.textContent).not.toContain('unwelcome words');
    expect(within(rowOf(view, theirs)).queryByRole('button', { name: 'More' })).toBeNull();
    expect(view.container.textContent).not.toContain('This message was deleted.');
    await expectNoAxeViolations(rowOf(view, theirs));
    view.unmountAll();
  });

  test('refused, the words stay and why is said', async () => {
    const view = await mountChannel({
      messages: page([theirs]),
      api: {
        blockPerson: () =>
          Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable')),
      },
    });
    await openMenu(view, theirs);
    await person().click(await view.findByRole('menuitem', { name: `Block ${BOB.displayName}` }));
    await person().click(
      within(await view.findByRole('dialog')).getByRole('button', { name: 'Block' }),
    );
    await view.findByText(/They were not blocked\./);
    expect(rowOf(view, theirs).textContent).toContain('unwelcome words');
    view.unmountAll();
  });

  test('is not offered for one’s own message, an erased author’s or an incoming message’s', async () => {
    const own = aMessage(1, { sender: ME });
    const erased = aMessage(3, { sender: null });
    const hook = aMessage(4, { incomingWebhook: { name: 'n8n' } });
    const view = await mountChannel({ messages: page([own, erased, hook]) });
    for (const message of [own, erased, hook]) {
      await openMenu(view, message);
      await view.findByRole('menuitem', { name: 'Copy text' });
      expect(view.queryByRole('menuitem', { name: /^Block/ })).toBeNull();
      await person().keyboard('{Escape}');
    }
    view.unmountAll();
  });
});

describe('the way back', () => {
  test('in the place of the message: unblocked, the words are read again', async () => {
    let blocked = true;
    const view = await mountChannel({
      messages: () => Promise.resolve(page([blocked ? placeholder : theirs])),
      api: {
        unblockPerson: () => {
          blocked = false;
          return Promise.resolve();
        },
      },
    });
    await person().click(within(rowOf(view, theirs)).getByRole('button', { name: 'Unblock' }));
    await waitFor(() => {
      expect(rowOf(view, theirs).textContent).toContain('unwelcome words');
    });
    view.unmountAll();
  });

  test('on their profile, which says they are blocked; and Block where they are not', async () => {
    const conversation = aChannel(IDS.dm, null, { type: 'direct_message', peer: ALICE });
    let list: BlockedPerson[] = [{ user: ALICE, blockedAt: WHEN }];
    const view = await mountChannel({
      channelId: IDS.dm,
      channels: [...someChannels(), conversation],
      members: [{ user: ME }, { user: ALICE }],
      messages: page([]),
      api: {
        blockedPeople: () => Promise.resolve(list),
        unblockPerson: () => {
          list = [];
          return Promise.resolve();
        },
      },
    });
    await person().click(within(view.getByRole('heading', { level: 1 })).getByRole('button'));
    await view.findByText('You blocked this person. You do not see what they write.');
    await person().click(view.getByRole('button', { name: 'Unblock' }));
    await view.findByRole('button', { name: 'Block' });
    view.unmountAll();
  });

  test('from their profile, Block asks first and then says they are blocked', async () => {
    const conversation = aChannel(IDS.dm, null, { type: 'direct_message', peer: ALICE });
    let list: BlockedPerson[] = [];
    const view = await mountChannel({
      channelId: IDS.dm,
      channels: [...someChannels(), conversation],
      members: [{ user: ME }, { user: ALICE }],
      messages: page([]),
      api: {
        blockedPeople: () => Promise.resolve(list),
        blockPerson: () => {
          const blocked = { user: ALICE, blockedAt: WHEN };
          list = [blocked];
          return Promise.resolve(blocked);
        },
      },
    });
    await person().click(within(view.getByRole('heading', { level: 1 })).getByRole('button'));
    await person().click(await view.findByRole('button', { name: 'Block' }));
    const dialog = await view.findByRole('dialog', { name: `Block ${ALICE.displayName}?` });
    expect(list).toEqual([]);
    await person().click(within(dialog).getByRole('button', { name: 'Block' }));
    await view.findByText('You blocked this person. You do not see what they write.');
    view.unmountAll();
  });

  test('in Settings: the list, unblocked one by one, and empty', async () => {
    let list = [blockedBob, { user: ALICE, blockedAt: WHEN }];
    const view = await renderApp(
      <>
        <Outlet />
        <Toaster dismissLabel="Dismiss" />
      </>,
      {
        path: '/w/acme/settings/blocked',
        api: aSignedInApi({
          blockedPeople: () => Promise.resolve(list),
          unblockPerson: (userId) => {
            list = list.filter(({ user }) => user.id !== userId);
            return Promise.resolve();
          },
        }),
      },
    );
    await view.findByRole('heading', { level: 1, name: 'Blocked people' });
    await person().click(await view.findByRole('button', { name: `Unblock ${BOB.displayName}` }));
    await waitFor(() => {
      expect(view.queryByRole('button', { name: `Unblock ${BOB.displayName}` })).toBeNull();
    });
    await expectNoAxeViolations(view.container);
    await person().click(view.getByRole('button', { name: `Unblock ${ALICE.displayName}` }));
    await view.findByText('You have not blocked anybody.');
  });

  test('refused, they stay blocked and why is said', async () => {
    const view = await mountChannel({
      messages: page([placeholder]),
      api: {
        unblockPerson: () =>
          Promise.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable')),
      },
    });
    await person().click(within(rowOf(view, theirs)).getByRole('button', { name: 'Unblock' }));
    await view.findByText(/They were not unblocked\./);
    expect(rowOf(view, theirs).textContent).toContain('A message from somebody you blocked.');
    view.unmountAll();
  });

  test('in Settings, a list that cannot be read says so, and Retry reads it', async () => {
    const first = Promise.withResolvers<BlockedPerson[]>();
    let reads = 0;
    const view = await renderApp(<Outlet />, {
      path: '/w/acme/settings/blocked',
      api: aSignedInApi({
        blockedPeople: () => {
          reads += 1;
          return reads === 1 ? first.promise : Promise.resolve([blockedBob]);
        },
      }),
    });
    await view.findByText('Loading the people you blocked…');
    first.reject(new ApiError(503, 'DATABASE_UNAVAILABLE', 'Database unavailable'));
    await person().click(await view.findByRole('button', { name: 'Retry' }));
    await view.findByRole('button', { name: `Unblock ${BOB.displayName}` });
  });
});
