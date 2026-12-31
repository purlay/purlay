/** The page that waited for approval when a denial ends its session (D-559): it says what happened before it asks to sign in. */
import { describe, expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import type { OwnAdmission } from '@purlay/types';
import { ApiError } from '../../data/errors';
import { installDom } from '../../testing/dom';
import { expectNoAxeViolations } from '../../testing/axe';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { SessionGate } from './session';

installDom();

const TITLE = 'Your request to join was not accepted';
const TOLD: OwnAdmission = {
  state: 'denied',
  sessionEnded: true,
  decidedAt: '2026-12-31T09:00:00.000Z',
};

/** A server that says it once, as the real one does. */
const aServer = (
  first: OwnAdmission = TOLD,
): { asked: () => number; letIn: (now: boolean) => void; api: ReturnType<typeof aSignedInApi> } => {
  let asked = 0;
  let inside = false;
  return {
    asked: () => asked,
    letIn: (now): void => {
      inside = now;
    },
    api: aSignedInApi({
      me: () =>
        inside
          ? Promise.resolve(aSession())
          : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Sign in first.')),
      ownAdmission: () => {
        asked += 1;
        return Promise.resolve(asked === 1 ? first : { state: null });
      },
      instanceInfo: () =>
        Promise.resolve({
          displayName: 'Çınar Atölyesi',
          supportUrl: 'mailto:destek@example.test',
          allowedEmailDomains: [],
          requireAccountApproval: true,
        }),
    }),
  };
};

const gate = (
  <SessionGate>
    <p>Private</p>
  </SessionGate>
);

describe('the page of a person who was denied', () => {
  test('says so, when and by whose server, and stays however often it is read again', async () => {
    const server = aServer();
    const view = await renderApp(gate, { path: '/', api: server.api });
    expect(await view.findByRole('heading', { name: TITLE })).toBeDefined();
    expect(
      await view.findByText(/An administrator of Çınar Atölyesi turned it down on/),
    ).toBeDefined();
    expect(view.getByRole('alert').textContent).toContain('Dec 31, 2026');
    expect(view.getByRole('link', { name: 'Contact support' }).getAttribute('href')).toBe(
      'mailto:destek@example.test',
    );
    expect(view.queryByRole('button', { name: 'Refresh' })).toBeNull();
    await expectNoAxeViolations(view.container);
    await act(async () => {
      await view.world.client.invalidateQueries();
    });
    expect(view.getByRole('heading', { name: TITLE })).toBeDefined();
    expect(server.asked()).toBe(1);
    expect(view.world.history.stack.at(-1)).toBe('/');
    await person().click(view.getByRole('button', { name: 'Go to sign-in' }));
    expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    view.unmount();
  });

  test('let in after all from another tab, a later end of the session is not called a denial', async () => {
    const server = aServer();
    const view = await renderApp(gate, { path: '/', api: server.api });
    await view.findByRole('heading', { name: TITLE });
    server.letIn(true);
    await act(async () => {
      await view.world.client.refetchQueries({ queryKey: ['me'] });
    });
    expect(await view.findByText('Private')).toBeDefined();
    server.letIn(false);
    await act(async () => {
      await view.world.client.refetchQueries({ queryKey: ['me'] });
    });
    await waitFor(() => {
      expect(view.world.history.stack.at(-1)).toBe('/sign-in?reason=ended');
    });
    expect(view.queryByRole('heading', { name: TITLE })).toBeNull();
    expect(server.asked()).toBe(2);
    view.unmount();
  });

  test('a session that only ended goes to sign-in as before', async () => {
    const view = await renderApp(gate, { path: '/', api: aServer({ state: null }).api });
    await waitFor(() => {
      expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    });
    expect(view.queryByRole('heading', { name: TITLE })).toBeNull();
    view.unmount();
  });
});
