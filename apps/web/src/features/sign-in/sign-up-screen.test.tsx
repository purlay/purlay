/**
 * `/sign-up` (R51): where anybody may make an account it offers GitHub and a link by email — no
 * password — and where sign-up is by invitation it says so and points to sign-in.
 */
import { describe, expect, test } from 'bun:test';
import { act, waitFor } from '@testing-library/react';
import type { AuthMethods, EmailSignInRequest } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { en } from '../../i18n/catalogue/en';
import { installDom } from '../../testing/dom';
import { aSession } from '../../testing/fixtures';
import { anApi } from '../../testing/fake-api';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { expectFocusOn } from '../../testing/focus';
import type { Locale } from '../../i18n/types';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const visit = async (
  methods: AuthMethods,
  locale: Locale = 'en',
  asked: EmailSignInRequest[] = [],
  answer: () => Promise<void> = () => Promise.resolve(),
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(<Outlet />, {
    path: '/sign-up',
    locale,
    api: anApi({
      me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
      authMethods: () => Promise.resolve(methods),
      requestEmailSignIn: (input) => {
        asked.push(input);
        return answer();
      },
    }),
  });
  await settle();
  // The screen is a chunk of its own: the first test to open it waits for its import, which a busy run can make take
  // longer than a few turns of the event loop. Until then the route shows its busy placeholder.
  await waitFor(() => {
    expect(view.container.querySelector('[aria-busy="true"]')).toBeNull();
  });
  return view;
};

describe('the sign-up screen', () => {
  test('open, with GitHub and mail: both ways, no password, and a way back to sign-in', async () => {
    const asked: EmailSignInRequest[] = [];
    const view = await visit(
      { github: true, email: true, oidc: null, google: false, signUp: 'open', password: true },
      'en',
      asked,
    );
    expect(view.getByRole('heading', { level: 1, name: 'Create your account' })).toBeDefined();
    expect(view.getByRole('link', { name: 'Continue with GitHub' }).getAttribute('href')).toBe(
      '/auth/github',
    );
    expect(view.queryByLabelText('Password')).toBeNull();
    await expectNoAxeViolations(view.container);
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'Email address' }), 'new@example.test');
    await user.click(view.getByRole('button', { name: 'Email me a sign-in link' }));
    await settle();
    expect(asked).toEqual([{ email: 'new@example.test', locale: 'en' }]);
    view.unmount();
    const again = await visit({
      github: true,
      email: true,
      oidc: null,
      google: false,
      signUp: 'open',
      password: true,
    });
    expect(again.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/sign-in');
  });

  test('open with single sign-on: its button first, in the person’s language, and nothing says it is waiting for setup', async () => {
    const view = await visit({
      github: false,
      email: false,
      oidc: { name: null },
      google: false,
      signUp: 'open',
      password: true,
    });
    expect(
      view.getByRole('link', { name: 'Continue with single sign-on' }).getAttribute('href'),
    ).toBe('/auth/oidc');
    expect(view.queryByText('This server has no way to make an account connected yet.')).toBeNull();
    await expectNoAxeViolations(view.container);
    view.unmount();
    const tr = await visit(
      {
        github: false,
        email: false,
        oidc: { name: null },
        google: false,
        signUp: 'open',
        password: true,
      },
      'tr',
    );
    expect(tr.getByRole('link', { name: 'tek oturum açma ile devam et' })).toBeDefined();
    tr.unmount();
    const named = await visit({
      github: true,
      email: true,
      oidc: { name: 'Acme SSO' },
      google: false,
      signUp: 'open',
      password: true,
    });
    expect(named.getByRole('link', { name: 'Continue with Acme SSO' })).toBeDefined();
    expect(named.getByRole('link', { name: 'Continue with GitHub' })).toBeDefined();
  });

  test('open with Google alone: its button, after single sign-on and GitHub when they are there', async () => {
    const alone = await visit({
      github: false,
      email: false,
      oidc: null,
      google: true,
      signUp: 'open',
      password: true,
    });
    expect(alone.getByRole('link', { name: 'Continue with Google' }).getAttribute('href')).toBe(
      '/auth/google',
    );
    expect(alone.queryByText(/not set up|nothing to sign up/i)).toBeNull();
    alone.unmount();
    const all = await visit({
      github: true,
      email: true,
      oidc: { name: null },
      google: true,
      signUp: 'open',
      password: true,
    });
    const links = [...all.container.querySelectorAll('a[href^="/auth/"]')].map((a) =>
      a.getAttribute('href'),
    );
    expect(links).toEqual(['/auth/oidc', '/auth/github', '/auth/google']);
  });

  test('open with Google and mail, the email form is not alone: a rule parts it from the button', async () => {
    const view = await visit({
      github: false,
      email: true,
      oidc: null,
      google: true,
      signUp: 'open',
      password: true,
    });
    const send = view.getByRole('button', { name: 'Email me a sign-in link' });
    expect(send.closest('form')?.className).toContain('border-t-hairline');
    expect(send.className).not.toContain('bg-accent');
    view.unmount();
  });

  test('open without mail: GitHub only, and no form', async () => {
    const view = await visit({
      github: true,
      email: false,
      oidc: null,
      google: false,
      signUp: 'open',
      password: true,
    });
    expect(view.queryByRole('link', { name: 'Continue with GitHub' })).not.toBeNull();
    expect(view.queryByRole('textbox')).toBeNull();
  });

  test('open with neither: says there is no way to sign up yet', async () => {
    const view = await visit({
      github: false,
      email: false,
      oidc: null,
      google: false,
      signUp: 'open',
      password: true,
    });
    expect(
      view.queryByText('This server has no way to make an account connected yet.'),
    ).not.toBeNull();
    expect(view.queryByRole('textbox')).toBeNull();
  });

  for (const [locale, title, body, link] of [
    [
      'en',
      'Accounts are created by invitation',
      'This Purlay server does not take sign-ups. Ask someone on it for an invitation link, and open the link to make your account.',
      'Sign in',
    ],
    [
      'tr',
      'Hesaplar davetle açılır',
      'Bu Purlay sunucusu kendiliğinden kayıt almıyor. Sunucudaki birinden davet bağlantısı isteyin ve hesabınızı o bağlantıyı açarak oluşturun.',
      'Oturum aç',
    ],
  ] as const) {
    test(`invite-only: the notice in ${locale}, with the sign-in link and no form or button`, async () => {
      const view = await visit(
        {
          github: true,
          email: true,
          oidc: null,
          google: false,
          signUp: 'invite-only',
          password: true,
        },
        locale,
      );
      expect(view.getByRole('heading', { level: 1, name: title })).toBeDefined();
      expect(view.queryByText(body)).not.toBeNull();
      expect(view.getByRole('link', { name: link }).getAttribute('href')).toBe('/sign-in');
      expect(view.queryByRole('textbox')).toBeNull();
      expect(view.container.querySelector('a[href="/auth/github"]')).toBeNull();
      await expectNoAxeViolations(view.container);
    });
  }
});

describe('the email form on the sign-up screen', () => {
  const OPEN: AuthMethods = {
    github: false,
    email: true,
    oidc: null,
    google: false,
    signUp: 'open',
    password: true,
  };
  const field = (view: Awaited<ReturnType<typeof renderApp>>): HTMLElement =>
    view.getByRole('textbox', { name: 'Email address' });
  const ask = async (view: Awaited<ReturnType<typeof renderApp>>, email: string): Promise<void> => {
    const user = person();
    await user.type(field(view), email);
    await user.click(view.getByRole('button', { name: 'Email me a sign-in link' }));
    await settle();
  };

  test('says a link is on its way, and Use another address brings the field back with focus', async () => {
    const view = await visit(OPEN);
    await ask(view, 'new@example.test');
    expectFocusOn(view.getByRole('status'));
    expect(view.queryByRole('textbox')).toBeNull();
    await person().click(view.getByRole('button', { name: 'Use another address' }));
    await settle();
    expectFocusOn(field(view));
  });

  test('no address, or one that is none, is said on the field in the page’s words, and nothing is sent', async () => {
    const asked: EmailSignInRequest[] = [];
    const view = await visit(OPEN, 'tr', asked);
    const typed = view.getByRole('textbox', { name: 'E-posta adresi' });
    // The browser's own bubble, in the browser's own language, would come before any word of ours.
    expect(typed.closest('form')?.noValidate).toBe(true);
    const submit = view.getByRole('button', { name: 'Bana oturum açma bağlantısı gönder' });
    for (const [address, words] of [
      ['', 'E-posta adresinizi girin.'],
      ['çiğdem', 'Bu bir e-posta adresi değil.'],
    ] as const) {
      if (address !== '') await person().type(typed, address);
      await person().click(submit);
      await settle();
      expect(typed.getAttribute('aria-invalid')).toBe('true');
      expect(view.getByText(words)).toBeDefined();
      expectFocusOn(typed);
    }
    expect(asked).toEqual([]);
    await expectNoAxeViolations(view.container);
  });

  test('a link the server cannot send is said above the button, and the form stays to try again', async () => {
    const asked: EmailSignInRequest[] = [];
    const view = await visit(OPEN, 'en', asked, () =>
      Promise.reject(new ApiError(0, 'NETWORK', 'offline')),
    );
    await ask(view, 'new@example.test');
    expect(view.getByRole('alert').textContent).toContain('Purlay could not be reached.');
    expect(field(view).getAttribute('aria-invalid')).toBeNull();
    expect(view.queryByRole('status')).toBeNull();
    await person().click(view.getByRole('button', { name: 'Email me a sign-in link' }));
    await settle();
    expect(asked).toHaveLength(2);
  });
});

describe('the sign-up screen, before the server has said what it offers', () => {
  test('says it could not check, and asks again when told to, then shows the answer', async () => {
    let calls = 0;
    const view = await renderApp(<Outlet />, {
      path: '/sign-up',
      api: anApi({
        me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
        authMethods: () => {
          calls += 1;
          return calls === 1
            ? Promise.reject(new ApiError(404, 'ROUTE_NOT_FOUND', 'no'))
            : Promise.resolve({
                github: true,
                email: false,
                oidc: null,
                google: false,
                signUp: 'open',
                password: true,
              });
        },
      }),
    });
    await settle();
    expect(view.getByText(en['signIn.methods.unchecked'])).toBeDefined();
    expect(view.queryByRole('link', { name: 'Continue with GitHub' })).toBeNull();
    await person().click(view.getByRole('button', { name: 'Try again' }));
    await settle();
    expect(calls).toBe(2);
    expect(view.getByRole('link', { name: 'Continue with GitHub' })).toBeDefined();
  });

  test('shows a loading state while the answer is on its way', async () => {
    const view = await renderApp(<Outlet />, {
      path: '/sign-up',
      api: anApi({
        me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
        authMethods: () => new Promise<AuthMethods>(() => undefined),
      }),
    });
    await settle();
    expect(view.getByRole('status')).toBeDefined();
    expect(view.queryByRole('link', { name: 'Sign in' })).toBeNull();
  });

  test('sends a person who is already signed in home, not to a form', async () => {
    const view = await renderApp(<Outlet />, {
      path: '/sign-up',
      api: anApi({
        me: () => Promise.resolve(aSession()),
        authMethods: () =>
          Promise.resolve({
            github: true,
            email: true,
            oidc: null,
            google: false,
            signUp: 'open',
            password: true,
          }),
      }),
    });
    await settle();
    expect(view.world.history.stack.at(-1)).not.toBe('/sign-up');
    expect(view.queryByRole('heading', { name: 'Create your account' })).toBeNull();
  });
});

describe('the sign-up screen says only the ways this server offers', () => {
  const NONE: AuthMethods = {
    github: false,
    email: false,
    oidc: null,
    google: false,
    signUp: 'open',
    password: true,
    passwordReset: false,
  };
  const BY_LINK = 'The first link you open makes your account.';
  const FIRST_TIME = 'Your account is made the first time you sign in.';
  test.each([
    ['mail alone', { email: true }, 'Have a sign-in link sent to your email. ' + BY_LINK],
    [
      'GitHub and mail',
      { github: true, email: true },
      'Continue with GitHub, or have a sign-in link sent to your email. ' + BY_LINK,
    ],
    [
      'Google and mail',
      { google: true, email: true },
      'Continue with Google, or have a sign-in link sent to your email. ' + BY_LINK,
    ],
    ['GitHub alone', { github: true }, 'Continue with GitHub. ' + FIRST_TIME],
    ['both', { github: true, google: true }, 'Continue with GitHub or Google. ' + FIRST_TIME],
    ['company sign-in', { oidc: { name: 'Acme SSO' } }, 'Continue with Acme SSO. ' + FIRST_TIME],
    [
      'company sign-in unnamed, with GitHub',
      { github: true, oidc: { name: null } },
      'Continue with single sign-on or GitHub. ' + FIRST_TIME,
    ],
  ] as const)('%s', async (_, offered, sentence) => {
    const view = await visit({ ...NONE, ...offered });
    expect(view.getByText(sentence)).toBeDefined();
    view.unmount();
  });

  test.each([
    ['en', 'No account yet? Ask this server’s administrator to add you.'],
    ['tr', 'Hesabınız yok mu? Sunucunun yöneticisinden sizi eklemesini isteyin.'],
  ] as const)(
    'where only the administrator adds people, it says whom to ask (%s)',
    async (locale, words) => {
      const view = await visit(NONE, locale);
      expect(view.getByText(words)).toBeDefined();
      view.unmount();
    },
  );
});
