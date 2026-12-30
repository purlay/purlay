/**
 * The account of somebody in no workspace (D-534): reached from the page without a workspace, with the account's own cards and
 * nothing of a workspace, the way back, and signing out from either.
 */
import { describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { MeResponse } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { IDS, aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

type View = Awaited<ReturnType<typeof renderApp>>;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const open = async (
  path: string,
  me: Partial<MeResponse> = {},
  api: Partial<Api> = {},
): Promise<View> => {
  const view = await renderApp(<Outlet />, {
    path,
    api: aSignedInApi({
      me: () =>
        Promise.resolve({ ...aSession(), memberships: [], mayCreateWorkspace: false, ...me }),
      ...api,
    }),
  });
  await settle();
  return view;
};

const where = (view: View): string => view.world.history.stack.at(-1) ?? '';

describe('an account in no workspace', () => {
  test('is reached from the page without a workspace, holds its own cards alone, and leads back', async () => {
    const view = await open('/');
    await person().click(view.getByRole('button', { name: 'Sessions & account' }));
    await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
    await settle();
    expect(where(view)).toBe('/account');
    for (const name of ['How you sign in', 'Where you are signed in', 'Sessions', 'Danger zone']) {
      expect(view.getByRole('region', { name })).toBeDefined();
    }
    expect(view.getByRole('button', { name: 'Delete my account…' })).toBeDefined();
    expect(view.queryByRole('button', { name: /^Leave/ })).toBeNull();
    await expectNoAxeViolations(view.container);

    await person().click(view.getByRole('link', { name: 'Back to Purlay' }));
    await settle();
    expect(where(view)).toBe('/');
    view.unmount();
  });

  test('signs out from the page without a workspace, whether or not it offers to make one', async () => {
    for (const mayCreateWorkspace of [false, true]) {
      let left = 0;
      const view = await open(
        '/',
        {},
        {
          me: () =>
            left === 0
              ? Promise.resolve({ ...aSession(), memberships: [], mayCreateWorkspace })
              : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'Sign in first.')),
          signOut: () => {
            left += 1;
            return Promise.resolve();
          },
        },
      );
      await person().click(view.getByRole('button', { name: 'Sign out' }));
      await settle();
      expect(left).toBe(1);
      expect(where(view)).toBe('/sign-in');
      view.unmount();
    }
  });

  test('leaves an administrator in no workspace their way to the server', async () => {
    const view = await open('/', { isServerAdmin: true });
    await person().click(view.getByRole('button', { name: 'Server administration' }));
    await settle();
    expect(where(view)).toBe('/server');
    view.unmount();
  });

  test('is not there for a company session, which belongs to its workspace', async () => {
    const view = await open('/account', { companyWorkspaceId: IDS.workspace });
    expect(view.getByRole('heading', { level: 1, name: 'Nothing here' })).toBeDefined();
    expect(view.queryByText('Danger zone')).toBeNull();
    view.unmount();
  });
});
