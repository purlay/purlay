/**
 * A message's acts from the keyboard (D-536): Shift+F10 on the message opens under it the one list the More menu draws.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent, waitFor } from '@testing-library/react';
import type { Message } from '@purlay/types';
import { expectNoAxeViolations } from '../../../testing/axe';
import { settle } from '../../../testing/channel-harness';
import { installDom } from '../../../testing/dom';
import { ALICE, ME, WHEN, aMessage, aSignedInApi } from '../../../testing/fixtures';
import { expectFocusOn } from '../../../testing/focus';
import { renderApp } from '../../../testing/render';
import { pressOnBar } from '../../../testing/row-bar';
import { person } from '../../../testing/user';
import { SessionGate } from '../../session/session';
import { WorkspaceScopeProvider } from '../../shell/workspace';
import { MessageRow } from './message-row';

installDom();

const mounted: Awaited<ReturnType<typeof renderApp>>[] = [];
afterEach(() => {
  for (const view of mounted.splice(0)) view.unmount();
});

const mount = async (message: Message): Promise<Awaited<ReturnType<typeof renderApp>>> => {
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
    { api: aSignedInApi(), path: '/w/acme/c/none' },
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

const onRow = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement => {
  const row = view.getByRole('article');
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
      const view = await mount(aMessage(1, { sender: ALICE }));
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

  test('a link in the message keeps the browser’s own', async () => {
    const view = await mount(aMessage(1, { sender: ALICE, content: 'see https://docs.example/a' }));
    const link = view.getByRole('link', { name: /docs\.example/ });
    expect(fireEvent.keyDown(link, { key: 'F10', shiftKey: true })).toBe(true);
    expect(view.queryByRole('menu')).toBeNull();
  });

  test('a deleted message has no menu to open', async () => {
    const view = await mount(aMessage(1, { sender: ALICE, deletedAt: WHEN }));
    fireEvent.keyDown(onRow(view), { key: 'F10', shiftKey: true });
    expect(view.queryByRole('menu')).toBeNull();
  });
});
