/**
 * Signing in by email (D-138), against the fake API: the form on the sign-in card where the server
 * sends mail — sent, refused, switched off, failed — carrying the tab's invitation; and the link's page,
 * which takes the token out of the address, shows whose it is, and spends it only on **Sign in**, with
 * each state — no token, not found, failed with Retry — in both languages.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { EmailSignInRequest } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError, LibraryFailure } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { WORKSPACE, aSession, aSignedInApi } from '../../testing/fixtures';
import { holdingAnimations } from '../../testing/moments';
import { person } from '../../testing/user';
import { renderApp } from '../../testing/render';
import { expectFocusOn } from '../../testing/focus';
import { systemClock } from '../../system-clock';
import { endMoment, momentPlaying } from '../../ui/moment';
import { readSignInLink } from './email-sign-in-screen';

installDom();

const TOKEN = 'a'.repeat(64);
const INVITATION = 'c'.repeat(64);
const KEY = 'purlay.invitation';
const NATIVE_KEY = 'purlay.native';
const CHALLENGE = 'x'.repeat(43);
const STATE = 'y'.repeat(22);
const PAIR = { challenge: CHALLENGE, state: STATE };

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

/**
 * Signed out until a link is spent, then signed in — as the cookie the answer sets would make it — so
 * where the page sends the person is where they land.
 */
const signedOut = (overrides: Partial<Api>): Api => {
  let signedIn = false;
  return aSignedInApi({
    me: () =>
      signedIn
        ? Promise.resolve(aSession())
        : Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    authMethods: () =>
      Promise.resolve({
        github: true,
        email: true,
        oidc: null,
        google: false,
        signUp: 'invite-only',
        password: true,
      }),
    ...overrides,
    ...(overrides.consumeEmailSignIn === undefined
      ? {}
      : {
          consumeEmailSignIn: async (
            token: string,
            invitation?: string,
          ): Promise<'signed-in' | 'second-step'> => {
            const reached = await overrides.consumeEmailSignIn?.(token, invitation);
            signedIn = reached === 'signed-in';
            return reached ?? 'signed-in';
          },
        }),
    ...(overrides.verifySignInCode === undefined
      ? {}
      : {
          verifySignInCode: async (input: {
            code: string;
            kind: 'app' | 'backup';
          }): Promise<void> => {
            await overrides.verifySignInCode?.(input);
            signedIn = true;
          },
        }),
  });
};

const visit = async (
  path: string,
  api: Api,
  locale: 'en' | 'tr' = 'en',
): Promise<Awaited<ReturnType<typeof renderApp>>> => {
  const view = await renderApp(<Outlet />, { path, api, locale });
  await settle();
  return view;
};

const here = (view: Awaited<ReturnType<typeof renderApp>>): string =>
  view.world.history.stack.at(-1) ?? '';

afterEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

describe('the email form on the sign-in card', () => {
  const ask = async (view: Awaited<ReturnType<typeof renderApp>>, email: string): Promise<void> => {
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'Email address' }), email);
    await user.click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
  };

  test('asks in the reader’s language, says the same whatever the address, and can start again', async () => {
    const asked: EmailSignInRequest[] = [];
    const view = await visit(
      '/sign-in',
      signedOut({
        requestEmailSignIn: async (input) => {
          asked.push(input);
          await Promise.resolve();
        },
      }),
    );
    await expectNoAxeViolations(view.container);
    await ask(view, ' ada@example.test ');
    expect(asked).toEqual([{ email: 'ada@example.test', locale: 'en' }]);
    const said = view.getByText(
      'If ada@example.test can sign in by email, a link is on its way. It works once, for 15 minutes.',
    );
    // The button pressed is gone: focus is on what replaced it, so a screen reader reads it.
    expectFocusOn(said);
    await person().click(view.getByRole('button', { name: 'Use another address' }));
    await settle();
    expectFocusOn(view.getByRole('textbox', { name: 'Email address' }));
  });

  test('carries the invitation this tab holds, since the mail opens in another', async () => {
    window.sessionStorage.setItem(KEY, INVITATION);
    const asked: EmailSignInRequest[] = [];
    const view = await visit(
      '/sign-in',
      signedOut({
        requestEmailSignIn: async (input) => {
          asked.push(input);
          await Promise.resolve();
        },
      }),
      'tr',
    );
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'E-posta adresi' }), 'ada@example.test');
    await user.click(
      view.getByRole('button', { name: 'Bunun yerine bana oturum açma bağlantısı gönder' }),
    );
    await settle();
    expect(asked).toEqual([{ email: 'ada@example.test', locale: 'tr', invitation: INVITATION }]);
    expect(view.getByText(/bağlantı yolda/)).toBeDefined();
  });

  test('carries the native question and platform this tab holds, since the mail may open in another browser', async () => {
    window.sessionStorage.setItem(
      NATIVE_KEY,
      JSON.stringify({ ...PAIR, platform: 'ios', at: systemClock.now().getTime() }),
    );
    const asked: EmailSignInRequest[] = [];
    const view = await visit(
      '/sign-in',
      signedOut({
        requestEmailSignIn: async (input) => {
          asked.push(input);
          await Promise.resolve();
        },
      }),
    );
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'Email address' }), 'ada@example.test');
    await user.click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
    expect(asked).toEqual([
      { email: 'ada@example.test', locale: 'en', native: { ...PAIR, platform: 'ios' } },
    ]);
  });

  test('does not carry one that has gone stale, nor ask the person to think of it', async () => {
    window.sessionStorage.setItem(
      NATIVE_KEY,
      JSON.stringify({ ...PAIR, at: systemClock.now().getTime() - 11 * 60_000 }),
    );
    const asked: EmailSignInRequest[] = [];
    const view = await visit(
      '/sign-in',
      signedOut({
        requestEmailSignIn: async (input) => {
          asked.push(input);
          await Promise.resolve();
        },
      }),
    );
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'Email address' }), 'ada@example.test');
    await user.click(view.getByRole('button', { name: 'Email me a sign-in link instead' }));
    await settle();
    expect(asked).toEqual([{ email: 'ada@example.test', locale: 'en' }]);
  });

  test('a refused address is said under the field, which is marked wrong', async () => {
    const view = await visit(
      '/sign-in',
      signedOut({
        requestEmailSignIn: () =>
          Promise.reject(new ApiError(400, 'VALIDATION_FAILED', 'no', { email: 'is not' })),
      }),
    );
    await ask(view, 'ada@example.test');
    const field = view.getByRole('textbox', { name: 'Email address' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    const described = document.getElementById(field.getAttribute('aria-describedby') ?? '');
    expect(described?.textContent).toBe('That is not an email address.');
    // Focus is on the field, so its description is read; no alert says it a second time.
    expectFocusOn(field);
    expect(view.queryByRole('alert')).toBeNull();
  });

  test.each([
    [
      new ApiError(503, 'EMAIL_SIGN_IN_UNAVAILABLE', 'off'),
      'This server does not sign in by email',
    ],
    [new ApiError(0, 'NETWORK', 'offline'), 'Purlay could not be reached.'],
    [
      new ApiError(429, 'RATE_LIMITED', 'slow', {}, undefined, [], null, null, null, 300),
      'Too many requests. Try again in 5 minutes.',
    ],
    [
      new ApiError(429, 'RATE_LIMITED', 'slow', {}, undefined, [], null, null, null, 1),
      'Too many requests. Try again in 1 minute.',
    ],
    [new ApiError(500, 'INTERNAL', 'boom'), 'The link could not be asked for.'],
  ])('%s is said above the button, and the form stays', async (failure, words) => {
    const view = await visit(
      '/sign-in',
      signedOut({ requestEmailSignIn: () => Promise.reject(failure) }),
    );
    await ask(view, 'ada@example.test');
    expect(view.getByText(words, { exact: false })).toBeDefined();
    expect(
      view.getByRole('textbox', { name: 'Email address' }).getAttribute('aria-invalid'),
    ).toBeNull();
    expect(view.queryByRole('heading', { name: 'Check your email' })).toBeNull();
  });

  test('until the server says it sends mail, or if it cannot say, the card offers no link', async () => {
    const pending = await visit(
      '/sign-in',
      signedOut({ authMethods: () => new Promise(() => undefined) }),
    );
    const link = { name: 'Email me a sign-in link instead' };
    expect(pending.queryByRole('button', link)).toBeNull();
    // Nor a button it has not been told works: the card waits for the server's word (`UX.md` §11).
    expect(pending.queryByRole('link', { name: 'Continue with GitHub' })).toBeNull();
    pending.unmount();
    const failing = await visit(
      '/sign-in',
      signedOut({ authMethods: () => Promise.reject(new ApiError(0, 'NETWORK', 'offline')) }),
    );
    expect(failing.queryByRole('button', link)).toBeNull();
  });
});

describe('a sign-in link, opened', () => {
  const open = async (
    fragment: string,
    api: Partial<Api>,
    locale: 'en' | 'tr' = 'en',
    search = '',
  ): Promise<Awaited<ReturnType<typeof renderApp>>> => {
    window.history.replaceState(null, '', `/sign-in/email${search}${fragment}`);
    return await visit('/sign-in/email', signedOut(api), locale);
  };

  test('reads a token, with an invitation and the native application’s pair if they rode along, and nothing else', () => {
    expect(readSignInLink(`#${TOKEN}`)).toEqual({ token: TOKEN, invitation: null, native: null });
    expect(readSignInLink(`#${TOKEN}.${INVITATION}`)).toEqual({
      token: TOKEN,
      invitation: INVITATION,
      native: null,
    });
    expect(readSignInLink(`#${TOKEN}~${CHALLENGE}~${STATE}`)).toEqual({
      token: TOKEN,
      invitation: null,
      native: PAIR,
    });
    expect(readSignInLink(`#${TOKEN}.${INVITATION}~${CHALLENGE}~${STATE}`)).toEqual({
      token: TOKEN,
      invitation: INVITATION,
      native: PAIR,
    });
    for (const hash of [
      '',
      '#',
      `#${TOKEN}.`,
      `#${TOKEN.slice(1)}`,
      `#${TOKEN.toUpperCase()}`,
      `#${TOKEN}x`,
      // A pair is both words, each the shape (the contract's patterns): half of one is no link.
      `#${TOKEN}~`,
      `#${TOKEN}~${CHALLENGE}`,
      `#${TOKEN}~${CHALLENGE}~`,
      `#${TOKEN}~${'x'.repeat(42)}~${STATE}`,
      `#${TOKEN}~${CHALLENGE}~${'y'.repeat(15)}`,
      `#${TOKEN}~${CHALLENGE}~${STATE}&x`,
      `#${TOKEN}~${CHALLENGE}~${STATE}~z`,
      `#${TOKEN}~${CHALLENGE}.${STATE}`,
    ]) {
      expect(readSignInLink(hash)).toBeNull();
    }
  });

  test('shows whose link it is, takes the token out of the address, and spends nothing until Sign in', async () => {
    const consumed: string[] = [];
    const invitations: (string | undefined)[] = [];
    const view = await open(`#${TOKEN}.${INVITATION}`, {
      previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
      consumeEmailSignIn: async (token, invitation) => {
        consumed.push(token);
        invitations.push(invitation);
        return await Promise.resolve('signed-in' as const);
      },
    });
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/sign-in/email');
    expect(view.getByText('You are signing in as ada@example.test.')).toBeDefined();
    expect(consumed).toEqual([]);
    await expectNoAxeViolations(view.container);

    act(() => {
      fireEvent.click(view.getByRole('button', { name: 'Sign in' }));
    });
    await settle();
    expect(consumed).toEqual([TOKEN]);
    expect(invitations).toEqual([INVITATION]);
    // The invitation the link carried is this tab's now, and home takes the person to it.
    expect(window.sessionStorage.getItem(KEY)).toBe(INVITATION);
    expect(here(view)).toBe('/invite');
    // Replaced, not pushed: Back does not return to a spent link.
    expect(view.world.history.stack).not.toContain('/sign-in/email');
  });

  test('a link that carried the native application’s pair keeps it for this tab, and home goes on to the consent', async () => {
    const view = await open(
      `#${TOKEN}~${CHALLENGE}~${STATE}`,
      {
        previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
        consumeEmailSignIn: () => Promise.resolve('signed-in' as const),
      },
      'en',
      '?platform=ios',
    );
    act(() => {
      fireEvent.click(view.getByRole('button', { name: 'Sign in' }));
    });
    await settle();
    const kept = JSON.parse(window.sessionStorage.getItem(NATIVE_KEY) ?? '{}') as Record<
      string,
      unknown
    >;
    expect(kept).toMatchObject({ ...PAIR, platform: 'ios' });
    expect(here(view)).toBe('/sign-in/native');
  });

  test('a link that carried the pair, opened in a tab that cannot keep it, goes to the consent with it in the address', async () => {
    const original = Object.getOwnPropertyDescriptor(window, 'sessionStorage');
    // A tab with site data blocked: reading `sessionStorage` itself throws.
    Object.defineProperty(window, 'sessionStorage', {
      configurable: true,
      get: (): Storage => {
        throw new Error('blocked');
      },
    });
    try {
      const view = await open(
        `#${TOKEN}~${CHALLENGE}~${STATE}`,
        {
          previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
          consumeEmailSignIn: () => Promise.resolve('signed-in' as const),
        },
        'en',
        '?platform=ios',
      );
      act(() => {
        fireEvent.click(view.getByRole('button', { name: 'Sign in' }));
      });
      await settle();
      expect(here(view)).toBe(
        `/sign-in/native?challenge=${PAIR.challenge}&state=${PAIR.state}&platform=ios`,
      );
    } finally {
      if (original !== undefined) Object.defineProperty(window, 'sessionStorage', original);
    }
  });

  test('a link signs in under the moment of signing in; one refused plays none', async () => {
    const animations = holdingAnimations();
    let refused = true;
    try {
      const view = await open(`#${TOKEN}`, {
        previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
        consumeEmailSignIn: () =>
          refused
            ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
            : Promise.resolve('signed-in' as const),
      });
      const press = async (): Promise<void> => {
        act(() => {
          fireEvent.click(view.getByRole('button', { name: 'Sign in' }));
        });
        await settle();
      };
      await press();
      expect(momentPlaying()).toBe(false);
      refused = false;
      await press();
      expect(here(view).startsWith(`/w/${WORKSPACE.slug}`)).toBe(true);
      expect(document.querySelector('.moment-layer')?.textContent).toContain('ada@example.test');
    } finally {
      endMoment();
      animations.stop();
    }
  });

  test('a link with no pair leaves whatever this tab held alone', async () => {
    window.sessionStorage.setItem(NATIVE_KEY, 'held');
    const view = await open(`#${TOKEN}`, {
      previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
      consumeEmailSignIn: () => Promise.resolve('signed-in' as const),
    });
    act(() => {
      fireEvent.click(view.getByRole('button', { name: 'Sign in' }));
    });
    await settle();
    expect(window.sessionStorage.getItem(NATIVE_KEY)).toBe('held');
  });

  test('a link with no token says so, and asks nothing', async () => {
    const view = await open('#nothing', {});
    expect(view.getByText(/This link is not complete/)).toBeDefined();
    act(() => {
      fireEvent.click(view.getByRole('button', { name: 'Back to sign in' }));
    });
    expect(here(view)).toBe('/sign-in');
  });

  test('a link used or expired is one sentence, when shown or when spent', async () => {
    const shown = await open(`#${TOKEN}`, {
      previewEmailSignIn: () => Promise.reject(new ApiError(404, 'SIGN_IN_LINK_NOT_FOUND', 'no')),
    });
    expect(shown.getByText(/This link has been used or has expired/)).toBeDefined();
    shown.unmount();

    const spent = await open(`#${TOKEN}`, {
      previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
      consumeEmailSignIn: () => Promise.reject(new ApiError(404, 'SIGN_IN_LINK_NOT_FOUND', 'no')),
    });
    act(() => {
      fireEvent.click(spent.getByRole('button', { name: 'Sign in' }));
    });
    await settle();
    expect(spent.getByText(/This link has been used or has expired/)).toBeDefined();
    expect(window.sessionStorage.getItem(KEY)).toBeNull();
  });

  test('a failure to show it offers Retry, which asks again', async () => {
    let calls = 0;
    const view = await open(`#${TOKEN}`, {
      previewEmailSignIn: async () => {
        calls += 1;
        if (calls === 1) throw new ApiError(0, 'NETWORK', 'offline');
        return await Promise.resolve({ email: 'ada@example.test' });
      },
    });
    expect(view.getByRole('heading', { name: 'Signing in did not finish.' })).toBeDefined();
    act(() => {
      fireEvent.click(view.getByRole('button', { name: 'Retry' }));
    });
    await settle();
    expect(view.getByText('You are signing in as ada@example.test.')).toBeDefined();
  });

  test('a failure to sign in is said, and Sign in is there to press again', async () => {
    let calls = 0;
    const view = await open(
      `#${TOKEN}`,
      {
        previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
        consumeEmailSignIn: async () => {
          calls += 1;
          if (calls === 1) throw new ApiError(0, 'NETWORK', 'offline');
          return await Promise.resolve('signed-in' as const);
        },
      },
      'tr',
    );
    expect(view.getByText('ada@example.test olarak oturum açıyorsunuz.')).toBeDefined();
    act(() => {
      fireEvent.click(view.getByRole('button', { name: 'Oturum aç' }));
    });
    await settle();
    expect(view.getByRole('alert').textContent).toContain('Oturum açma tamamlanamadı.');
    act(() => {
      fireEvent.click(view.getByRole('button', { name: 'Oturum aç' }));
    });
    await settle();
    // Signed in, with no invitation in hand: home sends the person into their workspace.
    expect(here(view).startsWith(`/w/${WORKSPACE.slug}`)).toBe(true);
  });

  test('while it is read, says so', async () => {
    const view = await open(`#${TOKEN}`, {
      previewEmailSignIn: () => new Promise(() => undefined),
    });
    expect(view.getByRole('status')).toBeDefined();
  });

  test('a failure to sign in puts focus back on Sign in; a spent link, on the way back', async () => {
    let calls = 0;
    const view = await open(`#${TOKEN}`, {
      previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
      consumeEmailSignIn: async () => {
        calls += 1;
        await Promise.resolve();
        throw calls === 1
          ? new ApiError(0, 'NETWORK', 'offline')
          : new ApiError(404, 'SIGN_IN_LINK_NOT_FOUND', 'no');
      },
    });
    await person().click(view.getByRole('button', { name: 'Sign in' }));
    await settle();
    expectFocusOn(view.getByRole('button', { name: 'Sign in' }));
    await person().click(view.getByRole('button', { name: 'Sign in' }));
    await settle();
    expectFocusOn(view.getByRole('button', { name: 'Back to sign in' }));
  });

  test('somebody already signed in on this page is told the link signs them in as someone else', async () => {
    window.history.replaceState(null, '', `/sign-in/email#${TOKEN}`);
    const view = await visit(
      '/sign-in/email',
      aSignedInApi({
        previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
      }),
    );
    expect(view.getByRole('note').textContent).toBe(
      'You are signed in on this page as dogancan@example.test; this link signs you in instead.',
    );
  });

  describe('an account with two-step verification on (D-504)', () => {
    /** The link opened and pressed: the code's step, and what was asked on the way. */
    const asked = async (
      hash: string,
      verifySignInCode: Api['verifySignInCode'],
      search = '',
      locale: 'en' | 'tr' = 'en',
    ): Promise<{ view: Awaited<ReturnType<typeof renderApp>>; previews: () => number }> => {
      let previews = 0;
      const view = await open(
        hash,
        {
          previewEmailSignIn: () => {
            previews += 1;
            return previews === 1
              ? Promise.resolve({ email: 'ada@example.test' })
              : Promise.reject(new ApiError(404, 'SIGN_IN_LINK_NOT_FOUND', 'spent'));
          },
          consumeEmailSignIn: () => Promise.resolve('second-step' as const),
          verifySignInCode,
        },
        locale,
        search,
      );
      await person().click(
        view.getByRole('button', { name: locale === 'en' ? 'Sign in' : 'Oturum aç' }),
      );
      await settle();
      return { view, previews: () => previews };
    };

    test('is asked for its code on the link’s own page, and only the code signs in, with the invitation', async () => {
      const sent: { code: string; kind: 'app' | 'backup' }[] = [];
      const { view, previews } = await asked(`#${TOKEN}.${INVITATION}`, async (input) => {
        sent.push(input);
        await Promise.resolve();
      });
      expect(view.getByRole('heading', { level: 1 }).textContent).toBe('Two-step verification');
      expect(view.getByText('ada@example.test')).toBeDefined();
      expectFocusOn(view.getByLabelText('Code'));
      // Nothing is signed in yet, and what the link carried is not this tab's yet either.
      expect(here(view)).toBe('/sign-in/email');
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
      await expectNoAxeViolations(view.container);

      await person().type(view.getByLabelText('Code'), '123456');
      await settle();
      expect(sent).toEqual([{ code: '123456', kind: 'app' }]);
      expect(window.sessionStorage.getItem(KEY)).toBe(INVITATION);
      expect(here(view)).toBe('/invite');
      // The link was spent by then: nothing asked about it again.
      expect(previews()).toBe(1);
    });

    test('the native application’s pair waits for the code too', async () => {
      const { view } = await asked(
        `#${TOKEN}~${CHALLENGE}~${STATE}`,
        () => Promise.resolve(),
        '?platform=ios',
      );
      expect(window.sessionStorage.getItem(NATIVE_KEY)).toBeNull();
      await person().type(view.getByLabelText('Code'), '123456');
      await settle();
      expect(here(view)).toBe('/sign-in/native');
    });

    test('a person with no app and no backup code reads what to do, beside the backup code', async () => {
      const { view } = await asked(`#${TOKEN}`, () => Promise.resolve());
      const words =
        'No backup codes left either? The server’s administrator can turn two-step verification off for you. If that is you, run admin:reset-password on the server.';
      expect(view.queryByText(words)).toBeNull();
      await person().click(view.getByRole('button', { name: 'Use a backup code instead' }));
      expect(view.getByText(words)).toBeDefined();
      await expectNoAxeViolations(view.container);
    });

    test.each([
      'INVALID_TWO_FACTOR_COOKIE',
      'TOO_MANY_ATTEMPTS_REQUEST_NEW_CODE',
      'TOTP_NOT_ENABLED',
      'BACKUP_CODES_NOT_ENABLED',
    ])('a step that is over (%s) says the link is spent, and leads to a new one', async (code) => {
      const { view } = await asked(`#${TOKEN}`, () =>
        Promise.reject(new LibraryFailure(400, code)),
      );
      await person().type(view.getByLabelText('Code'), '123456');
      await settle();
      expect(
        view.getByText(
          'That took too long, or too many codes were wrong. The link works once — ask for a new one.',
        ),
      ).toBeDefined();
      const back = view.getByRole('button', { name: 'Back to sign in' });
      expectFocusOn(back);
      await person().click(back);
      expect(here(view)).toBe('/sign-in');
    });

    test('Start over goes to the sign-in card, in Turkish as in English', async () => {
      const { view } = await asked(`#${TOKEN}`, () => Promise.resolve(), '', 'tr');
      expect(view.getByRole('heading', { level: 1 }).textContent).toBe('İki adımlı doğrulama');
      await person().click(view.getByRole('button', { name: 'Baştan başla' }));
      expect(here(view)).toBe('/sign-in');
    });

    test('with no connection the code is not sent: focus goes to the sentence, and back to the code after', async () => {
      const sent: string[] = [];
      const { view } = await asked(`#${TOKEN}`, async ({ code }) => {
        sent.push(code);
        await Promise.resolve();
      });
      const connection = (up: boolean): void => {
        Object.defineProperty(navigator, 'onLine', { configurable: true, value: up });
        act(() => {
          window.dispatchEvent(new Event(up ? 'online' : 'offline'));
        });
      };
      try {
        connection(false);
        fireEvent.change(view.getByLabelText('Code'), { target: { value: '123456' } });
        await settle();
        expect(sent).toEqual([]);
        expect(document.activeElement?.textContent).toContain('offline');
        connection(true);
        await settle();
        expectFocusOn(view.getByLabelText('Code'));
      } finally {
        connection(true);
      }
    });
  });

  test('nobody signed in is told nothing more', async () => {
    const view = await open(`#${TOKEN}`, {
      previewEmailSignIn: () => Promise.resolve({ email: 'ada@example.test' }),
    });
    expect(view.queryByRole('note')).toBeNull();
  });
});
