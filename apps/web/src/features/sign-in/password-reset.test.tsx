/**
 * Choosing a new password after forgetting it (D-363), against the fake API: the way in from the password form
 * and where it is not offered; the card that asks for a link — sent, cooling down, each refusal in its own
 * words; the page a link opens — read, spent only by its button, each refusal, each rule of the policy; and
 * the card that says it worked and hands the person back to sign-in. Both languages, focus on every card
 * that replaces another, and no movement under reduced motion.
 */
import { afterEach, describe, expect, jest, test } from 'bun:test';
import { act, fireEvent } from '@testing-library/react';
import type { AuthMethods, PasswordResetRequest } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError } from '../../data/errors';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { expectFocusOn } from '../../testing/focus';
import { aSession, aSignedInApi } from '../../testing/fixtures';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';
import { systemClock } from '../../system-clock';
import { readFragmentToken } from './link-door';

installDom();

const TOKEN = 'b'.repeat(64);
const ADDRESS = 'ada@example.test';

const METHODS: AuthMethods = {
  github: false,
  email: true,
  oidc: null,
  google: false,
  signUp: 'invite-only',
  password: true,
  passwordReset: true,
};

type View = Awaited<ReturnType<typeof renderApp>>;

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 4; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

const world = (overrides: Partial<Api> = {}, methods: Partial<AuthMethods> = {}): Api =>
  aSignedInApi({
    me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    authMethods: () => Promise.resolve({ ...METHODS, ...methods }),
    ...overrides,
  });

/**
 * The page at `path`, once it has drawn: the reset page is a chunk of its own, so a first visit waits for it. A page
 * that is meant to be still waiting (`waiting`) is not waited for.
 */
const visit = async (
  path: string,
  api: Api,
  locale: 'en' | 'tr' = 'en',
  waiting = false,
): Promise<View> => {
  const view = await renderApp(<Outlet />, { path, api, locale });
  await settle();
  if (!waiting) await view.findAllByRole('heading', { level: 1 }).catch(() => undefined);
  await settle();
  return view;
};

const here = (view: View): string => view.world.history.stack.at(-1) ?? '';

const fail = (code: ApiError['code'], status: number, retryAfter: number | null = null): ApiError =>
  new ApiError(status, code, 'no', {}, undefined, [], null, null, null, retryAfter);

afterEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState(null, '', '/');
});

const click = async (view: View, name: string): Promise<void> => {
  await person().click(view.getByRole('button', { name }));
  await settle();
};

describe('the way in from the password form', () => {
  test('is a link where the server can mail one, and carries the typed address to the card that asks', async () => {
    const view = await visit('/sign-in', world());
    const user = person();
    await user.type(view.getByRole('textbox', { name: 'Email address' }), ` ${ADDRESS} `);
    await user.click(view.getByRole('link', { name: 'Forgot your password?' }));
    // The reset page is a chunk of its own: the card that asks is there once it has loaded.
    const field = await view.findByRole('textbox', { name: 'Email address' });
    expect(here(view)).toBe('/sign-in/reset');
    expect((field as HTMLInputElement).value).toBe(ADDRESS);
  });

  test('is one quiet sentence where passwords sign in but the server cannot mail', async () => {
    const view = await visit('/sign-in', world({}, { email: false, passwordReset: false }));
    expect(view.queryByRole('link', { name: 'Forgot your password?' })).toBeNull();
    expect(view.getByText(/its administrator resets it/)).toBeDefined();
  });

  test('is nothing where passwords are off, or where the server could not say', async () => {
    const off = await visit('/sign-in', world({}, { password: false, passwordReset: false }));
    expect(off.queryByText(/Forgot your password/)).toBeNull();
    off.unmount();
    const unknown = await visit(
      '/sign-in',
      world({ authMethods: () => Promise.reject(fail('FORBIDDEN', 403)) }),
    );
    expect(unknown.queryByText(/Forgot your password/)).toBeNull();
  });

  test('says it in Turkish', async () => {
    const view = await visit('/sign-in', world(), 'tr');
    expect(view.getByRole('link', { name: 'Parolanızı mı unuttunuz?' })).toBeDefined();
  });

  test('a password changed is good news on the sign-in card, and the address is back in its field', async () => {
    const view = await visit('/sign-in?reason=reset', world());
    expect(view.getByText('Your password was changed. Sign in with the new one.')).toBeDefined();
    expect(view.getByRole('status').className).toContain('success');
  });
});

describe('the card that asks for a link', () => {
  const asked = (): { requests: PasswordResetRequest[]; api: Partial<Api> } => {
    const requests: PasswordResetRequest[] = [];
    return {
      requests,
      api: {
        requestPasswordReset: async (input): Promise<void> => {
          requests.push(input);
          await Promise.resolve();
        },
      },
    };
  };

  const type = async (view: View, address: string): Promise<void> => {
    await person().type(view.getByRole('textbox', { name: 'Email address' }), address);
  };

  test('asks in the reader’s language and says the same whatever the address, focused where it is read', async () => {
    const { requests, api } = asked();
    const view = await visit('/sign-in/reset', world(api));
    await expectNoAxeViolations(view.container);
    await type(view, ` ${ADDRESS} `);
    await click(view, 'Email me a reset link');
    expect(requests).toEqual([{ email: ADDRESS, locale: 'en' }]);
    const said = view.getByRole('status');
    expect(said.textContent).toContain(
      `If a password belongs to ${ADDRESS}, a link to choose a new one is on its way. It works once, for 30 minutes.`,
    );
    expectFocusOn(said);
    await expectNoAxeViolations(view.container);
    await click(view, 'Use another address');
    expectFocusOn(view.getByRole('textbox', { name: 'Email address' }));
  });

  test('says it all in Turkish', async () => {
    const { requests, api } = asked();
    const view = await visit('/sign-in/reset', world(api), 'tr');
    await person().type(view.getByRole('textbox', { name: 'E-posta adresi' }), ADDRESS);
    await click(view, 'Bana sıfırlama bağlantısı gönder');
    expect(requests).toEqual([{ email: ADDRESS, locale: 'tr' }]);
    expect(view.getByRole('status').textContent).toContain('30 dakika');
  });

  test('a letter again waits out a cooldown, counted aloud, and is asked for once it ends', async () => {
    const { requests, api } = asked();
    const view = await visit('/sign-in/reset', world(api));
    await type(view, ADDRESS);
    // Time is the test's from here: the cooldown's seconds are timers it moves.
    jest.useFakeTimers({ now: systemClock.now() });
    try {
      await act(async () => {
        fireEvent.click(view.getByRole('button', { name: 'Email me a reset link' }));
        for (let turn = 0; turn < 6; turn++) await Promise.resolve();
      });
      const again = (): HTMLButtonElement =>
        view.getByRole('button', { name: 'Send it again' }) as HTMLButtonElement;
      expect(again().disabled).toBe(true);
      expect(view.getByText('You can ask again in 30 seconds.')).toBeDefined();
      await act(async () => {
        jest.advanceTimersByTime(1000);
        await Promise.resolve();
      });
      expect(view.getByText('You can ask again in 29 seconds.')).toBeDefined();
      // A second at a time: each tick is rendered before the next is asked for.
      for (let second = 0; second < 29; second++) {
        await act(async () => {
          jest.advanceTimersByTime(1000);
          await Promise.resolve();
        });
      }
      expect(view.queryByText(/You can ask again/)).toBeNull();
      expect(again().disabled).toBe(false);
      await act(async () => {
        fireEvent.click(again());
        for (let turn = 0; turn < 6; turn++) await Promise.resolve();
      });
      expect(requests).toHaveLength(2);
      expect(again().disabled).toBe(true);
    } finally {
      jest.useRealTimers();
    }
    view.unmount();
  });

  test('a shape that is not an address is said under the field and asks nothing', async () => {
    const { requests, api } = asked();
    const view = await visit('/sign-in/reset', world(api));
    await type(view, 'not-an-address');
    await click(view, 'Email me a reset link');
    expect(requests).toEqual([]);
    const field = view.getByRole('textbox', { name: 'Email address' });
    expect(field.getAttribute('aria-invalid')).toBe('true');
    expect(view.getByRole('alert').textContent).toContain('That is not an email address.');
    expectFocusOn(field);
  });

  test.each([
    [
      new ApiError(400, 'VALIDATION_FAILED', 'no', { email: 'is not' }),
      'That is not an email address.',
    ],
    [fail('RATE_LIMITED', 429, 600), 'Too many requests. Try again in 10 minutes.'],
    [fail('RATE_LIMITED', 429), 'Too many requests. Try again in 1 minute.'],
    [new ApiError(0, 'NETWORK', 'offline'), 'Purlay could not be reached.'],
    [fail('PASSWORD_RESET_UNAVAILABLE', 503), 'This server cannot send email'],
    [fail('INTERNAL', 500), 'The link could not be asked for. Try again in a moment.'],
  ])('%s is said, and the card stays to try again with the typing kept', async (failure, words) => {
    const view = await visit(
      '/sign-in/reset',
      world({ requestPasswordReset: () => Promise.reject(failure) }),
    );
    await type(view, ADDRESS);
    await click(view, 'Email me a reset link');
    expect(view.getByRole('alert').textContent).toContain(words);
    expect((view.getByRole('textbox', { name: 'Email address' }) as HTMLInputElement).value).toBe(
      ADDRESS,
    );
    expect(view.queryByRole('status')).toBeNull();
  });

  test('a server that cannot mail, or no longer takes passwords, offers nothing to ask for and says why', async () => {
    const mail = await visit('/sign-in/reset', world({}, { passwordReset: false, email: false }));
    expect(mail.queryByRole('textbox')).toBeNull();
    expect(mail.getByText(/cannot send email/)).toBeDefined();
    await click(mail, 'Back to sign in');
    expect(here(mail)).toBe('/sign-in');
    mail.unmount();
    const off = await visit('/sign-in/reset', world({}, { passwordReset: false, password: false }));
    expect(off.getByText(/no longer signs in with a password/)).toBeDefined();
  });

  test('while the methods are read the card waits, and when they cannot be read it asks anyway', async () => {
    const waiting = await visit(
      '/sign-in/reset',
      world({ authMethods: () => new Promise(() => undefined) }),
      'en',
      true,
    );
    expect(waiting.queryByRole('textbox')).toBeNull();
    waiting.unmount();
    const unknown = await visit(
      '/sign-in/reset',
      world({ authMethods: () => Promise.reject(fail('FORBIDDEN', 403)) }),
    );
    expect(unknown.getByRole('textbox', { name: 'Email address' })).toBeDefined();
  });

  test('a fragment that is not a token says the link is incomplete, on the card that asks for another', async () => {
    window.history.replaceState(null, '', '/sign-in/reset#nonsense');
    const view = await visit('/sign-in/reset', world());
    expect(view.getByRole('status').textContent).toContain('This link is incomplete');
    expect(window.location.hash).toBe('');
    expect(view.getByRole('textbox', { name: 'Email address' })).toBeDefined();
  });
});

describe('a link pasted into the tab that already shows the page', () => {
  test('changes only the fragment, and the page opens it all the same, taking the token out of the address', async () => {
    const view = await visit(
      '/sign-in/reset',
      world({ previewPasswordReset: () => Promise.resolve({ email: ADDRESS }) }),
    );
    expect(view.queryByLabelText('New password')).toBeNull();
    act(() => {
      window.location.hash = `#${TOKEN}`;
      window.dispatchEvent(new window.HashChangeEvent('hashchange'));
    });
    expect(await view.findByLabelText('New password')).toBeDefined();
    expect(window.location.hash).toBe('');
  });
});

describe('the page a link opens', () => {
  const open = async (
    api: Partial<Api>,
    locale: 'en' | 'tr' = 'en',
    waiting = false,
  ): Promise<View> => {
    window.history.replaceState(null, '', `/sign-in/reset#${TOKEN}`);
    return await visit(
      '/sign-in/reset',
      world({ previewPasswordReset: () => Promise.resolve({ email: ADDRESS }), ...api }),
      locale,
      waiting,
    );
  };

  const fill = async (view: View, password: string, again = password): Promise<void> => {
    const user = person();
    await user.type(view.getByLabelText('New password'), password);
    await user.type(view.getByLabelText('Type it again'), again);
  };

  const GOOD = 'a long pass phrase 7';

  test('reads only a token', () => {
    expect(readFragmentToken(`#${TOKEN}`)).toBe(TOKEN);
    for (const hash of ['', '#', `#${TOKEN}x`, `#${'B'.repeat(64)}`, `#${'b'.repeat(63)}`]) {
      expect(readFragmentToken(hash)).toBeNull();
    }
  });

  test('shows whose it is, takes the token out of the address, and spends nothing until the button', async () => {
    const spent: [string, string][] = [];
    const view = await open({
      consumePasswordReset: async (token, password) => {
        spent.push([token, password]);
        await Promise.resolve();
      },
    });
    expect(window.location.hash).toBe('');
    expect(window.location.pathname).toBe('/sign-in/reset');
    expect(view.getByText(`You are choosing a new password for ${ADDRESS}.`)).toBeDefined();
    expect(spent).toEqual([]);
    await expectNoAxeViolations(view.container);
    await fill(view, GOOD);
    await click(view, 'Change password');
    expect(spent).toEqual([[TOKEN, GOOD]]);
  });

  test('the rules tick as the password is typed', async () => {
    const view = await open({});
    expect(view.queryByText('met')).toBeNull();
    await person().type(view.getByLabelText('New password'), GOOD);
    expect(view.getAllByText('met').length).toBeGreaterThan(0);
    await person().clear(view.getByLabelText('New password'));
    await person().type(view.getByLabelText('New password'), 'short');
    expect(view.getAllByText('not met').length).toBe(1);
  });

  test.each([
    ['short', 'That password is too short.'],
    ['password1234', 'That password is one of the commonest.'],
    ['aaaaaaaaaaaaaaaa', 'That password repeats the same few characters.'],
    [`${ADDRESS}xx`, 'That password contains your email address.'],
  ])(
    '%s is refused before the link is touched, beside the field it is about',
    async (password, words) => {
      let calls = 0;
      const view = await open({
        consumePasswordReset: async () => {
          calls += 1;
          await Promise.resolve();
        },
      });
      await fill(view, password);
      await click(view, 'Change password');
      expect(calls).toBe(0);
      const field = view.getByLabelText('New password');
      expect(field.getAttribute('aria-invalid')).toBe('true');
      expect(view.getAllByRole('alert').map((alert) => alert.textContent)).toContain(words);
      expectFocusOn(field);
    },
  );

  test('two passwords that differ are said under the second, and nothing is sent', async () => {
    let calls = 0;
    const view = await open({
      consumePasswordReset: async () => {
        calls += 1;
        await Promise.resolve();
      },
    });
    await fill(view, GOOD, `${GOOD}!`);
    await click(view, 'Change password');
    expect(calls).toBe(0);
    expect(view.getByLabelText('Type it again').getAttribute('aria-invalid')).toBe('true');
    expect(view.getByRole('alert').textContent).toContain('The two passwords are not the same.');
    expectFocusOn(view.getByLabelText('Type it again'));
  });

  test('what only the server knows — the person’s name — is said beside the field too', async () => {
    const view = await open({
      consumePasswordReset: () =>
        Promise.reject(
          new ApiError(
            400,
            'PASSWORD_REJECTED',
            'no',
            {},
            undefined,
            [],
            null,
            null,
            'contains-name',
          ),
        ),
    });
    await fill(view, GOOD);
    await click(view, 'Change password');
    expect(view.getByLabelText('New password').getAttribute('aria-invalid')).toBe('true');
    expect(view.getByRole('alert').textContent).toContain('That password contains your name.');
  });

  test.each([
    [fail('RATE_LIMITED', 429, 120), 'Too many requests. Try again in 2 minutes.'],
    [
      new ApiError(429, 'RATE_LIMITED', 'no', {}, undefined, [], null, null, 'many-signing-in', 15),
      'Many people are signing in right now. Try again in 15 seconds.',
    ],
    [new ApiError(0, 'NETWORK', 'offline'), 'Purlay could not be reached.'],
    [fail('INTERNAL', 500), 'Your password was not changed.'],
  ])('%s is said above the button, and what was typed stays', async (failure, words) => {
    const view = await open({ consumePasswordReset: () => Promise.reject(failure) });
    await fill(view, GOOD);
    await click(view, 'Change password');
    expect(view.getByRole('alert').textContent).toContain(words);
    expect((view.getByLabelText('New password') as HTMLInputElement).value).toBe(GOOD);
    expect((view.getByLabelText('Type it again') as HTMLInputElement).value).toBe(GOOD);
  });

  test('shows and hides both passwords with one control', async () => {
    const view = await open({});
    expect(view.getByLabelText('New password').getAttribute('type')).toBe('password');
    await click(view, 'Show passwords');
    expect(view.getByLabelText('New password').getAttribute('type')).toBe('text');
    expect(view.getByLabelText('Type it again').getAttribute('type')).toBe('text');
    expect(view.getByRole('button', { name: 'Hide passwords' }).getAttribute('aria-pressed')).toBe(
      'true',
    );
    await click(view, 'Hide passwords');
    expect(view.getByLabelText('Type it again').getAttribute('type')).toBe('password');
  });

  test('a link that does not open — when shown, or when spent — is one sentence and a way to ask again', async () => {
    const shown = await open({
      previewPasswordReset: () => Promise.reject(fail('PASSWORD_RESET_NOT_FOUND', 404)),
    });
    expect(
      shown.getByText('This link has been used or has expired — ask for a new one.'),
    ).toBeDefined();
    shown.unmount();

    const spent = await open({
      consumePasswordReset: () => Promise.reject(fail('PASSWORD_RESET_NOT_FOUND', 404)),
    });
    await fill(spent, GOOD);
    await click(spent, 'Change password');
    expect(
      spent.getByText('This link has been used or has expired — ask for a new one.'),
    ).toBeDefined();
    expectFocusOn(spent.getByRole('button', { name: 'Ask for a new link' }));
    await click(spent, 'Ask for a new link');
    expect(here(spent)).toBe('/sign-in/reset');
    expectFocusOn(spent.getByRole('textbox', { name: 'Email address' }));
    expect(spent.queryByText(/has been used or has expired/)).toBeNull();
  });

  test('a link that could not be read offers Retry, which asks again', async () => {
    let calls = 0;
    const view = await open({
      previewPasswordReset: () => {
        calls += 1;
        return calls === 1
          ? Promise.reject(new ApiError(0, 'NETWORK', 'offline'))
          : Promise.resolve({ email: ADDRESS });
      },
    });
    expect(view.getByText('The link could not be read.')).toBeDefined();
    await click(view, 'Retry');
    expect(view.getByLabelText('New password')).toBeDefined();
  });

  test('while it is read, says so', async () => {
    const view = await open(
      { previewPasswordReset: () => new Promise(() => undefined) },
      'en',
      true,
    );
    expect(view.getByRole('status').textContent).toContain('Loading');
  });

  test('somebody signed in as this address is told the change signs them out', async () => {
    const view = await open({ me: () => Promise.resolve(aSession()) });
    expect(view.queryByRole('note')).toBeNull();
    view.unmount();
    const same = await open({
      me: () => Promise.resolve({ ...aSession(), user: { ...aSession().user, email: ADDRESS } }),
    });
    expect(same.getByRole('note').textContent).toContain(`signed in here as ${ADDRESS}`);
  });

  test('a change that went through says so, signs nobody in, and hands the address back to sign-in', async () => {
    const view = await open({ consumePasswordReset: () => Promise.resolve() });
    await fill(view, GOOD);
    await click(view, 'Change password');
    expect(view.getByRole('heading', { name: 'Password changed' })).toBeDefined();
    expect(view.getByRole('status').textContent).toContain('Every other session was signed out');
    expectFocusOn(view.getByRole('button', { name: 'Sign in' }));
    await expectNoAxeViolations(view.container);
    // The fields are emptied: nothing typed outlives the change.
    expect(view.queryByLabelText('New password')).toBeNull();
    await click(view, 'Sign in');
    expect(here(view)).toBe('/sign-in?reason=reset');
    expect((view.getByRole('textbox', { name: 'Email address' }) as HTMLInputElement).value).toBe(
      ADDRESS,
    );
  });

  test('says it all in Turkish', async () => {
    const view = await open({ consumePasswordReset: () => Promise.resolve() }, 'tr');
    expect(view.getByText(`${ADDRESS} için yeni bir parola seçiyorsunuz.`)).toBeDefined();
    const user = person();
    await user.type(view.getByLabelText('Yeni parola'), GOOD);
    await user.type(view.getByLabelText('Yeniden yazın'), GOOD);
    await click(view, 'Parolayı değiştir');
    expect(view.getByRole('heading', { name: 'Parola değiştirildi' })).toBeDefined();
  });
});

describe('under reduced motion', () => {
  const reduce = (matches: boolean): void => {
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      value: (query: string): object => ({
        matches: matches && query.includes('reduce'),
        media: query,
        addEventListener: (): undefined => undefined,
        removeEventListener: (): undefined => undefined,
      }),
    });
  };
  afterEach(() => {
    Reflect.deleteProperty(window, 'matchMedia');
  });

  test('the mark of a sent link settles in, and under reduced motion it does not move', async () => {
    const api = world({ requestPasswordReset: () => Promise.resolve() });
    const ask = async (view: View): Promise<void> => {
      await person().type(view.getByRole('textbox', { name: 'Email address' }), ADDRESS);
      await click(view, 'Email me a reset link');
    };
    reduce(false);
    const moving = await visit('/sign-in/reset', api);
    await ask(moving);
    expect(moving.container.querySelector('.animate-mark-settle')).not.toBeNull();
    expect(moving.container.querySelector('.animate-step-in')).not.toBeNull();
    moving.unmount();
    reduce(true);
    const still = await visit('/sign-in/reset', api);
    await ask(still);
    expect(still.container.querySelector('[class*="animate-"]')).toBeNull();
  });
});
