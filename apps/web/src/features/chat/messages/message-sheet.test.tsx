/**
 * A message's acts under a finger (D-539): More opens them as a sheet with the reactions at its head, and what is chosen is done once
 * the sheet has gone. The rows are the menu's own list (`message-acts.tsx`).
 */
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { waitFor, within } from '@testing-library/react';
import type { Message } from '@purlay/types';
import type { Api } from '../../../data/api';
import { expectNoAxeViolations } from '../../../testing/axe';
import { settle } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { ALICE, ME, WHEN, aMessage, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { person } from '../../../testing/user';
import { TOUCH_ONLY_QUERY } from '../../../ui/touch-only';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { MessageRow } from './message-row';

installDom();

const own = globalThis.matchMedia;
beforeEach(() => {
  globalThis.matchMedia = ((query: string) => ({
    matches: query === TOUCH_ONLY_QUERY,
    media: query,
    addEventListener: (): void => undefined,
    removeEventListener: (): void => undefined,
  })) as unknown as typeof globalThis.matchMedia;
});
const mounted: Awaited<ReturnType<typeof renderApp>>[] = [];
afterEach(() => {
  for (const view of mounted.splice(0)) view.unmount();
  globalThis.matchMedia = own;
});

/** The message drawn, and its sheet open from More. */
const openSheet = async (
  message: Message,
  over: Partial<Api> = {},
): Promise<{
  readonly view: Awaited<ReturnType<typeof renderApp>>;
  readonly sheet: HTMLElement;
}> => {
  const view = await renderApp(
    <SessionGate>
      <WorkspaceScopeProvider slug="acme" notFound={null}>
        <MessageRow
          message={message}
          meId={ME.id}
          nowMinute={Date.parse(WHEN)}
          members={new Map()}
          tabIndex={0}
        />
      </WorkspaceScopeProvider>
    </SessionGate>,
    { api: aSignedInApi(over), path: '/w/acme/c/none' },
  );
  mounted.push(view);
  await settle();
  view.getByRole('article').focus();
  await person().click(await view.findByRole('button', { name: 'More' }));
  return { view, sheet: await view.findByRole('dialog', { name: /^Message from / }) };
};

describe('a message’s sheet', () => {
  test('has the reactions at its head, yours pressed, and a row for each act; one chosen is given and the message has the focus', async () => {
    const given: string[] = [];
    const message = aMessage(1, {
      sender: ALICE,
      reactions: [{ emoji: '🎉', userIds: [ME.id] }],
    });
    const { view, sheet } = await openSheet(message, {
      react: (_id, emoji) => {
        given.push(emoji);
        return Promise.resolve({ reactions: [{ emoji, userIds: [ME.id] }] });
      },
    });
    const reactions = within(within(sheet).getByRole('group', { name: 'Add reaction' }));
    expect(reactions.getAllByRole('button')).toHaveLength(7);
    expect(
      reactions
        .getAllByRole('button', { pressed: true })
        .map((each) => each.getAttribute('aria-label')),
    ).toEqual(['Celebrate']);
    expect(within(sheet).getByRole('button', { name: 'Copy text' })).toBeDefined();
    expect(view.queryByRole('menu')).toBeNull();
    await expectNoAxeViolations(sheet);

    await person().click(reactions.getByRole('button', { name: 'Thumbs up' }));
    await waitFor(() => {
      expect(given).toEqual(['👍']);
    });
    expect(view.queryByRole('dialog')).toBeNull();
    expectFocusOn(view.getByRole('article'));
  });

  test('a submenu is a page of it, and Back returns to the acts', async () => {
    const { view, sheet } = await openSheet(aMessage(1, { sender: ALICE }));
    await person().click(within(sheet).getByRole('button', { name: /^Remind me/ }));
    const page = view.getByRole('dialog', { name: /^Remind me/ });
    expect(within(page).queryByRole('button', { name: 'Copy text' })).toBeNull();
    expect(within(page).queryByRole('group')).toBeNull();
    await expectNoAxeViolations(page);
    await person().click(within(page).getByRole('button', { name: 'Back' }));
    expect(within(page).getByRole('button', { name: 'Copy text' })).toBeDefined();
  });

  test('Escape puts it away with nothing done, and the message has the focus', async () => {
    const { view } = await openSheet(aMessage(1, { sender: ME, content: 'mine' }));
    await person().keyboard('{Escape}');
    await waitFor(() => {
      expect(view.queryByRole('dialog')).toBeNull();
    });
    expect(view.getByText('mine')).toBeDefined();
    expectFocusOn(view.getByRole('article'));
  });

  test('Delete asks once the sheet has gone', async () => {
    const { view, sheet } = await openSheet(aMessage(1, { sender: ME, content: 'mine' }));
    await person().click(within(sheet).getByRole('button', { name: 'Delete' }));
    expect(await view.findByRole('dialog', { name: /Delete/ })).toBeDefined();
    expect(view.queryByRole('dialog', { name: /^Message from / })).toBeNull();
    expect(view.getByText('mine')).toBeDefined();
  });
});
