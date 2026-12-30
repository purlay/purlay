/**
 * A password beside the link that makes the account (D-540 §9): never in the way of **Sign in**, set only once the link has
 * signed the person in, and one that fails leaves them in, with the way on.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError, LibraryFailure } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

const TOKEN = 'a'.repeat(64);
const GOOD = 'analytical engine 1843';

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++)
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
};

afterEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

type View = Awaited<ReturnType<typeof renderApp>>;

/** The link's page, and what it asked of the server, in order. */
const opened = async (
  overrides: Partial<Api> = {},
  mayChoosePassword: boolean | 'unsaid' = true,
  locale: 'en' | 'tr' = 'en',
): Promise<{ readonly view: View; readonly asked: string[] }> => {
  const asked: string[] = [];
  const world = { signedIn: false };
  const api = aSignedInApi({
    me: () =>
      world.signedIn
        ? Promise.resolve(aSession())
        : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    previewEmailSignIn: () =>
      asked.includes('link')
        ? Promise.reject(new ApiError(404, 'SIGN_IN_LINK_NOT_FOUND', 'no'))
        : Promise.resolve({
            email: 'ada@example.test',
            ...(mayChoosePassword === 'unsaid' ? {} : { mayChoosePassword }),
          }),
    ...overrides,
    consumeEmailSignIn: async (token, invitation) => {
      asked.push('link');
      const reached = (await overrides.consumeEmailSignIn?.(token, invitation)) ?? 'signed-in';
      world.signedIn = reached === 'signed-in';
      return reached;
    },
    setFirstPassword: async (password) => {
      asked.push(`password ${password}`);
      await overrides.setFirstPassword?.(password);
    },
  });
  window.history.replaceState(null, '', `/sign-in/email#${TOKEN}`);
  const view = await renderApp(<Outlet />, { path: '/sign-in/email', api, locale });
  await settle();
  return { view, asked };
};

const here = (view: View): string => view.world.history.stack.at(-1) ?? '';

const press = async (view: View, name: string): Promise<void> => {
  await person().click(view.getByRole('button', { name }));
  await settle();
};

const choose = async (view: View, password = GOOD, again = password): Promise<void> => {
  const user = person();
  await user.type(view.getByLabelText('New password'), password);
  await user.type(view.getByLabelText('Type it again'), again);
  await press(view, 'Set password and sign in');
};

describe('a password beside the link that makes the account', () => {
  test('Sign in asks for none: the link alone, as ever', async () => {
    const { view, asked } = await opened();
    expect(view.queryByLabelText('New password')).toBeNull();
    await press(view, 'Sign in');
    expect(asked).toEqual(['link']);
    expect(here(view)).toStartWith('/w/');
  });

  test.each([false, 'unsaid'] as const)('is not offered where the server says %s', async (may) => {
    const { view } = await opened({}, may);
    expect(view.getByRole('button', { name: 'Sign in' })).toBeDefined();
    expect(view.queryByRole('button', { name: 'Choose a password too' })).toBeNull();
  });

  test('chosen, the link signs in first and the session sets the password', async () => {
    const { view, asked } = await opened();
    await press(view, 'Choose a password too');
    expectFocusOn(view.getByLabelText('New password'));
    await expectNoAxeViolations(view.container);
    expect(asked).toEqual([]);
    await choose(view);
    expect(asked).toEqual(['link', `password ${GOOD}`]);
    expect(here(view)).toStartWith('/w/');
  });

  test('a password the rules refuse spends nothing, and Back leads to Sign in', async () => {
    const { view, asked } = await opened();
    await press(view, 'Choose a password too');
    await choose(view, 'short');
    expect(asked).toEqual([]);
    await press(view, 'Back');
    expectFocusOn(view.getByRole('button', { name: 'Sign in' }));
    await press(view, 'Sign in');
    expect(asked).toEqual(['link']);
  });

  test('a password that is not set leaves the person in: said, tried again without the link', async () => {
    let refuse = true;
    const { view, asked } = await opened({
      setFirstPassword: () =>
        refuse ? Promise.reject(new ApiError(500, 'INTERNAL', 'boom')) : Promise.resolve(),
    });
    await press(view, 'Choose a password too');
    await choose(view);
    expect(
      view.getByText('You are signed in as ada@example.test. The password is not set yet.'),
    ).toBeDefined();
    expect(view.getByRole('alert').textContent).toContain('The password was not set.');
    refuse = false;
    await press(view, 'Set password');
    expect(asked).toEqual(['link', `password ${GOOD}`, `password ${GOOD}`]);
    expect(here(view)).toStartWith('/w/');
  });

  test('or they go on without one', async () => {
    const { view, asked } = await opened({
      setFirstPassword: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    });
    await press(view, 'Choose a password too');
    await choose(view);
    await press(view, 'Go on without a password');
    expect(asked).toEqual(['link', `password ${GOOD}`]);
    expect(here(view)).toStartWith('/w/');
  });

  test('one that was set by a press whose answer was lost goes on', async () => {
    const { view } = await opened({
      setFirstPassword: () =>
        Promise.reject(
          new ApiError(
            409,
            'PASSWORD_NOT_OFFERED',
            'no',
            {},
            undefined,
            [],
            null,
            null,
            'already-set',
          ),
        ),
    });
    await press(view, 'Choose a password too');
    await choose(view);
    expect(here(view)).toStartWith('/w/');
  });

  test('a link used meanwhile says so, and no password is sent', async () => {
    const { view, asked } = await opened({
      consumeEmailSignIn: () => Promise.reject(new ApiError(404, 'SIGN_IN_LINK_NOT_FOUND', 'no')),
    });
    await press(view, 'Choose a password too');
    await choose(view);
    expect(view.getByText(/This link has been used or has expired/)).toBeDefined();
    expect(asked).toEqual(['link']);
  });

  test('an account that asks for its second step by now is asked for it, and gets no password here', async () => {
    const { view, asked } = await opened({
      consumeEmailSignIn: () => Promise.resolve('second-step' as const),
    });
    await press(view, 'Choose a password too');
    await choose(view);
    expect(asked).toEqual(['link']);
    expect(view.queryByLabelText('New password')).toBeNull();
    expect(view.getByRole('textbox')).toBeDefined();
  });

  test('once that step is over, the page says so and the password does not come back', async () => {
    const { view } = await opened({
      consumeEmailSignIn: () => Promise.resolve('second-step' as const),
      verifySignInCode: () => Promise.reject(new LibraryFailure(401, 'INVALID_TWO_FACTOR_COOKIE')),
    });
    await press(view, 'Choose a password too');
    await choose(view);
    await person().type(view.getByRole('textbox'), '123456');
    await settle();
    const verify = view.queryByRole('button', { name: 'Verify' });
    if (verify !== null) await press(view, 'Verify');
    expect(view.getByRole('button', { name: 'Back to sign in' })).toBeDefined();
    expect(view.queryByLabelText('New password')).toBeNull();
  });

  test('somebody who came by GitHub meets no password question on the way in', async () => {
    // As the callback leaves them: signed in, at home, with an account that has no password.
    let read = 0;
    const view = await renderApp(<Outlet />, {
      path: '/',
      api: aSignedInApi({
        mySignIn: () => {
          read += 1;
          return Promise.reject(new ApiError(500, 'INTERNAL', 'not asked on the way in'));
        },
      }),
    });
    await settle();
    expect(here(view)).toStartWith('/w/');
    expect(document.body.textContent).not.toMatch(/password/i);
    expect(read).toBe(0);
  });

  test('in Turkish', async () => {
    const { view } = await opened({}, true, 'tr');
    await press(view, 'Parola da belirle');
    expect(view.getByRole('button', { name: 'Parolayı belirle ve oturum aç' })).toBeDefined();
  });
});

describe('a link that makes the account says so', () => {
  test.each([
    ['en', 'Create your account', 'Signing in makes an account for ada@example.test.'],
    [
      'tr',
      'Hesabınızı oluşturun',
      'Oturum açtığınızda ada@example.test için bir hesap oluşturulur.',
    ],
  ] as const)('where the preview says it does (%s)', async (locale, title, words) => {
    const { view } = await opened({}, true, locale);
    expect(await view.findByRole('heading', { level: 1, name: title })).toBeDefined();
    expect(view.getByText(words)).toBeDefined();
    view.unmount();
  });

  test('and says nothing of an account where the preview does not', async () => {
    for (const mayChoosePassword of [false, 'unsaid'] as const) {
      const { view } = await opened({}, mayChoosePassword);
      expect(
        await view.findByRole('heading', { level: 1, name: 'Sign in to Purlay' }),
      ).toBeDefined();
      expect(view.queryByText(/makes an account/)).toBeNull();
      view.unmount();
    }
  });
});
