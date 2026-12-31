/**
 * A message's acts from the keyboard (D-536): Shift+F10 on the message opens its menu under it, and ⌘K offers the same acts for
 * the message that had the focus. Both are the one list the More menu draws, so what one offers the others do.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor } from '@testing-library/react';
import { useState } from 'react';
import type { Message } from '@purlay/types';
import type { Api } from '../../../data/api';
import { expectNoAxeViolations } from '../../../testing/axe';
import { settle } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import {
  ALICE,
  BOB,
  ME,
  WHEN,
  NO_PROFILE,
  aMessage,
  aSignedInApi,
} from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { pressOnBar } from '../../../testing/row-bar';
import { person } from '../../../testing/user';
import { Toaster } from '../../../ui/toast';
import { CommandPalette } from '../../palette/command-palette';
import { ContentPortsContext, type ContentPorts } from '../../content/content-ports';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { composerKey, useComposerInbox } from '../composer/quote';
import { EditingProvider } from './editing';
import { MessageRow } from './message-row';

installDom();

/** What was put on the clipboard, and what a quote sent to the channel's composer. */
const copied: string[] = [];
const quoted: string[] = [];
const PORTS: ContentPorts = {
  highlight: () => Promise.resolve(null),
  copy: (text) => {
    copied.push(text);
    return Promise.resolve();
  },
};
const Composer = (): null => {
  useComposerInbox(
    composerKey(aMessage(1).channelId, null),
    (markdown) => quoted.push(markdown),
    () => undefined,
  );
  return null;
};

const mounted: Awaited<ReturnType<typeof renderApp>>[] = [];
afterEach(() => {
  for (const view of mounted.splice(0)) view.unmount();
  copied.length = 0;
  quoted.length = 0;
});

/** What somebody else does to the messages while the screen is open. */
let arrive: (messages: readonly Message[]) => void = () => undefined;

const Screen = (given: { readonly messages: readonly Message[] }): React.JSX.Element => {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState(given.messages);
  arrive = setMessages;
  return (
    <>
      <Toaster dismissLabel="Close" />
      <div
        onKeyDown={(event) => {
          if (event.key === 'k' && event.ctrlKey) setOpen(true);
        }}
      >
        {messages.map((message) => (
          <MessageRow
            key={message.id}
            message={message}
            meId={ME.id}
            nowMinute={Date.parse(WHEN)}
            members={new Map()}
            tabIndex={0}
          />
        ))}
        <button type="button">elsewhere</button>
      </div>
      <CommandPalette open={open} onOpenChange={setOpen} />
    </>
  );
};

const mount = async (
  messages: readonly Message[],
  over: Partial<Api> = {},
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        <EditingProvider>
          <ContentPortsContext.Provider value={PORTS}>
            <Composer />
            <Screen messages={messages} />
          </ContentPortsContext.Provider>
        </EditingProvider>
      </WorkspaceScopeProvider>
    </SessionGate>,
    {
      api: aSignedInApi({
        members: () =>
          Promise.resolve([
            { user: ME, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
            { user: ALICE, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
            { user: BOB, role: 'member', joinedAt: WHEN, profile: NO_PROFILE },
          ]),
        find: () => Promise.resolve({ groups: [], skipped: [], partial: false }),
        ...over,
      }),
      path: '/w/acme/c/none',
    },
  );
  mounted.push(view);
  await settle();
  return view;
};

const words = (node: Element): string => {
  const copy = node.cloneNode(true) as Element;
  for (const hidden of copy.querySelectorAll('[aria-hidden="true"], kbd')) hidden.remove();
  return copy.textContent;
};

const onRow = (view: Awaited<ReturnType<typeof renderApp>>, at = 0): HTMLElement => {
  const row = view.getAllByRole('article')[at];
  if (row === undefined) throw new Error('no such message');
  act(() => {
    row.focus();
  });
  return row;
};

describe('the menu of the message in focus', () => {
  test.each([
    ['Shift+F10', { key: 'F10', shiftKey: true }],
    ['the ContextMenu key', { key: 'ContextMenu' }],
  ] as const)(
    '%s opens what More opens, and Escape gives the message the focus back',
    async (_name, key) => {
      const view = await mount([aMessage(1, { sender: ALICE })]);
      const row = onRow(view);
      fireEvent.keyDown(row, key);
      const menu = await view.findByRole('menu', { name: 'Message from Alice' });
      const byKey = view.getAllByRole('menuitem').map(words);
      expect(byKey).toContain('Copy text');
      await expectNoAxeViolations(menu);
      await person().keyboard('{Escape}');
      await waitFor(() => {
        expect(view.queryByRole('menu')).toBeNull();
      });
      expectFocusOn(row);
      await pressOnBar(view.getByRole('button', { name: 'More' }), person());
      expect(view.getAllByRole('menuitem').map(words)).toEqual(byKey);
    },
  );

  test('an act chosen by the mouse leaves the focus on its message, not on the button of a bar that leaves (#3033)', async () => {
    const view = await mount([aMessage(1, { sender: ALICE })]);
    const row = view.getAllByRole('article')[0];
    await pressOnBar(view.getByRole('button', { name: 'More' }), person());
    await person().click(view.getByRole('menuitem', { name: 'Copy text' }));
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });
    await settle();
    expect(copied).toHaveLength(1);
    expectFocusOn(row ?? null);
  });

  test('a link in the message, and the page elsewhere, keep the browser’s own', async () => {
    const view = await mount([
      aMessage(1, { sender: ALICE, content: 'see https://docs.example/a' }),
    ]);
    for (const target of [
      view.getByRole('link', { name: /docs\.example/ }),
      view.getByRole('button', { name: 'elsewhere' }),
    ]) {
      expect(fireEvent.keyDown(target, { key: 'F10', shiftKey: true })).toBe(true);
      expect(view.queryByRole('menu')).toBeNull();
    }
  });

  test('a deleted message has no menu to open', async () => {
    const view = await mount([aMessage(1, { sender: ALICE, deletedAt: WHEN })]);
    fireEvent.keyDown(onRow(view), { key: 'F10', shiftKey: true });
    expect(view.queryByRole('menu')).toBeNull();
  });
});

describe('the message in focus, in the palette', () => {
  const openPalette = async (
    view: Awaited<ReturnType<typeof renderApp>>,
    from: HTMLElement,
  ): Promise<void> => {
    fireEvent.keyDown(from, { key: 'k', ctrlKey: true });
    await view.findByRole('combobox');
    await settle();
  };

  // First here, as it must be: what chat offers is a chunk, which only the first opening waits for.
  test('Quote reply is of the words selected as the palette opened, though its field has the focus by the time the acts are read', async () => {
    const message = aMessage(1, { sender: ALICE, content: 'alpha bravo charlie' });
    const view = await mount([message]);
    const row = onRow(view);
    const words = view.getByText('alpha bravo charlie').firstChild;
    if (words === null) throw new Error('no words');
    act(() => {
      const range = document.createRange();
      range.setStart(words, 0);
      range.setEnd(words, 'alpha'.length);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
    fireEvent.keyDown(row, { key: 'k', ctrlKey: true });
    // What a browser does to the page's selection when a field takes the focus.
    window.getSelection()?.removeAllRanges();
    await person().click(await view.findByRole('option', { name: 'Quote reply' }));
    await waitFor(() => {
      expect(quoted).toHaveLength(1);
    });
    expect(quoted[0]?.startsWith('> alpha\n> — ')).toBe(true);
  });

  test('its acts come first, under whose message it is, and are the menu’s, with what the bar has', async () => {
    const view = await mount([aMessage(1, { sender: BOB }), aMessage(2, { sender: ALICE })]);
    const row = onRow(view, 1);
    fireEvent.keyDown(row, { key: 'F10', shiftKey: true });
    await view.findByRole('menu');
    const inMenu = view.getAllByRole('menuitem').map(words);
    await person().keyboard('{Escape}');
    await waitFor(() => {
      expect(view.queryByRole('menu')).toBeNull();
    });

    await openPalette(view, row);
    await view.findByText('Message from Alice');
    const group = view.getAllByRole('group')[0];
    const offered = Array.from(group?.querySelectorAll('[role="option"]') ?? []).map(words);
    expect(offered).toEqual(['Add reaction', ...inMenu]);
    await expectNoAxeViolations(view.getByRole('dialog'));
  });

  test('a reaction is chosen on a second list, and is given to that message', async () => {
    const given: string[] = [];
    const message = aMessage(1, { sender: ALICE });
    const view = await mount([message], {
      react: (id, emoji) => {
        given.push(`${id} ${emoji}`);
        return Promise.resolve({ reactions: [{ emoji, userIds: [ME.id] }] });
      },
    });
    const row = onRow(view);
    await openPalette(view, row);
    await view.findByText('Message from Alice');
    await person().click(view.getByRole('option', { name: /Add reaction/ }));
    await person().click(view.getByRole('option', { name: /Ship it/ }));
    await waitFor(() => {
      expect(given).toEqual([`${message.id} 🚀`]);
    });
    expect(view.queryByRole('combobox')).toBeNull();
    expectFocusOn(row);
  });

  test('Delete asks first, as it does from the menu', async () => {
    const view = await mount([aMessage(1, { sender: ME, content: 'mine' })]);
    await openPalette(view, onRow(view));
    await person().click(await view.findByRole('option', { name: /^Delete/ }));
    expect(await view.findByRole('dialog', { name: /Delete/ })).toBeDefined();
    expect(view.getByText('mine')).toBeDefined();
  });

  test('Edit opens the message’s editor', async () => {
    const view = await mount([aMessage(1, { sender: ME, content: 'mine' })]);
    await openPalette(view, onRow(view));
    await person().click(await view.findByRole('option', { name: /^Edit/ }));
    expect(await view.findByRole('textbox', { name: 'Edit your message' })).toBeDefined();
  });

  test.each([
    ['its row goes', []],
    ['somebody deletes it', [aMessage(1, { sender: ALICE, content: '', deletedAt: WHEN })]],
  ])(
    'when %s while the palette is open, its acts go and the ordinary list stays',
    async (_, left) => {
      const view = await mount([aMessage(1, { sender: ALICE })]);
      await openPalette(view, onRow(view));
      await view.findByText('Message from Alice');
      act(() => {
        arrive(left);
      });
      await waitFor(() => {
        expect(view.queryByText('Message from Alice')).toBeNull();
      });
      expect(view.queryByRole('option', { name: /Copy text/ })).toBeNull();
      expect(view.getAllByRole('option').length).toBeGreaterThan(0);
    },
  );

  test('a message changed while the palette is open is acted on as it is now', async () => {
    const view = await mount([aMessage(1, { sender: ALICE, content: 'before' })]);
    await openPalette(view, onRow(view));
    await view.findByText('Message from Alice');
    act(() => {
      arrive([aMessage(1, { sender: ALICE, content: 'after' })]);
    });
    await settle();
    await person().click(view.getByRole('option', { name: 'Copy text' }));
    await waitFor(() => {
      expect(copied).toEqual(['after']);
    });
  });

  test.each([
    ['a reaction', /Add reaction/, /Ship it/, /^The reaction was not saved/],
    ['a reminder', /^Remind me/, /^Tomorrow/, /^The reminder was not set/],
  ])(
    '%s chosen for a message that has gone is refused, and that is said',
    async (_, list, choice, said) => {
      const refused = (): Promise<never> => Promise.reject(new Error('gone'));
      const view = await mount([aMessage(1, { sender: ALICE })], {
        react: refused,
        setMessageReminder: refused,
      });
      await openPalette(view, onRow(view));
      await person().click(await view.findByRole('option', { name: list }));
      act(() => {
        arrive([]);
      });
      await person().click(view.getByRole('option', { name: choice }));
      expect(await view.findByText(said)).toBeDefined();
    },
  );

  test('opened from anywhere else it offers none, and closed it leaves nothing drawn in the row', async () => {
    const view = await mount([aMessage(1, { sender: ALICE })]);
    const row = onRow(view);
    await openPalette(view, row);
    await view.findByText('Message from Alice');
    expect(row.querySelector('[data-listed-act]')).not.toBeNull();
    await person().keyboard('{Escape}');
    await waitFor(() => {
      expect(row.querySelector('[data-listed-act]')).toBeNull();
    });
    const elsewhere = view.getByRole('button', { name: 'elsewhere' });
    act(() => {
      elsewhere.focus();
    });
    await openPalette(view, elsewhere);
    expect(view.queryByText('Message from Alice')).toBeNull();
  });
});
