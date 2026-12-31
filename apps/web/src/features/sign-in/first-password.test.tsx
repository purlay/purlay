/**
 * The page of the letter before a first password (D-540), against the fake API: whose account it says it is for, what is
 * sent and when, and each way the link does not serve. The rules of the form are `password-reset.test.tsx`'s.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import type { MySignIn } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { Toaster } from '../../ui/toast';

installDom();

const TOKEN = 'd'.repeat(64);
const GOOD = 'a long pass phrase 7';

const NEEDS_LETTER: MySignIn = {
  email: 'dogancan@example.test',
  emailLinks: false,
  hasPassword: false,
  canSetPassword: false,
  passwordAfterLetter: true,
  github: { login: 'ada' },
  oidc: false,
  google: false,
  twoFactor: false,
  twoFactorRequired: false,
};

type View = Awaited<ReturnType<typeof renderApp>>;

const open = async (
  overrides: Partial<Api> = {},
  { hash = `#${TOKEN}`, locale = 'en' }: { hash?: string; locale?: 'en' | 'tr' } = {},
): Promise<View> => {
  window.history.replaceState(null, '', `/sign-in/first-password${hash}`);
  const view = await renderApp(
    <>
      <Outlet />
      <Toaster dismissLabel="Dismiss" />
    </>,
    {
      path: '/sign-in/first-password',
      locale,
      api: aSignedInApi({ mySignIn: () => Promise.resolve(NEEDS_LETTER), ...overrides }),
    },
  );
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
  return view;
};

const choose = async (view: View, password = GOOD): Promise<void> => {
  await person().type(await view.findByLabelText('New password'), password);
  await person().type(view.getByLabelText('Type it again'), password);
  await person().click(view.getByRole('button', { name: 'Set password' }));
};

afterEach(() => {
  window.history.replaceState(null, '', '/');
});

describe('the letter before a first password', () => {
  test('names the account, spends the link by the button alone, and leads to the account', async () => {
    const sent: unknown[] = [];
    const view = await open({
      setFirstPassword: (...given) => {
        sent.push(given);
        return Promise.resolve();
      },
    });
    await view.findByRole('heading', { level: 1, name: 'Set a password' });
    expect(view.container.textContent).toContain('dogancan@example.test');
    expect(view.container.textContent).toContain('Your other sessions are signed out.');
    // The token is in no address and on no page, and opening it has asked the server for nothing of the link's.
    expect(window.location.hash).toBe('');
    expect(view.container.innerHTML).not.toContain(TOKEN);
    expect(sent).toEqual([]);
    await expectNoAxeViolations(view.container);

    await choose(view);
    await view.findByRole('heading', { level: 1, name: 'Your password is set' });
    expect(sent).toEqual([[GOOD, TOKEN]]);
    expectFocusOn(view.getByRole('button', { name: 'Go to your account' }));
    await expectNoAxeViolations(view.container);
    await person().click(view.getByRole('button', { name: 'Go to your account' }));
    await view.findByRole('heading', { level: 1, name: 'Sessions & account' });
  });

  test('without a session it says to sign in and to open the link again', async () => {
    const view = await open({
      me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    });
    await view.findByRole('heading', { level: 1, name: 'Sign in first' });
    expect(view.container.textContent).toContain('It has not been used.');
    expect(view.queryByLabelText('New password')).toBeNull();
    await expectNoAxeViolations(view.container);
    await person().click(view.getByRole('button', { name: 'Go to sign in' }));
    await waitFor(() => {
      expect(view.world.history.stack.at(-1)).toBe('/sign-in');
    });
  });

  test('opened a second time, and in the session of another person, no form is drawn', async () => {
    for (const [now, title] of [
      [{ hasPassword: true, passwordAfterLetter: false }, 'This account has a password'],
      [{ passwordAfterLetter: false, canSetPassword: true }, 'This link no longer works'],
    ] as const) {
      const view = await open({ mySignIn: () => Promise.resolve({ ...NEEDS_LETTER, ...now }) });
      await view.findByRole('heading', { level: 1, name: title });
      // Whoever is signed in is named, so that a wrong account is seen.
      expect(view.container.textContent).toContain('dogancan@example.test');
      expect(view.queryByLabelText('New password')).toBeNull();
      view.unmount();
    }
  });

  test('a link opened where the account has a password says how to use it for another account', async () => {
    const view = await open({
      mySignIn: () =>
        Promise.resolve({ ...NEEDS_LETTER, hasPassword: true, passwordAfterLetter: false }),
    });
    await view.findByRole('heading', { level: 1, name: 'This account has a password' });
    expect(view.container.textContent).toContain(
      'If the link was sent for another account, sign out, sign in with that one and open the link again',
    );
    view.unmount();
  });

  test('an account that could not be read is read again by Retry', async () => {
    let reads = 0;
    const view = await open({
      mySignIn: () => {
        reads += 1;
        return reads === 1
          ? Promise.reject(new ApiError(500, 'INTERNAL', 'no'))
          : Promise.resolve(NEEDS_LETTER);
      },
    });
    await person().click(await view.findByRole('button', { name: 'Retry' }));
    await view.findByRole('heading', { level: 1, name: 'Set a password' });
  });

  test('a fragment that is no token is an incomplete link', async () => {
    const view = await open({}, { hash: '#abc' });
    await view.findByRole('heading', { level: 1, name: 'This link is incomplete' });
  });

  test.each([
    ['PASSWORD_NOT_OFFERED', 409, 'This link no longer works', 'Go to your account', '/account', 0],
    [
      'REAUTHENTICATION_REQUIRED',
      403,
      'Sign in again first',
      'Sign out to sign in again',
      '/sign-in',
      1,
    ],
    ['UNAUTHENTICATED', 401, 'Sign in first', 'Go to sign in', null, 0],
  ] as const)(
    '%s takes the form away and leads on',
    async (code, status, title, way, there, signOuts) => {
      const world = { signedIn: true, signOuts: 0 };
      const view = await open({
        me: () =>
          world.signedIn
            ? Promise.resolve(aSession())
            : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
        setFirstPassword: () => {
          return Promise.reject(new ApiError(status, code, 'no'));
        },
        signOut: () => {
          world.signOuts += 1;
          world.signedIn = false;
          return Promise.resolve();
        },
      });
      await choose(view);
      await view.findByRole('heading', { level: 1, name: title });
      expect(view.queryByLabelText('New password')).toBeNull();
      const on = view.getByRole('button', { name: way });
      expectFocusOn(on);
      // Pressed in the test above: only the real client reads who is signed in again after a 401 (`api-provider.tsx`).
      if (there === null) return;
      await person().click(on);
      await waitFor(() => {
        expect(view.world.history.stack.at(-1)).toBe(there);
      });
      expect(world.signOuts).toBe(signOuts);
    },
  );

  test('a wait keeps the form and what was typed', async () => {
    const view = await open({
      setFirstPassword: () =>
        Promise.reject(
          new ApiError(429, 'RATE_LIMITED', 'no', {}, undefined, [], null, null, null, 120),
        ),
    });
    await choose(view);
    expect((await view.findByRole('alert')).textContent).toContain('2 minutes');
    expect((view.getByLabelText('New password') as HTMLInputElement).value).toBe(GOOD);
  });

  test('in Turkish', async () => {
    const view = await open({}, { locale: 'tr' });
    await view.findByRole('heading', { level: 1, name: 'Parola belirleyin' });
    expect(view.getByRole('button', { name: 'Parolayı belirle' })).toBeDefined();
  });
});

describe('an incomplete link', () => {
  test('has the focus on its way on, as the other cards that are no form do', async () => {
    const view = await open({}, { hash: '#abc' });
    expectFocusOn(await view.findByRole('button', { name: 'Go to your account' }));
  });
});
