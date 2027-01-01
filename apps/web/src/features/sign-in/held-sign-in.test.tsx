/**
 * A right proof for an account the server lets in nowhere (D-278): the session is made, `/api/me` still refuses it, and the
 * card goes on to what the front door says of such an account instead of saying the sign-in did not finish. Each way in that
 * is answered on the card is walked, and before a right proof nothing of the account is asked for or told.
 */
import { afterEach, describe, expect, test } from 'bun:test';
import { act } from '@testing-library/react';
import type { OwnAdmission } from '@purlay/types';
import { Outlet } from '../../app/outlet';
import type { Api } from '../../data/api';
import { ApiError, LibraryFailure } from '../../data/errors';
import type { Locale } from '../../i18n/types';
import { Announcer } from '../../ui/announcer';
import { expectNoAxeViolations } from '../../testing/axe';
import { installDom } from '../../testing/dom';
import { aSignedInApi } from '../../testing/fixtures';
import { expectFocusOn } from '../../testing/focus';
import { aPasskeyDevice, type PasskeyDevice } from '../../testing/passkey-device';
import { renderApp } from '../../testing/render';
import { person } from '../../testing/user';

installDom();

const settle = async (): Promise<void> => {
  for (let turn = 0; turn < 8; turn++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
};

let device: PasskeyDevice | undefined;

afterEach(() => {
  device?.remove();
  device = undefined;
  window.history.replaceState(null, '', '/');
});

const HELD = {
  pending: {
    en: {
      title: 'Your account is awaiting approval',
      body: 'An administrator must approve your account before you can enter this server. You can check again after they approve it.',
    },
    tr: { title: 'Hesabınız onay bekliyor', body: '' },
  },
  denied: {
    en: {
      title: 'Your account has not been admitted',
      body: 'Contact the server administrator to review your access.',
    },
    tr: { title: 'Hesabınızın katılımı onaylanmadı', body: '' },
  },
} as const;

type State = keyof typeof HELD;

interface Server {
  readonly api: Api;
  /** How often the server was asked where the account stands. */
  readonly asked: () => number;
}

/**
 * A server that holds the account at the door: `me` refuses before and after, and the admission is said only to the session a
 * right proof made, until it is signed out.
 */
const holding = (said: OwnAdmission['state'], overrides: Partial<Api> = {}): Server => {
  let proven = false;
  let asked = 0;
  const prove = async <T,>(answer: T): Promise<T> => {
    proven = true;
    return await Promise.resolve(answer);
  };
  const api = aSignedInApi({
    me: () => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')),
    ownAdmission: async () => {
      asked += 1;
      return await Promise.resolve({ state: proven ? said : null });
    },
    authMethods: () =>
      Promise.resolve({
        github: true,
        email: true,
        oidc: null,
        google: false,
        signUp: 'invite-only',
        password: true,
        passkey: true,
      }),
    signInWithPassword: () => prove('signed-in' as const),
    askPasskeySignIn: () =>
      Promise.resolve({
        challenge: Buffer.from('challenge').toString('base64url'),
        rpId: 'localhost',
        userVerification: 'required',
      }),
    signInWithPasskey: () => prove(undefined),
    verifySignInCode: () => prove(undefined),
    consumeEmailSignIn: () => prove('signed-in' as const),
    previewEmailSignIn: () => Promise.resolve({ email: 'ayse@example.test' }),
    waitingLink: () => Promise.resolve({ provider: 'github', name: 'Ayşe' }),
    signOut: async () => {
      proven = false;
      await Promise.resolve();
    },
    ...overrides,
  });
  return { api, asked: () => asked };
};

type View = Awaited<ReturnType<typeof renderApp>>;

const visit = async (api: Api, path = '/sign-in', locale: Locale = 'en'): Promise<View> => {
  const view = await renderApp(
    <>
      <Outlet />
      <Announcer />
    </>,
    { path, api, locale },
  );
  await settle();
  return view;
};

const click = async (view: View, name: string): Promise<void> => {
  await person().click(view.getByRole('button', { name }));
  await settle();
};

const withPassword = async (view: View, locale: Locale = 'en'): Promise<void> => {
  const words =
    locale === 'en'
      ? { email: 'Email address', password: 'Password', go: 'Sign in' }
      : { email: 'E-posta adresi', password: 'Parola', go: 'Oturum aç' };
  const user = person();
  await user.type(view.getByRole('textbox', { name: words.email }), 'ayse@example.test');
  await user.type(view.getByLabelText(words.password), 'a long password 123');
  await click(view, words.go);
};

const typeCode = async (view: View): Promise<void> => {
  await person().type(view.getByRole('textbox'), '123456');
  await settle();
};

/** The front door's screen, with focus on its heading and the sentence under it read with it. */
const expectHeld = (view: View, state: State, locale: Locale = 'en'): void => {
  const heading = view.getByRole('heading', { name: HELD[state][locale].title });
  expectFocusOn(heading);
  const body = document.getElementById(heading.getAttribute('aria-describedby') ?? '');
  expect(body?.textContent ?? '').not.toBe('');
  if (locale === 'en') expect(body?.textContent).toBe(HELD[state].en.body);
  expect(view.container.textContent).not.toContain('did not finish');
  expect(view.container.textContent).not.toContain('tamamlanmadı');
};

describe.each(['pending', 'denied'] as const)('an account that is %s', (state) => {
  test.each(['en', 'tr'] as const)('reads it after the right password (%s)', async (locale) => {
    const view = await visit(holding(state).api, '/sign-in', locale);
    await withPassword(view, locale);
    expectHeld(view, state, locale);
    await expectNoAxeViolations(view.container);
  });

  test('reads it after a passkey', async () => {
    device = aPasskeyDevice();
    const view = await visit(holding(state).api);
    await click(view, 'Sign in with a passkey');
    await act(async () => {
      device?.prompt().answer();
      await Promise.resolve();
    });
    await settle();
    expectHeld(view, state);
  });

  test('reads it after the second step', async () => {
    const server = holding(state, {
      signInWithPassword: () => Promise.resolve('second-step' as const),
    });
    const view = await visit(server.api);
    await withPassword(view);
    await typeCode(view);
    expectHeld(view, state);
  });

  test('reads it after the code that links a provider', async () => {
    const view = await visit(holding(state).api, '/sign-in?link=github');
    await typeCode(view);
    expectHeld(view, state);
  });

  test('reads it after a letter’s link', async () => {
    window.history.replaceState(null, '', `/sign-in/email#${'a'.repeat(64)}`);
    const view = await visit(holding(state).api, '/sign-in/email');
    await click(view, 'Sign in');
    expectHeld(view, state);
  });

  test('reads it where a provider’s round trip arrives', async () => {
    // GitHub, Google and single sign-on come back with the session already made.
    const view = await visit(
      holding(state, { ownAdmission: () => Promise.resolve({ state }) }).api,
      '/',
    );
    expectHeld(view, state);
  });
});

describe('the way back to the card', () => {
  test('Sign out leaves the account’s sentence and asks for a sign-in again', async () => {
    const view = await visit(holding('pending').api);
    await withPassword(view);
    await click(view, 'Sign out');
    expect(view.getByRole('textbox', { name: 'Email address' })).toBeDefined();
    expect(view.queryByRole('heading', { name: HELD.pending.en.title })).toBeNull();
  });
});

describe('what is not told', () => {
  test('a wrong password asks nothing of where the account stands', async () => {
    const server = holding('pending', {
      signInWithPassword: () =>
        Promise.reject(new LibraryFailure(401, 'INVALID_EMAIL_OR_PASSWORD')),
    });
    const view = await visit(server.api);
    await withPassword(view);
    expect(view.container.textContent).toContain('Wrong email or password.');
    expect(view.container.textContent).not.toContain('approval');
    expect(server.asked()).toBe(0);
  });

  test.each([
    ['the server holds nothing against the account', {}],
    [
      'the server cannot be asked who it is',
      { me: (): Promise<never> => Promise.reject(new ApiError(503, 'INTERNAL', 'no')) },
    ],
    [
      'where the account stands cannot be asked',
      {
        ownAdmission: (): Promise<never> => Promise.reject(new ApiError(503, 'INTERNAL', 'no')),
      },
    ],
  ] satisfies [string, Partial<Api>][])('it did not finish where %s', async (_why, overrides) => {
    const view = await visit(holding(null, overrides).api);
    await withPassword(view);
    expect(view.container.textContent).toContain(
      'Signing in did not finish. Try again in a moment.',
    );
  });
});
