/**
 * Back on the page after signing in again (D-546), through the screens: the question's button keeps the page, the sign-in
 * card or the front door brings the same person back to it, once, and nothing is sent or opened by itself.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, within } from '@testing-library/react';
import type { MySignIn, ServerUser } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { ApiError } from '../../data/errors';
import {
  ADMIN_USER,
  adminJson,
  chooseAct,
  renderAdministration,
} from '../../testing/administration';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();
afterEach(() => {
  window.sessionStorage.clear();
});

type View = Awaited<ReturnType<typeof renderApp>>;

const ME = aSession().user.id;
const KEY = 'purlay.return';
const RETURNED = /^You signed in again\. Nothing has been done yet/;

const left = (path: string, userId = ME, to = 'grant'): void => {
  window.sessionStorage.setItem(KEY, JSON.stringify({ path, userId, act: to }));
};

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const at = (view: View): string | undefined => view.world.history.stack.at(-1);

const OLD: MySignIn = {
  email: 'ada@example.test',
  emailLinks: false,
  hasPassword: true,
  github: null,
  oidc: false,
  google: false,
  twoFactor: false,
  twoFactorRequired: false,
  recentSignInSeconds: 0,
};
const OTHER: ServerUser = {
  ...ADMIN_USER,
  id: '00000000-0000-4000-8000-0000000000a2',
  displayName: 'Grace Hopper',
};
const users = (call: { readonly path: string }): Response | undefined =>
  call.path.startsWith('/api/server/users?')
    ? adminJson({ data: [OTHER], nextCursor: null })
    : undefined;

const askToGrant = async (
  signOut: () => Promise<void>,
): Promise<Awaited<ReturnType<typeof renderAdministration>>> => {
  let signedOut = false;
  const view = await renderAdministration('users', users, {
    api: {
      mySignIn: () => Promise.resolve(OLD),
      me: () =>
        signedOut
          ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
          : Promise.resolve({ ...aSession(), isServerAdmin: true, memberships: [] }),
      signOut: async () => {
        await signOut();
        signedOut = true;
      },
    },
  });
  await chooseAct(view, 'Grant administrator access');
  await person().click(view.getByRole('button', { name: 'Sign in again' }));
  await settle();
  return view;
};

describe('leaving to sign in again', () => {
  test('keeps the page, the person and what was asked, and sends nothing else', async () => {
    const view = await askToGrant(() => Promise.resolve());
    expect(JSON.parse(window.sessionStorage.getItem(KEY) ?? 'null')).toEqual({
      path: '/server/users',
      userId: ME,
      act: 'grant',
    });
    expect(view.calls.filter((call) => call.method !== 'GET')).toEqual([]);
    view.unmount();
  });

  test('a plain sign-out keeps no page, and forgets one that was left', async () => {
    let signedOut = false;
    const view = await renderAdministration('users', users, {
      api: {
        // Without this the sign-in screen finds a session, goes on to Home, and Home forgets the page whatever sign-out did.
        me: () =>
          signedOut
            ? Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no'))
            : Promise.resolve({ ...aSession(), isServerAdmin: true, memberships: [] }),
        signOut: () => {
          signedOut = true;
          return Promise.resolve();
        },
      },
    });
    await settle();
    left('/server/users');
    await person().click(view.getByRole('button', { name: 'Sign out' }));
    await settle();
    expect(signedOut).toBe(true);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    view.unmount();
  });

  test('a sign-out the server refuses keeps nothing', async () => {
    const view = await askToGrant(() => Promise.reject(new ApiError(500, 'INTERNAL', 'x')));
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    view.unmount();
  });
});

describe('arriving through the front door, as a provider’s sign-in does', () => {
  const arrive = async (
    signIn: () => Promise<MySignIn> = () => Promise.resolve(OLD),
  ): Promise<Awaited<ReturnType<typeof renderAdministration>>> => {
    const view = await renderAdministration('users', users, {
      path: '/',
      api: { mySignIn: signIn },
    });
    await settle();
    return view;
  };

  test('the same person is on the page, told nothing was done, with no question open and nothing sent', async () => {
    left('/server/users');
    const view = await arrive();
    expect(at(view)).toBe('/server/users');
    expect(await view.findByText(RETURNED)).toBeDefined();
    expect(view.queryByRole('dialog')).toBeNull();
    expect(view.calls.filter((call) => call.method !== 'GET')).toEqual([]);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    view.unmount();
  });

  test('it is said for that one visit', async () => {
    left('/server/users');
    const view = await arrive();
    await view.findByText(RETURNED);
    await person().click(view.getByRole('link', { name: 'Workspaces' }));
    await person().click(view.getByRole('link', { name: 'Users and administrators' }));
    await view.findByRole('heading', { level: 1, name: 'Users and administrators' });
    expect(view.queryByText(RETURNED)).toBeNull();
    view.unmount();
  });

  test('it is no longer said once something was done', async () => {
    left('/server/users');
    const view = await arrive(() => Promise.resolve({ ...OLD, recentSignInSeconds: 600 }));
    await view.findByText(RETURNED);
    await chooseAct(view, 'Grant administrator access');
    const dialog = within(view.getByRole('dialog'));
    await person().click(dialog.getByRole('button', { name: 'Grant administrator access' }));
    await settle();
    expect(view.queryByText(RETURNED)).toBeNull();
    view.unmount();
  });

  test('another person goes where they would have gone, and the page is forgotten', async () => {
    left('/server/users', OTHER.id);
    const view = await arrive();
    expect(at(view)).not.toBe('/server/users');
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    view.unmount();
  });
});

describe('signing in on the card', () => {
  const PLACE = '/w/acme/settings/account';

  const signIn = async (secondStep: boolean): Promise<View> => {
    let signedIn = false;
    const api = aSignedInApi({
      me: () =>
        signedIn
          ? Promise.resolve(aSession())
          : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
      authMethods: () =>
        Promise.resolve({
          github: false,
          email: false,
          oidc: null,
          google: false,
          signUp: 'invite-only',
          password: true,
        }),
      signInWithPassword: () => {
        signedIn = !secondStep;
        return Promise.resolve(secondStep ? ('second-step' as const) : ('signed-in' as const));
      },
      verifySignInCode: () => {
        signedIn = true;
        return Promise.resolve();
      },
    });
    const view = await renderApp(<Outlet />, { path: '/sign-in', api });
    await settle();
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'Email address' }), 'ada@example.test');
    await user.type(view.getByLabelText('Password'), 'a long and unusual phrase 5');
    await user.click(view.getByRole('button', { name: 'Sign in' }));
    await settle();
    if (secondStep) {
      await user.type(view.getByLabelText('Code'), '123456');
      await settle();
    }
    return view;
  };

  test.each([
    ['with a password alone', false],
    ['with the code of the second step in between', true],
  ])('%s the same person is brought back', async (_name, secondStep) => {
    left(PLACE, ME, 'password');
    const view = await signIn(secondStep);
    expect(at(view)).toBe(PLACE);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(
      await view.findByText(/^You signed in again\. .+ you can set the password within 15 minutes/),
    ).toBeDefined();
    view.unmount();
  });

  test('an act on passkeys is told as one, not as removing a provider', async () => {
    left(PLACE, ME, 'passkey');
    const view = await signIn(false);
    expect(at(view)).toBe(PLACE);
    expect(
      await view.findByText(
        /^You signed in again\. .+ within 15 minutes you can add or remove a passkey\.$/,
      ),
    ).toBeDefined();
    view.unmount();
  });

  test('another person signing in goes to their workspace, and the page is forgotten', async () => {
    left(PLACE, OTHER.id);
    const view = await signIn(false);
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
    expect(view.queryByText(RETURNED)).toBeNull();
    expect(at(view)).not.toBe(PLACE);
    view.unmount();
  });
});
